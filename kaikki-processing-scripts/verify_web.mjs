#!/usr/bin/env node
/**
 * Comprehensive End-to-End Verification Suite for Instantdict v4.
 * Zero external npm dependencies (built-in HTTP server + Chrome CDP pipe).
 *
 * Tests real user keystrokes, WCAG combobox/dialog/radiogroup/roving-tabindex a11y,
 * editorial meaning-first layout, unified 6-col conjugation plate + sticky inspector strip,
 * pipeline-backed 3-tier irregularities, strict drill grading, Stage 2 failure retry,
 * genuine offline reload via Service Worker, and Light/Dark + 390px mobile viewports.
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
        const dirs = fs.readdirSync(root)
            .filter((d) => d.startsWith('chromium_headless_shell-') || d.startsWith('chromium-'))
            .sort()
            .reverse();
        for (const d of dirs) {
            const sub = path.join(root, d);
            for (const archDir of fs.readdirSync(sub)) {
                for (const bin of ['chrome-headless-shell', 'headless_shell', 'chrome']) {
                    const candidate = path.join(sub, archDir, bin);
                    if (fs.existsSync(candidate)) return candidate;
                }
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
    const blockedPaths = new Set();
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            const urlObj = new URL(req.url, 'http://127.0.0.1');
            let relPath = decodeURIComponent(urlObj.pathname);
            if (relPath === '/') relPath = '/index.html';
            if (blockedPaths.has(relPath)) {
                res.writeHead(503);
                res.end('Simulated offline failure');
                return;
            }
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
            resolve({ server, baseUrl: `http://127.0.0.1:${port}`, httpErrors, blockedPaths });
        });
    });
}

function launchChrome(chromePath, userDataDir, initialUrl) {
    const isHeadlessShell = path.basename(chromePath).includes('headless-shell') || path.basename(chromePath).includes('headless_shell');
    const chromeArgs = [
        ...(isHeadlessShell ? [] : ['--headless=new']),
        ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-setuid-sandbox'] : []),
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
        '--window-size=1280,800',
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
        this.pipeRead.on('error', (err) => {
            for (const [, { reject, method }] of this.pending) {
                reject(new Error(`CDP pipe read error during ${method}: ${err.message}`));
            }
            this.pending.clear();
        });
        this.pipeWrite.on('error', () => {});
    }

    send(method, params = {}, timeoutMs = 15000, useBrowser = false) {
        const id = ++this.id;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                const hint = params?.expression ? ` [${params.expression.replace(/\s+/g, ' ').slice(0, 80)}]` : '';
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
        const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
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
            await new Promise((r) => setTimeout(r, 120));
        }
        throw new Error(`Timed out waiting for ${label}`);
    }

    async keyPress(key, code, keyCode, modifiers = 0) {
        await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, modifiers });
        await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, modifiers });
    }

    async screenshot(filePath) {
        await new Promise((r) => setTimeout(r, 260));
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
    const { server, baseUrl, httpErrors, blockedPaths } = await startStaticServer();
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
        console.log(`Launching Chromium: ${chromePath}`);
        const launched = launchChrome(chromePath, userDataDir, baseUrl);
        launchedRef = launched;
        chromeProc = launched.proc;

        cdp = new CDPClient(launched.pipeWrite, launched.pipeRead);
        let pageTarget = null;
        for (let attempt = 0; attempt < 40; attempt++) {
            const { targetInfos } = await cdp.send('Target.getTargets', {}, 15000, true);
            pageTarget = targetInfos.find((t) => t.type === 'page');
            if (pageTarget) break;
            await new Promise((r) => setTimeout(r, 100));
        }
        assert(pageTarget, 'No page target found in Chrome');
        await cdp.attachToPage(pageTarget.targetId);

        const pageErrors = [];
        cdp.on('Inspector.targetCrashed', () => pageErrors.push('Renderer target crashed'));
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Network.enable');
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: 1280, height: 800, deviceScaleFactor: 2, mobile: false,
        });
        await cdp.send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-color-scheme', value: 'light' }],
        });

        cdp.on('Runtime.exceptionThrown', (p) => {
            pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Unknown exception');
        });
        cdp.on('Runtime.consoleAPICalled', (p) => {
            if (p.type === 'error') {
                pageErrors.push(`console.error: ${p.args.map((a) => a.value ?? a.description).join(' ')}`);
            }
        });

        const searchNow = async (text) => {
            await cdp.eval(`(() => {
                const el = document.getElementById('search');
                el.value = ${JSON.stringify(text)};
                window.__instantdict.runQuery(${JSON.stringify(text)}, { pushHistory: false, showSuggestions: false });
            })()`);
        };

        // 1. Two-stage versioned boot (ES default, ES -> FR order), Home Light + Dark themes, SW registration
        await check('Versioned boot (ES default, ES→FR order), editorial Home (Light + Dark) & SW registration', async () => {
            await cdp.waitFor('window.__instantdict?.langCache?.es?.stage === "full"', 25000, 'ES Stage 2 ready');
            const boot = await cdp.eval(`(() => {
                const es = window.__instantdict.langCache.es;
                return {
                    title: document.title,
                    activeLang: window.__instantdict.activeLang,
                    switcherOrder: Array.from(document.querySelectorAll('#langSwitcher .lang-seg')).map(b => b.dataset.dictLang),
                    words: es.wordList.length,
                    forms: Object.keys(es.formIndex).length,
                    starters: Array.from(document.querySelectorAll('#starterRow button')).map(b => b.textContent),
                    bg: getComputedStyle(document.body).backgroundColor,
                    hasLiveOnMain: document.getElementById('result').hasAttribute('aria-live'),
                    searchTop: document.querySelector('.search-box').getBoundingClientRect().top,
                    brandTop: document.getElementById('brand').getBoundingClientRect().top,
                };
            })()`);
            assert(boot.title === 'instantdict', `Bad title: ${boot.title}`);
            assert(boot.activeLang === 'es' && boot.switcherOrder[0] === 'es' && boot.switcherOrder[1] === 'fr', `Expected ES default & [es, fr] order: ${JSON.stringify(boot)}`);
            assert(boot.words > 85000 && boot.forms > 500000, `Unexpected ES counts: ${JSON.stringify(boot)}`);
            assert(JSON.stringify(boot.starters) === JSON.stringify(['aparecer', 'instantáneo', 'pienso, luego existo']), `Unexpected ES starters: ${JSON.stringify(boot.starters)}`);
            assert(!boot.hasLiveOnMain, '<main id="result"> must NOT have aria-live="polite"');
            assert(boot.bg === 'rgb(250, 249, 246)', `Expected warm paper light bg, got ${boot.bg}`);
            assert(boot.brandTop >= 80 && boot.brandTop <= 260 && boot.searchTop > boot.brandTop, `Desktop homepage should start in poised editorial hero: ${JSON.stringify(boot)}`);
            const swCount = await cdp.eval(`navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(r => r.length) : 0`);
            assert(swCount >= 1, `Expected Service Worker registered, got ${swCount}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '01-home-light.png'));

            await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
            const darkBg = await cdp.eval(`getComputedStyle(document.body).backgroundColor`);
            assert(darkBg === 'rgb(20, 20, 22)', `Expected neutral dark bg #141416, got ${darkBg}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '02-home-dark.png'));
            await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

            // Switch ES -> FR via radiogroup ArrowRight and verify FR starters & homograph-safe audio keys
            await cdp.eval(`document.querySelector('.lang-seg[data-dict-lang="es"]').focus()`);
            await cdp.keyPress('ArrowRight', 'ArrowRight', 39);
            await cdp.waitFor('window.__instantdict.activeLang === "fr" && window.__instantdict.langCache.fr.stage === "full"', 25000, 'FR Stage 2 ready');
            const frBoot = await cdp.eval(`(() => {
                const fr = window.__instantdict.langCache.fr;
                return {
                    words: fr.wordList.length,
                    forms: Object.keys(fr.formIndex).length,
                    audioKeys: Object.keys(fr.formAudio).slice(0, 5),
                    starters: Array.from(document.querySelectorAll('#starterRow button')).map(b => b.textContent),
                };
            })()`);
            assert(frBoot.words > 85000 && frBoot.forms > 300000, `Unexpected FR counts: ${JSON.stringify(frBoot)}`);
            assert(frBoot.audioKeys.every((k) => k.split('|').length === 3), `Expected lemma|pos|form audio keys: ${JSON.stringify(frBoot.audioKeys)}`);
            assert(JSON.stringify(frBoot.starters) === JSON.stringify(['apparaître', 'instantané', 'je pense, donc je suis']), `Unexpected FR starters: ${JSON.stringify(frBoot.starters)}`);
        });

        // 2. Real keystrokes: ZERO Tab trap, Alt+M cycling, ARIA combobox (id + aria-activedescendant)
        await check('Real keyboard a11y: zero Tab trap, Alt+M direction, ARIA combobox', async () => {
            await cdp.eval(`(() => { const s = document.getElementById('search'); s.value = ''; s.focus(); })()`);
            const histBefore = await cdp.eval(`history.length`);
            await cdp.keyPress('Tab', 'Tab', 9);
            const afterTab = await cdp.eval(`({ activeId: document.activeElement?.id, mode: window.__instantdict.langMode, hist: history.length })`);
            assert(afterTab.activeId !== 'search', `Tab was trapped inside #search! ${JSON.stringify(afterTab)}`);
            assert(afterTab.mode === 'auto', `Tab should NOT cycle search mode: ${JSON.stringify(afterTab)}`);
            assert(afterTab.hist === histBefore, `Tab should NOT push history`);

            // Focus search, type "pa", verify INSTANT top-view switch + wordmark left-slide trigger + Tab cycling with UNOBSTRUCTED live preview!
            const recentsBefore = await cdp.eval(`JSON.parse(localStorage.getItem('instantdict_recent_v4') || '{"fr":[]}').fr?.length || 0`);
            await cdp.eval(`document.getElementById('search').focus()`);
            await cdp.send('Input.insertText', { text: 'pa' });
            const instantSwitch = await cdp.eval(`({
                hasResults: document.getElementById('searchContainer').classList.contains('has-results'),
                searchEntering: document.getElementById('searchContainer').classList.contains('search-entering'),
                searchTop: document.querySelector('.search-box').getBoundingClientRect().top,
            })`);
            assert(instantSwitch.hasResults && instantSwitch.searchEntering && instantSwitch.searchTop < 80, `Typing should switch instantly to top view with logo slide-in: ${JSON.stringify(instantSwitch)}`);
            await new Promise((r) => setTimeout(r, 200));
            await cdp.keyPress('Tab', 'Tab', 9);
            const combo = await cdp.eval(`(() => {
                const s = document.getElementById('search');
                const opts = Array.from(document.querySelectorAll('#suggestions [role="option"]'));
                const suggRect = document.getElementById('suggestions').getBoundingClientRect();
                const headRect = document.querySelector('#result .headword')?.getBoundingClientRect();
                const firstMeta = document.querySelector('#result .meta-line')?.textContent || '';
                const pasSuggMeta = opts.find(o => o.querySelector('.sugg-word')?.textContent === 'pas')?.querySelector('.sugg-meta')?.textContent;
                const parSuggMeta = opts.find(o => o.querySelector('.sugg-word')?.textContent === 'par')?.querySelector('.sugg-meta')?.textContent;
                return {
                    activeId: document.activeElement?.id,
                    expanded: s.getAttribute('aria-expanded'),
                    activeDesc: s.getAttribute('aria-activedescendant'),
                    optCount: opts.length,
                    firstId: opts[0]?.id,
                    firstWord: opts[0]?.querySelector('.sugg-word')?.textContent,
                    firstSelected: opts[0]?.getAttribute('aria-selected'),
                    previewHead: document.querySelector('#result .headword')?.textContent,
                    firstMeta,
                    pasSuggMeta,
                    parSuggMeta,
                    suggBottom: suggRect.bottom,
                    headTop: headRect?.top ?? 0,
                };
            })()`);
            assert(combo.activeId === 'search' && combo.expanded === 'true' && combo.optCount >= 3, `Combobox should stay open on Tab: ${JSON.stringify(combo)}`);
            assert(combo.activeDesc === 'sugg-opt-0' && combo.firstId === 'sugg-opt-0' && combo.firstSelected === 'true', `Missing combobox ARIA: ${JSON.stringify(combo)}`);
            assert(combo.firstWord === 'pas' && combo.previewHead === 'pas' && combo.firstMeta.includes('adv.'), `Tab should live-preview pas (adv. first!): ${JSON.stringify(combo)}`);
            assert(combo.pasSuggMeta?.includes('not') && combo.parSuggMeta && combo.parSuggMeta !== 'par', `Suggestion glosses wrong for pas/par: ${JSON.stringify(combo)}`);
            assert(combo.suggBottom <= combo.headTop + 1, `Autocomplete dropdown overlapped live-previewed headword! ${JSON.stringify(combo)}`);

            // Second Tab advances to sugg-opt-1 and updates live preview; Shift+Tab returns to sugg-opt-0; preview must NOT pollute recents!
            await cdp.keyPress('Tab', 'Tab', 9);
            const afterTab2 = await cdp.eval(`({
                activeDesc: document.getElementById('search').getAttribute('aria-activedescendant'),
                secondWord: document.getElementById('sugg-opt-1')?.querySelector('.sugg-word')?.textContent,
                previewHead: document.querySelector('#result .headword')?.textContent,
            })`);
            assert(afterTab2.activeDesc === 'sugg-opt-1' && afterTab2.previewHead && afterTab2.previewHead !== 'pas', `Second Tab should advance & live-preview: ${JSON.stringify(afterTab2)}`);
            await cdp.keyPress('Tab', 'Tab', 9, 8); // modifiers=8 is Shift
            const afterShiftTab = await cdp.eval(`({
                activeDesc: document.getElementById('search').getAttribute('aria-activedescendant'),
                previewHead: document.querySelector('#result .headword')?.textContent,
                recentsAfter: JSON.parse(localStorage.getItem('instantdict_recent_v4') || '{"fr":[]}').fr?.length || 0,
            })`);
            assert(afterShiftTab.activeDesc === 'sugg-opt-0' && afterShiftTab.previewHead === 'pas', `Shift+Tab should cycle back to pas: ${JSON.stringify(afterShiftTab)}`);
            assert(afterShiftTab.recentsAfter === recentsBefore, `Tab live-preview must NOT pollute recents: ${recentsBefore} -> ${afterShiftTab.recentsAfter}`);

            // Ctrl+N / Ctrl+P also cycle suggestions
            await cdp.keyPress('n', 'KeyN', 78, 2); // modifiers=2 is Control
            assert(await cdp.eval(`document.getElementById('search').getAttribute('aria-activedescendant')`) === 'sugg-opt-1', 'Ctrl+N did not advance suggestion');
            await cdp.keyPress('p', 'KeyP', 80, 2);
            assert(await cdp.eval(`document.getElementById('search').getAttribute('aria-activedescendant')`) === 'sugg-opt-0', 'Ctrl+P did not step back suggestion');

            // Frequency-ordered FR autocomplete: "pa" -> pas/parler/par (not pacte/pacha), "al" -> aller/alors
            const paWords = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .sugg-word')).map(el => el.textContent)`);
            assert(paWords.includes('pas') && paWords.includes('parler') && paWords.includes('par'), `FR "pa" suggestions must be frequency-ordered, got ${JSON.stringify(paWords)}`);
            await cdp.eval(`(() => { const s = document.getElementById('search'); s.value = 'al'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            await new Promise((r) => setTimeout(r, 180));
            const alWords = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .sugg-word')).map(el => el.textContent)`);
            assert(alWords.indexOf('aller') >= 0 && alWords.indexOf('aller') <= 1 && alWords.includes('alors') && !alWords.includes('alain'), `FR "al" suggestions must lead with aller/alors, got ${JSON.stringify(alWords)}`);

            // Frequency-ordered EN autocomplete: "p" -> people/place/power (not pluperfect/packsaddle)
            await cdp.eval(`window.__instantdict.setLangMode('en', { persist: false })`);
            await cdp.eval(`(() => { const s = document.getElementById('search'); s.value = 'p'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            await new Promise((r) => setTimeout(r, 180));
            const enPWords = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .sugg-word')).map(el => el.textContent)`);
            assert(enPWords.includes('people') && enPWords.includes('place') && !enPWords.includes('pluperfect'), `EN "p" suggestions must be frequency-ordered, got ${JSON.stringify(enPWords)}`);
            await cdp.eval(`window.__instantdict.setLangMode('auto', { persist: false })`);

            // Bilingual "pain" keeps BOTH FR and EN suggestions in Auto mode
            await cdp.eval(`(() => { const s = document.getElementById('search'); s.value = 'pain'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            await new Promise((r) => setTimeout(r, 180));
            const painSuggs = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .suggestion-item')).map(el => el.querySelector('.sugg-badge')?.textContent)`);
            assert(painSuggs.includes('fr') && painSuggs.includes('en'), `Expected both fr & en suggestions for "pain", got ${JSON.stringify(painSuggs)}`);

            // Alt+M cycles mode cleanly
            await cdp.keyPress('m', 'KeyM', 77, 1); // modifiers=1 is Alt
            assert(await cdp.eval(`window.__instantdict.langMode`) === 'target', 'Alt+M did not cycle mode to target');
            await cdp.eval(`window.__instantdict.setLangMode('auto', { persist: false })`);
        });

        // 3. Editorial entry (cœur, Cœur proper-noun rank, epicene élève, restored words, audio popover, reverse search)
        await check('Editorial entry (cœur/Cœur, élève mf, audio popover, restored FR & EN→FR)', async () => {
            await searchNow('cœur');
            const coeurTop = await cdp.eval(`document.querySelector('.search-box').getBoundingClientRect().top`);
            await searchNow('élève');
            const eleveTop = await cdp.eval(`document.querySelector('.search-box').getBoundingClientRect().top`);
            assert(coeurTop < 80 && Math.abs(coeurTop - eleveTop) <= 0.5, `Search bar shifted across results: ${coeurTop} -> ${eleveTop}`);
            await searchNow('cœur');
            const coeur = await cdp.eval(`(() => {
                const entries = Array.from(document.querySelectorAll('#result .entry'));
                return entries.map(e => ({
                    word: e.querySelector('.headword')?.textContent,
                    lang: e.querySelector('.headword')?.getAttribute('lang'),
                    meta: e.querySelector('.meta-line')?.textContent,
                    senses: e.querySelectorAll('.sense-item').length,
                    hasChevron: !!e.querySelector('.audio-chevron-btn'),
                    exButtons: e.querySelectorAll('button.ex-word').length,
                }));
            })()`);
            assert(coeur[0].word === 'cœur' && coeur[0].lang === 'fr' && coeur[0].meta.includes('top 500') && coeur[0].hasChevron, `Bad cœur entry: ${JSON.stringify(coeur)}`);
            assert(!coeur[1]?.meta?.includes('top 500'), `Proper noun Cœur must NOT inherit top 500: ${JSON.stringify(coeur[1])}`);

            // Open audio region popover, check regions, screenshot, then Escape restores focus
            await cdp.eval(`document.querySelector('.audio-chevron-btn').click()`);
            const popInfo = await cdp.eval(`({
                hidden: document.getElementById('audioPopover').hidden,
                opts: Array.from(document.querySelectorAll('#audioPopover .audio-opt')).map(b => b.dataset.region)
            })`);
            assert(!popInfo.hidden && popInfo.opts.includes('FR') && popInfo.opts.includes('QC'), `Audio popover failed: ${JSON.stringify(popInfo)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '03-fr-entry-coeur-light.png'));
            await cdp.keyPress('Escape', 'Escape', 27);
            assert(await cdp.eval(`document.getElementById('audioPopover').hidden && document.activeElement?.classList.contains('audio-chevron-btn')`), 'Escape did not close popover & restore focus');

            // Epicene gender + restored deleted words
            await searchNow('élève');
            assert((await cdp.eval(`document.querySelector('.meta-line')?.textContent || ''`)).includes('n.m./f.'), 'élève should display n.m./f.');
            for (const w of ['archaïque', 'abréviation', 'lunettes', 'vacances']) {
                await searchNow(w);
                assert(await cdp.eval(`document.querySelector('.headword')?.textContent?.toLowerCase()`) === w, `Restored FR word missing: ${w}`);
            }

            // EN->FR quality & stemmer sanity (potato, please, tail, mussel, seed, butter, "a dog")
            await cdp.eval(`window.__instantdict.setLangMode('en', { persist: false })`);
            const enChecks = [
                ['potato', 'pomme de terre'],
                ['please', "s'il vous plaît"],
                ['tail', 'queue'],
                ['mussel', 'moule'],
                ['seed', 'graine'],
                ['butter', 'beurre'],
            ];
            for (const [en, expectedFr] of enChecks) {
                await searchNow(en);
                const words = await cdp.eval(`Array.from(document.querySelectorAll('.headword')).slice(0, 3).map(h => h.textContent)`);
                assert(words.includes(expectedFr), `EN->FR "${en}" missing "${expectedFr}", got ${JSON.stringify(words)}`);
            }
            await cdp.eval(`window.__instantdict.setLangMode('auto', { persist: false })`);
            await searchNow('a dog');
            assert(await cdp.eval(`!document.querySelector('.sentence-block')`), '"a dog" must NOT trigger FR sentence breakdown');
        });

        // 4. Meaning-first unified 6-col French conjugation plate + Inspector Strip + roving tabindex + golden verbs
        await check('Meaning-first FR conjugation plate, Inspector Strip, roving arrow keys & golden verbs', async () => {
            await searchNow('vais');
            const aller = await cdp.eval(`(() => {
                const senseRect = document.querySelector('.sense-list').getBoundingClientRect();
                const conjRect = document.querySelector('.conj-region').getBoundingClientRect();
                const table = document.querySelector('.conj-table');
                const tbodies = table.querySelectorAll('tbody');
                const pcompTh = Array.from(table.querySelectorAll('th')).find(th => th.textContent.includes('passé composé'));
                const sec2Headers = Array.from(tbodies[1]?.querySelectorAll('tr:nth-child(2) th') || []).map(th => th.textContent.trim());
                const tabZeroCells = table.querySelectorAll('.conj-cell[tabindex="0"]').length;
                const tabZeroKey = table.querySelector('.conj-cell[tabindex="0"]')?.dataset?.conjKey;
                const initSelected = table.querySelectorAll('.is-selected').length;
                const initInsp = document.querySelector('.conj-inspector')?.innerText || '';
                const vaisCell = table.querySelector('.conj-cell[data-conj-key="pres:0"]');
                vaisCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                const hoverInsp = document.querySelector('.conj-inspector')?.innerText || '';
                document.querySelector('.conj-region').dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
                const leaveInsp = document.querySelector('.conj-inspector')?.innerText || '';
                return {
                    sensesAboveConj: senseRect.top < conjRect.top,
                    tbodyCount: tbodies.length,
                    pcompColspan: pcompTh?.getAttribute('colspan'),
                    sec2LastHeader: sec2Headers[sec2Headers.length - 1],
                    tabZeroCells,
                    tabZeroKey,
                    initSelected,
                    initInsp,
                    hoverInsp,
                    leaveInsp,
                    hasIrregClass: vaisCell.classList.contains('form--irregular'),
                    imperVaIrreg: table.querySelector('.conj-cell[data-conj-key="imper:1"]')?.classList.contains('form--irregular'),
                };
            })()`);
            assert(aller.sensesAboveConj, 'Definitions MUST render above conjugation table');
            assert(aller.tbodyCount === 2 && aller.pcompColspan === '2' && aller.sec2LastHeader === 'passé composé', `Expected unified 6-col table with Passé composé last & colspan=2: ${JSON.stringify(aller)}`);
            assert(aller.tabZeroCells === 1 && aller.tabZeroKey === 'pres:0', `Expected roving tabindex on pres:0, got ${JSON.stringify(aller)}`);
            assert(aller.initSelected === 0 && aller.initInsp.includes('hover or click a form to inspect'), `Should NOT select a conjugation by default: ${JSON.stringify(aller)}`);
            assert(aller.hasIrregClass && aller.imperVaIrreg && aller.hoverInsp.includes('je vais') && aller.hoverInsp.includes('/vɛ/') && aller.hoverInsp.includes('irregular present stem'), `Hover inspector / irregular check wrong: ${JSON.stringify(aller)}`);
            assert(aller.leaveInsp.includes('hover or click a form to inspect'), `Mouseleave without selection should restore idle hint: ${aller.leaveInsp}`);
            if (SCREENSHOTS_DIR) {
                await cdp.eval(`document.querySelector('.conj-region').scrollIntoView({ block: 'end' })`);
                await cdp.screenshot(path.join(SCREENSHOTS_DIR, '04-fr-conjugation-aller-light.png'));
                await cdp.eval(`window.scrollTo(0, 0)`);
            }

            // Click selects cell, keeps it on mouseleave & inspector click, and clears when clicking outside
            const clickOutside = await cdp.eval(`(() => {
                const region = document.querySelector('.conj-region');
                const vaisCell = region.querySelector('.conj-cell[data-conj-key="pres:0"]');
                vaisCell.click();
                region.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
                const afterClickSel = region.querySelectorAll('.is-selected').length;
                const afterClickInsp = region.querySelector('.conj-inspector').innerText;
                region.querySelector('.conj-inspector').click();
                const afterInspClickSel = region.querySelectorAll('.is-selected').length;
                document.querySelector('.headword').click();
                const afterOutsideSel = region.querySelectorAll('.is-selected').length;
                const afterOutsideInsp = region.querySelector('.conj-inspector').innerText;
                return { afterClickSel, afterClickInsp, afterInspClickSel, afterOutsideSel, afterOutsideInsp };
            })()`);
            assert(clickOutside.afterClickSel >= 1 && clickOutside.afterClickInsp.includes('je vais'), `Click should select cell: ${JSON.stringify(clickOutside)}`);
            assert(clickOutside.afterInspClickSel >= 1, `Clicking inside inspector should keep selection: ${JSON.stringify(clickOutside)}`);
            assert(clickOutside.afterOutsideSel === 0 && clickOutside.afterOutsideInsp.includes('hover or click a form to inspect'), `Clicking outside should clear selection: ${JSON.stringify(clickOutside)}`);

            // Mouseover infinitive & present participle corner buttons (past participle omitted since passé composé shows it)
            const cornerTips = await cdp.eval(`(() => {
                const region = document.querySelector('.conj-region');
                const hoverText = (sel) => {
                    const el = region.querySelector(sel);
                    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                    return region.querySelector('.insp-content').textContent;
                };
                const inf = hoverText('[data-conj-key="meta:inf"]');
                const presp = hoverText('[data-conj-key="meta:presp"]');
                const hasCornerPastp = Boolean(region.querySelector('.conj-table [data-conj-key="meta:pastp"]'));
                region.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
                return { inf, presp, hasCornerPastp };
            })()`);
            assert(cornerTips.inf.includes('aller') && cornerTips.inf.includes('infinitive'), `Infinitive hover failed: ${JSON.stringify(cornerTips)}`);
            assert(cornerTips.presp.includes('allant') && cornerTips.presp.includes('present participle'), `Present participle hover failed: ${JSON.stringify(cornerTips)}`);
            assert(!cornerTips.hasCornerPastp, `Desktop corner should omit past participle: ${JSON.stringify(cornerTips)}`);

            // Roving ArrowRight moves focus & updates inspector
            await cdp.eval(`document.querySelector('.conj-table .conj-cell[tabindex="0"]').focus()`);
            await cdp.keyPress('ArrowRight', 'ArrowRight', 39);
            const afterArrow = await cdp.eval(`document.querySelector('.conj-inspector .insp-form')?.textContent`);
            assert(afterArrow && afterArrow.includes('allais'), `ArrowRight should advance to allais, got "${afterArrow}"`);

            // Accent-strict initial focus & no default selection: "parle" targets exact "parle" (not "parlé") without selecting
            await searchNow('parle');
            const parleCheck = await cdp.eval(`({
                selectedCount: document.querySelectorAll('.conj-table .is-selected').length,
                focusText: document.querySelector('.conj-table .conj-cell[tabindex="0"]')?.textContent?.trim(),
            })`);
            assert(parleCheck.selectedCount === 0 && parleCheck.focusText === 'parle', `parle should target exact "parle" without selecting by default, got ${JSON.stringify(parleCheck)}`);

            // Verify golden verb tiers: commencer c→ç (Tier 1 pattern), arriver être PP NOT irregular!
            await searchNow('commencer');
            await cdp.eval(`document.querySelector('[data-disclosure="conj"] .disclosure-trigger').click()`);
            const commCheck = await cdp.eval(`(() => {
                const c = document.querySelector('.conj-table .conj-cell[data-conj-key="pres:3"]');
                c.click();
                return { cls: c.className, insp: document.querySelector('.conj-inspector .insp-content').textContent };
            })()`);
            assert(commCheck.cls.includes('form--pattern') && commCheck.insp.includes('c→ç'), `commencer pres:3 failed: ${JSON.stringify(commCheck)}`);

            await searchNow('arriver');
            await cdp.eval(`document.querySelector('[data-disclosure="conj"] .disclosure-trigger').click()`);
            const arrIrregCount = await cdp.eval(`document.querySelectorAll('.conj-table .form--irregular').length`);
            assert(arrIrregCount === 0, `arriver should have 0 irregular cells (être aux is not irregular), got ${arrIrregCount}`);

            // FR starter sentence "je pense, donc je suis" gets BOTH interlinear breakdown AND phrase gloss
            await searchNow('je pense, donc je suis');
            const frPhraseSent = await cdp.eval(`(() => ({
                words: Array.from(document.querySelectorAll('.gloss-word')).map(b => b.textContent),
                unknowns: document.querySelectorAll('.sentence-unknown').length,
                phraseGloss: document.querySelector('.sentence-phrase-gloss')?.textContent || '',
                detailHead: document.querySelector('#sentenceDetail .headword')?.textContent || '',
            }))()`);
            assert(frPhraseSent.unknowns === 0 && frPhraseSent.words.join(' ') === 'je pense donc je suis', `FR starter sentence breakdown failed: ${JSON.stringify(frPhraseSent)}`);
            assert(frPhraseSent.phraseGloss.includes('I think, therefore I am'), `FR starter sentence missing phrase gloss: ${JSON.stringify(frPhraseSent)}`);
            assert(frPhraseSent.detailHead === 'penser', `FR starter sentence should select penser, got ${frPhraseSent.detailHead}`);
        });

        // 5. Spanish switcher (radiogroup arrow key), lemma-first pienso->pensar (Dark mode), hablò accent strictness, dame enclitic, levantarse & sentence gloss
        await check('Spanish switch, pienso→pensar #1 (Dark), habló/dame/levantarse & de-boxed sentence', async () => {
            // Test radiogroup ArrowLeft switching FR -> ES
            await cdp.eval(`document.querySelector('.lang-seg[data-dict-lang="fr"]').focus()`);
            await cdp.keyPress('ArrowLeft', 'ArrowLeft', 37);
            await cdp.waitFor('window.__instantdict.activeLang === "es" && window.__instantdict.langCache.es.stage === "full"', 25000, 'ES full ready');

            // Frequency-ordered ES autocomplete: "pe" -> pero/pensar/perder (not pecado/pecar), "es" -> estar/eso/esto
            await cdp.eval(`(() => { const s = document.getElementById('search'); s.focus(); s.value = 'pe'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            await new Promise((r) => setTimeout(r, 180));
            const esPeWords = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .sugg-word')).map(el => el.textContent)`);
            assert(esPeWords.includes('pero') && esPeWords.includes('pensar'), `ES "pe" suggestions must be frequency-ordered, got ${JSON.stringify(esPeWords)}`);
            await cdp.eval(`(() => { const s = document.getElementById('search'); s.value = 'es'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            await new Promise((r) => setTimeout(r, 180));
            const esEsWords = await cdp.eval(`Array.from(document.querySelectorAll('#suggestions .sugg-word')).map(el => el.textContent)`);
            assert(esEsWords.includes('estar') && esEsWords.includes('eso'), `ES "es" suggestions must be frequency-ordered, got ${JSON.stringify(esEsWords)}`);

            // pienso -> pensar verb MUST rank #1 above pienso noun!
            await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
            await searchNow('pienso');
            const pienso = await cdp.eval(`(() => {
                const heads = Array.from(document.querySelectorAll('.headword')).map(h => h.textContent);
                const initSelected = document.querySelectorAll('.conj-table .is-selected').length;
                const cell = document.querySelector('.conj-table .conj-cell[data-conj-key="pres:0"]');
                cell.click();
                const insp = document.querySelector('.conj-inspector')?.innerText || '';
                const selCls = document.querySelector('.conj-table .conj-cell.is-selected')?.className || '';
                document.querySelector('.headword').click();
                const afterOutside = document.querySelectorAll('.conj-table .is-selected').length;
                return { heads, initSelected, insp, selCls, afterOutside };
            })()`);
            assert(pienso.heads[0] === 'pensar', `pensar MUST rank #1 ahead of pienso noun, got ${JSON.stringify(pienso.heads)}`);
            assert(pienso.initSelected === 0, `pienso should not select a cell by default: ${JSON.stringify(pienso)}`);
            assert(pienso.insp.includes('e→ie') && pienso.selCls.includes('form--pattern'), `pienso inspector failed: ${JSON.stringify(pienso)}`);
            assert(pienso.afterOutside === 0, `Clicking outside should clear ES selection: ${JSON.stringify(pienso)}`);
            const esCorner = await cdp.eval(`(() => {
                const region = document.querySelector('.conj-region');
                const hoverText = (sel) => {
                    const el = region.querySelector(sel);
                    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                    return region.querySelector('.insp-content').textContent;
                };
                const inf = hoverText('[data-conj-key="meta:inf"]');
                const ger = hoverText('[data-conj-key="meta:presp"]');
                const hasCornerPastp = Boolean(region.querySelector('.conj-table [data-conj-key="meta:pastp"]'));
                const sec2Headers = Array.from(region.querySelectorAll('.conj-table tbody:last-of-type tr:nth-child(2) th')).map(th => th.textContent.trim());
                const inspH = (sel) => {
                    region.querySelector(sel).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
                    return Math.round(region.querySelector('.conj-inspector').getBoundingClientRect().height);
                };
                region.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
                const hIdle = Math.round(region.querySelector('.conj-inspector').getBoundingClientRect().height);
                const hImper = inspH('[data-conj-key="imper:1"]');
                const hTense = inspH('.conj-th-btn[data-tense-tip="pres"]');
                region.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
                return { inf, ger, hasCornerPastp, sec2LastHeader: sec2Headers[sec2Headers.length - 1], hIdle, hImper, hTense };
            })()`);
            assert(esCorner.inf.includes('pensar') && esCorner.inf.includes('infinitive'), `ES infinitive hover failed: ${JSON.stringify(esCorner)}`);
            assert(esCorner.ger.includes('pensando') && esCorner.ger.includes('gerund'), `ES gerund hover failed: ${JSON.stringify(esCorner)}`);
            assert(!esCorner.hasCornerPastp && esCorner.sec2LastHeader === 'perfecto', `ES desktop section 2 should omit corner pastp & put perfecto last: ${JSON.stringify(esCorner)}`);
            assert(Math.abs(esCorner.hImper - esCorner.hIdle) <= 2 && Math.abs(esCorner.hTense - esCorner.hIdle) <= 2, `Inspector height jumped across states: ${JSON.stringify(esCorner)}`);
            if (SCREENSHOTS_DIR) {
                await cdp.eval(`document.querySelector('.conj-region').scrollIntoView({ block: 'end' })`);
                await cdp.screenshot(path.join(SCREENSHOTS_DIR, '05-es-conjugation-pienso-dark.png'));
                await cdp.eval(`window.scrollTo(0, 0)`);
            }
            await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

            // habló accent-strictness (targets pret:2 habló on mobile/roving focus without selecting by default)
            await searchNow('habló');
            const habloCheck = await cdp.eval(`({
                selectedCount: document.querySelectorAll('.conj-table .is-selected').length,
                focusKey: document.querySelector('.conj-table .conj-cell[tabindex="0"]')?.dataset?.conjKey,
                mobileTense: document.querySelector('.conj-mobile')?.dataset?.activeTense,
            })`);
            assert(habloCheck.selectedCount === 0 && habloCheck.focusKey === 'pret:2' && habloCheck.mobileTense === 'pret', `habló should target pret:2 without selecting by default: ${JSON.stringify(habloCheck)}`);

            // Spanish enclitic "dame" -> dar
            await searchNow('dame');
            assert((await cdp.eval(`document.querySelector('.headword')?.textContent`)) === 'dar', 'dame should resolve to dar');

            // levantarse clean sense #1, vulgar sense last, zero horizontal overflow, full-height hover buttons & pointermove recovery
            await searchNow('levantarse');
            await cdp.eval(`document.querySelector('[data-disclosure="conj"] .disclosure-trigger').click()`);
            await new Promise((r) => setTimeout(r, 250));
            const lev = await cdp.eval(`(() => {
                const region = document.querySelector('.conj-region');
                const tbl = region.querySelector('.conj-table');
                const preview = document.querySelector('[data-disclosure="conj"] .disclosure-preview')?.textContent?.trim() || '';
                let heightMismatches = 0;
                for (const td of tbl.querySelectorAll('td')) {
                    const btn = td.querySelector('[data-conj-key]');
                    if (!btn) continue;
                    if (Math.abs(td.getBoundingClientRect().height - btn.getBoundingClientRect().height) > 2) heightMismatches++;
                }
                const cell = tbl.querySelector('[data-conj-key="pres:0"]');
                cell.click();
                region._clearSelection();
                cell.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
                const afterMoveInsp = region.querySelector('.insp-content')?.textContent || '';
                const regRect = region.getBoundingClientRect();
                const colRect = document.querySelector('.reading-col').getBoundingClientRect();
                return {
                    firstSense: document.querySelector('.sense-gloss')?.textContent || '',
                    overflow: document.documentElement.scrollWidth - window.innerWidth,
                    preview,
                    heightMismatches,
                    afterMoveInsp,
                    symDelta: Math.abs((colRect.left - regRect.left) - (regRect.right - colRect.right)),
                };
            })()`);
            assert(lev.firstSense.includes('get up') && !lev.firstSense.includes('sex'), `levantarse first sense wrong: ${lev.firstSense}`);
            assert(lev.overflow <= 1, `Desktop horizontal overflow on levantarse: ${lev.overflow}px`);
            assert(lev.preview === 'regular', `levantarse should show "regular", got "${lev.preview}"`);
            assert(lev.heightMismatches === 0, `Conjugation cell buttons must fill 100% of td height: ${JSON.stringify(lev)}`);
            assert(lev.afterMoveInsp.includes('me levanto'), `pointermove hover-to-inspect recovery failed: ${JSON.stringify(lev)}`);
            assert(lev.symDelta <= 2, `Wide conjugation plate should be symmetrically centered: ${JSON.stringify(lev)}`);

            // Clickable result words: English gloss word -> EN search (preserves lang=en on homograph like rojo->red), headword -> target entry, exact irregular cell count
            await searchNow('aparecer');
            await cdp.eval(`document.querySelector('[data-disclosure="conj"] .disclosure-trigger').click()`);
            const aparecerCheck = await cdp.eval(`({
                preview: document.querySelector('[data-disclosure="conj"] .disclosure-preview')?.textContent?.trim() || '',
                highlighted: document.querySelectorAll('.conj-table .form--irregular, .conj-table .form--pattern').length,
            })`);
            assert(aparecerCheck.preview === `${aparecerCheck.highlighted} irregular`, `Irregular preview count must match table highlights: ${JSON.stringify(aparecerCheck)}`);
            await searchNow('rojo');
            const rojoClick = await cdp.eval(`(() => {
                const redBtn = Array.from(document.querySelectorAll('.sense-gloss [data-action="lookup-en"]')).find(b => b.dataset.word?.toLowerCase() === 'red');
                redBtn?.click();
                const urlAfterEn = window.location.search;
                const firstHead = document.querySelector('.headword [data-action="lookup-target"]');
                const clickedHead = firstHead?.dataset?.word || '';
                firstHead?.click();
                return { hadRed: Boolean(redBtn), urlAfterEn, clickedHead, finalHead: document.querySelector('.headword')?.textContent || '' };
            })()`);
            assert(rojoClick.hadRed && rojoClick.urlAfterEn.includes('lang=en') && rojoClick.clickedHead === 'rojo' && rojoClick.finalHead === 'rojo', `Clickable result words / homograph URL preservation failed: ${JSON.stringify(rojoClick)}`);

            // Unicode-aware English clickable links: accented "María" must never be sliced into clickable "Mar"
            await searchNow('andar');
            const andarAccented = await cdp.eval(`Array.from(document.querySelectorAll('[data-action="lookup-en"]')).some(b => b.dataset.word === 'Mar')`);
            assert(!andarAccented, 'Accented word "María" was sliced into clickable "Mar"');

            // Keyboard ArrowRight + hover dead-zone recovery + desktop->compact resize sync
            await searchNow('pensar');
            await cdp.eval(`document.querySelector('[data-disclosure="conj"] .disclosure-trigger').click()`);
            await cdp.eval(`(() => { const c = document.querySelector('.conj-table [data-conj-key="pres:0"]'); c.focus(); c.click(); })()`);
            await cdp.keyPress('ArrowRight', 'ArrowRight', 39);
            const afterKeyHover = await cdp.eval(`(() => {
                const region = document.querySelector('.conj-region');
                const c0 = region.querySelector('.conj-table [data-conj-key="pres:0"]');
                c0.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
                return region.querySelector('.insp-form')?.textContent || '';
            })()`);
            assert(afterKeyHover.includes('pienso'), `Hover after ArrowRight stayed stuck on previous key: "${afterKeyHover}"`);

            await cdp.eval(`document.querySelector('.conj-table [data-conj-key="fut:0"]').click()`);
            await cdp.send('Emulation.setDeviceMetricsOverride', { width: 768, height: 900, deviceScaleFactor: 1, mobile: false });
            await new Promise((r) => setTimeout(r, 150));
            const resizeSync = await cdp.eval(`({
                layout: document.querySelector('.conj-region')?.dataset?.layout,
                mobileTense: document.querySelector('.conj-mobile')?.dataset?.activeTense,
                insp: document.querySelector('.conj-inspector .insp-form')?.textContent || '',
            })`);
            await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
            await new Promise((r) => setTimeout(r, 100));
            assert(resizeSync.layout === 'compact' && resizeSync.mobileTense === 'fut' && resizeSync.insp.includes('pensaré'), `Compact resize tense sync failed: ${JSON.stringify(resizeSync)}`);

            // De-boxed interlinear sentence breakdown (fui shows BOTH ir & ser lemma tabs; punctuation stays outside clickable word!)
            await cdp.eval(`document.activeElement?.blur?.()`);
            await searchNow('No fui a la casa ayer porque estaba lloviendo.');
            const sent = await cdp.eval(`(() => {
                const pairs = Array.from(document.querySelectorAll('.gloss-pair')).map(p => ({
                    w: p.querySelector('.gloss-word')?.textContent,
                    src: p.querySelector('.gloss-source')?.textContent,
                    g: p.querySelector('.gloss-def')?.textContent,
                }));
                const words = pairs.map(p => p.w);
                const sources = pairs.map(p => p.src);
                const casaGloss = pairs.find(p => p.w === 'casa')?.g || '';
                const fuiBtn = Array.from(document.querySelectorAll('.gloss-word')).find(b => b.textContent === 'fui');
                fuiBtn?.click();
                const lemmaTabs = Array.from(document.querySelectorAll('.sentence-lemma-tab')).map(b => b.textContent);
                return { words, sources, casaGloss, lemmaTabs };
            })()`);
            assert(sent.words.includes('lloviendo') && sent.sources.includes('lloviendo.'), `Expected clickable "lloviendo" with trailing ".": ${JSON.stringify(sent)}`);
            assert(sent.casaGloss.toLowerCase().includes('house'), `"la casa" must gloss as house, not marry! Got: ${sent.casaGloss}`);
            assert(sent.lemmaTabs.includes('ir') && sent.lemmaTabs.includes('ser'), `Clicking "fui" should show ir & ser tabs, got ${JSON.stringify(sent.lemmaTabs)}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '06-es-sentence-light.png'));

            // ES starter sentence "pienso, luego existo" gets BOTH interlinear breakdown AND phrase gloss
            await searchNow('pienso, luego existo');
            const esPhraseSent = await cdp.eval(`(() => ({
                words: Array.from(document.querySelectorAll('.gloss-word')).map(b => b.textContent),
                unknowns: document.querySelectorAll('.sentence-unknown').length,
                phraseGloss: document.querySelector('.sentence-phrase-gloss')?.textContent || '',
                detailHead: document.querySelector('#sentenceDetail .headword')?.textContent || '',
            }))()`);
            assert(esPhraseSent.unknowns === 0 && esPhraseSent.words.join(' ') === 'pienso luego existo', `ES starter sentence breakdown failed: ${JSON.stringify(esPhraseSent)}`);
            assert(esPhraseSent.phraseGloss.includes('I think, therefore I am'), `ES starter sentence missing phrase gloss: ${JSON.stringify(esPhraseSent)}`);
            assert(esPhraseSent.detailHead === 'pensar', `ES starter sentence should select pensar, got ${esPhraseSent.detailHead}`);

            // Sentence translate button + Tier 1 native Translator API path (deterministic mock; caches on revisit)
            await cdp.eval(`(() => {
                window.Translator = {
                    async availability() { return 'available'; },
                    async create() { return { async translate(t) { return 'I think, therefore I exist.'; } }; },
                };
            })()`);
            await cdp.eval(`document.querySelector('[data-action="translate-sentence"]')?.click()`);
            await cdp.waitFor('document.querySelector(".sentence-translation")', 5000, 'Tier 1 sentence translation');
            const transCheck = await cdp.eval(`({
                text: document.querySelector('.sentence-translation')?.textContent || '',
                hasClickableWord: Boolean(document.querySelector('.sentence-translation [data-action="lookup-en"]')),
            })`);
            await cdp.eval(`delete window.Translator`);
            assert(transCheck.text.includes('I think, therefore I exist.') && transCheck.hasClickableWord, `Sentence translation failed: ${JSON.stringify(transCheck)}`);
        });

        // 6. Strict Conjugation Drill (<dialog>, vosotros OFF by default, accent-stripped wrong-form rejected, Skip/See table, Anki TSV)
        await check('Native <dialog> Drill (vosotros OFF, strict accent grading, Skip/See table) & Anki TSV', async () => {
            await cdp.eval(`document.getElementById('drillOpenBtn').click()`);
            const drillInit = await cdp.eval(`(() => {
                const d = document.getElementById('drillModal');
                const persons = [];
                for (let i = 0; i < 20; i++) {
                    persons.push(window.__instantdict.drillState.current?.personIdx);
                    document.getElementById('drillSkipBtn').click();
                }
                return {
                    isOpen: d.open,
                    vosotrosChecked: document.getElementById('drillVosotros').checked,
                    hadVosotros: persons.includes(4),
                    accentKeys: document.querySelectorAll('#drillAccents .accent-key').length,
                    verb: window.__instantdict.drillState.current?.verb,
                };
            })()`);
            assert(drillInit.isOpen, 'Native drillModal <dialog> did not open');
            assert(!drillInit.vosotrosChecked && !drillInit.hadVosotros, `vosotros must be OFF by default: ${JSON.stringify(drillInit)}`);
            assert(drillInit.accentKeys === 7, `Expected 7 ES accent keys, got ${drillInit.accentKeys}`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '07-es-drill-dialog-light.png'));

            // Test strict accent grading: construct an accent-distinct scenario (hablar pret:2 habló -> submit "hablo")
            const grading = await cdp.eval(`(() => {
                const st = window.__instantdict.drillState;
                st.correct = 0; st.streak = 0; st.total = 0; st.answered = false;
                st.current = {
                    verb: 'hablar', lang: 'es', gloss: 'to speak', tenseKey: 'pret', tenseLabel: 'Pretérito',
                    personIdx: 2, pronoun: 'él/ella/ud.', expected: 'habló', reason: '',
                    allForms: new Set(['hablo', 'habló', 'habla', 'hablé']),
                };
                document.getElementById('drillInput').value = 'hablo';
                document.getElementById('drillSubmitBtn').click();
                return {
                    correct: st.correct,
                    streak: st.streak,
                    fb: document.getElementById('drillFeedback').textContent,
                    seeTableVisible: !document.getElementById('drillInspectBtn').hidden,
                };
            })()`);
            assert(grading.correct === 0 && grading.streak === 0 && grading.fb.includes('different form') && grading.seeTableVisible,
                `Drill MUST reject "hablo" for "habló": ${JSON.stringify(grading)}`);

            // Test pronoun-splitting ("él es" against "él/ella/ud.") and curly apostrophe ("j’ai")
            const pronSplit = await cdp.eval(`(() => {
                const st = window.__instantdict.drillState;
                st.correct = 0; st.streak = 0; st.total = 0; st.answered = false;
                st.current = {
                    verb: 'ser', lang: 'es', gloss: 'to be', tenseKey: 'pres', tenseLabel: 'Presente',
                    personIdx: 2, pronoun: 'él/ella/ud.', expected: 'es', reason: '', allForms: new Set(['es']),
                };
                document.getElementById('drillInput').value = 'él es';
                document.getElementById('drillSubmitBtn').click();
                return { correct: st.correct, streak: st.streak };
            })()`);
            assert(pronSplit.correct === 1 && pronSplit.streak === 1, `Drill should accept "él es" for él/ella/ud.: ${JSON.stringify(pronSplit)}`);

            // Verify Skip AFTER a correct answer preserves streak!
            const skipPreserves = await cdp.eval(`(() => {
                const st = window.__instantdict.drillState;
                st.answered = false;
                st.current = {
                    verb: 'ser', lang: 'es', gloss: 'to be', tenseKey: 'pres', tenseLabel: 'Presente',
                    personIdx: 0, pronoun: 'yo', expected: 'soy', reason: '', allForms: new Set(['soy']),
                };
                document.getElementById('drillInput').value = 'soy';
                document.getElementById('drillSubmitBtn').click();
                const streakAfterRight = st.streak;
                document.getElementById('drillSkipBtn').click();
                return { streakAfterRight, streakAfterSkip: st.streak };
            })()`);
            assert(skipPreserves.streakAfterRight >= 1 && skipPreserves.streakAfterSkip === skipPreserves.streakAfterRight,
                `Skip after correct answer must NOT zero streak: ${JSON.stringify(skipPreserves)}`);

            // Close drill with Escape & check Anki TSV language tags
            await cdp.keyPress('Escape', 'Escape', 27);
            assert(!(await cdp.eval(`document.getElementById('drillModal').open`)), 'Escape did not close drill <dialog>');
            const tsv = await cdp.eval(`window.__instantdict.buildAnkiTsv([
                { word: 'animal', lang: 'fr', pos: 'noun', ipa: '/a.ni.mal/', gloss: '"quoted" animal' },
                { word: 'animal', lang: 'es', pos: 'noun', ipa: '/a.ni.mal/', gloss: 'animal' }
            ])`);
            assert(tsv.includes('#tags column:5') && tsv.includes('animal [FR]') && tsv.includes('animal [ES]') && tsv.includes('instantdict::fr') && tsv.includes('""quoted""'),
                `Anki TSV missing tags/dedupe/quoting: ${tsv}`);
        });

        // 7. Mobile 390px idle-low home, active-top search, bottom reading dock, single-tense conjugation & Light/Dark screenshots
        await check('Mobile 390px thumb-zone home, active-top search, reading dock & single-tense switcher', async () => {
            await cdp.send('Emulation.setDeviceMetricsOverride', {
                width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
            });
            // Mobile home: search sits low in thumb zone, unfocused, dock hidden; tapping search promotes immediately to top
            await cdp.eval(`document.getElementById('brand').click()`);
            await new Promise((r) => setTimeout(r, 80));
            const mobHome = await cdp.eval(`({
                hasResults: document.getElementById('searchContainer').classList.contains('has-results'),
                searchTop: document.querySelector('.search-box').getBoundingClientRect().top,
                activeId: document.activeElement?.id || '',
                dockHidden: document.getElementById('mobileSearchDock').hidden,
            })`);
            assert(!mobHome.hasResults && mobHome.searchTop > 360 && mobHome.activeId !== 'search' && mobHome.dockHidden, `Mobile home search should sit low & unfocused: ${JSON.stringify(mobHome)}`);

            await cdp.eval(`document.getElementById('search').focus()`);
            const mobActive = await cdp.eval(`({
                hasResults: document.getElementById('searchContainer').classList.contains('has-results'),
                searchTop: document.querySelector('.search-box').getBoundingClientRect().top,
                dockDisplay: getComputedStyle(document.getElementById('mobileSearchDock')).display,
            })`);
            assert(mobActive.hasResults && mobActive.searchTop < 160 && mobActive.dockDisplay === 'none', `Mobile focus should promote search to top & hide dock: ${JSON.stringify(mobActive)}`);
            await cdp.eval(`document.getElementById('search').blur()`);

            await searchNow('levantarse');
            await cdp.eval(`window.scrollTo(0, 0); document.getElementById('search').blur(); document.querySelector('[data-disclosure="conj"] .disclosure-trigger').click()`);
            await new Promise((r) => setTimeout(r, 120));
            const mob = await cdp.eval(`(() => {
                const desktopDisplay = getComputedStyle(document.querySelector('.conj-table')).display;
                const mobileDisplay = getComputedStyle(document.querySelector('.conj-mobile')).display;
                const rows = document.querySelectorAll('.conj-mobile-table tr').length;
                const selectH = document.querySelector('.conj-tense-select').getBoundingClientRect().height;
                const lastRowBottom = document.querySelector('.conj-mobile-table tr:last-child').getBoundingClientRect().bottom;
                const inspTop = document.querySelector('.conj-inspector').getBoundingClientRect().top;
                const searchBoxW = document.querySelector('.search-box').getBoundingClientRect().width;
                const dockHiddenAtTop = document.getElementById('mobileSearchDock').hidden;
                const overflow = document.documentElement.scrollWidth - window.innerWidth;
                return { desktopDisplay, mobileDisplay, rows, selectH, lastRowBottom, inspTop, searchBoxW, dockHiddenAtTop, overflow };
            })()`);
            assert(mob.desktopDisplay === 'none' && mob.mobileDisplay === 'block' && mob.rows === 6, `Mobile single-tense view broken: ${JSON.stringify(mob)}`);
            assert(mob.selectH >= 44 && mob.searchBoxW >= 340 && mob.overflow <= 1, `Mobile target size / full-width search / overflow failed: ${JSON.stringify(mob)}`);
            assert(mob.dockHiddenAtTop, `Mobile reading dock MUST stay hidden at scrollY=0 when top search is visible`);
            assert(mob.inspTop >= mob.lastRowBottom - 1, `Mobile Inspector Strip overlapped row 6: ${JSON.stringify(mob)}`);

            // Verify scrolling past top search on a tall mobile entry reveals bottom reading dock & clears bottom content
            await cdp.eval(`window.__instantdict.switchDictionaryLanguage('fr', { pushHistory: false, nextQuery: 'vais' })`);
            await new Promise((r) => setTimeout(r, 150));
            const dockAtTop = await cdp.eval(`document.getElementById('mobileSearchDock').hidden`);
            assert(dockAtTop, `Mobile dock must be hidden at scrollY=0 on vais`);
            await cdp.eval(`window.scrollTo(0, document.documentElement.scrollHeight)`);
            await new Promise((r) => setTimeout(r, 180));
            const mobScrolled = await cdp.eval(`(() => {
                const dock = document.getElementById('mobileSearchDock');
                const dockRect = dock.getBoundingClientRect();
                const inspRect = document.querySelector('.conj-inspector').getBoundingClientRect();
                return { scrollY: window.scrollY, dockHidden: dock.hidden, dockTop: dockRect.top, dockH: dockRect.height, inspBottom: inspRect.bottom };
            })()`);
            assert(mobScrolled.scrollY > 100 && !mobScrolled.dockHidden && mobScrolled.dockH >= 44 && mobScrolled.dockTop > 720, `Mobile bottom dock should appear after scrolling past top search: ${JSON.stringify(mobScrolled)}`);
            assert(mobScrolled.inspBottom <= mobScrolled.dockTop + 2, `Bottom padding should keep last inspector clear of dock: ${JSON.stringify(mobScrolled)}`);
            await cdp.eval(`window.scrollTo(0, 0)`);
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '08-mobile-es-conjugation-light.png'));

            // Dark mode mobile entry on cœur
            await cdp.eval(`window.__instantdict.switchDictionaryLanguage('fr', { pushHistory: false, nextQuery: 'cœur' })`);
            await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
            await new Promise((r) => setTimeout(r, 150));
            if (SCREENSHOTS_DIR) await cdp.screenshot(path.join(SCREENSHOTS_DIR, '09-mobile-entry-dark.png'));
            await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
            await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
        });

        // 8. Stage 2 failure recovery (no infinite spinner!) + Real offline reload via Service Worker
        await check('Stage 2 failure retry recovery + real offline Service Worker reload', async () => {
            // Verify shared ?lang=en URL does NOT clobber persisted localStorage mode
            await cdp.eval(`localStorage.setItem('instantdict_mode_v4', 'auto')`);
            await cdp.send('Page.navigate', { url: `${baseUrl}/?l=es&q=house&lang=en` });
            await cdp.waitFor('window.__instantdict?.activeLang === "es" && document.querySelector(".headword")?.textContent === "casa"', 15000, 'ES URL boot');
            const savedModeAfterUrl = await cdp.eval(`localStorage.getItem('instantdict_mode_v4')`);
            assert(savedModeAfterUrl === 'auto', `Shared ?lang=en URL overwrote localStorage mode to "${savedModeAfterUrl}"`);

            // Real offline reload via Service Worker (precached shell + ES 10k data!)
            await cdp.eval(`localStorage.setItem('instantdict_dict_lang_v4', 'es')`);
            await cdp.send('Page.navigate', { url: `${baseUrl}/` });
            await cdp.waitFor('window.__instantdict?.langCache?.es?.stage === "full"', 15000, 'ES cached before offline');
            await new Promise((r) => setTimeout(r, 300));
            await cdp.send('Network.emulateNetworkConditions', {
                offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
            });
            await cdp.send('Page.reload', { ignoreCache: false });
            await cdp.waitFor('window.__instantdict?.langCache?.es?.stage === "stage1" || window.__instantdict?.langCache?.es?.stage === "full"', 15000, 'Offline SW boot');
            await searchNow('instantáneo');
            const offlineWord = await cdp.eval(`document.querySelector('.headword')?.textContent`);
            assert(offlineWord === 'instantáneo', `Offline SW lookup failed: got "${offlineWord}"`);

            // Restore network, simulate Stage 2 503 failure on fresh SW-bypassed FR full dict
            await cdp.send('Network.emulateNetworkConditions', {
                offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
            });
            await cdp.eval(`caches.open('instantdict-data-v2').then(c => c.keys().then(ks => Promise.all(ks.filter(k => k.url.includes('fr-dict.json.gz')).map(k => c.delete(k)))))`);
            blockedPaths.add('/data/fr-dict.json.gz');
            await cdp.send('Page.navigate', { url: `${baseUrl}/?l=fr&q=cœur` });
            await cdp.waitFor('window.__instantdict?.langCache?.fr?.stage === "stage1" && document.querySelector("#status button[data-action=\\"retry-stage2\\"]")', 15000, 'Stage 2 error recovery with Retry button');
            const stage2Stuck = await cdp.eval(`window.__instantdict.langCache.fr.stage`);
            assert(stage2Stuck === 'stage1', `Stage 2 error left stage stuck at "${stage2Stuck}"`);
            blockedPaths.delete('/data/fr-dict.json.gz');
            await cdp.eval(`document.querySelector('#status button[data-action="retry-stage2"]').click()`);
            await cdp.waitFor('window.__instantdict?.langCache?.fr?.stage === "full"', 15000, 'Stage 2 retry succeeded');
        });

        // 9. XSS safety & zero page/HTTP errors
        await check('XSS safety & zero console/page/HTTP errors', async () => {
            const payload = '"><img src=x onerror="window.__xss=1">';
            await searchNow(payload);
            const xss = await cdp.eval(`({ xss: window.__xss, imgs: document.querySelectorAll('#result img').length })`);
            assert(!xss.xss && xss.imgs === 0, `XSS triggered: ${JSON.stringify(xss)}`);
            // Filter expected simulated 503 console log from Stage 2 failure test
            const realErrors = pageErrors.filter((e) => !e.includes('Stage 2 load failed') && !e.includes('503'));
            assert(realErrors.length === 0, `Page/console errors: ${JSON.stringify(realErrors)}`);
            assert(httpErrors.length === 0, `HTTP 404 errors: ${JSON.stringify(httpErrors)}`);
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
        try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (_) {}
    }
}

run().catch((err) => {
    console.error('\nE2E VERIFICATION FAILED:\n', err);
    process.exit(1);
});
