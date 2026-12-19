// Instantdict — Fast offline-capable French <-> English dictionary

// Core dictionary state
let dict = null;
let formIndex = null;       // inflected form -> lemma(s)
let formAudio = null;       // inflected form -> audio URL
let enFrIndex = null;       // english word -> french word(s)

// Pre-computed fast lookup structures (rebuilt once per load stage)
let wordList = [];
let wordNorms = [];
let wordVulgar = new Uint8Array(0);
let wordRank = new Map();        // word -> frequency rank index
let wordNormMap = new Map();     // normalized key -> [dictKey, ...]
let formNormMap = new Map();     // normalized form -> [formKey, ...]
let sortedFormEntries = [];      // [[normForm, rawForm], ...] sorted by normForm
let sortedEnKeys = [];           // sorted English keys for O(log N) prefix search

// UI & loading state
let isReady = false;
let isFullReady = false;
let langMode = 'auto';           // 'auto' | 'fr' | 'en'
let selectedIdx = -1;
let currentSuggestions = [];
let lastSearchMeta = null;       // { query, effectiveMode, incomplete }
let renderedEntries = new Map(); // entryId -> { entry, matchedForm }
let entryCounter = 0;
let activeAudio = null;
let activeAudioBtn = null;

// Persisted user state
const STORAGE_SAVED = 'instantdict_saved_v1';
const STORAGE_RECENT = 'instantdict_recent_v1';
const STORAGE_LANG = 'langMode';
let savedWords = [];
let recentSearches = [];

const VULGAR_TAGS = new Set(['vulgar', 'offensive', 'slur', 'ethnic']);
const FRENCH_DIACRITIC_RE = /[àâäçéèêëîïôöùûüÿœæ]/i;
const ELISION_PREFIX_RE = /^(l|d|j|qu|n|s|m|t|c|jusqu|lorsqu|puisqu|quoiqu)['’](.+)$/i;

// Unambiguous English irregular inflections (excludes homographs like saw, left, felt, rose, found, leaves, lives)
const EN_IRREGULARS = {
    went: 'go', gone: 'go', ran: 'run', ate: 'eat', eaten: 'eat',
    seen: 'see', took: 'take', taken: 'take',
    gave: 'give', given: 'give', made: 'make', said: 'say',
    told: 'tell', thought: 'think', bought: 'buy', brought: 'bring',
    caught: 'catch', taught: 'teach',
    kept: 'keep', slept: 'sleep',
    spoke: 'speak', spoken: 'speak', wrote: 'write', written: 'write',
    drove: 'drive', driven: 'drive', broke: 'break', broken: 'break',
    chose: 'choose', chosen: 'choose', knew: 'know', known: 'know',
    grew: 'grow', grown: 'grow', threw: 'throw', thrown: 'throw',
    flew: 'fly', flown: 'fly', drank: 'drink', drunk: 'drink',
    sang: 'sing', sung: 'sing', swam: 'swim', swum: 'swim',
    began: 'begin', begun: 'begin', came: 'come', became: 'become',
    stood: 'stand', understood: 'understand', heard: 'hear',
    held: 'hold', met: 'meet', paid: 'pay', sat: 'sit', won: 'win',
    built: 'build', sent: 'send', spent: 'spend',
    fallen: 'fall', forgot: 'forget', forgotten: 'forget',
    hid: 'hide', hidden: 'hide', rode: 'ride', ridden: 'ride',
    risen: 'rise', wore: 'wear', worn: 'wear',
    men: 'man', women: 'woman', children: 'child', people: 'person',
    feet: 'foot', teeth: 'tooth', mice: 'mouse', geese: 'goose',
    knives: 'knife', wives: 'wife',
    wolves: 'wolf', halves: 'half', thieves: 'thief',
    better: 'good', best: 'good', worse: 'bad', worst: 'bad',
    bigger: 'big', biggest: 'big', smaller: 'small', smallest: 'small',
    happier: 'happy', happiest: 'happy', easier: 'easy', easiest: 'easy',
    faster: 'fast', fastest: 'fast', older: 'old', oldest: 'old',
    younger: 'young', youngest: 'young', further: 'far', furthest: 'far'
};

const CURATED_DRILL_VERBS = [
    'être', 'avoir', 'aller', 'faire', 'pouvoir', 'vouloir', 'devoir', 'savoir',
    'venir', 'prendre', 'voir', 'dire', 'parler', 'finir', 'mettre', 'partir',
    'sortir', 'lire', 'écrire', 'boire', 'croire', 'connaître', 'vivre', 'suivre',
    'tenir', 'ouvrir', 'courir', 'recevoir', "s'en aller"
];

const DRILL_TENSES = [
    { id: 'all', label: 'All core' },
    { id: 'pres', label: 'Présent', tags: ['indicative', 'present'] },
    { id: 'pcomp', label: 'Passé composé', special: 'pcomp' },
    { id: 'imp', label: 'Imparfait', tags: ['indicative', 'imperfect'] },
    { id: 'fut', label: 'Futur', tags: ['indicative', 'future'] },
    { id: 'subj', label: 'Subjonctif', tags: ['subjunctive', 'present'] },
];

const PERSONS = ['je', 'tu', 'il/elle', 'nous', 'vous', 'ils/elles'];
const PERSON_TAGS = [
    ['first-person', 'singular'],
    ['second-person', 'singular'],
    ['third-person', 'singular'],
    ['first-person', 'plural'],
    ['second-person', 'plural'],
    ['third-person', 'plural']
];

// DOM handles
const search = document.getElementById('search');
const result = document.getElementById('result');
const status = document.getElementById('status');
const container = document.getElementById('container');
const suggestions = document.getElementById('suggestions');
const langToggle = document.getElementById('langToggle');
const clearBtn = document.getElementById('clearBtn');
const brand = document.getElementById('brand');
const recentBar = document.getElementById('recentBar');
const savedCountEl = document.getElementById('savedCount');
const savedOpenBtn = document.getElementById('savedOpenBtn');
const drillOpenBtn = document.getElementById('drillOpenBtn');
const shortcutsOpenBtn = document.getElementById('shortcutsOpenBtn');
const savedModal = document.getElementById('savedModal');
const savedModalBody = document.getElementById('savedModalBody');
const exportAnkiBtn = document.getElementById('exportAnkiBtn');
const drillSavedBtn = document.getElementById('drillSavedBtn');
const drillModal = document.getElementById('drillModal');
const shortcutsModal = document.getElementById('shortcutsModal');

// --- Utilities ---

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function normalize(str) {
    return str
        .toLowerCase()
        .replace(/œ/g, 'oe')
        .replace(/æ/g, 'ae')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function isVulgarEntries(entries) {
    if (!entries) return false;
    for (const entry of entries) {
        for (const sense of entry.senses || []) {
            const tags = sense.tags || [];
            if (tags.some(t => VULGAR_TAGS.has(t))) return true;
        }
    }
    return false;
}

function isVulgarWord(word) {
    return isVulgarEntries(dict?.words?.[word]);
}

function isAltOrNonstandard(entry) {
    if (!entry.senses || entry.senses.length === 0) return false;
    return entry.senses.every(s =>
        (s.tags || []).some(t => t === 'nonstandard' || t === 'alt-of' || t === 'misspelling')
    );
}

function lowerBoundStrings(arr, prefix) {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (arr[mid] < prefix) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

function lowerBoundPairs(arr, prefix) {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (arr[mid][0] < prefix) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

// --- Indexing & Loading ---

function rebuildIndices() {
    const wordsObj = dict.words;
    wordList = Object.keys(wordsObj);
    const n = wordList.length;
    wordNorms = new Array(n);
    wordVulgar = new Uint8Array(n);
    wordRank = new Map();
    wordNormMap = new Map();

    for (let i = 0; i < n; i++) {
        const w = wordList[i];
        const norm = normalize(w);
        wordNorms[i] = norm;
        wordRank.set(w, i);
        if (isVulgarEntries(wordsObj[w])) wordVulgar[i] = 1;
        let bucket = wordNormMap.get(norm);
        if (!bucket) {
            bucket = [];
            wordNormMap.set(norm, bucket);
        }
        bucket.push(w);
    }

    formNormMap = new Map();
    const fKeys = formIndex ? Object.keys(formIndex) : [];
    const fEntries = new Array(fKeys.length);
    for (let i = 0; i < fKeys.length; i++) {
        const f = fKeys[i];
        const norm = normalize(f);
        fEntries[i] = [norm, f];
        let bucket = formNormMap.get(norm);
        if (!bucket) {
            bucket = [];
            formNormMap.set(norm, bucket);
        }
        bucket.push(f);
    }
    fEntries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    sortedFormEntries = fEntries;

    if (enFrIndex && sortedEnKeys.length === 0) {
        sortedEnKeys = Object.keys(enFrIndex).sort();
    }
}

async function fetchGzip(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
        if (typeof DecompressionStream === 'undefined') {
            throw new Error('Browser lacks DecompressionStream support');
        }
        const ds = new DecompressionStream('gzip');
        const decompressed = new Blob([bytes]).stream().pipeThrough(ds);
        const text = await new Response(decompressed).text();
        return JSON.parse(text);
    }
    return JSON.parse(new TextDecoder().decode(bytes));
}

function setStatus(text, className, showRetry = false) {
    status.className = 'status' + (className ? ' ' + className : '');
    if (!text) {
        status.innerHTML = '';
        status.style.display = 'none';
        return;
    }
    status.style.display = '';
    status.innerHTML = escapeHtml(text) + (showRetry ? '<button type="button" class="retry-btn" id="retryBtn">Retry</button>' : '');
}

async function loadDictionary() {
    setStatus('Loading dictionary...', 'loading');
    try {
        const [dict10k, forms10k, enFrData] = await Promise.all([
            fetchGzip('data/fr-10k.json.gz'),
            fetchGzip('data/fr-10k-forms.json.gz'),
            fetchGzip('data/en-fr.json.gz')
        ]);
        dict = dict10k;
        formIndex = forms10k.forms;
        enFrIndex = enFrData;
        rebuildIndices();
        isReady = true;
        setStatus('Ready · loading full dictionary...', 'subtle');

        const initialQ = search.value.trim();
        if (initialQ) {
            runQueryFromUI(initialQ, { pushHistory: false, allowSuggestions: false });
        }

        loadFullDictionary();
    } catch (e) {
        console.error('Stage 1 load failed:', e);
        setStatus('Failed to load dictionary', 'error', true);
    }
}

async function loadFullDictionary() {
    try {
        const [fullDict, fullForms, audioData] = await Promise.all([
            fetchGzip('data/fr-dict.json.gz'),
            fetchGzip('data/fr-forms.json.gz'),
            fetchGzip('data/fr-form-audio.json.gz')
        ]);
        dict = fullDict;
        formIndex = fullForms.forms;
        formAudio = audioData;
        rebuildIndices();
        isFullReady = true;
        setStatus('', '');

        const activeQ = search.value.trim();
        if (activeQ && lastSearchMeta && lastSearchMeta.query === activeQ && lastSearchMeta.incomplete) {
            runQueryFromUI(activeQ, { pushHistory: false, allowSuggestions: false });
        } else if (activeQ && suggestions.classList.contains('visible')) {
            showSuggestions(getSuggestions(activeQ));
        }
    } catch (e) {
        console.error('Full dictionary background load failed:', e);
        setStatus('Core 10k dictionary ready (full dictionary unavailable)', 'subtle');
    }
}

// --- URL & Persistence ---

function loadPersistedState() {
    try {
        savedWords = JSON.parse(localStorage.getItem(STORAGE_SAVED) || '[]');
        if (!Array.isArray(savedWords)) savedWords = [];
    } catch (_) { savedWords = []; }

    try {
        recentSearches = JSON.parse(localStorage.getItem(STORAGE_RECENT) || '[]');
        if (!Array.isArray(recentSearches)) recentSearches = [];
    } catch (_) { recentSearches = []; }

    updateSavedCount();
    renderRecentBar();
}

function saveSavedWords() {
    try { localStorage.setItem(STORAGE_SAVED, JSON.stringify(savedWords)); } catch (_) {}
    updateSavedCount();
}

function updateSavedCount() {
    savedCountEl.textContent = savedWords.length > 0 ? String(savedWords.length) : '';
}

function isWordSaved(word) {
    const key = word.toLowerCase();
    return savedWords.some(item => item.word.toLowerCase() === key);
}

function toggleSaveEntry(entry) {
    const key = entry.word.toLowerCase();
    const idx = savedWords.findIndex(item => item.word.toLowerCase() === key);
    if (idx >= 0) {
        savedWords.splice(idx, 1);
    } else {
        const firstSense = entry.senses?.[0];
        const firstEx = firstSense?.examples?.[0];
        savedWords.unshift({
            word: entry.word,
            pos: entry.pos || '',
            gender: entry.gender || '',
            ipa: entry.ipa || '',
            gloss: firstSense?.gloss || '',
            example: firstEx ? `${firstEx.text}${firstEx.en ? ' — ' + firstEx.en : ''}` : '',
            savedAt: Date.now()
        });
    }
    saveSavedWords();
    // Sync all star buttons matching this word
    const savedNow = isWordSaved(entry.word);
    result.querySelectorAll('[data-action="toggle-star"]').forEach(btn => {
        if ((btn.dataset.word || '').toLowerCase() === key) {
            btn.classList.toggle('starred', savedNow);
            btn.textContent = savedNow ? '★' : '☆';
            btn.setAttribute('aria-pressed', savedNow ? 'true' : 'false');
        }
    });
    if (savedModal.classList.contains('open')) renderSavedModal();
}

function recordRecentSearch(query, mode) {
    const clean = query.trim();
    if (!clean || clean.length > 60) return;
    recentSearches = recentSearches.filter(r => r.query.toLowerCase() !== clean.toLowerCase());
    recentSearches.unshift({ query: clean, mode: mode || langMode });
    if (recentSearches.length > 8) recentSearches.length = 8;
    try { localStorage.setItem(STORAGE_RECENT, JSON.stringify(recentSearches)); } catch (_) {}
    renderRecentBar();
}

function renderRecentBar() {
    if (recentSearches.length === 0) {
        recentBar.innerHTML = '';
        return;
    }
    let html = '<span class="recent-label">Recent:</span>';
    for (const item of recentSearches) {
        html += `<button type="button" class="recent-chip" data-recent-q="${escapeHtml(item.query)}">${escapeHtml(item.query)}</button>`;
    }
    html += '<button type="button" class="recent-clear" id="clearRecentBtn" title="Clear recent searches">clear</button>';
    recentBar.innerHTML = html;
}

function updateUrl(query, mode, push = false) {
    const url = new URL(window.location.href);
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');

    if (mode === 'en' || mode === 'fr') url.searchParams.set('lang', mode);
    else url.searchParams.delete('lang');

    const next = url.pathname + url.search + url.hash;
    const current = window.location.pathname + window.location.search + window.location.hash;
    if (next === current) return;
    if (push) history.pushState({ q: query, lang: mode }, '', next);
    else history.replaceState({ q: query, lang: mode }, '', next);
}

function syncClearButton() {
    clearBtn.classList.toggle('visible', search.value.length > 0);
}

function resetToHome(pushHistory = true) {
    search.value = '';
    syncClearButton();
    hideSuggestions();
    result.innerHTML = '';
    renderedEntries.clear();
    lastSearchMeta = null;
    container.classList.remove('has-results');
    updateUrl('', langMode, pushHistory);
    search.focus();
}

// --- Lookup & Auto-Detect Engine ---

function findAllWords(query) {
    return wordNormMap.get(normalize(query)) || [];
}

function findAllForms(query) {
    return formNormMap.get(normalize(query)) || [];
}

function bestFrRank(frList) {
    if (!frList || frList.length === 0) return 1e9;
    let best = 1e9;
    for (let i = 0; i < Math.min(3, frList.length); i++) {
        const r = wordRank.has(frList[i]) ? wordRank.get(frList[i]) : 1e9;
        if (r < best) best = r;
    }
    return best;
}

function getFrQueryBestRank(query) {
    let best = 1e9;
    const words = findAllWords(query);
    for (const w of words) {
        const entries = dict.words[w];
        if (entries && entries.some(e => !isAltOrNonstandard(e))) {
            const r = wordRank.has(w) ? wordRank.get(w) : 1e9;
            if (r < best) best = r;
        }
    }
    const forms = findAllForms(query);
    for (const f of forms) {
        for (const lem of formIndex[f] || []) {
            const r = wordRank.has(lem) ? wordRank.get(lem) : 1e9;
            if (r < best) best = r;
        }
    }
    return best;
}

function findEnglishStem(q) {
    const candidates = [];
    let isDoubledIng = false;
    if (EN_IRREGULARS[q]) candidates.push(EN_IRREGULARS[q]);

    if (q.endsWith('ies') && q.length > 4) candidates.push(q.slice(0, -3) + 'y');
    if (q.endsWith('ied') && q.length > 4) candidates.push(q.slice(0, -3) + 'y');
    if (q.endsWith('ier') && q.length > 4) candidates.push(q.slice(0, -3) + 'y');
    if (q.endsWith('iest') && q.length > 5) candidates.push(q.slice(0, -4) + 'y');
    if (q.endsWith('ves') && q.length > 4) {
        candidates.push(q.slice(0, -3) + 'f', q.slice(0, -3) + 'fe');
    }
    if (q.endsWith('es') && q.length > 3) {
        candidates.push(q.slice(0, -2), q.slice(0, -1));
    }
    if (q.endsWith('s') && !q.endsWith('ss') && q.length > 2) {
        candidates.push(q.slice(0, -1));
    }
    if (q.endsWith('ing') && q.length > 4) {
        const stem = q.slice(0, -3);
        if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
            candidates.push(stem.slice(0, -1));
            isDoubledIng = true;
        }
        candidates.push(stem, stem + 'e');
    }
    if (q.endsWith('ed') && q.length > 3) {
        const stem = q.slice(0, -2);
        if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
            candidates.push(stem.slice(0, -1));
        }
        candidates.push(stem, stem + 'e');
    }
    if (q.endsWith('er') && q.length > 3) {
        const stem = q.slice(0, -2);
        if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
            candidates.push(stem.slice(0, -1));
        }
        candidates.push(stem, stem + 'e');
    }
    if (q.endsWith('est') && q.length > 4) {
        const stem = q.slice(0, -3);
        if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
            candidates.push(stem.slice(0, -1));
        }
        candidates.push(stem, stem + 'e');
    }

    for (const cand of candidates) {
        if (cand.length >= 2 && cand !== q && enFrIndex[cand]) {
            return { stem: cand, isIrregular: cand === EN_IRREGULARS[q], isDoubledIng };
        }
    }
    return null;
}

