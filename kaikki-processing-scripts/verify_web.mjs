#!/usr/bin/env node
/**
 * End-to-end verification suite for Instantdict web app.
 * Uses Node's built-in HTTP server + native WebSocket CDP against headless Chrome
 * (zero external npm dependencies).
 *
 * Usage:
 *   node kaikki-processing-scripts/verify_web.mjs [--screenshots-dir /path/to/dir]
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(REPO_ROOT, 'web');

const args = process.argv.slice(2);
const ssIdx = args.indexOf('--screenshots-dir');
const SCREENSHOTS_DIR = ssIdx >= 0 ? args[ssIdx + 1] : null;

const CHROME_CANDIDATES = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
].filter(Boolean);

function findChrome() {
    for (const p of CHROME_CANDIDATES) {
        if (fs.existsSync(p)) return p;
    }
    throw new Error('Could not find Chrome/Chromium binary. Set CHROME_PATH.');
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.gz': 'application/gzip',
    '.svg': 'image/svg+xml',
};

function startStaticServer() {
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            const urlObj = new URL(req.url, 'http://127.0.0.1');
            let relPath = decodeURIComponent(urlObj.pathname);
            if (relPath === '/') relPath = '/index.html';
            const fullPath = path.resolve(WEB_DIR, '.' + relPath);
            if (!fullPath.startsWith(WEB_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
                res.writeHead(404);
                res.end('Not found');
                return;
            }
            const ext = path.extname(fullPath);
            res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
            fs.createReadStream(fullPath).pipe(res);
        });
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
        });
    });
}

function launchChrome(chromePath, userDataDir) {
    return new Promise((resolve, reject) => {
        const proc = spawn(chromePath, [
            '--headless=new',
            '--remote-debugging-port=0',
            `--user-data-dir=${userDataDir}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-gpu',
            '--disable-extensions',
            '--disable-dev-shm-usage',
            '--disable-features=RenderDocument,BackForwardCache',
            '--window-size=1280,840',
            'about:blank',
        ], { stdio: ['ignore', 'pipe', 'pipe'] });

        let stderrBuf = '';
        const timer = setTimeout(() => {
            reject(new Error(`Chrome startup timed out.\n${stderrBuf}`));
        }, 15000);

        let resolved = false;
        proc.stderr.on('data', (chunk) => {
            stderrBuf += chunk.toString();
            if (!resolved) {
                const m = stderrBuf.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/devtools\/browser\/[^\s]+)/);
                if (m) {
                    resolved = true;
                    clearTimeout(timer);
                    resolve({ proc, browserWsUrl: m[1], port: Number(m[2]), getStderr: () => stderrBuf });
                }
            }
        });
        proc.on('exit', (code, sig) => {
            clearTimeout(timer);
            if (!resolved) {
                reject(new Error(`Chrome exited early (${code}/${sig}):\n${stderrBuf}`));
            }
        });
    });
}

class CDPClient {
    constructor(wsUrl) {
        this.wsUrl = wsUrl;
        this.id = 0;
        this.sessionId = null;
        this.pending = new Map();
        this.listeners = new Map();
    }

    connect() {
        return new Promise((resolve, reject) => {
            this.ws = new WebSocket(this.wsUrl);
            this.ws.addEventListener('open', () => resolve());
            this.ws.addEventListener('error', (e) => reject(e));
            this.ws.addEventListener('close', (ev) => {
                for (const [, { reject, method }] of this.pending) {
                    reject(new Error(`CDP WebSocket closed unexpectedly during ${method} (code=${ev.code}, reason=${ev.reason})`));
                }
                this.pending.clear();
            });
            this.ws.addEventListener('message', (ev) => {
                const msg = JSON.parse(ev.data);
                if (msg.id && this.pending.has(msg.id)) {
                    const { resolve, reject } = this.pending.get(msg.id);
                    this.pending.delete(msg.id);
                    if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
                    else resolve(msg.result);
                } else if (msg.method) {
                    const handlers = this.listeners.get(msg.method) || [];
                    for (const h of handlers) h(msg.params);
                }
            });
        });
    }

    send(method, params = {}, timeoutMs = 15000, useBrowser = false) {
        const id = ++this.id;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
            }, timeoutMs);
            this.pending.set(id, {
                method,
                resolve: (v) => { clearTimeout(timer); resolve(v); },
                reject: (e) => { clearTimeout(timer); reject(e); },
            });
            const payload = { id, method, params };
            if (!useBrowser && this.sessionId) payload.sessionId = this.sessionId;
            this.ws.send(JSON.stringify(payload));
        });
    }

    async attachToPage(targetId) {
        const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true }, 15000, true);
        this.sessionId = sessionId;
    }

    on(method, fn) {
        if (!this.listeners.has(method)) this.listeners.set(method, []);
        this.listeners.get(method).push(fn);
    }

    async eval(expression) {
        const res = await this.send('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true,
        });
        if (res.exceptionDetails) {
            throw new Error(`JS exception: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
        }
        return res.result?.value;
    }

    async waitFor(fnExpr, timeoutMs = 15000, label = 'condition') {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            const val = await this.eval(fnExpr);
            if (val) return val;
            await new Promise(r => setTimeout(r, 50));
        }
        throw new Error(`Timed out waiting for ${label}`);
    }

    async screenshot(filePath) {
        await this.eval('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
        const { data } = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
    }

    close() {
        try { this.ws.close(); } catch (_) {}
    }
}

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function run() {
    const chromePath = findChrome();
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'instantdict-e2e-'));
    const { server, baseUrl } = await startStaticServer();
    let chromeProc = null;
    let launchedRef = null;
    let cdp = null;

    const results = [];
    const check = async (name, fn) => {
        const t0 = Date.now();
        await fn();
        const ms = Date.now() - t0;
        results.push({ name, ms });
        console.log(`  PASS  ${name} (${ms} ms)`);
    };

    try {
        console.log(`Starting local server at ${baseUrl}`);
        const launched = await launchChrome(chromePath, userDataDir);
        launchedRef = launched;
        chromeProc = launched.proc;

        cdp = new CDPClient(launched.browserWsUrl);
        await cdp.connect();
        const { targetInfos } = await cdp.send('Target.getTargets', {}, 15000, true);
        const pageTarget = targetInfos.find(t => t.type === 'page');
        assert(pageTarget, 'No page target found in Chrome');
        await cdp.attachToPage(pageTarget.targetId);
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Network.enable');
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: 1280, height: 840, deviceScaleFactor: 2, mobile: false,
        });

        const pageErrors = [];
        const networkErrors = [];
        const externalRequests = [];

        cdp.on('Runtime.exceptionThrown', (p) => {
            pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Unknown exception');
        });
        cdp.on('Runtime.consoleAPICalled', (p) => {
            if (p.type === 'error') {
                pageErrors.push(`console.error: ${p.args.map(a => a.value ?? a.description).join(' ')}`);
            }
        });
        cdp.on('Network.responseReceived', (p) => {
            if (p.response.status >= 400) {
                networkErrors.push(`HTTP ${p.response.status}: ${p.response.url}`);
            }
            if (!p.response.url.startsWith(baseUrl) && !p.response.url.startsWith('data:')) {
                externalRequests.push(p.response.url);
            }
        });
        cdp.on('Network.loadingFailed', (p) => {
            if (!p.canceled) networkErrors.push(`Load failed: ${p.errorText}`);
        });

        const typeSearch = async (text) => {
            await cdp.eval(`(() => {
                const el = document.getElementById('search');
                el.value = ${JSON.stringify(text)};
                el.dispatchEvent(new Event('input', { bubbles: true }));
            })()`);
        };

        const pressEnter = async () => {
            await cdp.eval(`document.getElementById('search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
        };

        // 1. Branding, PWA manifest + SW, two-stage dictionary load
        await check('Branding, PWA manifest/SW & two-stage dictionary load', async () => {
            await cdp.send('Page.navigate', { url: baseUrl });
            await cdp.waitFor('typeof isReady !== "undefined" && isReady === true', 10000, 'Stage 1 ready');
            const info = await cdp.eval(`({
                title: document.title,
                h1: document.querySelector('h1')?.textContent,
                toggle: document.getElementById('langToggle')?.textContent,
                manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href')
            })`);
            assert(info.title === 'Instantdict' && info.h1 === 'Instantdict', `Bad branding: ${JSON.stringify(info)}`);
            assert(info.toggle === 'Auto', `Expected default mode Auto, got "${info.toggle}"`);
            assert(info.manifest === 'manifest.json', `Missing manifest link`);

            await cdp.waitFor('isFullReady === true', 15000, 'Stage 2 full dictionary ready');
            const counts = await cdp.eval(`({
                status: document.getElementById('status').textContent,
                words: wordList.length,
                forms: Object.keys(formIndex).length,
                audio: Object.keys(formAudio).length
            })`);
            assert(counts.status === '', `Expected empty status, got "${counts.status}"`);
            assert(counts.words > 90000 && counts.forms > 300000 && counts.audio > 25000, `Unexpected counts: ${JSON.stringify(counts)}`);

            const swReg = await cdp.eval(`navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(r => r.length) : 0`);
            assert(swReg >= 1, `Expected Service Worker registered, got ${swReg}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '01-home.png'));
        });

        // 2. Auto-detect FR/EN unified search + bilingual autocomplete + vulgar filter + latency
        await check('Auto FR/EN detection, cross-language banner, autocomplete & latency', async () => {
            // English word auto-detected in Auto mode
            await typeSearch('house');
            const houseFirst = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(houseFirst === 'maison', `Auto mode "house" should resolve to "maison", got "${houseFirst}"`);

            // French word auto-detected in Auto mode (not hijacked by EN)
            await typeSearch('livre');
            const livreFirst = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(livreFirst === 'livre', `Auto mode "livre" should resolve to FR "livre", got "${livreFirst}"`);

            // Bilingual homograph shows FR + clickable EN banner
            await typeSearch('pain');
            const painInfo = await cdp.eval(`({
                word: document.querySelector('#result .word')?.textContent,
                altBanner: document.querySelector('#result .alt-lang-banner')?.textContent || ''
            })`);
            assert(painInfo.word === 'pain', `Expected FR "pain", got ${JSON.stringify(painInfo)}`);
            assert(painInfo.altBanner.includes('Also in English') && painInfo.altBanner.includes('douleur'), `Expected English alt banner for pain, got "${painInfo.altBanner}"`);
            await cdp.eval(`document.querySelector('[data-action="force-en"]').click()`);
            const painEnFirst = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(painEnFirst === 'douleur', `Clicking View EN→FR on "pain" should show "douleur", got "${painEnFirst}"`);

            // Bilingual autocomplete + frequency order + vulgar filter
            await typeSearch('parl');
            const parlSuggs = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .suggestion')).map(e => ({ w: e.dataset.word, l: e.dataset.lang }))`);
            assert(parlSuggs[0]?.w === 'parler' && parlSuggs[0]?.l === 'fr', `Expected parler [FR] first, got ${JSON.stringify(parlSuggs)}`);

            await typeSearch('hou');
            const houSuggs = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .suggestion')).map(e => ({ w: e.dataset.word, l: e.dataset.lang }))`);
            assert(houSuggs.some(s => s.w === 'house' && s.l === 'en'), `Expected house [EN] in Auto suggestions for "hou", got ${JSON.stringify(houSuggs)}`);

            await typeSearch('bouca');
            const vulgarSuggs = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .suggestion')).map(e => e.dataset.word)`);
            assert(!vulgarSuggs.includes('boucaque'), `Vulgar word leaked into suggestions`);

            const avgMs = await cdp.eval(`(() => {
                const probes = ['p', 'pa', 'par', 'parl', 'hou', 'ma', 'mai', 'et', 'coeu', 'fais'];
                const t0 = performance.now();
                for (const p of probes) { getSuggestions(p); findAllWords(p); findAllForms(p); }
                return (performance.now() - t0) / probes.length;
            })()`);
            assert(avgMs < 25, `Latency too high: ${avgMs.toFixed(2)}ms`);
        });

        // 3. Rich entry features: regional audio, freq badge, noun/adj inflections, expressions/related, clickable examples, ligatures, homonyms
        await check('Regional audio, freq badges, inflections, idioms, clickable examples & homonyms', async () => {
            await typeSearch('coeur');
            await pressEnter();
            const coeur = await cdp.eval(`({
                word: document.querySelector('#result .word')?.textContent,
                freq: document.querySelector('#result .freq-badge')?.textContent,
                regions: Array.from(document.querySelectorAll('#result .region-btn')).map(b => b.textContent.trim()),
                lexLabels: Array.from(document.querySelectorAll('#result .lex-label')).map(l => l.textContent.trim()),
                chips: Array.from(document.querySelectorAll('#result .lex-chip')).map(c => c.textContent.trim())
            })`);
            assert(coeur.word === 'cœur', `Expected cœur for coeur, got ${coeur.word}`);
            assert(coeur.freq === 'Top 500', `Expected Top 500 badge on cœur, got ${coeur.freq}`);
            assert(coeur.regions.some(r => r.includes('FR')) && coeur.regions.some(r => r.includes('QC')), `Expected FR & QC audio on cœur, got ${JSON.stringify(coeur.regions)}`);
            assert(coeur.lexLabels.includes('Expressions') && coeur.lexLabels.includes('Related'), `Missing lexical links on cœur: ${JSON.stringify(coeur.lexLabels)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '02-entry-coeur-rich.png'));

            // Click an expression chip ("par cœur")
            await cdp.eval(`Array.from(document.querySelectorAll('#result .lex-chip')).find(c => c.textContent.trim() === 'par cœur').click()`);
            const parCoeurWord = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(parCoeurWord === 'par cœur', `Clicking expression chip should open "par cœur", got "${parCoeurWord}"`);

            // Noun/adj inflection strips
            await typeSearch('beau');
            const beauInfl = await cdp.eval(`document.querySelector('#result .inflections')?.textContent || ''`);
            assert(beauInfl.includes('bel') && beauInfl.includes('belle') && beauInfl.includes('beaux') && beauInfl.includes('belles'), `Missing beau inflections: "${beauInfl}"`);

            await typeSearch('cheval');
            const chevalInfl = await cdp.eval(`document.querySelector('#result .inflections')?.textContent || ''`);
            assert(chevalInfl.includes('chevaux'), `Missing chevaux inflection: "${chevalInfl}"`);

            // Clickable example words
            await typeSearch('parler');
            await pressEnter();
            const exWordCount = await cdp.eval(`document.querySelectorAll('#result .ex-word').length`);
            assert(exWordCount >= 5, `Expected clickable example words on parler, got ${exWordCount}`);
            await cdp.eval(`Array.from(document.querySelectorAll('#result .ex-word')).find(el => el.dataset.word.toLowerCase() === 'commencé').click()`);
            const jumpedWord = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(jumpedWord === 'commencer', `Clicking "commencé" in example should resolve to "commencer", got "${jumpedWord}"`);

            // Homonyms
            await typeSearch('louer');
            assert(await cdp.eval(`document.querySelectorAll('#result .entry').length`) >= 2, 'Missing louer homonyms');
            await typeSearch('avocat');
            assert(await cdp.eval(`document.querySelectorAll('#result .entry').length`) >= 2, 'Missing avocat homonyms');
        });

        // 4. Interactive conjugation tables (IPA, cell audio, matched-form glow, pronominal & irregulars)
        await check('Interactive conjugations (matched-form glow, IPA, cell audio, s\'en/se/impersonal)', async () => {
            await typeSearch('vais');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const vaisConj = await cdp.eval(`({
                matched: Array.from(document.querySelectorAll('.conj-cell.matched-form')).map(c => c.textContent.trim()),
                ipaCount: document.querySelectorAll('.conj-cell[data-ipa]').length,
                audioCellCount: document.querySelectorAll('.conj-cell.has-audio').length
            })`);
            assert(vaisConj.matched.includes('vais'), `Expected "vais" cell highlighted with .matched-form, got ${JSON.stringify(vaisConj.matched)}`);
            assert(vaisConj.ipaCount > 20, `Expected >20 IPA cells, got ${vaisConj.ipaCount}`);
            assert(vaisConj.audioCellCount > 5, `Expected >5 clickable audio cells on aller, got ${vaisConj.audioCellCount}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '04-conjugation-interactive.png'));

            // Pronominal s'en aller, se pelotonner, s'en falloir, être
            await typeSearch("s'en aller");
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const sen = await cdp.eval(`(() => {
                const tables = document.querySelectorAll('.conjugation-tables table');
                return {
                    t2: tables[1]?.innerText || '',
                    irr: Array.from(document.querySelectorAll('.conjugation-tables .irregular')).map(s => s.textContent),
                    imperIrr: Array.from(tables[1].querySelectorAll('tr td:last-child .irregular')).map(s => s.textContent)
                };
            })()`);
            assert(sen.t2.includes("m'en suis allé(e)") && sen.irr.includes('vais') && !sen.irr.includes('allais') && !sen.imperIrr.includes('va'), `s'en aller conjugation failed: ${JSON.stringify(sen)}`);

            await typeSearch('se pelotonner');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const pelT2 = await cdp.eval(`document.querySelectorAll('.conjugation-tables table')[1]?.innerText || ''`);
            assert(pelT2.includes('me suis pelotonné(e)'), `se pelotonner should take être: ${pelT2}`);

            await typeSearch("s'en falloir");
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            assert((await cdp.eval(`document.querySelectorAll('.conjugation-tables table')[1]?.innerText || ''`)).includes("s'en est fallu"), `s'en falloir impersonal PC failed`);

            await typeSearch('être');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const etreIrr = await cdp.eval(`Array.from(document.querySelectorAll('.conjugation-tables .irregular')).map(s => s.textContent)`);
            assert(etreIrr.includes('sois'), 'Expected irregular imperative sois on être');
        });

        // 5. Paste-a-sentence interlinear gloss breakdown
        await check('Paste-a-sentence interlinear gloss breakdown', async () => {
            await typeSearch("Je ne suis pas allé à la maison");
            const sent = await cdp.eval(`({
                hasCard: !!document.querySelector('.sentence-card'),
                tiles: Array.from(document.querySelectorAll('.gloss-tile')).map(e => ({
                    surface: e.querySelector('.gloss-surface')?.textContent,
                    lemma: e.querySelector('.gloss-lemma')?.textContent,
                    def: e.querySelector('.gloss-def')?.textContent
                })),
                detailWord: document.querySelector('#sentenceDetail .word')?.textContent
            })`);
            assert(sent.hasCard, 'Expected .sentence-card for French sentence');
            const neTile = sent.tiles.find(t => t.surface === 'ne');
            const pasTile = sent.tiles.find(t => t.surface === 'pas');
            const laTile = sent.tiles.find(t => t.surface === 'la');
            assert(neTile?.def?.includes('not'), `Expected "ne" gloss to be negation, got ${JSON.stringify(neTile)}`);
            assert(pasTile?.def?.includes('not'), `Expected "pas" gloss to be negation, got ${JSON.stringify(pasTile)}`);
            assert(laTile?.def?.includes('the'), `Expected "la" gloss to include "the", got ${JSON.stringify(laTile)}`);
            assert(!!sent.detailWord, 'Expected auto-selected detail entry below sentence breakdown');
            // Click "allé" tile and verify detail switches to "aller"
            await cdp.eval(`Array.from(document.querySelectorAll('.gloss-tile')).find(t => t.querySelector('.gloss-surface')?.textContent === 'allé').click()`);
            const alleWord = await cdp.eval(`document.querySelector('#sentenceDetail .word')?.textContent`);
            assert(alleWord === 'aller', `Clicking "allé" tile should show "aller", got "${alleWord}"`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '03-sentence-breakdown.png'));
        });

        // 6. Locked EN→FR stemming & autocomplete
        await check('Locked EN→FR stemming (houses/children/cats/evening/went/running)', async () => {
            await cdp.eval(`setLangMode('en')`);
            await typeSearch('houses');
            await pressEnter();
            const hWord = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            const hNote = await cdp.eval(`document.querySelector('#result .conjugation-note')?.textContent || ''`);
            assert(hWord === 'maison' && hNote.includes('→ house'), `houses stemming failed: ${hWord} / ${hNote}`);

            await typeSearch('children');
            assert(await cdp.eval(`document.querySelector('#result .word')?.textContent`) === 'enfant', 'children -> enfant failed');
            await typeSearch('cats');
            assert(await cdp.eval(`document.querySelector('#result .word')?.textContent`) === 'chat', 'cats -> chat failed');
            await typeSearch('evening');
            assert(await cdp.eval(`document.querySelector('#result .word')?.textContent`) === 'soir', 'evening -> soir failed');
            await typeSearch('went');
            assert(await cdp.eval(`document.querySelector('#result .word')?.textContent`) === 'aller', 'went -> aller failed');
            await typeSearch('running');
            const runWords = await cdp.eval(`Array.from(document.querySelectorAll('#result .word')).map(e => e.textContent)`);
            assert(runWords.includes('courir'), `running should include courir, got ${JSON.stringify(runWords)}`);
            await cdp.eval(`setLangMode('auto')`);
        });

        // 7. Saved deck, Anki TSV export, Conjugation Drill, Keyboard shortcuts & Recent searches
        await check('Saved words, Anki TSV export, Conjugation Drill, shortcuts & recent searches', async () => {
            await typeSearch('parler');
            await pressEnter();
            await cdp.eval(`document.querySelector('[data-action="toggle-star"]').click()`);
            await typeSearch('cœur');
            await pressEnter();
            await cdp.eval(`document.querySelector('[data-action="toggle-star"]').click()`);

            const savedState = await cdp.eval(`({
                badge: document.getElementById('savedCount').textContent,
                tsv: buildAnkiTsv(savedWords)
            })`);
            assert(savedState.badge === '2', `Expected 2 saved words, got "${savedState.badge}"`);
            assert(savedState.tsv.includes('#separator:tab') && savedState.tsv.includes('parler\t') && savedState.tsv.includes('cœur\t'), `Invalid Anki TSV: ${savedState.tsv}`);

            // Open Saved modal
            await cdp.eval(`document.getElementById('savedOpenBtn').click()`);
            const savedItems = await cdp.eval(`document.querySelectorAll('#savedModalBody .saved-item').length`);
            assert(savedItems === 2, `Expected 2 items in saved modal, got ${savedItems}`);

            // Switch to Conjugation Drill (Saved Verbs pool -> parler)
            await cdp.eval(`document.getElementById('drillSavedBtn').click()`);
            const drillStart = await cdp.eval(`({
                open: document.getElementById('drillModal').classList.contains('open'),
                verb: drillState.current?.verb,
                expected: drillState.current?.expected
            })`);
            assert(drillStart.open && drillStart.verb === 'parler' && drillStart.expected, `Drill failed to start: ${JSON.stringify(drillStart)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '05-drill-modal.png'));

            // Submit correct answer and verify streak increments
            await cdp.eval(`(() => {
                document.getElementById('drillInput').value = drillState.current.expected;
                document.getElementById('drillSubmitBtn').click();
            })()`);
            const drillAfter = await cdp.eval(`({ streak: drillState.streak, fb: document.getElementById('drillFeedback').textContent })`);
            assert(drillAfter.streak === 1 && drillAfter.fb.includes('Correct'), `Drill check failed: ${JSON.stringify(drillAfter)}`);

            // Escape closes modal, '?' opens shortcuts modal, Escape closes it
            await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
            assert(!(await cdp.eval(`document.getElementById('drillModal').classList.contains('open')`)), 'Escape did not close drill modal');
            await cdp.eval(`document.activeElement?.blur?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }))`);
            assert(await cdp.eval(`document.getElementById('shortcutsModal').classList.contains('open')`), '? did not open shortcuts modal');
            await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);

            // Reset to home and verify recent searches chips exist
            await cdp.eval(`document.getElementById('brand').click()`);
            const recentCount = await cdp.eval(`document.querySelectorAll('#recentBar .recent-chip').length`);
            assert(recentCount >= 2, `Expected recent search chips on home screen, got ${recentCount}`);
        });

        // 8. XSS safety, URL routing & mobile viewport (375px)
        await check('XSS safety, direct URL routing & mobile viewport (375px)', async () => {
            const payload = '"><img src=x onerror="window.__xss=1">';
            await typeSearch(payload);
            await pressEnter();
            const xss = await cdp.eval(`({ xss: window.__xss, imgs: document.querySelectorAll('#result img').length })`);
            assert(!xss.xss && xss.imgs === 0, `XSS triggered: ${JSON.stringify(xss)}`);

            const loadEvt = new Promise((res) => cdp.on('Page.loadEventFired', res));
            await cdp.send('Page.navigate', { url: `${baseUrl}/?q=house&lang=en` });
            await Promise.race([loadEvt, new Promise(r => setTimeout(r, 8000))]);
            await cdp.waitFor('typeof isReady !== "undefined" && isReady && document.querySelector("#result .word")?.textContent === "maison"', 15000, 'URL query load');
            await cdp.waitFor('isFullReady === true', 15000, 'Stage 2 after URL load');

            await cdp.send('Emulation.setDeviceMetricsOverride', {
                width: 375, height: 812, deviceScaleFactor: 2, mobile: true,
            });
            await cdp.eval(`setLangMode('auto')`);
            await typeSearch('cœur');
            const overflow = await cdp.eval(`({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth })`);
            assert(overflow.scrollWidth <= overflow.innerWidth, `Mobile horizontal overflow: ${JSON.stringify(overflow)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '06-mobile-entry.png'));
        });

        // 9. Zero console/page/network/external errors
        await check('Zero console errors, page exceptions, HTTP errors, or unexpected external calls', async () => {
            assert(pageErrors.length === 0, `Page/console errors: ${JSON.stringify(pageErrors)}`);
            assert(networkErrors.length === 0, `Network errors: ${JSON.stringify(networkErrors)}`);
            assert(externalRequests.length === 0, `Unexpected external requests: ${JSON.stringify(externalRequests)}`);
        });

        console.log(`\nAll ${results.length} E2E checks passed!`);
    } catch (err) {
        if (chromeProc && launchedRef?.getStderr) {
            console.error('--- Chrome stderr ---\n', launchedRef.getStderr().slice(-1500));
        }
        throw err;
    } finally {
        if (cdp) cdp.close();
        if (chromeProc) {
            const exited = new Promise((res) => chromeProc.once('exit', res));
            try { chromeProc.kill('SIGTERM'); } catch (_) {}
            await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
        }
        server.close();
        server.closeAllConnections?.();
        try {
            fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        } catch (_) {}
    }
}

run().catch((err) => {
    console.error('\nE2E VERIFICATION FAILED:\n', err);
    process.exit(1);
});
