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
            '--window-size=1280,800',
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
                    resolve({ proc, port: Number(m[2]), getStderr: () => stderrBuf });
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
        this.pending = new Map();
        this.listeners = new Map();
    }

    connect() {
        return new Promise((resolve, reject) => {
            this.ws = new WebSocket(this.wsUrl);
            this.ws.addEventListener('open', () => resolve());
            this.ws.addEventListener('error', (e) => reject(e));
            this.ws.addEventListener('close', () => {
                for (const [, { reject }] of this.pending) {
                    reject(new Error('CDP WebSocket closed unexpectedly'));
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

    send(method, params = {}, timeoutMs = 15000) {
        const id = ++this.id;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
            }, timeoutMs);
            this.pending.set(id, {
                resolve: (v) => { clearTimeout(timer); resolve(v); },
                reject: (e) => { clearTimeout(timer); reject(e); },
            });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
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

        const targets = await (await fetch(`http://127.0.0.1:${launched.port}/json`)).json();
        const pageTarget = targets.find(t => t.type === 'page');
        assert(pageTarget, 'No page target found in Chrome');

        cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
        await cdp.connect();
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Network.enable');
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: 1280, height: 800, deviceScaleFactor: 2, mobile: false,
        });

        const pageErrors = [];
        const networkErrors = [];
        const externalRequests = [];
        const loadedUrls = [];

        cdp.on('Runtime.exceptionThrown', (p) => {
            pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Unknown exception');
        });
        cdp.on('Runtime.consoleAPICalled', (p) => {
            if (p.type === 'error') {
                pageErrors.push(`console.error: ${p.args.map(a => a.value ?? a.description).join(' ')}`);
            }
        });
        cdp.on('Network.responseReceived', (p) => {
            loadedUrls.push({ url: p.response.url, status: p.response.status });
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

        // 1. Load & two-stage hydration
        await check('Branding & two-stage dictionary load', async () => {
            await cdp.send('Page.navigate', { url: baseUrl });
            await cdp.waitFor('typeof isReady !== "undefined" && isReady === true', 10000, 'Stage 1 ready');
            const title = await cdp.eval('document.title');
            const h1 = await cdp.eval('document.querySelector("h1")?.textContent');
            assert(title === 'Instantdict', `Expected title Instantdict, got ${title}`);
            assert(h1 === 'Instantdict', `Expected h1 Instantdict, got ${h1}`);

            await cdp.waitFor('isFullReady === true', 15000, 'Stage 2 full dictionary ready');
            const statusText = await cdp.eval('document.getElementById("status").textContent');
            const wordCount = await cdp.eval('wordList.length');
            const formCount = await cdp.eval('Object.keys(formIndex).length');
            const audioCount = await cdp.eval('Object.keys(formAudio).length');
            assert(statusText === '', `Expected empty status after load, got "${statusText}"`);
            assert(wordCount > 90000, `Expected >90k words, got ${wordCount}`);
            assert(formCount > 300000, `Expected >300k forms, got ${formCount}`);
            assert(audioCount > 25000, `Expected >25k form audio clips, got ${audioCount}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '01-home.png'));
        });

        // Helper to type into #search
        const typeSearch = async (text) => {
            await cdp.eval(`(() => {
                const el = document.getElementById('search');
                el.value = ${JSON.stringify(text)};
                el.dispatchEvent(new Event('input', { bubbles: true }));
            })()`);
        };

        // 2. Frequency-ordered FR autocomplete + vulgar filter + latency
        await check('FR autocomplete frequency order, vulgar filter & latency', async () => {
            await typeSearch('parl');
            const suggs = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .suggestion')).map(e => e.dataset.word)`);
            assert(suggs.length > 0 && suggs[0] === 'parler', `Expected "parler" as #1 suggestion for "parl", got ${JSON.stringify(suggs)}`);

            await typeSearch('bouca');
            const vulgarSuggs = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .suggestion')).map(e => e.dataset.word)`);
            assert(!vulgarSuggs.includes('boucaque'), `Vulgar word "boucaque" leaked into suggestions: ${JSON.stringify(vulgarSuggs)}`);

            const avgMs = await cdp.eval(`(() => {
                const probes = ['p', 'pa', 'par', 'parl', 'ma', 'mai', 'et', 'al', 'coeu', 'fais'];
                const t0 = performance.now();
                for (const p of probes) {
                    getSuggestions(p);
                    findAllWords(p);
                    findAllForms(p);
                }
                return (performance.now() - t0) / probes.length;
            })()`);
            assert(avgMs < 25, `Expected <25ms average search/autocomplete latency, got ${avgMs.toFixed(2)}ms`);
        });

        // 3. Ligature normalization, inflected form audio, gender badge & homonyms
        await check('Ligatures (coeur/oeil), form audio (parle), gender badge & homonyms', async () => {
            await typeSearch('coeur');
            const coeurWord = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(coeurWord === 'cœur', `Expected "cœur" for "coeur", got "${coeurWord}"`);

            await typeSearch('oeil');
            const oeilWord = await cdp.eval(`document.querySelector('#result .word')?.textContent`);
            assert(oeilWord === 'œil', `Expected "œil" for "oeil", got "${oeilWord}"`);

            await typeSearch('parle');
            const hasFormAudio = await cdp.eval(`!!document.querySelector('#result .conjugation-note [data-action="play-audio"]')`);
            assert(hasFormAudio, 'Expected form-level audio button for "parle"');

            await typeSearch('maison');
            const gender = await cdp.eval(`document.querySelector('#result .gender-tag')?.textContent`);
            assert(gender === 'f', `Expected gender badge "f" on maison, got "${gender}"`);

            await typeSearch('louer');
            const louerCount = await cdp.eval(`document.querySelectorAll('#result .entry').length`);
            assert(louerCount >= 2, `Expected both homonyms for "louer", got ${louerCount}`);

            await typeSearch('avocat');
            const avocatCount = await cdp.eval(`document.querySelectorAll('#result .entry').length`);
            assert(avocatCount >= 2, `Expected both homonyms for "avocat", got ${avocatCount}`);
        });

        // 4. Conjugation tables (regular, irregular, s'en, se, impersonal) + etymology toggle
        await check('Conjugation tables (s\'en aller, se pelotonner, s\'en falloir, être) & etymology', async () => {
            await typeSearch("s'en aller");
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const senInfo = await cdp.eval(`(() => {
                const tables = document.querySelectorAll('.conjugation-tables table');
                const t1 = tables[0]?.innerText || '';
                const t2 = tables[1]?.innerText || '';
                const irrSpans = Array.from(document.querySelectorAll('.conjugation-tables .irregular')).map(s => s.textContent);
                const imperIrr = Array.from(tables[1].querySelectorAll('tr td:last-child .irregular')).map(s => s.textContent);
                return { t1, t2, irrSpans, imperIrr };
            })()`);
            assert(senInfo.t2.includes("m'en suis allé(e)"), `Missing passé composé m'en suis allé(e): ${senInfo.t2}`);
            assert(senInfo.irrSpans.includes('vais'), `Expected "vais" highlighted irregular: ${JSON.stringify(senInfo.irrSpans)}`);
            assert(!senInfo.irrSpans.includes("m'en vais"), `Should highlight only verb part, not "m'en vais"`);
            assert(!senInfo.irrSpans.includes('allais'), `Regular imperfect "allais" should NOT be highlighted`);
            assert(!senInfo.imperIrr.includes('va'), `Imperative "va-t'en" should NOT be highlighted (matches present vas - s), got ${JSON.stringify(senInfo.imperIrr)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '02-fr-conjugation.png'));

            await typeSearch('se pelotonner');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const pelInfo = await cdp.eval(`(() => {
                const t2 = document.querySelectorAll('.conjugation-tables table')[1]?.innerText || '';
                const t1Irr = Array.from(document.querySelectorAll('.conjugation-tables table')[0].querySelectorAll('.irregular')).map(s => s.textContent);
                return { t2, t1Irr };
            })()`);
            assert(pelInfo.t2.includes('me suis pelotonné(e)'), `Expected être passé composé for se pelotonner, got: ${pelInfo.t2}`);
            assert(pelInfo.t1Irr.length === 0, `Regular reflexive se pelotonner should have 0 irregular forms in table 1, got: ${JSON.stringify(pelInfo.t1Irr)}`);

            await typeSearch("s'en falloir");
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const falloirT2 = await cdp.eval(`document.querySelectorAll('.conjugation-tables table')[1]?.innerText || ''`);
            assert(falloirT2.includes("s'en est fallu"), `Expected impersonal "s'en est fallu", got: ${falloirT2}`);

            await typeSearch('être');
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const etreIrr = await cdp.eval(`Array.from(document.querySelectorAll('.conjugation-tables .irregular')).map(s => s.textContent)`);
            assert(etreIrr.includes('sois'), `Expected irregular imperative "sois" highlighted for être`);

            // Test etymology toggle on être
            const etymBefore = await cdp.eval(`document.querySelector('.etymology-extra')?.classList.contains('hidden')`);
            assert(etymBefore === true, 'Expected etymology-extra initially hidden on être');
            await cdp.eval(`document.querySelector('[data-action="toggle-etym"]').click()`);
            const etymAfter = await cdp.eval(`document.querySelector('.etymology-extra')?.classList.contains('hidden')`);
            assert(etymAfter === false, 'Expected etymology-extra expanded after click');
        });

        // 5. EN->FR autocomplete, stemming, localStorage persistence & clickable word pivot
        await check('EN→FR autocomplete, stemming (houses/running/went) & word pivot', async () => {
            await cdp.eval(`document.getElementById('langToggle').click()`);
            const mode = await cdp.eval(`({ text: document.getElementById('langToggle').textContent, ls: localStorage.getItem('langMode') })`);
            assert(mode.text === 'EN→FR' && mode.ls === 'en', `Toggle failed: ${JSON.stringify(mode)}`);

            await typeSearch('hou');
            const enSuggs = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .suggestion')).map(e => e.dataset.word)`);
            assert(enSuggs.includes('house') && enSuggs.includes('hour'), `Expected house & hour in EN suggestions for "hou", got ${JSON.stringify(enSuggs)}`);

            await typeSearch('houses');
            const housesSuggs = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .suggestion')).map(e => e.dataset.word)`);
            assert(housesSuggs[0] === 'house', `Expected "house" as #1 suggestion for "houses", got ${JSON.stringify(housesSuggs)}`);
            await cdp.eval(`document.getElementById('search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
            const housesBanner = await cdp.eval(`document.querySelector('#result .conjugation-note')?.textContent || ''`);
            const housesFirst = await cdp.eval(`document.querySelector('#result .word')?.textContent || ''`);
            assert(housesBanner.includes('→ house'), `Expected stem note (→ house), got "${housesBanner}"`);
            assert(housesFirst === 'maison', `Expected "maison" for "houses", got "${housesFirst}"`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '03-en-fr-stemmed.png'));

            await typeSearch('children');
            const childrenFirst = await cdp.eval(`document.querySelector('#result .word')?.textContent || ''`);
            assert(childrenFirst === 'enfant', `Expected "enfant" for "children", got "${childrenFirst}"`);

            await typeSearch('cats');
            const catsFirst = await cdp.eval(`document.querySelector('#result .word')?.textContent || ''`);
            assert(catsFirst === 'chat', `Expected "chat" for "cats", got "${catsFirst}"`);

            await typeSearch('evening');
            const eveningFirst = await cdp.eval(`document.querySelector('#result .word')?.textContent || ''`);
            assert(eveningFirst === 'soir', `Expected "soir" for "evening" (no false -ing stemming), got "${eveningFirst}"`);

            await typeSearch('went');
            const wentFirst = await cdp.eval(`document.querySelector('#result .word')?.textContent || ''`);
            assert(wentFirst === 'aller', `Expected "aller" for "went", got "${wentFirst}"`);

            await typeSearch('running');
            const runWords = await cdp.eval(`Array.from(document.querySelectorAll('#result .word')).map(e => e.textContent)`);
            assert(runWords.includes('courir'), `Expected "courir" for "running", got ${JSON.stringify(runWords)}`);

            // Click first French word to pivot to FR->EN
            await cdp.eval(`document.querySelector('#result .word-link').click()`);
            const afterPivot = await cdp.eval(`({ mode: document.getElementById('langToggle').textContent, q: new URLSearchParams(location.search).get('q') })`);
            assert(afterPivot.mode === 'FR→EN' && afterPivot.q, `Pivot failed: ${JSON.stringify(afterPivot)}`);
        });

        // 6. XSS escaping
        await check('XSS safety in FR and EN no-results rendering', async () => {
            const payload = '"><img src=x onerror="window.__xss=1">';
            await typeSearch(payload);
            await cdp.eval(`(() => {
                const el = document.getElementById('search');
                el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            })()`);
            const xssFR = await cdp.eval(`({ xss: window.__xss, imgCount: document.querySelectorAll('#result img').length })`);
            assert(!xssFR.xss && xssFR.imgCount === 0, `XSS triggered in FR mode: ${JSON.stringify(xssFR)}`);

            await cdp.eval(`document.getElementById('langToggle').click()`);
            const xssEN = await cdp.eval(`({ xss: window.__xss, imgCount: document.querySelectorAll('#result img').length })`);
            assert(!xssEN.xss && xssEN.imgCount === 0, `XSS triggered in EN mode: ${JSON.stringify(xssEN)}`);
        });

        // 7. Direct URL routing (?q=house&lang=en) & mobile viewport overflow check
        await check('Direct URL routing (?q=house&lang=en) & mobile viewport (375px)', async () => {
            await cdp.send('Page.navigate', { url: `${baseUrl}/?q=house&lang=en` });
            await cdp.waitFor('typeof isReady !== "undefined" && isReady && document.querySelector("#result .word")?.textContent === "maison"', 15000, 'URL query load');
            await cdp.waitFor('isFullReady === true', 15000, 'Stage 2 after URL load');

            // Mobile viewport overflow check with wide conjugation table
            await cdp.send('Emulation.setDeviceMetricsOverride', {
                width: 375, height: 812, deviceScaleFactor: 2, mobile: true,
            });
            await cdp.eval(`document.getElementById('langToggle').click()`);
            await typeSearch("s'en aller");
            await cdp.eval(`document.querySelector('[data-action="toggle-conjugation"]').click()`);
            const overflow = await cdp.eval(`({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth })`);
            assert(overflow.scrollWidth <= overflow.innerWidth, `Mobile horizontal overflow detected: ${JSON.stringify(overflow)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '04-mobile-conjugation.png'));
        });

        // 8. Zero console/page/network/external errors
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
        try {
            fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        } catch (_) {}
    }
}

run().catch((err) => {
    console.error('\nE2E VERIFICATION FAILED:\n', err);
    process.exit(1);
});