function resolveEnglishQuery(rawQuery) {
    if (!enFrIndex) return null;
    let cleaned = rawQuery.trim().toLowerCase();
    if (cleaned.startsWith('to ') && cleaned.length > 3) {
        const bare = cleaned.slice(3).trim();
        if (enFrIndex[bare]) {
            return { matched: bare, stemmedFrom: rawQuery.trim(), results: enFrIndex[bare] };
        }
        cleaned = bare;
    }

    // Reject multi-word non-"to X" strings from single-word English lookup
    if (/\s/.test(cleaned)) return null;

    const q = cleaned.replace(/[^a-z]/g, '');
    if (!q || q !== cleaned) return null;

    const exact = enFrIndex[q];
    const stemInfo = findEnglishStem(q);

    if (!exact) {
        if (stemInfo) {
            return { matched: stemInfo.stem, stemmedFrom: rawQuery.trim(), results: enFrIndex[stemInfo.stem] };
        }
        return null;
    }

    if (stemInfo) {
        const stemResults = enFrIndex[stemInfo.stem];
        const exactRank = bestFrRank(exact);
        const stemRank = bestFrRank(stemResults);

        if (stemInfo.isIrregular || (exactRank > 1500 && stemRank < 1500)) {
            const merged = [...stemResults];
            for (const w of exact) {
                if (!merged.includes(w) && merged.length < 10) merged.push(w);
            }
            return { matched: stemInfo.stem, stemmedFrom: rawQuery.trim(), results: merged };
        }

        if (stemInfo.isDoubledIng) {
            const merged = [...exact.slice(0, 5)];
            for (const w of stemResults.slice(0, 4)) {
                if (!merged.includes(w)) merged.push(w);
            }
            return { matched: q, stemmedFrom: null, results: merged };
        }
    }

    return { matched: q, stemmedFrom: null, results: exact };
}

function hasMeaningfulEnglishAlt(query, enResolved) {
    if (!enResolved || !enResolved.results.length) return false;
    const qNorm = normalize(query);
    const nonSelf = enResolved.results.filter(w => normalize(w) !== qNorm);
    if (nonSelf.length === 0) return false;
    // Require at least one top-5000 French translation so obscure French-quoting glosses don't clutter
    return nonSelf.slice(0, 3).some(w => (wordRank.has(w) ? wordRank.get(w) : 1e9) < 5000);
}

// Decide whether a query in 'auto' mode is sentence, FR, or EN (and optional alt-lang hint)
function classifyAutoQuery(query) {
    const trimmed = query.trim();
    const hasSpace = /\s/.test(trimmed);

    // 1. Direct French headword always wins (handles "s'en aller", "par cœur", "fait maison", etc.)
    const frWords = findAllWords(trimmed);
    const frForms = findAllForms(trimmed);
    const hasFrDirect = frWords.length > 0;
    const hasFrForm = frForms.length > 0;
    const hasFr = hasFrDirect || hasFrForm;

    if (hasSpace) {
        if (hasFrDirect) return { mode: 'fr', alt: null };
        if (/^to\s+[a-z]+$/i.test(trimmed)) {
            const enRes = resolveEnglishQuery(trimmed);
            if (enRes) return { mode: 'en', alt: null };
        }
        // Check if it's a French phrase/sentence
        const tokens = tokenizeFrenchSentence(trimmed);
        if (tokens.length >= 2) {
            const resolvedCount = tokens.filter(t => resolveSentenceToken(t).found).length;
            if (resolvedCount >= 2 || (tokens.length === 2 && resolvedCount >= 1)) {
                return { mode: 'sentence', alt: null };
            }
        }
        if (hasFr) return { mode: 'fr', alt: null };
        return { mode: 'fr', alt: null };
    }

    // 2. Single word with French diacritics/ligatures -> French
    if (FRENCH_DIACRITIC_RE.test(trimmed) && hasFr) {
        return { mode: 'fr', alt: null };
    }

    const enRes = resolveEnglishQuery(trimmed);
    const hasEn = !!(enRes && enRes.results.length > 0);

    if (hasFr && !hasEn) return { mode: 'fr', alt: null };
    if (hasEn && !hasFr) return { mode: 'en', alt: null };
    if (!hasFr && !hasEn) return { mode: 'fr', alt: null };

    // 3. Both FR and EN match
    const frRank = getFrQueryBestRank(trimmed);
    const enTop1Rank = wordRank.has(enRes.results[0]) ? wordRank.get(enRes.results[0]) : 1e9;

    // Core top-2500 French words win on home court; attach clickable EN alt banner if genuinely bilingual
    if (frRank < 2500) {
        const alt = hasMeaningfulEnglishAlt(trimmed, enRes)
            ? { lang: 'en', preview: enRes.results.filter(w => normalize(w) !== normalize(trimmed)).slice(0, 3) }
            : null;
        return { mode: 'fr', alt };
    }

    // Otherwise, compare top translation rank (handles English words like house/book/love/cat)
    if (enTop1Rank < frRank) {
        const frPreviewKey = frWords[0] || formIndex?.[frForms[0]]?.[0];
        const frEntry = frPreviewKey ? dict.words[frPreviewKey]?.[0] : null;
        const alt = frEntry && !isAltOrNonstandard(frEntry)
            ? { lang: 'fr', word: frEntry.word, pos: frEntry.pos, gloss: frEntry.senses?.[0]?.gloss || '' }
            : null;
        return { mode: 'en', alt };
    }

    const alt = hasMeaningfulEnglishAlt(trimmed, enRes)
        ? { lang: 'en', preview: enRes.results.filter(w => normalize(w) !== normalize(trimmed)).slice(0, 3) }
        : null;
    return { mode: 'fr', alt };
}

// --- Rendering Helpers ---

function renderFrequencyBadge(word) {
    const rank = wordRank.get(word.toLowerCase());
    if (rank === undefined) return '';
    if (rank < 500) return '<span class="freq-badge tier-core" title="Among the 500 most common French words">Top 500</span>';
    if (rank < 2000) return '<span class="freq-badge tier-common" title="Among the 2,000 most common French words">Top 2k</span>';
    if (rank < 5000) return '<span class="freq-badge tier-mid" title="Among the 5,000 most common French words">Top 5k</span>';
    if (rank < 10000) return '<span class="freq-badge tier-mid" title="Among the 10,000 most common French words">Top 10k</span>';
    return '';
}

function formatInflectionTag(tags) {
    if (!tags || tags.length === 0) return '';
    const s = new Set(tags);
    const parts = [];
    if (s.has('m')) parts.push('m');
    if (s.has('f')) parts.push('f');
    if (s.has('plural')) parts.push('pl');
    else if (s.has('singular') && s.has('before-vowel')) parts.push('sg');
    if (s.has('before-vowel')) parts.push('(vowel)');
    return parts.join('.');
}

