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

function findPlaywrightHeadlessShell() {
    const roots = [
        path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
        path.join(os.homedir(), '.cache', 'ms-playwright'),
    ];
    for (const root of roots) {
        if (!fs.existsSync(root)) continue;
        const dirs = fs.readdirSync(root).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse();
        for (const d of dirs) {
            const sub = path.join(root, d);
            for (const archDir of fs.readdirSync(sub)) {
                const candidate = path.join(sub, archDir, 'chrome-headless-shell');
                if (fs.existsSync(candidate)) return candidate;
            }
        }
    }
    return null;
}

const CHROME_CANDIDATES = [
    process.env.CHROME_PATH,
    findPlaywrightHeadlessShell(),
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
    const httpErrors = [];
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            const urlObj = new URL(req.url, 'http://127.0.0.1');
            let relPath = decodeURIComponent(urlObj.pathname);
            if (relPath === '/') relPath = '/index.html';
            const fullPath = path.resolve(WEB_DIR, '.' + relPath);
            if (!fullPath.startsWith(WEB_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
                httpErrors.push(`HTTP 404: ${req.url}`);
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
            resolve({ server, baseUrl: `http://127.0.0.1:${port}`, httpErrors });
        });
    });
}

function launchChrome(chromePath, userDataDir, initialUrl) {
    const isHeadlessShell = path.basename(chromePath).includes('headless-shell');
    const chromeArgs = [
        ...(isHeadlessShell ? [] : ['--headless=new']),
        '--remote-debugging-pipe',
        `--user-data-dir=${userDataDir}`,
        '--enable-automation',
        '--no-first-run',
        '--no-default-browser-check',
        '--use-mock-keychain',
        '--password-store=basic',
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-sync',
        '--metrics-recording-only',
        '--disable-gpu',
        '--disable-extensions',
        '--disable-dev-shm-usage',
        '--window-size=1280,840',
        initialUrl,
    ];
    const proc = spawn(chromePath, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });

    let stderrBuf = '';
    proc.stderr.on('data', (chunk) => { stderrBuf += chunk.toString(); });
    return { proc, pipeWrite: proc.stdio[3], pipeRead: proc.stdio[4], getStderr: () => stderrBuf };
}

class CDPClient {
    constructor(pipeWrite, pipeRead) {
        this.pipeWrite = pipeWrite;
        this.pipeRead = pipeRead;
        this.id = 0;
        this.sessionId = null;
        this.pending = new Map();
        this.listeners = new Map();
        this.buf = Buffer.alloc(0);

        this.pipeRead.on('data', (chunk) => {
            this.buf = Buffer.concat([this.buf, chunk]);
            let nulIdx;
            while ((nulIdx = this.buf.indexOf(0)) !== -1) {
                const raw = this.buf.subarray(0, nulIdx).toString('utf8');
                this.buf = this.buf.subarray(nulIdx + 1);
                if (!raw) continue;
                const msg = JSON.parse(raw);
                if (msg.id && this.pending.has(msg.id)) {
                    const { resolve, reject } = this.pending.get(msg.id);
                    this.pending.delete(msg.id);
                    if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
                    else resolve(msg.result);
                } else if (msg.method) {
                    const handlers = this.listeners.get(msg.method) || [];
                    for (const h of handlers) h(msg.params);
                }
            }
        });

        this.pipeRead.on('close', () => {
            for (const [, { reject, method }] of this.pending) {
                reject(new Error(`CDP pipe closed unexpectedly during ${method}`));
            }
            this.pending.clear();
        });
    }