function renderInflections(entry) {
    if (entry.pos !== 'noun' && entry.pos !== 'adj') return '';
    if (!entry.forms || entry.forms.length === 0) return '';

    const skipTags = new Set(['alternative', 'nonstandard', 'obsolete', 'archaic', 'dated', 'rare', 'misspelling']);
    const items = [];
    const seen = new Set();

    for (const f of entry.forms) {
        const form = (f.form || '').trim();
        const tags = f.tags || [];
        if (!form || form === '-') continue;
        if (tags.some(t => skipTags.has(t))) continue;
        // Skip trivial self-form unless it clarifies plural invariance (e.g., heureux m.pl)
        if (form.toLowerCase() === entry.word.toLowerCase() && !tags.includes('plural')) continue;
        const label = formatInflectionTag(tags);
        if (!label) continue;
        const key = `${label}:${form.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ label, form, ipa: f.ipa || '' });
        if (items.length >= 6) break;
    }

    if (items.length === 0) return '';

    const chips = items.map(it => {
        const audioUrl = formAudio?.[it.form.toLowerCase()];
        const titleParts = [];
        if (it.ipa) titleParts.push(it.ipa);
        if (audioUrl) titleParts.push('Click to play');
        const titleAttr = titleParts.length ? ` title="${escapeHtml(titleParts.join(' · '))}"` : '';
        const audioAttrs = audioUrl
            ? ` class="infl-form has-audio" data-action="play-audio" data-audio="${escapeHtml(audioUrl)}"`
            : ' class="infl-form"';
        return `<span class="infl-item"><span class="infl-tag">${escapeHtml(it.label)}</span><span${audioAttrs}${titleAttr}>${escapeHtml(it.form)}</span></span>`;
    }).join('');

    return `<div class="inflections" aria-label="Inflections">${chips}</div>`;
}

// Make French words inside example sentences clickable
function renderClickableExample(text) {
    if (!text) return '';
    const tokenRe = /([a-zA-ZÀ-ÖØ-öø-ÿœæŒÆ]+(?:['’-][a-zA-ZÀ-ÖØ-öø-ÿœæŒÆ]+)*)/g;
    let out = '';
    let lastIdx = 0;
    let m;

    const wrapToken = (tok) => {
        const low = tok.toLowerCase();
        // Keep known dictionary multi-part tokens intact (aujourd'hui, peut-être, etc.)
        if (dict?.words?.[low]) {
            return `<span class="ex-word" data-action="lookup-fr" data-word="${escapeHtml(tok)}">${escapeHtml(tok)}</span>`;
        }
        // Split French elisions (l'âge -> l' + âge, d'aller -> d' + aller)
        const elision = tok.match(ELISION_PREFIX_RE);
        if (elision) {
            const pre = tok.slice(0, elision[1].length + 1);
            const rest = elision[2];
            return `<span class="ex-word" data-action="lookup-fr" data-word="${escapeHtml(pre.replace('’', "'"))}">${escapeHtml(pre)}</span><span class="ex-word" data-action="lookup-fr" data-word="${escapeHtml(rest)}">${escapeHtml(rest)}</span>`;
        }
        return `<span class="ex-word" data-action="lookup-fr" data-word="${escapeHtml(tok)}">${escapeHtml(tok)}</span>`;
    };

    while ((m = tokenRe.exec(text)) !== null) {
        if (m.index > lastIdx) out += escapeHtml(text.slice(lastIdx, m.index));
        out += wrapToken(m[0]);
        lastIdx = tokenRe.lastIndex;
    }
    if (lastIdx < text.length) out += escapeHtml(text.slice(lastIdx));
    return out;
}

function renderLexicalLinks(entry, entryId) {
    const groups = [
        { key: 'syn', label: 'Synonyms', cls: '' },
        { key: 'ant', label: 'Antonyms', cls: ' ant' },
        { key: 'der', label: 'Expressions', cls: '' },
        { key: 'rel', label: 'Related', cls: '' },
    ].filter(g => entry[g.key] && entry[g.key].length > 0);

    if (groups.length === 0) return '';

    const INITIAL_LIMIT = 6;
    let html = '<div class="lexical-links">';
    for (const g of groups) {
        const list = entry[g.key];
        const rowId = `${entryId}-lex-${g.key}`;
        html += `<div class="lex-row" id="${rowId}">`;
        html += `<span class="lex-label">${g.label}</span>`;
        list.forEach((w, idx) => {
            const hiddenAttr = idx >= INITIAL_LIMIT ? ' style="display:none" data-lex-extra="1"' : '';
            html += `<button type="button" class="lex-chip${g.cls}" data-action="lookup-fr" data-word="${escapeHtml(w)}"${hiddenAttr}>${escapeHtml(w)}</button>`;
        });
        if (list.length > INITIAL_LIMIT) {
            html += `<button type="button" class="lex-more-btn" data-action="expand-lex" data-row-id="${rowId}">+${list.length - INITIAL_LIMIT} more</button>`;
        }
        html += '</div>';
    }
    html += '</div>';
    return html;
}

function renderAudioControls(entry) {
    if (!entry.audio) return '';
    if (entry.ra && Object.keys(entry.ra).length > 0) {
        let html = `<button type="button" class="audio-btn region-btn" data-action="play-audio" data-audio="${escapeHtml(entry.audio)}" title="France pronunciation">&#9658; FR</button>`;
        for (const [region, url] of Object.entries(entry.ra)) {
            const label = region === 'QC' ? 'Québec' : region === 'CH' ? 'Switzerland' : region;
            html += `<button type="button" class="audio-btn region-btn" data-action="play-audio" data-audio="${escapeHtml(url)}" title="${escapeHtml(label)} pronunciation">&#9658; ${escapeHtml(region)}</button>`;
        }
        return html;
    }
    return `<button type="button" class="audio-btn" data-action="play-audio" data-audio="${escapeHtml(entry.audio)}">&#9658; Play</button>`;
}

function renderEntry(entry, { clickableWord = false, matchedForm = null } = {}) {
    const entryId = 'entry-' + (++entryCounter);
    renderedEntries.set(entryId, { entry, matchedForm });

    const saved = isWordSaved(entry.word);
    const wordHtml = clickableWord
        ? `<span class="word word-link" data-action="lookup-fr" data-word="${escapeHtml(entry.word)}" title="View full French entry">${escapeHtml(entry.word)}</span>`
        : `<span class="word">${escapeHtml(entry.word)}</span>`;

    let html = `<div class="entry" id="${entryId}" data-word="${escapeHtml(entry.word.toLowerCase())}">`;
    html += `<div class="entry-header">`;
    html += wordHtml;
    html += `<span class="pos">${escapeHtml(entry.pos)}</span>`;
    if (entry.pos === 'noun' && entry.gender) {
        html += `<span class="gender-tag">${escapeHtml(entry.gender)}</span>`;
    }
    html += renderFrequencyBadge(entry.word);
    if (entry.ipa) {
        html += `<span class="ipa">${escapeHtml(entry.ipa)}</span>`;
    }
    html += `<span class="header-actions">`;
    html += renderAudioControls(entry);
    if (entry.pos === 'verb' && entry.forms && entry.forms.length > 0) {
        html += `<button type="button" class="conjugate-btn" data-action="toggle-conjugation" data-entry-id="${entryId}" aria-expanded="false">Conjugate</button>`;
    }
    html += `</span>`;
    html += `<button type="button" class="star-btn${saved ? ' starred' : ''}" data-action="toggle-star" data-entry-id="${entryId}" data-word="${escapeHtml(entry.word)}" aria-label="${saved ? 'Remove from saved' : 'Save word'}" aria-pressed="${saved ? 'true' : 'false'}" title="Save word (s)">${saved ? '★' : '☆'}</button>`;
    html += `</div>`;

    html += renderInflections(entry);

    if (entry.senses) {
        for (const sense of entry.senses) {
            html += `<div class="sense">`;
            if (sense.tags && sense.tags.length > 0) {
                let displayTags = sense.tags;
                if (entry.pos === 'noun' && entry.gender) {
                    const hasBothGenders = sense.tags.includes('m') && sense.tags.includes('f');
                    if (!hasBothGenders) {
                        displayTags = sense.tags.filter(t => t !== entry.gender);
                    }
                }
                if (displayTags.length > 0) {
                    html += `<span class="pos">(${escapeHtml(displayTags.join(', '))}) </span>`;
                }
            }
            html += `<span class="gloss">${escapeHtml(sense.gloss)}</span>`;
            if (sense.examples) {
                for (const ex of sense.examples) {
                    html += `<div class="example">`;
                    html += `<div class="example-fr">${renderClickableExample(ex.text)}</div>`;
                    if (ex.en) html += `<div class="example-en">${escapeHtml(ex.en)}</div>`;
                    html += `</div>`;
                }
            }
            html += `</div>`;
        }
    }

    html += renderLexicalLinks(entry, entryId);

    if (entry.etymology) {
        const etymId = 'etym-' + entryCounter;
        const paras = entry.etymology.split('\n').filter(p => p.trim().length > 0);
        if (paras.length > 1) {
            html += `<div class="etymology">`;
            html += `<div class="etymology-text"><p>${escapeHtml(paras[0])}<button type="button" id="${etymId}-btn" class="etymology-toggle" data-action="toggle-etym" data-etym-id="${etymId}" aria-label="Expand etymology">&#9660;</button></p></div>`;
            html += `<div id="${etymId}" class="etymology-text etymology-extra hidden">`;
            for (let i = 1; i < paras.length - 1; i++) {
                html += `<p>${escapeHtml(paras[i])}</p>`;
            }
            html += `<p>${escapeHtml(paras[paras.length - 1])}<button type="button" id="${etymId}-btn2" class="etymology-toggle" style="display:none" data-action="toggle-etym" data-etym-id="${etymId}" aria-label="Collapse etymology">&#9650;</button></p>`;
            html += `</div></div>`;
        } else if (paras.length === 1) {
            html += `<div class="etymology"><div class="etymology-text"><p>${escapeHtml(paras[0])}</p></div></div>`;
        }
    }

    html += `</div>`;
    return html;
}

// --- Sentence Breakdown (Interlinear Gloss) ---

function tokenizeFrenchSentence(sentence) {
    const rawTokens = sentence.match(/[a-zA-ZÀ-ÖØ-öø-ÿœæŒÆ]+(?:['’-][a-zA-ZÀ-ÖØ-öø-ÿœæŒÆ]+)*/g) || [];
    const tokens = [];
    for (const raw of rawTokens) {
        const low = raw.toLowerCase().replace(/’/g, "'");
        if (dict?.words?.[low] || formIndex?.[low]) {
            tokens.push(raw);
            continue;
        }
        const elision = raw.match(ELISION_PREFIX_RE);
        if (elision) {
            tokens.push(raw.slice(0, elision[1].length + 1).replace('’', "'"));
            tokens.push(elision[2]);
            continue;
        }
        tokens.push(raw);
    }
    return tokens;
}

function shortenGloss(gloss) {
    if (!gloss) return '';
    let s = gloss.split(';')[0].trim();
    if (s.length > 52) s = s.slice(0, 49).trim() + '…';
    return s;
}

// Compact grammatical disambiguation for ultra-frequent French function words in sentence breakdown
const FR_GRAMMAR_GLOSS = {
    "l'": { lookup: 'le', subtitle: 'article', gloss: 'the (elided)' },
    "d'": { lookup: 'de', subtitle: 'prep', gloss: 'of, from' },
    "j'": { lookup: 'je', subtitle: 'pron', gloss: 'I' },
    "n'": { lookup: 'ne', subtitle: 'particle', gloss: 'not (negation)' },
    "c'": { lookup: 'ce', subtitle: 'pron', gloss: 'it, this, that' },
    "s'": { lookup: 'se', subtitle: 'pron', gloss: 'oneself / if (elided)' },
    "m'": { lookup: 'me', subtitle: 'pron', gloss: 'me, myself' },
    "t'": { lookup: 'te', subtitle: 'pron', gloss: 'you, yourself' },
    "qu'": { lookup: 'que', subtitle: 'conj/pron', gloss: 'that, which, what' },
    ne: { lookup: 'ne', subtitle: 'particle', gloss: 'not (negation)' },
    pas: { lookup: 'pas', subtitle: 'adv', gloss: 'not (with ne)' },
    la: { lookup: 'le', subtitle: 'article · f', gloss: 'the (f) / her' },
    les: { lookup: 'le', subtitle: 'article · pl', gloss: 'the (pl) / them' },
    des: { lookup: 'de', subtitle: 'article · pl', gloss: 'some, of the' },
    du: { lookup: 'de', subtitle: 'article · m', gloss: 'some, of the' },
    au: { lookup: 'à', subtitle: 'prep + art · m', gloss: 'to the, at the' },
    aux: { lookup: 'à', subtitle: 'prep + art · pl', gloss: 'to the, at the' },
    est: { lookup: 'être', matchedForm: 'est', subtitle: 'être · 3sg pres.', gloss: 'is (to be)' },
    es: { lookup: 'être', matchedForm: 'es', subtitle: 'être · 2sg pres.', gloss: 'are (to be)' },
    suis: { lookup: 'être', matchedForm: 'suis', subtitle: 'être · 1sg pres.', gloss: 'am (to be)' },
    sont: { lookup: 'être', matchedForm: 'sont', subtitle: 'être · 3pl pres.', gloss: 'are (to be)' },
    a: { lookup: 'avoir', matchedForm: 'a', subtitle: 'avoir · 3sg pres.', gloss: 'has (to have)' },
    ai: { lookup: 'avoir', matchedForm: 'ai', subtitle: 'avoir · 1sg pres.', gloss: 'have (to have)' },
    as: { lookup: 'avoir', matchedForm: 'as', subtitle: 'avoir · 2sg pres.', gloss: 'have (to have)' },
    ont: { lookup: 'avoir', matchedForm: 'ont', subtitle: 'avoir · 3pl pres.', gloss: 'have (to have)' },
};

function formatCompactGramTags(tags) {
    if (!tags || tags.length === 0) return '';
    const s = new Set(tags);
    const parts = [];
    const person = s.has('first-person') ? '1' : s.has('second-person') ? '2' : s.has('third-person') ? '3' : '';
    const num = s.has('singular') ? 'sg' : s.has('plural') ? 'pl' : '';
    if (person || num) parts.push(person + num);
    if (s.has('participle') && s.has('past')) parts.push('past part.');
    else if (s.has('participle') && s.has('present')) parts.push('pres. part.');
    else if (s.has('present')) parts.push('pres.');
    else if (s.has('imperfect')) parts.push('imp.');
    else if (s.has('future')) parts.push('fut.');
    else if (s.has('conditional')) parts.push('cond.');
    else if (s.has('historic')) parts.push('p.sim.');
    else if (s.has('imperative')) parts.push('impér.');
    if (s.has('subjunctive')) parts.push('subj.');
    if (parts.length === 0) {
        if (s.has('f')) parts.push('f');
        if (s.has('m')) parts.push('m');
    }
    return parts.join(' ');
}

function resolveSentenceToken(token) {
    const low = token.toLowerCase();

    // 0. High-frequency French grammar words (disambiguate ne/pas/la/est/a/l' cleanly)
    const gram = FR_GRAMMAR_GLOSS[low];
    if (gram && dict.words[gram.lookup]) {
        return {
            token,
            found: true,
            lookupKey: gram.lookup,
            matchedForm: gram.matchedForm || null,
            subtitle: gram.subtitle,
            gloss: gram.gloss
        };
    }

    // 1. Direct standard dictionary word
    const directKeys = findAllWords(low);
    const stdDirect = directKeys.find(k => dict.words[k]?.some(e => !isAltOrNonstandard(e)));
    const exactDirect = directKeys.includes(low) && dict.words[low]?.some(e => !isAltOrNonstandard(e)) ? low : stdDirect;

    // 2. Inflected form
    const formMatches = findAllForms(low);
    const exactForm = formMatches.includes(low) ? low : formMatches[0];
    let formLemma = null;
    let formTagStr = '';
    if (exactForm && formIndex?.[exactForm]?.length) {
        formLemma = formIndex[exactForm][0];
        const lemEntries = dict.words[formLemma] || [];
        const matchEntry = lemEntries.find(e => e.forms?.some(f => f.form?.toLowerCase() === exactForm));
        const fd = matchEntry?.forms?.find(f => f.form?.toLowerCase() === exactForm);
        if (fd?.tags) formTagStr = formatCompactGramTags(fd.tags);
    }

    let chosenKey = exactDirect;
    let subtitle = '';
    if (exactDirect && formLemma) {
        const dRank = wordRank.has(exactDirect) ? wordRank.get(exactDirect) : 1e9;
        const fRank = wordRank.has(formLemma) ? wordRank.get(formLemma) : 1e9;
        if (dRank > 3000 && fRank < 1000) {
            chosenKey = formLemma;
            subtitle = `${formLemma}${formTagStr ? ' · ' + formTagStr : ''}`;
        }
    } else if (!exactDirect && formLemma) {
        chosenKey = formLemma;
        subtitle = `${formLemma}${formTagStr ? ' · ' + formTagStr : ''}`;
    }

    if (!chosenKey || !dict.words[chosenKey]) {
        return { token, found: false };
    }

    const entries = dict.words[chosenKey];
    // Prefer standard lowercase non-proper-noun entries over uppercase abbreviations/names (e.g. ne vs NE)
    const primary = entries.find(e => !isAltOrNonstandard(e) && e.pos !== 'name' && e.word[0] === e.word[0].toLowerCase())
        || entries.find(e => !isAltOrNonstandard(e) && e.word[0] === e.word[0].toLowerCase())
        || entries.find(e => !isAltOrNonstandard(e))
        || entries[0];
    if (!subtitle) {
        const g = primary.pos === 'noun' && primary.gender ? ` · ${primary.gender}` : '';
        subtitle = `${primary.pos}${g}`;
    }

    return {
        token,
        found: true,
        lookupKey: chosenKey,
        matchedForm: formLemma === chosenKey ? exactForm : null,
        subtitle,
        gloss: shortenGloss(primary.senses?.[0]?.gloss || '')
    };
}

function doSentenceBreakdown(sentence, { pushHistory = false } = {}) {
    if (!isReady || !sentence) return;

    renderedEntries.clear();
    container.classList.add('has-results');
    updateUrl(sentence, langMode, pushHistory);
    if (pushHistory) recordRecentSearch(sentence, 'auto');

    const tokens = tokenizeFrenchSentence(sentence);
    const analyses = tokens.map(resolveSentenceToken);
    const resolvedCount = analyses.filter(a => a.found).length;

    let html = `<div class="sentence-card">`;
    html += `<div class="sentence-header">`;
    html += `<span class="sentence-title">Sentence Breakdown</span>`;
    html += `<span class="sentence-sub">${resolvedCount}/${analyses.length} words · click any word to inspect</span>`;
    html += `</div>`;
    html += `<div class="gloss-grid">`;
    analyses.forEach((a, idx) => {
        if (a.found) {
            html += `<button type="button" class="gloss-tile" data-action="inspect-token" data-token-idx="${idx}" data-word="${escapeHtml(a.lookupKey)}" data-matched-form="${escapeHtml(a.matchedForm || '')}">`;
            html += `<span class="gloss-surface">${escapeHtml(a.token)}</span>`;
            html += `<span class="gloss-lemma">${escapeHtml(a.subtitle)}</span>`;
            html += `<span class="gloss-def">${escapeHtml(a.gloss)}</span>`;
            html += `</button>`;
        } else {
            html += `<div class="gloss-tile unknown">`;
            html += `<span class="gloss-surface">${escapeHtml(a.token)}</span>`;
            html += `<span class="gloss-lemma">—</span>`;
            html += `</div>`;
        }
    });
    html += `</div></div>`;
    html += `<div id="sentenceDetail"></div>`;
    result.innerHTML = html;

    // Auto-inspect the first content word (verb/noun/adj) or first resolved token
    const firstInteresting = analyses.findIndex(a => a.found && dict.words[a.lookupKey]?.[0]?.pos && !['det', 'prep', 'pron', 'conj', 'article'].includes(dict.words[a.lookupKey][0].pos));
    const pickIdx = firstInteresting >= 0 ? firstInteresting : analyses.findIndex(a => a.found);
    if (pickIdx >= 0) {
        inspectSentenceToken(pickIdx, analyses[pickIdx].lookupKey, analyses[pickIdx].matchedForm);
    }

    lastSearchMeta = { query: sentence, effectiveMode: 'sentence', incomplete: !isFullReady && resolvedCount < analyses.length };
}

function inspectSentenceToken(tileIdx, lookupKey, matchedForm) {
    result.querySelectorAll('.gloss-tile').forEach(el => {
        el.classList.toggle('active', Number(el.dataset.tokenIdx) === tileIdx);
    });
    const detail = document.getElementById('sentenceDetail');
    if (!detail || !dict.words[lookupKey]) return;
    detail.innerHTML = dict.words[lookupKey].map(e => renderEntry(e, { matchedForm: matchedForm || null })).join('');
}

// --- Core Search Functions ---

function renderAltBanner(query, alt) {
    if (!alt) return '';
    if (alt.lang === 'en') {
        return `<div class="alt-lang-banner"><span>Also in English: <strong>"${escapeHtml(query)}"</strong> → ${escapeHtml(alt.preview.join(', '))}</span><button type="button" class="alt-lang-btn" data-action="force-en" data-query="${escapeHtml(query)}">View EN→FR</button></div>`;
    }
    if (alt.lang === 'fr') {
        const glossShort = shortenGloss(alt.gloss);
        return `<div class="alt-lang-banner"><span>Also in French: <strong>${escapeHtml(alt.word)}</strong> <em>${escapeHtml(alt.pos)}</em>${glossShort ? ' — ' + escapeHtml(glossShort) : ''}</span><button type="button" class="alt-lang-btn" data-action="force-fr" data-query="${escapeHtml(query)}">View FR→EN</button></div>`;
    }
    return '';
}

function doSearch(query, { pushHistory = false, altBanner = null, urlLang = null } = {}) {
    if (!isReady || !query) {
        result.innerHTML = '';
        renderedEntries.clear();
        lastSearchMeta = null;
        container.classList.remove('has-results');
        return;
    }

    renderedEntries.clear();
    container.classList.add('has-results');
    updateUrl(query, urlLang ?? langMode, pushHistory);
    if (pushHistory) recordRecentSearch(query, urlLang ?? langMode);

    const queryLower = query.toLowerCase();
    const matchingWords = findAllWords(query);
    const entries = [];
    for (const dictKey of matchingWords) {
        if (dict.words[dictKey]) {
            for (const entry of dict.words[dictKey]) {
                entries.push({ entry, _key: dictKey, _alt: isAltOrNonstandard(entry) });
            }
        }
    }

    entries.sort((a, b) => {
        if (a._alt !== b._alt) return a._alt ? 1 : -1;
        const aExact = a._key === queryLower ? 0 : 1;
        const bExact = b._key === queryLower ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aLower = a.entry.word[0] === a.entry.word[0].toLowerCase() ? 0 : 1;
        const bLower = b.entry.word[0] === b.entry.word[0].toLowerCase() ? 0 : 1;
        return aLower - bLower;
    });

    const exactFormEntries = [];
    const otherFormEntries = [];
    const formNotes = [];
    const matchedFormByEntry = new Map();

    if (formIndex) {
        const matchingForms = findAllForms(query);
        for (const formMatch of matchingForms) {
            const infinitives = formIndex[formMatch];
            if (infinitives && infinitives.length > 0) {
                const formVerbEntries = [];
                for (const inf of infinitives) {
                    if (dict.words[inf]) {
                        for (const e of dict.words[inf]) {
                            formVerbEntries.push(e);
                            if (!matchedFormByEntry.has(e) || formMatch === queryLower) {
                                matchedFormByEntry.set(e, formMatch);
                            }
                        }
                    }
                }
                formVerbEntries.sort((a, b) => {
                    const aForm = a.forms?.find(f => f.form?.toLowerCase() === formMatch);
                    const bForm = b.forms?.find(f => f.form?.toLowerCase() === formMatch);
                    const aPresent = aForm?.tags?.includes('present') ? 0 : 1;
                    const bPresent = bForm?.tags?.includes('present') ? 0 : 1;
                    return aPresent - bPresent;
                });

                if (formMatch === queryLower) exactFormEntries.push(...formVerbEntries);
                else otherFormEntries.push(...formVerbEntries);

                const audioUrl = formAudio ? formAudio[formMatch] : null;
                const uniqueWords = [];
                const seenInf = new Set();
                for (const e of formVerbEntries) {
                    if (!seenInf.has(e.word)) {
                        seenInf.add(e.word);
                        uniqueWords.push(e.word);
                    }
                }
                const infList = uniqueWords.map(inf => {
                    const entry = formVerbEntries.find(e => e.word === inf && e.forms);
                    if (entry) {
                        const formData = entry.forms.find(f => f.form && f.form.toLowerCase() === formMatch);
                        if (formData && formData.tags) {
                            const tags = formData.tags.filter(t => !['indicative', 'subjunctive', 'conditional', 'imperative'].includes(t));
                            if (tags.length > 0) return `${inf} (${tags.join(' ')})`;
                        }
                    }
                    return inf;
                }).join(', ');

                formNotes.push({ form: formMatch, audioUrl, infList });
            }
        }
    }

    const seenEntries = new Set();
    const allEntries = [];
    const pushUnique = (entry) => {
        if (!seenEntries.has(entry)) {
            seenEntries.add(entry);
            allEntries.push(entry);
        }
    };

    for (const item of entries) { if (!item._alt && item._key === queryLower) pushUnique(item.entry); }
    for (const e of exactFormEntries) pushUnique(e);
    for (const item of entries) { if (!item._alt) pushUnique(item.entry); }
    for (const e of otherFormEntries) pushUnique(e);
    for (const item of entries) { if (item._alt) pushUnique(item.entry); }

    if (allEntries.length > 0) {
        let html = renderAltBanner(query, altBanner);
        formNotes.sort((a, b) => (a.form === queryLower ? 0 : 1) - (b.form === queryLower ? 0 : 1));
        for (const note of formNotes) {
            const audioBtn = note.audioUrl
                ? `<button type="button" class="audio-btn" data-action="play-audio" data-audio="${escapeHtml(note.audioUrl)}" aria-label="Play form pronunciation">&#9658;</button>`
                : '';
            html += `<div class="conjugation-note"><span>${escapeHtml(note.form)}</span>${audioBtn}<span>→ ${escapeHtml(note.infList)}</span></div>`;
        }
        html += allEntries.map(e => renderEntry(e, { matchedForm: matchedFormByEntry.get(e) || null })).join('');
        result.innerHTML = html;

        const needsFormAudio = !isFullReady && formNotes.length > 0;
        lastSearchMeta = { query, effectiveMode: 'fr', incomplete: needsFormAudio };
    } else if (!isFullReady) {
        result.innerHTML = `<div class="no-results">Searching full dictionary for "${escapeHtml(query)}"...</div>`;
        lastSearchMeta = { query, effectiveMode: 'fr', incomplete: true };
    } else {
        result.innerHTML = `<div class="no-results">No results for "${escapeHtml(query)}"</div>`;
        lastSearchMeta = { query, effectiveMode: 'fr', incomplete: false };
    }
}

function doEnSearch(query, { pushHistory = false, altBanner = null, urlLang = null } = {}) {
    if (!isReady || !query || !enFrIndex) {
        result.innerHTML = '';
        renderedEntries.clear();
        lastSearchMeta = null;
        container.classList.remove('has-results');
        return;
    }

    renderedEntries.clear();
    container.classList.add('has-results');
    updateUrl(query, urlLang ?? langMode, pushHistory);
    if (pushHistory) recordRecentSearch(query, urlLang ?? langMode);

    const resolved = resolveEnglishQuery(query);
    if (resolved && resolved.results.length > 0) {
        const frenchWords = resolved.results;
        const entries = [];
        let missingCount = 0;
        for (const frWord of frenchWords) {
            if (dict.words[frWord]) {
                for (const entry of dict.words[frWord]) entries.push(entry);
            } else {
                missingCount++;
            }
        }

        if (entries.length > 0) {
            const stemBadge = resolved.stemmedFrom && resolved.matched !== query.toLowerCase()
                ? `<span class="stem-note">(→ ${escapeHtml(resolved.matched)})</span>`
                : '';
            const pills = frenchWords.map(w =>
                `<button type="button" class="pill-link" data-action="jump-or-lookup" data-word="${escapeHtml(w)}">${escapeHtml(w)}</button>`
            ).join('');
            let html = renderAltBanner(query, altBanner);
            html += `<div class="conjugation-note"><span>"${escapeHtml(query)}"</span>${stemBadge}<span>→</span>${pills}</div>`;
            html += entries.map(e => renderEntry(e, { clickableWord: true })).join('');
            if (missingCount > 0 && !isFullReady) {
                html += `<div class="loading-hint">Loading ${missingCount} additional entr${missingCount === 1 ? 'y' : 'ies'} from full dictionary...</div>`;
            }
            result.innerHTML = html;
            lastSearchMeta = { query, effectiveMode: 'en', incomplete: missingCount > 0 && !isFullReady };
        } else if (!isFullReady) {
            result.innerHTML = `<div class="no-results">Loading full dictionary entries for "${escapeHtml(query)}"...</div>`;
            lastSearchMeta = { query, effectiveMode: 'en', incomplete: true };
        } else {
            result.innerHTML = `<div class="no-results">No French entries found for "${escapeHtml(query)}"</div>`;
            lastSearchMeta = { query, effectiveMode: 'en', incomplete: false };
        }
    } else {
        result.innerHTML = `<div class="no-results">No results for "${escapeHtml(query)}"</div>`;
        lastSearchMeta = { query, effectiveMode: 'en', incomplete: false };
    }
}

// --- Audio & Toggles ---

function playAudio(url, btn) {
    if (!url) return;
    if (activeAudio) {
        activeAudio.pause();
        activeAudio = null;
    }
    if (activeAudioBtn) {
        activeAudioBtn.classList.remove('playing');
        activeAudioBtn = null;
    }
    try {
        const audio = new Audio(url);
        activeAudio = audio;
        activeAudioBtn = btn || null;
        if (btn) btn.classList.add('playing');
        const clear = () => {
            if (activeAudio === audio) activeAudio = null;
            if (btn) btn.classList.remove('playing');
            if (activeAudioBtn === btn) activeAudioBtn = null;
        };
        audio.addEventListener('ended', clear);
        audio.addEventListener('error', clear);
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(clear);
    } catch (_) {
        if (btn) btn.classList.remove('playing');
    }
}

function toggleEtym(id) {
    const extra = document.getElementById(id);
    const btn1 = document.getElementById(id + '-btn');
    const btn2 = document.getElementById(id + '-btn2');
    if (!extra) return;
    if (extra.classList.contains('hidden')) {
        extra.classList.remove('hidden');
        if (btn1) btn1.style.display = 'none';
        if (btn2) btn2.style.display = '';
    } else {
        extra.classList.add('hidden');
        if (btn1) btn1.style.display = '';
        if (btn2) btn2.style.display = 'none';
    }
}

// --- Interactive Conjugation Tables ---

function splitPronominalPrefix(form) {
    const m = form.match(/^((?:m'en |t'en |s'en |nous en |vous en |me |te |se |nous |vous |m'|t'|s'))(.*)$/i);
    if (m) return { prefix: m[1], verb: m[2] };
    return { prefix: '', verb: form };
}

function splitImperativeSuffix(form) {
    const m = form.match(/^(.*)(-(?:t'en|nous-en|vous-en|toi|nous|vous))$/i);
    if (m) return { verb: m[1], suffix: m[2] };
    return { verb: form, suffix: '' };
}

function computePasseCompose(entry) {
    const word = entry.word;
    const forms = entry.forms || [];
    const pastPart = forms.find(f => f.tags?.includes('participle') && f.tags?.includes('past'));
    const pp = pastPart?.form || '—';
    const isSenVerb = word.startsWith("s'en ");
    const isSeSpaceVerb = !isSenVerb && word.startsWith('se ');
    const isSApostropheVerb = !isSenVerb && word.startsWith("s'");
    const isPronominal = isSenVerb || isSeSpaceVerb || isSApostropheVerb;
    const isImpersonal = forms.some(f => f.form === '-');
    const usesEtre = entry.aux === 'être' || isPronominal;

    if (pp === '—') return { pp, usesEtre, forms: ['—', '—', '—', '—', '—', '—'], plain: ['—', '—', '—', '—', '—', '—'] };

    if (isImpersonal) {
        const f3 = isSenVerb ? `s'en est ${pp}` : isPronominal ? `s'est ${pp}` : usesEtre ? `est ${pp}` : `a ${pp}`;
        return { pp, usesEtre, forms: ['—', '—', f3, '—', '—', '—'], plain: ['—', '—', f3, '—', '—', '—'] };
    }
    if (usesEtre) {
        const agreements = ['(e)', '(e)', '(e)', '(e)s', '(e)(s)', '(e)s'];
        const plainAgr = ['', '', '', 's', 's', 's'];
        const prefixes = isSenVerb
            ? ["m'en suis", "t'en es", "s'en est", 'nous en sommes', 'vous en êtes', "s'en sont"]
            : isPronominal
                ? ['me suis', "t'es", "s'est", 'nous sommes', 'vous êtes', 'se sont']
                : ['suis', 'es', 'est', 'sommes', 'êtes', 'sont'];
        return {
            pp,
            usesEtre,
            forms: prefixes.map((pre, i) => `${pre} ${pp}${agreements[i]}`),
            plain: prefixes.map((pre, i) => `${pre} ${pp}${plainAgr[i]}`)
        };
    }
    const avoirForms = ['ai', 'as', 'a', 'avons', 'avez', 'ont'];
    const arr = avoirForms.map(aux => `${aux} ${pp}`);
    return { pp, usesEtre, forms: arr, plain: arr };
}

function toggleConjugation(entryId, btn) {
    const entryEl = document.getElementById(entryId);
    if (!entryEl) return;
    const existing = entryEl.querySelector('.conjugation-tables-wrap');
    if (existing) {
        existing.remove();
        if (btn) btn.setAttribute('aria-expanded', 'false');
        return;
    }

    const meta = renderedEntries.get(entryId);
    if (!meta || !meta.entry?.forms) return;

    const tables = buildConjugationTables(meta.entry, meta.matchedForm);
    const header = entryEl.querySelector('.entry-header');
    header.insertAdjacentHTML('afterend', tables);
    if (btn) btn.setAttribute('aria-expanded', 'true');
}

function buildConjugationTables(entry, matchedForm = null) {
    const forms = entry.forms;
    const word = entry.word;
    const matchedNorm = matchedForm ? normalize(matchedForm) : null;

    const isSenVerb = word.startsWith("s'en ");
    const isSeSpaceVerb = !isSenVerb && word.startsWith('se ');
    const isSApostropheVerb = !isSenVerb && word.startsWith("s'");
    const isPronominal = isSenVerb || isSeSpaceVerb || isSApostropheVerb;
    const baseVerb = isSenVerb ? word.slice(5)
        : isSeSpaceVerb ? word.slice(3)
        : isSApostropheVerb ? word.slice(2)
        : word;

    function getNaiveForm(tenseKey, personIdx) {
        if (!baseVerb.endsWith('er') && !baseVerb.endsWith('ir') && !baseVerb.endsWith('re')) return null;
        const endings = {
            er: {
                pres: ['e', 'es', 'e', 'ons', 'ez', 'ent'],
                imp: ['ais', 'ais', 'ait', 'ions', 'iez', 'aient'],
                fut: ['erai', 'eras', 'era', 'erons', 'erez', 'eront'],
                cond: ['erais', 'erais', 'erait', 'erions', 'eriez', 'eraient'],
                subj: ['e', 'es', 'e', 'ions', 'iez', 'ent'],
                psim: ['ai', 'as', 'a', 'âmes', 'âtes', 'èrent'],
                simp: ['asse', 'asses', 'ât', 'assions', 'assiez', 'assent'],
            },
            ir: {
                pres: ['is', 'is', 'it', 'issons', 'issez', 'issent'],
                imp: ['issais', 'issais', 'issait', 'issions', 'issiez', 'issaient'],
                fut: ['irai', 'iras', 'ira', 'irons', 'irez', 'iront'],
                cond: ['irais', 'irais', 'irait', 'irions', 'iriez', 'iraient'],
                subj: ['isse', 'isses', 'isse', 'issions', 'issiez', 'issent'],
                psim: ['is', 'is', 'it', 'îmes', 'îtes', 'irent'],
                simp: ['isse', 'isses', 'ît', 'issions', 'issiez', 'issent'],
            },
            re: {
                pres: ['s', 's', '', 'ons', 'ez', 'ent'],
                imp: ['ais', 'ais', 'ait', 'ions', 'iez', 'aient'],
                fut: ['rai', 'ras', 'ra', 'rons', 'rez', 'ront'],
                cond: ['rais', 'rais', 'rait', 'rions', 'riez', 'raient'],
                subj: ['e', 'es', 'e', 'ions', 'iez', 'ent'],
                psim: ['is', 'is', 'it', 'îmes', 'îtes', 'irent'],
                simp: ['isse', 'isses', 'ît', 'issions', 'issiez', 'issent'],
            }
        };
        const stem = baseVerb.slice(0, -2);
        const endingSet = baseVerb.endsWith('er') ? endings.er : baseVerb.endsWith('ir') ? endings.ir : endings.re;
        return endingSet[tenseKey] ? stem + endingSet[tenseKey][personIdx] : null;
    }

    function getFormObj(requiredTags, personIdx) {
        const [person, number] = PERSON_TAGS[personIdx];
        const match = forms.find(f => {
            const tags = f.tags || [];
            return requiredTags.every(t => tags.includes(t)) && tags.includes(person) && tags.includes(number);
        });
        if (!match || match.form === '-') return { form: '—', ipa: '' };
        return { form: match.form, ipa: match.ipa || '' };
    }

    const presentPart = forms.find(f => f.tags?.includes('participle') && f.tags?.includes('present'));
    const pcInfo = computePasseCompose(entry);
    const pp = pcInfo.pp;
    const usesEtre = pcInfo.usesEtre;
    const passeCompose = pcInfo.forms;

    function isFormIrregular(form, tenseKey, personIdx) {
        if (form === '—' || form === '-') return false;
        const naive = getNaiveForm(tenseKey, personIdx);
        if (!naive) return false;
        const verbCore = isPronominal ? splitPronominalPrefix(form).verb : form;
        return verbCore.toLowerCase() !== naive.toLowerCase();
    }

    function renderFormInner(form, isIrregular) {
        if (form === '—') return '—';
        if (!isIrregular) return escapeHtml(form);
        if (isPronominal) {
            const { prefix, verb } = splitPronominalPrefix(form);
            if (prefix && verb) return `${escapeHtml(prefix)}<span class="irregular">${escapeHtml(verb)}</span>`;
        }
        return `<span class="irregular">${escapeHtml(form)}</span>`;
    }

    let anyAudioInTable = false;
    let anyIpaInTable = false;

    function renderCell(formObj, innerHtml, { matchCandidate = null } = {}) {
        const rawForm = formObj?.form || '—';
        if (rawForm === '—') return `<td>—</td>`;
        const ipa = formObj.ipa || '';
        if (ipa) anyIpaInTable = true;
        const audioKey = rawForm.toLowerCase();
        const audioUrl = formAudio?.[audioKey] || null;
        if (audioUrl) anyAudioInTable = true;

        const isMatched = matchedNorm && (normalize(rawForm) === matchedNorm || (matchCandidate && normalize(matchCandidate) === matchedNorm));
        const classes = ['conj-cell'];
        if (audioUrl) classes.push('has-audio');
        if (isMatched) classes.push('matched-form');

        const titleParts = [];
        if (ipa) titleParts.push(ipa);
        if (audioUrl) titleParts.push('Click to play');
        const titleAttr = titleParts.length ? ` title="${escapeHtml(titleParts.join(' · '))}"` : '';
        const ipaAttr = ipa ? ` data-ipa="${escapeHtml(ipa)}"` : '';
        const audioAttr = audioUrl ? ` data-action="play-audio" data-audio="${escapeHtml(audioUrl)}"` : '';

        return `<td class="${classes.join(' ')}"${ipaAttr}${audioAttr}${titleAttr}>${innerHtml}</td>`;
    }

    // Table 1: Main tenses
    const mainTenses = [
        { tags: ['indicative', 'present'], name: 'Prés', key: 'pres' },
        { tags: ['indicative', 'imperfect'], name: 'Imp', key: 'imp' },
        { tags: ['indicative', 'future'], name: 'Fut', key: 'fut' },
        { tags: ['conditional'], name: 'Cond', key: 'cond' },
        { tags: ['subjunctive', 'present'], name: 'Subj', key: 'subj' },
    ];

    let html = '<div class="conjugation-tables-wrap"><div class="conjugation-tables">';
    html += '<table><tr>';
    html += `<th class="inf-cell">${escapeHtml(entry.word)}</th>`;
    for (const t of mainTenses) html += `<th>${t.name}</th>`;
    html += '</tr>';

    for (let i = 0; i < 6; i++) {
        const zebra = i % 2 === 0 ? ' class="zebra"' : '';
        html += `<tr${zebra}><td class="person-label">${PERSONS[i]}</td>`;
        for (const t of mainTenses) {
            const fObj = getFormObj(t.tags, i);
            const isIrr = isFormIrregular(fObj.form, t.key, i);
            html += renderCell(fObj, renderFormInner(fObj.form, isIrr));
        }
        html += '</tr>';
    }
    html += '</table>';

    // Table 2: Passé composé, Passé simple, Subj. imparfait, Impératif
    const extraTenses = [
        { tags: ['indicative', 'historic', 'past'], name: 'P.Sim', key: 'psim' },
        { tags: ['subjunctive', 'imperfect'], name: 'S.Imp', key: 'simp' },
    ];
    const imperForms = [
        forms.find(f => f.tags?.includes('imperative') && f.tags?.includes('second-person') && f.tags?.includes('singular')),
        forms.find(f => f.tags?.includes('imperative') && f.tags?.includes('first-person') && f.tags?.includes('plural')),
        forms.find(f => f.tags?.includes('imperative') && f.tags?.includes('second-person') && f.tags?.includes('plural')),
    ];

    function isPPIrregular() {
        if (!pp || pp === '—') return false;
        if (baseVerb.endsWith('er')) return pp !== baseVerb.slice(0, -2) + 'é';
        if (baseVerb.endsWith('ir')) return pp !== baseVerb.slice(0, -2) + 'i';
        if (baseVerb.endsWith('re')) return pp !== baseVerb.slice(0, -2) + 'u';
        return false;
    }

    function isPresentPartIrregular() {
        if (!presentPart?.form) return false;
        const stem = baseVerb.endsWith('er') ? baseVerb.slice(0, -2)
            : baseVerb.endsWith('ir') ? baseVerb.slice(0, -2) + 'iss'
            : baseVerb.endsWith('re') ? baseVerb.slice(0, -2) : null;
        if (!stem) return false;
        const core = isPronominal ? splitPronominalPrefix(presentPart.form).verb : presentPart.form;
        return core.toLowerCase() !== (stem + 'ant').toLowerCase();
    }

    function isImperIrregular(imperForm, personIdx) {
        if (!imperForm || imperForm === '—') return false;
        const actualPres = getFormObj(['indicative', 'present'], personIdx).form;
        if (actualPres === '—') return false;
        let expected = isPronominal ? splitPronominalPrefix(actualPres).verb : actualPres;
        if (baseVerb.endsWith('er') && personIdx === 1 && expected.endsWith('s')) expected = expected.slice(0, -1);
        const imperCore = isPronominal ? splitImperativeSuffix(imperForm).verb : imperForm;
        return imperCore.toLowerCase() !== expected.toLowerCase();
    }

    const presentPartForm = presentPart?.form || '—';
    const presentPartIpa = presentPart?.ipa || '';
    const ppAudioUrl = pp !== '—' ? formAudio?.[pp.toLowerCase()] : null;

    html += '<table><tr>';
    html += `<th class="inf-cell"${presentPartIpa ? ` title="${escapeHtml(presentPartIpa)}"` : ''}>${renderFormInner(presentPartForm, isPresentPartIrregular())}</th>`;
    html += `<th>P.Comp</th>`;
    for (const t of extraTenses) html += `<th>${t.name}</th>`;
    html += `<th>Impér</th></tr>`;

    const imperPersonIdx = [1, 3, 4];
    const ppIrr = isPPIrregular();
    for (let i = 0; i < 6; i++) {
        const zebra = i % 2 === 0 ? ' class="zebra"' : '';
        html += `<tr${zebra}><td class="person-label">${PERSONS[i]}</td>`;

        if (passeCompose[i] === '—') {
            html += `<td>—</td>`;
        } else {
            let pcInner;
            if (usesEtre || ppIrr) {
                const pcParts = passeCompose[i].split(' ');
                const ppPart = pcParts.pop();
                pcInner = `${escapeHtml(pcParts.join(' '))} <span class="irregular">${escapeHtml(ppPart)}</span>`;
            } else {
                pcInner = escapeHtml(passeCompose[i]);
            }
            const pcMatched = matchedNorm && normalize(pp) === matchedNorm;
            const pcCls = ['conj-cell'];
            if (ppAudioUrl) { pcCls.push('has-audio'); anyAudioInTable = true; }
            if (pcMatched) pcCls.push('matched-form');
            const pcAttr = ppAudioUrl ? ` data-action="play-audio" data-audio="${escapeHtml(ppAudioUrl)}" title="Play past participle «${escapeHtml(pp)}»"` : '';
            html += `<td class="${pcCls.join(' ')}"${pcAttr}>${pcInner}</td>`;
        }

        for (const t of extraTenses) {
            const fObj = getFormObj(t.tags, i);
            const isIrr = isFormIrregular(fObj.form, t.key, i);
            html += renderCell(fObj, renderFormInner(fObj.form, isIrr));
        }

        const imperIdx = imperPersonIdx.indexOf(i);
        const imperObj = imperIdx >= 0 ? imperForms[imperIdx] : null;
        let imperRaw = imperObj?.form && imperObj.form !== '-' ? imperObj.form : null;
        if (imperRaw) {
            const isIrr = isImperIrregular(imperRaw, imperPersonIdx[imperIdx]);
            let inner;
            if (isIrr) {
                if (isPronominal) {
                    const { verb, suffix } = splitImperativeSuffix(imperRaw);
                    inner = `<span class="irregular">${escapeHtml(verb)}</span>${escapeHtml(suffix)} !`;
                } else {
                    inner = `<span class="irregular">${escapeHtml(imperRaw)}</span> !`;
                }
            } else {
                inner = `${escapeHtml(imperRaw)} !`;
            }
            html += renderCell({ form: imperRaw, ipa: imperObj.ipa || '' }, inner);
        } else {
            html += `<td>—</td>`;
        }
        html += '</tr>';
    }
    html += '</table>';

    if (anyIpaInTable || anyAudioInTable) {
        const hints = [];
        if (anyIpaInTable) hints.push('Hover a cell for IPA');
        if (anyAudioInTable) hints.push('click cells with ▸ to listen');
        html += `<div class="conj-hint">${hints.join(' · ')}</div>`;
    }

    html += '</div></div>';
    return html;
}

// --- Autocomplete (Auto / FR / EN) ---

function getFrSuggestions(query, limit = 8) {
    const q = normalize(query);
    if (!q) return [];
    const results = [];
    const seen = new Set();

    const exactWords = wordNormMap.get(q);
    if (exactWords) {
        for (const w of exactWords) {
            if (!isVulgarWord(w) && !seen.has(w)) {
                seen.add(w);
                results.push({ word: w, type: 'fr', lang: 'fr', rank: wordRank.has(w) ? wordRank.get(w) : 1e9, exact: 0 });
                if (results.length >= limit) return results;
            }
        }
    }

    const n = wordList.length;
    for (let i = 0; i < n; i++) {
        if (wordVulgar[i]) continue;
        if (wordNorms[i].startsWith(q)) {
            const w = wordList[i];
            if (!seen.has(w)) {
                seen.add(w);
                results.push({ word: w, type: 'fr', lang: 'fr', rank: i, exact: 1 });
                if (results.length >= limit) return results;
            }
        }
    }

    if (sortedFormEntries.length > 0) {
        let idx = lowerBoundPairs(sortedFormEntries, q);
        while (idx < sortedFormEntries.length && sortedFormEntries[idx][0].startsWith(q)) {
            const formWord = sortedFormEntries[idx][1];
            if (!dict.words[formWord] && !seen.has(formWord)) {
                const lemmas = formIndex[formWord];
                if (lemmas && !lemmas.some(isVulgarWord)) {
                    seen.add(formWord);
                    const lemRank = wordRank.has(lemmas[0]) ? wordRank.get(lemmas[0]) : 1e9;
                    results.push({ word: formWord, type: 'form', lang: 'fr', lemmas, rank: lemRank + 50, exact: 1 });
                    if (results.length >= limit) return results;
                }
            }
            idx++;
        }
    }

    if (q.length >= 2) {
        for (let i = 0; i < n; i++) {
            if (wordVulgar[i]) continue;
            const norm = wordNorms[i];
            if (!norm.startsWith(q) && norm.includes(q)) {
                const w = wordList[i];
                if (!seen.has(w)) {
                    seen.add(w);
                    results.push({ word: w, type: 'fr', lang: 'fr', rank: i + 20000, exact: 2 });
                    if (results.length >= limit) return results;
                }
            }
        }
    }

    return results;
}

function getEnSuggestions(query, limit = 8) {
    if (!enFrIndex || sortedEnKeys.length === 0) return [];
    const cleaned = query.trim().toLowerCase().replace(/^to\s+/, '');
    if (/\s/.test(cleaned)) return [];
    const q = cleaned.replace(/[^a-z]/g, '');
    if (!q || q !== cleaned) return [];

    const candidates = [];
    let idx = lowerBoundStrings(sortedEnKeys, q);
    const maxScan = 300;
    let scanned = 0;
    while (idx < sortedEnKeys.length && sortedEnKeys[idx].startsWith(q) && scanned < maxScan) {
        const enWord = sortedEnKeys[idx];
        const frList = enFrIndex[enWord];
        if (frList && frList.length > 0) {
            if (enWord !== q && (isVulgarWord(enWord) || isVulgarWord(frList[0]))) {
                idx++;
                scanned++;
                continue;
            }
            const topRank = wordRank.has(frList[0]) ? wordRank.get(frList[0]) : 1e9;
            candidates.push({
                word: enWord,
                type: 'en',
                lang: 'en',
                preview: frList.slice(0, 2),
                exact: (enWord === q && topRank < 5000) ? 0 : 1,
                rank: topRank
            });
        }
        idx++;
        scanned++;
    }

    if (!enFrIndex[q] && candidates.length > 0) {
        const stemInfo = findEnglishStem(q);
        if (stemInfo) {
            const frList = enFrIndex[stemInfo.stem];
            if (frList && frList.length > 0 && !isVulgarWord(frList[0])) {
                candidates.push({
                    word: stemInfo.stem,
                    type: 'en',
                    lang: 'en',
                    preview: frList.slice(0, 2),
                    exact: 0,
                    rank: bestFrRank(frList)
                });
            }
        }
    }

    candidates.sort((a, b) => {
        if (a.exact !== b.exact) return a.exact - b.exact;
        if (a.rank !== b.rank) return a.rank - b.rank;
        if (a.word.length !== b.word.length) return a.word.length - b.word.length;
        return a.word < b.word ? -1 : 1;
    });

    return candidates.slice(0, limit);
}

function getAutoSuggestions(query) {
    if (FRENCH_DIACRITIC_RE.test(query) || /\s/.test(query)) {
        return getFrSuggestions(query, 8);
    }
    const fr = getFrSuggestions(query, 6);
    const en = getEnSuggestions(query, 6).filter(item => {
        // Drop English suggestions that are just noisy French-word echoes already in `fr`
        if (fr.some(f => f.word === item.word && f.rank < 2000)) return false;
        if (item.preview[0] && normalize(item.preview[0]) === normalize(item.word) && fr.some(f => f.word === item.word)) return false;
        return true;
    });
    const combined = [...fr, ...en];
    combined.sort((a, b) => {
        if (a.exact !== b.exact) return a.exact - b.exact;
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.word.length - b.word.length;
    });
    return combined.slice(0, 8);
}

function getSuggestions(query) {
    if (!query || !isReady) return [];
    if (langMode === 'fr') return getFrSuggestions(query);
    if (langMode === 'en') return getEnSuggestions(query);
    return getAutoSuggestions(query);
}

function showSuggestions(matches) {
    currentSuggestions = matches;
    selectedIdx = -1;
    if (matches.length === 0) {
        hideSuggestions();
        return;
    }
    const showLangBadge = langMode === 'auto';
    suggestions.innerHTML = matches.map((item, i) => {
        let label = '';
        if (item.type === 'fr') {
            const entries = dict.words[item.word];
            label = `<span class="pos">${escapeHtml(entries?.[0]?.pos || '')}</span>`;
        } else if (item.type === 'form') {
            label = `<span class="pos">→ ${escapeHtml(item.lemmas.join(', '))}</span>`;
        } else if (item.type === 'en') {
            label = `<span class="pos">→ ${escapeHtml(item.preview.join(', '))}</span>`;
        }
        const badge = showLangBadge
            ? `<span class="sugg-lang ${item.lang === 'en' ? 'en' : 'fr'}">${item.lang === 'en' ? 'EN' : 'FR'}</span>`
            : '';
        return `<div class="suggestion" role="option" aria-selected="false" data-index="${i}" data-word="${escapeHtml(item.word)}" data-lang="${item.lang}"><span class="suggestion-word">${escapeHtml(item.word)}</span>${label}${badge}</div>`;
    }).join('');
    suggestions.classList.add('visible');
    search.classList.add('has-suggestions');
    search.setAttribute('aria-expanded', 'true');
}

function updateSelectedSuggestion() {
    const items = suggestions.querySelectorAll('.suggestion');
    items.forEach((el, i) => {
        const isSelected = i === selectedIdx;
        el.classList.toggle('selected', isSelected);
        el.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        if (isSelected) el.scrollIntoView({ block: 'nearest' });
    });
}

function hideSuggestions() {
    suggestions.classList.remove('visible');
    search.classList.remove('has-suggestions');
    search.setAttribute('aria-expanded', 'false');
    selectedIdx = -1;
    currentSuggestions = [];
}

function selectSuggestionItem(word, itemLang) {
    search.value = word;
    syncClearButton();
    hideSuggestions();
    if (langMode === 'en' || (langMode === 'auto' && itemLang === 'en')) {
        doEnSearch(word, { pushHistory: true });
    } else {
        doSearch(word, { pushHistory: true });
    }
}

function runQueryFromUI(query, { pushHistory = false, allowSuggestions = true } = {}) {
    if (!query) {
        hideSuggestions();
        result.innerHTML = '';
        renderedEntries.clear();
        lastSearchMeta = null;
        container.classList.remove('has-results');
        updateUrl('', langMode, pushHistory);
        return;
    }
    if (!isReady) return;

    if (langMode === 'en') {
        if (allowSuggestions) {
            const enExact = enFrIndex[query.toLowerCase()];
            const enResolved = enExact ? resolveEnglishQuery(query) : null;
            if (enResolved && bestFrRank(enResolved.results) < 5000) {
                hideSuggestions();
                doEnSearch(query, { pushHistory });
            } else {
                const matches = getEnSuggestions(query);
                if (matches.length > 0) {
                    showSuggestions(matches);
                    result.innerHTML = '';
                    renderedEntries.clear();
                    lastSearchMeta = null;
                } else if (resolveEnglishQuery(query)) {
                    hideSuggestions();
                    doEnSearch(query, { pushHistory });
                } else {
                    hideSuggestions();
                    result.innerHTML = '';
                    renderedEntries.clear();
                    lastSearchMeta = null;
                }
            }
        } else {
            hideSuggestions();
            doEnSearch(query, { pushHistory });
        }
        return;
    }

    if (langMode === 'fr') {
        const hasExact = findAllWords(query).length > 0 || findAllForms(query).length > 0;
        if (hasExact || !allowSuggestions) {
            hideSuggestions();
            // Even in FR mode, pasting a multi-word French sentence with no direct match breaks it down!
            if (!hasExact && /\s/.test(query)) {
                const toks = tokenizeFrenchSentence(query);
                if (toks.length >= 2 && toks.some(t => resolveSentenceToken(t).found)) {
                    doSentenceBreakdown(query, { pushHistory });
                    return;
                }
            }
            doSearch(query, { pushHistory });
        } else {
            const matches = getFrSuggestions(query);
            showSuggestions(matches);
            result.innerHTML = '';
            renderedEntries.clear();
            lastSearchMeta = null;
        }
        return;
    }

    // AUTO mode
    const hasFrExact = findAllWords(query).length > 0 || findAllForms(query).length > 0;
    const enExactList = (enFrIndex && !/\s/.test(query)) ? enFrIndex[query.toLowerCase()] : null;
    const enExactResolved = enExactList ? resolveEnglishQuery(query) : null;
    const hasStrongEnExact = !!(enExactResolved && bestFrRank(enExactResolved.results) < 5000);
    const isSentencePaste = /\s/.test(query) && !hasFrExact && query.trim().split(/\s+/).length >= 2;

    if (hasFrExact || hasStrongEnExact || isSentencePaste || !allowSuggestions) {
        const classified = classifyAutoQuery(query);
        hideSuggestions();
        if (classified.mode === 'sentence') {
            doSentenceBreakdown(query, { pushHistory });
        } else if (classified.mode === 'en') {
            doEnSearch(query, { pushHistory, altBanner: classified.alt });
        } else {
            doSearch(query, { pushHistory, altBanner: classified.alt });
        }
        return;
    }

    // Partial typing in Auto mode
    const matches = getAutoSuggestions(query);
    if (matches.length > 0) {
        showSuggestions(matches);
        result.innerHTML = '';
        renderedEntries.clear();
        lastSearchMeta = null;
    } else if (resolveEnglishQuery(query)) {
        hideSuggestions();
        doEnSearch(query, { pushHistory });
    } else {
        hideSuggestions();
        result.innerHTML = '';
        renderedEntries.clear();
        lastSearchMeta = null;
    }
}

// --- Language Mode Toggle ---

function setLangMode(mode) {
    langMode = (mode === 'fr' || mode === 'en' || mode === 'auto') ? mode : 'auto';
    langToggle.textContent = langMode === 'en' ? 'EN→FR' : langMode === 'fr' ? 'FR→EN' : 'Auto';
    langToggle.dataset.mode = langMode;
    search.placeholder = langMode === 'en'
        ? 'Search English words...'
        : langMode === 'fr'
            ? 'Search French words...'
            : 'Search French or English, or paste a sentence...';
    try { localStorage.setItem(STORAGE_LANG, langMode); } catch (_) {}
}

function cycleLangMode() {
    const order = ['auto', 'fr', 'en'];
    const next = order[(order.indexOf(langMode) + 1) % order.length];
    setLangMode(next);
    const q = search.value.trim();
    if (q) {
        runQueryFromUI(q, { pushHistory: true, allowSuggestions: false });
    } else {
        updateUrl('', langMode, false);
        search.focus();
    }
}

// --- Modals (Saved Words + Anki Export + Conjugation Drill + Shortcuts) ---

function openModal(modalEl) {
    closeAllModals();
    modalEl.classList.add('open');
}

function closeAllModals() {
    [savedModal, drillModal, shortcutsModal].forEach(m => m.classList.remove('open'));
}

function anyModalOpen() {
    return [savedModal, drillModal, shortcutsModal].some(m => m.classList.contains('open'));
}

function renderSavedModal() {
    if (savedWords.length === 0) {
        savedModalBody.innerHTML = '<div class="saved-empty">No saved words yet.<br>Click <strong>☆</strong> (or press <kbd>s</kbd>) on any entry to save words for study and Anki export.</div>';
        exportAnkiBtn.disabled = true;
        drillSavedBtn.disabled = true;
        return;
    }
    exportAnkiBtn.disabled = false;
    const savedVerbs = savedWords.filter(w => w.pos === 'verb');
    drillSavedBtn.disabled = savedVerbs.length === 0;

    let html = '<div class="saved-list">';
    for (const item of savedWords) {
        const meta = [item.pos, item.gender ? `(${item.gender})` : '', item.ipa].filter(Boolean).join(' · ');
        html += `<div class="saved-item">`;
        html += `<div class="saved-item-main" data-saved-lookup="${escapeHtml(item.word)}">`;
        html += `<div class="saved-item-top"><span class="saved-item-word">${escapeHtml(item.word)}</span><span class="saved-item-meta">${escapeHtml(meta)}</span></div>`;
        html += `<div class="saved-item-gloss">${escapeHtml(item.gloss)}</div>`;
        html += `</div>`;
        html += `<button type="button" class="saved-remove" data-saved-remove="${escapeHtml(item.word)}" aria-label="Remove">&times;</button>`;
        html += `</div>`;
    }
    html += '</div>';
    savedModalBody.innerHTML = html;
}

function buildAnkiTsv(items) {
    const cleanCell = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();
    const lines = ['#separator:tab', '#html:false', '#columns:French\tMeta\tIPA\tDefinition\tExample'];
    for (const item of items) {
        const meta = [item.pos, item.gender].filter(Boolean).join(' ');
        lines.push([
            cleanCell(item.word),
            cleanCell(meta),
            cleanCell(item.ipa),
            cleanCell(item.gloss),
            cleanCell(item.example)
        ].join('\t'));
    }
    return lines.join('\n') + '\n';
}

function downloadAnkiTsv() {
    if (savedWords.length === 0) return;
    const tsv = buildAnkiTsv(savedWords);
    const blob = new Blob([tsv], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'instantdict-anki.tsv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- Conjugation Drill ---

const drillState = {
    pool: 'core',        // 'core' | 'saved' | 'top100'
    tense: 'all',        // DRILL_TENSES id
    streak: 0,
    correct: 0,
    total: 0,
    current: null,       // { verb, gloss, tenseLabel, pronoun, expected }
    answered: false
};

const drillPoolPills = document.getElementById('drillPoolPills');
const drillTensePills = document.getElementById('drillTensePills');
const drillStreakEl = document.getElementById('drillStreak');
const drillScoreEl = document.getElementById('drillScore');
const drillTenseLabel = document.getElementById('drillTenseLabel');
const drillVerbLabel = document.getElementById('drillVerbLabel');
const drillGlossLabel = document.getElementById('drillGlossLabel');
const drillPronounLabel = document.getElementById('drillPronounLabel');
const drillInput = document.getElementById('drillInput');
const drillFeedback = document.getElementById('drillFeedback');
const drillSubmitBtn = document.getElementById('drillSubmitBtn');
const drillSkipBtn = document.getElementById('drillSkipBtn');
const drillInspectBtn = document.getElementById('drillInspectBtn');

function getDrillVerbEntries() {
    if (!dict) return [];
    let candidates = [];
    if (drillState.pool === 'saved') {
        candidates = savedWords.filter(s => s.pos === 'verb').map(s => s.word.toLowerCase());
    } else if (drillState.pool === 'top100') {
        for (const w of wordList) {
            const ve = dict.words[w]?.find(e => e.pos === 'verb' && e.forms && e.forms.length > 10);
            if (ve) {
                candidates.push(w);
                if (candidates.length >= 100) break;
            }
        }
    } else {
        candidates = CURATED_DRILL_VERBS;
    }

    const entries = [];
    for (const w of candidates) {
        const ve = dict.words[w]?.find(e => e.pos === 'verb' && e.forms && e.forms.length > 5);
        if (ve) entries.push(ve);
    }
    return entries;
}

function renderDrillControls() {
    const savedVerbCount = savedWords.filter(s => s.pos === 'verb').length;
    const pools = [
        { id: 'core', label: 'Core Irregulars' },
        { id: 'top100', label: 'Top 100 Verbs' },
        { id: 'saved', label: `Saved Verbs (${savedVerbCount})` },
    ];
    drillPoolPills.innerHTML = pools.map(p =>
        `<button type="button" class="drill-pill${drillState.pool === p.id ? ' active' : ''}" data-drill-pool="${p.id}"${p.id === 'saved' && savedVerbCount === 0 ? ' disabled' : ''}>${escapeHtml(p.label)}</button>`
    ).join('');

    drillTensePills.innerHTML = DRILL_TENSES.map(t =>
        `<button type="button" class="drill-pill${drillState.tense === t.id ? ' active' : ''}" data-drill-tense="${t.id}">${escapeHtml(t.label)}</button>`
    ).join('');

    drillStreakEl.textContent = `Streak: ${drillState.streak}`;
    drillScoreEl.textContent = `Score: ${drillState.correct} / ${drillState.total}`;
}

function nextDrillQuestion() {
    const verbs = getDrillVerbEntries();
    if (verbs.length === 0) {
        drillTenseLabel.textContent = '';
        drillVerbLabel.textContent = 'No verbs available';
        drillGlossLabel.textContent = 'Dictionary is still loading or no verbs saved in this deck.';
        drillPronounLabel.textContent = '';
        drillInput.disabled = true;
        return;
    }
    drillInput.disabled = false;

    const activeTenses = drillState.tense === 'all'
        ? DRILL_TENSES.filter(t => t.id !== 'all')
        : DRILL_TENSES.filter(t => t.id === drillState.tense);

    for (let attempt = 0; attempt < 40; attempt++) {
        const verbEntry = verbs[Math.floor(Math.random() * verbs.length)];
        const tense = activeTenses[Math.floor(Math.random() * activeTenses.length)];
        const personIdx = Math.floor(Math.random() * 6);
        let expected = null;

        if (tense.special === 'pcomp') {
            const pc = computePasseCompose(verbEntry);
            if (pc.plain[personIdx] && pc.plain[personIdx] !== '—') expected = pc.plain[personIdx];
        } else {
            const [person, number] = PERSON_TAGS[personIdx];
            const match = verbEntry.forms.find(f => {
                const tags = f.tags || [];
                return tense.tags.every(t => tags.includes(t)) && tags.includes(person) && tags.includes(number);
            });
            if (match && match.form && match.form !== '-') expected = match.form;
        }

        if (expected) {
            drillState.current = {
                verb: verbEntry.word,
                gloss: shortenGloss(verbEntry.senses?.[0]?.gloss || ''),
                tenseLabel: tense.label,
                pronoun: PERSONS[personIdx],
                expected
            };
            drillState.answered = false;
            drillTenseLabel.textContent = tense.label;
            drillVerbLabel.textContent = verbEntry.word;
            drillGlossLabel.textContent = drillState.current.gloss;
            drillPronounLabel.textContent = PERSONS[personIdx];
            drillInput.value = '';
            drillInput.className = 'drill-input';
            drillFeedback.textContent = '';
            drillFeedback.className = 'drill-feedback';
            drillSubmitBtn.textContent = 'Check';
            drillInput.focus();
            return;
        }
    }
}

function checkDrillAnswer() {
    if (!drillState.current) return;
    if (drillState.answered) {
        nextDrillQuestion();
        return;
    }

    const raw = drillInput.value.trim();
    if (!raw) return;

    const expected = drillState.current.expected;
    drillState.answered = true;
    drillState.total++;

    if (raw.toLowerCase() === expected.toLowerCase()) {
        drillState.correct++;
        drillState.streak++;
        drillInput.className = 'drill-input correct';
        drillFeedback.className = 'drill-feedback correct';
        drillFeedback.textContent = `✓ Correct! (${drillState.current.pronoun} ${expected})`;
    } else if (normalize(raw) === normalize(expected)) {
        drillState.correct++;
        drillState.streak++;
        drillInput.className = 'drill-input almost';
        drillFeedback.className = 'drill-feedback almost';
        drillFeedback.textContent = `~ Watch the accent: ${expected}`;
    } else {
        drillState.streak = 0;
        drillInput.className = 'drill-input wrong';
        drillFeedback.className = 'drill-feedback wrong';
        drillFeedback.textContent = `✗ Answer: ${expected}`;
    }

    drillSubmitBtn.textContent = 'Next →';
    renderDrillControls();
}

function openDrillModal(pool = null) {
    if (pool) drillState.pool = pool;
    openModal(drillModal);
    renderDrillControls();
    nextDrillQuestion();
}

// --- Event Listeners ---

search.addEventListener('input', () => {
    syncClearButton();
    runQueryFromUI(search.value.trim(), { pushHistory: false, allowSuggestions: true });
});

search.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        cycleLangMode();
        return;
    }

    const hasVisible = suggestions.classList.contains('visible') && currentSuggestions.length > 0;
    if (!hasVisible) {
        if (e.key === 'Enter') {
            const q = search.value.trim();
            if (q) runQueryFromUI(q, { pushHistory: true, allowSuggestions: false });
        } else if (e.key === 'Escape' && search.value) {
            resetToHome(false);
        }
        return;
    }

    if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIdx = Math.min(selectedIdx + 1, currentSuggestions.length - 1);
        updateSelectedSuggestion();
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIdx = Math.max(selectedIdx - 1, -1);
        updateSelectedSuggestion();
    } else if (e.key === 'Enter') {
        e.preventDefault();
        if (selectedIdx >= 0 && currentSuggestions[selectedIdx]) {
            const s = currentSuggestions[selectedIdx];
            selectSuggestionItem(s.word, s.lang);
        } else {
            const q = search.value.trim();
            hideSuggestions();
            if (q) runQueryFromUI(q, { pushHistory: true, allowSuggestions: false });
        }
    } else if (e.key === 'Escape') {
        hideSuggestions();
    }
});

suggestions.addEventListener('click', (e) => {
    const item = e.target.closest('.suggestion');
    if (item) selectSuggestionItem(item.dataset.word, item.dataset.lang);
});

result.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'play-audio') {
        playAudio(target.dataset.audio, target);
    } else if (action === 'toggle-conjugation') {
        toggleConjugation(target.dataset.entryId, target);
    } else if (action === 'toggle-etym') {
        toggleEtym(target.dataset.etymId);
    } else if (action === 'toggle-star') {
        const meta = renderedEntries.get(target.dataset.entryId);
        if (meta?.entry) toggleSaveEntry(meta.entry);
    } else if (action === 'expand-lex') {
        const row = document.getElementById(target.dataset.rowId);
        if (row) {
            row.querySelectorAll('[data-lex-extra="1"]').forEach(el => { el.style.display = ''; });
            target.remove();
        }
    } else if (action === 'lookup-fr') {
        const word = target.dataset.word;
        if (word) {
            if (langMode === 'en') setLangMode('fr');
            search.value = word;
            syncClearButton();
            hideSuggestions();
            doSearch(word, { pushHistory: true, urlLang: langMode === 'auto' ? 'auto' : 'fr' });
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    } else if (action === 'jump-or-lookup') {
        const word = target.dataset.word;
        if (!word) return;
        const matchingCard = Array.from(result.querySelectorAll('.entry'))
            .find(el => el.dataset.word === word.toLowerCase());
        if (matchingCard) {
            matchingCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
            if (langMode === 'en') setLangMode('fr');
            search.value = word;
            syncClearButton();
            hideSuggestions();
            doSearch(word, { pushHistory: true, urlLang: langMode === 'auto' ? 'auto' : 'fr' });
        }
    } else if (action === 'force-en') {
        doEnSearch(target.dataset.query, { pushHistory: true, urlLang: 'en' });
    } else if (action === 'force-fr') {
        doSearch(target.dataset.query, { pushHistory: true, urlLang: 'fr' });
    } else if (action === 'inspect-token') {
        inspectSentenceToken(Number(target.dataset.tokenIdx), target.dataset.word, target.dataset.matchedForm);
    }
});

recentBar.addEventListener('click', (e) => {
    if (e.target.id === 'clearRecentBtn') {
        recentSearches = [];
        try { localStorage.removeItem(STORAGE_RECENT); } catch (_) {}
        renderRecentBar();
        return;
    }
    const chip = e.target.closest('.recent-chip');
    if (chip) {
        const q = chip.dataset.recentQ;
        search.value = q;
        syncClearButton();
        runQueryFromUI(q, { pushHistory: true, allowSuggestions: false });
    }
});

status.addEventListener('click', (e) => {
    if (e.target.id === 'retryBtn') loadDictionary();
});

clearBtn.addEventListener('click', () => resetToHome(false));
brand.addEventListener('click', () => resetToHome(true));
langToggle.addEventListener('click', cycleLangMode);

savedOpenBtn.addEventListener('click', () => {
    renderSavedModal();
    openModal(savedModal);
});

drillOpenBtn.addEventListener('click', () => openDrillModal());
shortcutsOpenBtn.addEventListener('click', () => openModal(shortcutsModal));

exportAnkiBtn.addEventListener('click', downloadAnkiTsv);
drillSavedBtn.addEventListener('click', () => openDrillModal('saved'));

savedModalBody.addEventListener('click', (e) => {
    const rem = e.target.closest('[data-saved-remove]');
    if (rem) {
        const w = rem.dataset.savedRemove.toLowerCase();
        savedWords = savedWords.filter(item => item.word.toLowerCase() !== w);
        saveSavedWords();
        renderSavedModal();
        return;
    }
    const main = e.target.closest('[data-saved-lookup]');
    if (main) {
        const w = main.dataset.savedLookup;
        closeAllModals();
        search.value = w;
        syncClearButton();
        doSearch(w, { pushHistory: true });
    }
});

drillPoolPills.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-drill-pool]');
    if (pill && !pill.disabled) {
        drillState.pool = pill.dataset.drillPool;
        renderDrillControls();
        nextDrillQuestion();
    }
});