    send(method, params = {}, timeoutMs = 15000, useBrowser = false) {
        const id = ++this.id;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                const hint = params?.expression ? ` [${params.expression.replace(/\s+/g, ' ').slice(0, 90)}]` : '';
                reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}${hint}`));
            }, timeoutMs);
            this.pending.set(id, {
                method,
                resolve: (v) => { clearTimeout(timer); resolve(v); },
                reject: (e) => { clearTimeout(timer); reject(e); },
            });
            const payload = { id, method, params };
            if (!useBrowser && this.sessionId) payload.sessionId = this.sessionId;
            this.pipeWrite.write(JSON.stringify(payload) + '\0');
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
            await new Promise(r => setTimeout(r, 150));
        }
        throw new Error(`Timed out waiting for ${label}`);
    }

    async screenshot(filePath) {
        await new Promise(r => setTimeout(r, 80));
        const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
    }

    close() {
        try { this.pipeWrite.end(); } catch (_) {}
    }
}

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function run() {
    const chromePath = findChrome();
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'instantdict-e2e-'));
    const { server, baseUrl, httpErrors } = await startStaticServer();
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
        const launched = launchChrome(chromePath, userDataDir, baseUrl);
        launchedRef = launched;
        chromeProc = launched.proc;

        cdp = new CDPClient(launched.pipeWrite, launched.pipeRead);
        let pageTarget = null;
        for (let attempt = 0; attempt < 40; attempt++) {
            const { targetInfos } = await cdp.send('Target.getTargets', {}, 15000, true);
            pageTarget = targetInfos.find(t => t.type === 'page');
            if (pageTarget) break;
            await new Promise(r => setTimeout(r, 100));
        }
        assert(pageTarget, 'No page target found in Chrome');
        await cdp.attachToPage(pageTarget.targetId);
        const pageErrors = [];
        const networkErrors = httpErrors;
        const externalRequests = [];

        cdp.on('Inspector.targetCrashed', () => pageErrors.push('Renderer target crashed'));
        cdp.on('Target.detachedFromTarget', (p) => console.error('CDP Target detached:', p));
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: 1280, height: 840, deviceScaleFactor: 2, mobile: false,
        });

        cdp.on('Runtime.exceptionThrown', (p) => {
            pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Unknown exception');
        });
        cdp.on('Runtime.consoleAPICalled', (p) => {
            if (p.type === 'error') {
                pageErrors.push(`console.error: ${p.args.map(a => a.value ?? a.description).join(' ')}`);
            }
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
            await cdp.waitFor('typeof isReady !== "undefined" && isReady === true', 15000, 'Stage 1 ready');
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
            const topAlign = await cdp.eval(`(() => {
                const sw = document.getElementById('langSwitcher').getBoundingClientRect();
                const btn = document.getElementById('savedOpenBtn').getBoundingClientRect();
                return { swH: sw.height, btnH: btn.height, centerDiff: Math.abs((sw.top + sw.height / 2) - (btn.top + btn.height / 2)) };
            })()`);
            assert(Math.abs(topAlign.swH - topAlign.btnH) <= 1 && topAlign.centerDiff <= 1, `Desktop switcher/top-bar misaligned: ${JSON.stringify(topAlign)}`);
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

        // 4. Interactive conjugation tables (FR: matched-form glow, IPA, cell audio, mouseover explanations, s'en/se/impersonal)
        await check('French interactive conjugations, mouseover tooltips & column alignment', async () => {
            await typeSearch('vais');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const vaisConj = await cdp.eval(`(() => {
                const t1 = document.querySelectorAll('.conjugation-tables table')[0];
                const t2 = document.querySelectorAll('.conjugation-tables table')[1];
                const t1c1 = t1.querySelector('tbody tr td:nth-child(2)').getBoundingClientRect().left;
                const t2c1 = t2.querySelector('tbody tr td:nth-child(2)').getBoundingClientRect().left;
                return {
                    matched: Array.from(document.querySelectorAll('.conj-cell.matched-form')).map(c => c.textContent.trim()),
                    ipaCount: document.querySelectorAll('.conj-cell[data-ipa]').length,
                    audioCellCount: document.querySelectorAll('.conj-cell.has-audio').length,
                    colAlignDiff: Math.abs(t1c1 - t2c1)
                };
            })()`);
            assert(vaisConj.matched.includes('vais'), `Expected "vais" cell highlighted with .matched-form, got ${JSON.stringify(vaisConj.matched)}`);
            assert(vaisConj.ipaCount > 20, `Expected >20 IPA cells, got ${vaisConj.ipaCount}`);
            assert(vaisConj.audioCellCount > 5, `Expected >5 clickable audio cells on aller, got ${vaisConj.audioCellCount}`);
            assert(vaisConj.colAlignDiff <= 2, `Table 1 & Table 2 Column 1 misaligned by ${vaisConj.colAlignDiff}px`);

            // Test mouseover conjugation explanation tooltip on tense header and irregular cell
            await cdp.eval(`(() => {
                const th = Array.from(document.querySelectorAll('.conj-th-tip')).find(el => el.textContent.trim() === 'Subj');
                th.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
            })()`);
            const thTip = await cdp.eval(`({ visible: document.getElementById('conjTooltip').classList.contains('visible'), text: document.getElementById('conjTooltip').innerText })`);
            assert(thTip.visible && thTip.text.includes('Subjonctif présent') && thTip.text.includes('que'), `FR tense header tooltip failed: ${JSON.stringify(thTip)}`);

            await cdp.eval(`(() => {
                const cell = document.querySelector('.conj-cell.matched-form');
                cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
            })()`);
            await cdp.waitFor(`document.querySelector('.search-container').getAnimations().every(a => a.playState !== 'running')`, 2000, 'FR container transition end');
            await new Promise(r => setTimeout(r, 150));
            const cellTip = await cdp.eval(`(() => {
                const tip = document.getElementById('conjTooltip');
                const cell = document.querySelector('.conj-cell.matched-form');
                const tr = tip.getBoundingClientRect();
                const cr = cell.getBoundingClientRect();
                return {
                    visible: tip.classList.contains('visible'),
                    text: tip.innerText,
                    below: tip.classList.contains('below'),
                    gap: tip.classList.contains('below') ? tr.top - cr.bottom : cr.top - tr.bottom
                };
            })()`);
            assert(cellTip.visible && cellTip.text.includes('vais') && cellTip.text.includes('Irregular') && cellTip.text.includes('alle'), `FR cell tooltip failed: ${JSON.stringify(cellTip)}`);
            assert(cellTip.gap >= 10, `FR tooltip overlapped or sat too close to cell (gap=${cellTip.gap}px): ${JSON.stringify(cellTip)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '01-fr-conjugation-tooltip.png'));

            await cdp.eval(`hideConjTooltip()`);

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

        // 7b. Spanish lazy load, Auto ES/EN, conjugation layout + hover explanations, sentence breakdown & drill
        await check('Spanish switcher, Auto ES/EN, conjugations + hover tooltips, sentence gloss & drill', async () => {
            await cdp.eval(`document.querySelector('[data-dict-lang="es"]').click()`);
            await cdp.waitFor('activeLang === "es" && isReady === true', 15000, 'Spanish Stage 1 ready');
            await cdp.waitFor('activeLang === "es" && isFullReady === true', 20000, 'Spanish Stage 2 ready');

            const esCounts = await cdp.eval(`({ words: wordList.length, forms: Object.keys(formIndex).length, url: location.search })`);
            assert(esCounts.words > 100000 && esCounts.forms > 500000, `Unexpected ES counts: ${JSON.stringify(esCounts)}`);
            assert(esCounts.url.includes('l=es'), `Expected l=es in URL, got "${esCounts.url}"`);

            // Auto EN->ES ("house" -> "casa") & bilingual "pan"
            await typeSearch('house');
            const esHouse = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(esHouse === 'casa', `ES Auto "house" should resolve to "casa", got "${esHouse}"`);

            await typeSearch('bueno');
            const buenoInfl = await cdp.eval(`document.querySelector('#result .inflections')?.textContent || ''`);
            assert(buenoInfl.includes('buena') && buenoInfl.includes('buenos') && buenoInfl.includes('buenas'), `Missing bueno inflections: "${buenoInfl}"`);

            await typeSearch('pan');
            const panWord = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(panWord === 'pan', `Expected rescued Spanish noun "pan", got "${panWord}"`);

            await typeSearch('red');
            const redInfo = await cdp.eval(`({ word: document.querySelector('#result .word')?.textContent, alt: document.querySelector('#result .alt-lang-banner')?.textContent || '' })`);
            assert(redInfo.word === 'red' && redInfo.alt.includes('Also in English') && redInfo.alt.includes('rojo'), `ES bilingual "red" failed: ${JSON.stringify(redInfo)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '04-es-auto-search.png'));

            // Spanish conjugation table alignment + stem-change hover explanation (pensar -> pienso) + reflexive (despertarse)
            await typeSearch('pienso');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            await cdp.eval(`(() => {
                const cell = document.querySelector('.conj-cell.matched-form');
                cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
            })()`);
            await cdp.waitFor(`document.querySelector('.search-container').getAnimations().every(a => a.playState !== 'running')`, 2000, 'ES container transition end');
            await new Promise(r => setTimeout(r, 150));
            const pensarInfo = await cdp.eval(`(() => {
                const t1 = document.querySelectorAll('.conjugation-tables table')[0];
                const t2 = document.querySelectorAll('.conjugation-tables table')[1];
                const t1c1 = t1.querySelector('tbody tr td:nth-child(2)').getBoundingClientRect().left;
                const t2c1 = t2.querySelector('tbody tr td:nth-child(2)').getBoundingClientRect().left;
                const matched = Array.from(document.querySelectorAll('.conj-cell.matched-form')).map(c => c.textContent.trim());
                const cell = document.querySelector('.conj-cell.matched-form');
                const tipEl = document.getElementById('conjTooltip');
                const tr = tipEl.getBoundingClientRect();
                const cr = cell.getBoundingClientRect();
                return {
                    colAlignDiff: Math.abs(t1c1 - t2c1),
                    matched,
                    tip: tipEl.innerText,
                    visible: tipEl.classList.contains('visible'),
                    gap: tipEl.classList.contains('below') ? tr.top - cr.bottom : cr.top - tr.bottom
                };
            })()`);
            assert(pensarInfo.colAlignDiff <= 2, `ES Table 1 & Table 2 Column 1 misaligned by ${pensarInfo.colAlignDiff}px`);
            assert(pensarInfo.matched.includes('pienso'), `Expected "pienso" highlighted, got ${JSON.stringify(pensarInfo.matched)}`);
            assert(pensarInfo.visible && pensarInfo.tip.includes('Stem change e→ie') && pensarInfo.tip.includes('penso'), `ES stem-change tooltip failed: ${JSON.stringify(pensarInfo)}`);
            assert(pensarInfo.gap >= 10, `ES tooltip overlapped or sat too close to cell (gap=${pensarInfo.gap}px): ${JSON.stringify(pensarInfo)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '02-es-conjugation-clean.png'));
            await cdp.eval(`hideConjTooltip()`);

            // Wide reflexive Spanish verb (levantarse) fits desktop card cleanly + sentarse stem-change
            await typeSearch('levantarse');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const levInfo = await cdp.eval(`(() => {
                const wrap = document.querySelector('.conjugation-tables-wrap');
                const t2 = document.querySelectorAll('.conjugation-tables table')[1]?.innerText || '';
                const impCell = Array.from(document.querySelectorAll('.conjugation-tables table')[1].querySelectorAll('tbody tr:nth-child(2) td:last-child'))[0];
                impCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                const impTip = document.getElementById('conjTooltip').innerText;
                return { overflow: wrap.scrollWidth - wrap.clientWidth, t2, impTip };
            })()`);
            assert(levInfo.overflow <= 4, `levantarse overflowed desktop card by ${levInfo.overflow}px`);
            assert(levInfo.t2.includes('me he levantado') && levInfo.t2.includes('levántate'), `levantarse Perf/Impér failed: ${levInfo.t2}`);
            assert(levInfo.impTip.includes('Negative: no '), `ES negative imperative tooltip missing "no ": ${levInfo.impTip}`);
            await cdp.eval(`hideConjTooltip()`);

            await typeSearch('sentarse');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const sentaT2 = await cdp.eval(`document.querySelectorAll('.conjugation-tables table')[1]?.innerText || ''`);
            assert(sentaT2.includes('me he sentado') && sentaT2.includes('siéntate'), `sentarse Perf/Impér failed: ${sentaT2}`);

            // haber special case (ha / hay)
            await typeSearch('haber');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const haberT1 = await cdp.eval(`document.querySelectorAll('.conjugation-tables table')[0]?.innerText || ''`);
            assert(haberT1.includes('ha / hay'), `Expected "ha / hay" in haber table, got: ${haberT1}`);

            // Spanish sentence breakdown
            await typeSearch('No fui a la casa ayer porque estaba lloviendo');
            const esSent = await cdp.eval(`({
                hasCard: !!document.querySelector('.sentence-card'),
                tiles: Array.from(document.querySelectorAll('.gloss-tile .gloss-surface')).map(e => e.textContent),
                detail: document.querySelector('#sentenceDetail .word')?.textContent
            })`);
            assert(esSent.hasCard && esSent.tiles.includes('fui') && esSent.tiles.includes('casa') && esSent.detail, `ES sentence breakdown failed: ${JSON.stringify(esSent)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '03-es-sentence-breakdown.png'));

            // Spanish conjugation drill
            await cdp.eval(`document.getElementById('drillOpenBtn').click()`);
            const esDrill = await cdp.eval(`({ title: document.getElementById('drillModalTitle').textContent, verb: drillState.current?.verb, expected: drillState.current?.expected })`);
            assert(esDrill.title.includes('Spanish') && esDrill.verb && esDrill.expected, `ES drill failed: ${JSON.stringify(esDrill)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '05-es-drill-modal.png'));
            await cdp.eval(`closeAllModals()`);

            // Instant O(1) switch back to French from cache
            const switchMs = await cdp.eval(`(() => {
                const t0 = performance.now();
                switchDictionaryLanguage('fr', { pushHistory: false, nextQuery: 'parler' });
                return performance.now() - t0;
            })()`);
            assert(switchMs < 50 && (await cdp.eval(`activeLang === "fr" && document.querySelector('#result .word')?.textContent === "parler"`)), `Cached FR switch failed (${switchMs}ms)`);
        });

        // 8. XSS safety, URL routing (?l=es&q=house&lang=en) & mobile viewport (375px) clearance + conjugation scroll
        await check('XSS safety, direct ES URL routing & mobile 375px layout/clearance', async () => {
            const payload = '"><img src=x onerror="window.__xss=1">';
            await typeSearch(payload);
            await pressEnter();
            const xss = await cdp.eval(`({ xss: window.__xss, imgs: document.querySelectorAll('#result img').length })`);
            assert(!xss.xss && xss.imgs === 0, `XSS triggered: ${JSON.stringify(xss)}`);

            // Navigate to direct Spanish URL in the same tab (tests URL boot + SW caching)
            await cdp.send('Page.navigate', { url: `${baseUrl}/?l=es&q=house&lang=en` });
            await new Promise(r => setTimeout(r, 400));
            await cdp.waitFor('typeof isReady !== "undefined" && isReady && activeLang === "es" && document.querySelector("#result .word")?.textContent === "casa"', 15000, 'ES URL query load');
            await cdp.waitFor('isFullReady === true', 15000, 'Stage 2 after ES URL load');

            await cdp.send('Emulation.setDeviceMetricsOverride', {
                width: 375, height: 812, deviceScaleFactor: 2, mobile: true,
            });
            await cdp.eval(`setLangMode('auto')`);
            await typeSearch('levantarse');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const mob = await cdp.eval(`(() => {
                const sw = document.getElementById('langSwitcher').getBoundingClientRect();
                const tb = document.querySelector('.top-bar').getBoundingClientRect();
                const savedBtn = document.getElementById('savedOpenBtn').getBoundingClientRect();
                const outer = document.querySelector('.conjugation-tables-outer');
                const hint = document.querySelector('.conj-hint');
                return {
                    scrollWidth: document.documentElement.scrollWidth,
                    innerWidth: window.innerWidth,
                    topGap: tb.left - sw.right,
                    heightDiff: Math.abs(sw.height - savedBtn.height),
                    hasRightFade: outer.classList.contains('has-overflow-right'),
                    hintHidden: hint ? getComputedStyle(hint).display === 'none' : true
                };
            })()`);
            assert(mob.scrollWidth <= mob.innerWidth, `Mobile horizontal overflow: ${JSON.stringify(mob)}`);
            assert(mob.topGap >= 60, `Top-left switcher & top-right bar too close on 375px mobile: ${JSON.stringify(mob)}`);
            assert(mob.heightDiff <= 1, `Mobile switcher/top-bar height mismatch: ${JSON.stringify(mob)}`);
            assert(mob.hasRightFade, `Expected .has-overflow-right scroll fade on mobile wide conjugation table`);
            assert(mob.hintHidden, `Expected desktop hover hint hidden on mobile 375px`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '06-mobile-es-conjugation.png'));
        });

        // 9. Zero console/page/network/external errors
        await check('Zero console errors, page exceptions, HTTP errors, or unexpected external calls', async () => {
            const extRes = await cdp.eval(`performance.getEntriesByType('resource').map(r => r.name).filter(u => !u.startsWith(${JSON.stringify(baseUrl)}) && !u.startsWith('data:'))`);
            externalRequests.push(...(extRes || []));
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