drillTensePills.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-drill-tense]');
    if (pill) {
        drillState.tense = pill.dataset.drillTense;
        renderDrillControls();
        nextDrillQuestion();
    }
});

drillSubmitBtn.addEventListener('click', checkDrillAnswer);
drillSkipBtn.addEventListener('click', () => {
    drillState.streak = 0;
    renderDrillControls();
    nextDrillQuestion();
});
drillInspectBtn.addEventListener('click', () => {
    if (!drillState.current) return;
    const verb = drillState.current.verb;
    closeAllModals();
    search.value = verb;
    syncClearButton();
    doSearch(verb, { pushHistory: true });
    const conjBtn = result.querySelector('[data-action="toggle-conjugation"]');
    if (conjBtn) conjBtn.click();
});
drillInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        checkDrillAnswer();
    }
});

// Close modals on backdrop click or close button
document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
        closeAllModals();
        return;
    }
    if (e.target.classList.contains('modal-backdrop')) {
        closeAllModals();
        return;
    }
    if (!e.target.closest('.input-wrapper')) {
        hideSuggestions();
    }
});

// Global power-user keyboard shortcuts
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && anyModalOpen()) {
        closeAllModals();
        return;
    }

    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || document.activeElement?.isContentEditable;
    if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === '/') {
        e.preventDefault();
        closeAllModals();
        search.focus();
        search.select();
    } else if (e.key === '?') {
        e.preventDefault();
        if (shortcutsModal.classList.contains('open')) closeAllModals();
        else openModal(shortcutsModal);
    } else if (!anyModalOpen() && e.key === 'c') {
        const conjBtn = result.querySelector('[data-action="toggle-conjugation"]');
        if (conjBtn) { e.preventDefault(); conjBtn.click(); }
    } else if (!anyModalOpen() && e.key === 'a') {
        const audioBtn = result.querySelector('[data-action="play-audio"]');
        if (audioBtn) { e.preventDefault(); audioBtn.click(); }
    } else if (!anyModalOpen() && e.key === 's') {
        const starBtn = result.querySelector('[data-action="toggle-star"]');
        if (starBtn) { e.preventDefault(); starBtn.click(); }
    }
});

// Browser Back / Forward navigation
window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    const langParam = params.get('lang');
    const qParam = params.get('q') || '';
    setLangMode(langParam === 'en' ? 'en' : langParam === 'fr' ? 'fr' : 'auto');
    search.value = qParam;
    syncClearButton();
    if (qParam && isReady) {
        runQueryFromUI(qParam, { pushHistory: false, allowSuggestions: false });
    } else if (!qParam) {
        hideSuggestions();
        result.innerHTML = '';
        renderedEntries.clear();
        lastSearchMeta = null;
        container.classList.remove('has-results');
    }
});

// Initialize
loadPersistedState();
(function initFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const langParam = params.get('lang');
    const qParam = params.get('q') || '';
    if (langParam === 'en' || langParam === 'fr' || langParam === 'auto') {
        setLangMode(langParam);
    } else {
        try {
            const saved = localStorage.getItem(STORAGE_LANG);
            if (saved === 'en' || saved === 'fr' || saved === 'auto') setLangMode(saved);
            else setLangMode('auto');
        } catch (_) {
            setLangMode('auto');
        }
    }
    if (qParam) {
        search.value = qParam;
        syncClearButton();
    }
})();

// Register offline PWA service worker
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
}

// Start two-stage dictionary load immediately
loadDictionary();
