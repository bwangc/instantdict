// Instantdict — Fast offline-capable multi-language dictionary (French & Spanish <-> English)

// --- Active Dictionary State (swapped in O(1) via langCache) ---
let activeLang = 'fr';          // 'fr' | 'es'
let dict = null;
let formIndex = null;           // inflected form -> lemma(s)
let formAudio = null;           // inflected form -> audio URL
let enFrIndex = null;           // english word -> target-language word(s)

let wordList = [];
let wordNorms = [];
let wordVulgar = new Uint8Array(0);
let wordRank = new Map();
let wordNormMap = new Map();
let formNormMap = new Map();
let sortedFormNorms = [];
let sortedEnKeys = [];

let isReady = false;
let isFullReady = false;
let langMode = 'auto';          // 'auto' | 'target' | 'en'
let selectedIdx = -1;
let currentSuggestions = [];
let lastSearchMeta = null;      // { query, effectiveMode, incomplete }
let renderedEntries = new Map();// entryId -> { entry, matchedForm, lang }
let conjTooltips = new Map();   // tipId -> structured tooltip payload
let entryCounter = 0;
let tipCounter = 0;
let activeTipTarget = null;
let tipTrackRaf = 0;
let activeAudio = null;
let activeAudioBtn = null;

// Persisted storage keys
const STORAGE_DICT_LANG = 'instantdict_dict_lang_v1';
const STORAGE_SAVED = 'instantdict_saved_v1';
const STORAGE_RECENT = 'instantdict_recent_v1';
const STORAGE_LANG = 'langMode';

let savedWords = [];
let recentByLang = { fr: [], es: [] };

const VULGAR_TAGS = new Set(['vulgar', 'offensive', 'slur', 'ethnic']);
const FR_ELISION_RE = /^(l|d|j|qu|n|s|m|t|c|jusqu|lorsqu|puisqu|quoiqu)['’](.+)$/i;

const PERSON_TAGS = [
    ['first-person', 'singular'],
    ['second-person', 'singular'],
    ['third-person', 'singular'],
    ['first-person', 'plural'],
    ['second-person', 'plural'],
    ['third-person', 'plural']
];

const PERSON_META_LABELS = [
    '1st sg.', '2nd sg.', '3rd sg.', '1st pl.', '2nd pl.', '3rd pl.'
];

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

// --- Per-Language Linguistic Configs ---

const FR_TENSE_TIPS = {
    inf: { title: 'Infinitive', body: 'Base unconjugated dictionary form of the verb.', cue: 'e.g. "to speak"' },
    ppres: { title: 'Participe présent', body: 'Simultaneous actions with «en» or verbal adjective.', cue: 'e.g. "speaking / while speaking"' },
    pres: { title: 'Présent (indicatif)', body: 'Current actions, habits, and general truths.', cue: 'e.g. "I speak / I am speaking"' },
    imp: { title: 'Imparfait', body: 'Ongoing past states, habits, and background scenes.', cue: 'e.g. "I was speaking / used to speak"' },
    fut: { title: 'Futur simple', body: 'Future events, plans, and predictions.', cue: 'e.g. "I will speak"' },
    cond: { title: 'Conditionnel présent', body: 'Hypotheticals, polite requests, and future-in-the-past.', cue: 'e.g. "I would speak"' },
    subj: { title: 'Subjonctif présent', body: 'Wishes, doubt, necessity, or emotion after «que».', cue: 'e.g. "that I speak / may speak"' },
    pcomp: { title: 'Passé composé', body: 'Main spoken past tense (avoir or être + past participle).', cue: 'e.g. "I spoke / have spoken"' },
    psim: { title: 'Passé simple', body: 'Literary past tense used in novels, history, and formal prose.', cue: 'e.g. "I spoke" (literary)' },
    simp: { title: 'Subjonctif imparfait', body: 'Literary past subjunctive found in formal or classic texts.', cue: 'e.g. "that I spoke" (literary)' },
    imper: { title: 'Impératif', body: 'Direct commands and suggestions (tu, nous, vous).', cue: 'e.g. "Speak! / Let\'s speak!"' },
};

const ES_TENSE_TIPS = {
    inf: { title: 'Infinitivo', body: 'Base unconjugated dictionary form of the verb.', cue: 'e.g. "to speak"' },
    ger: { title: 'Gerundio', body: 'Ongoing actions with «estar» or simultaneous manner.', cue: 'e.g. "speaking"' },
    pres: { title: 'Presente (indicativo)', body: 'Current actions, habits, truths, and near future.', cue: 'e.g. "I speak / I am speaking"' },
    pret: { title: 'Pretérito indefinido', body: 'Completed past actions with a definite endpoint.', cue: 'e.g. "I spoke / she went"' },
    imp: { title: 'Pretérito imperfecto', body: 'Ongoing past states, habits, time/age, and background.', cue: 'e.g. "I was speaking / used to speak"' },
    fut: { title: 'Futuro simple', body: 'Future events, predictions, and present conjecture.', cue: 'e.g. "I will speak"' },
    cond: { title: 'Condicional simple', body: 'Hypotheticals, polite requests, and future-in-the-past.', cue: 'e.g. "I would speak"' },
    perf: { title: 'Pretérito perfecto compuesto', body: 'Past actions linked to the present (haber + invariant participle).', cue: 'e.g. "I have spoken"' },
    subj: { title: 'Subjuntivo presente', body: 'Wishes, doubt, emotion, advice, and uncertainty (que…).', cue: 'e.g. "that I speak / may speak"' },
    simp: { title: 'Subjuntivo imperfecto', body: 'Past/hypothetical subjunctive and si-clauses (-ra / -se).', cue: 'e.g. "if I spoke / were to speak"' },
    imper: { title: 'Imperativo afirmativo', body: 'Direct commands (tú, usted, nosotros, vosotros, ustedes; negative uses «no» + Subj).', cue: 'e.g. "Speak! / Let\'s speak!"' },
};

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

const ES_GRAMMAR_GLOSS = {
    el: { lookup: 'el', subtitle: 'article · m', gloss: 'the (m)' },
    la: { lookup: 'el', subtitle: 'article · f', gloss: 'the (f) / her' },
    los: { lookup: 'el', subtitle: 'article · m.pl', gloss: 'the (m.pl) / them' },
    las: { lookup: 'el', subtitle: 'article · f.pl', gloss: 'the (f.pl) / them' },
    un: { lookup: 'uno', subtitle: 'article · m', gloss: 'a, an (m)' },
    una: { lookup: 'uno', subtitle: 'article · f', gloss: 'a, an (f)' },
    unos: { lookup: 'uno', subtitle: 'article · m.pl', gloss: 'some (m.pl)' },
    unas: { lookup: 'uno', subtitle: 'article · f.pl', gloss: 'some (f.pl)' },
    del: { lookup: 'del', subtitle: 'de + el', gloss: 'of the, from the' },
    al: { lookup: 'al', subtitle: 'a + el', gloss: 'to the, at the' },
    de: { lookup: 'de', subtitle: 'prep', gloss: 'of, from' },
    a: { lookup: 'a', subtitle: 'prep', gloss: 'to, at' },
    en: { lookup: 'en', subtitle: 'prep', gloss: 'in, on, at' },
    y: { lookup: 'y', subtitle: 'conj', gloss: 'and' },
    o: { lookup: 'o', subtitle: 'conj', gloss: 'or' },
    que: { lookup: 'que', subtitle: 'conj/pron', gloss: 'that, which, than' },
    no: { lookup: 'no', subtitle: 'adv', gloss: 'no, not' },
    se: { lookup: 'se', subtitle: 'pron', gloss: 'oneself / passive' },
    me: { lookup: 'me', subtitle: 'pron', gloss: 'me, myself' },
    te: { lookup: 'te', subtitle: 'pron', gloss: 'you, yourself' },
    le: { lookup: 'le', subtitle: 'pron', gloss: 'to him/her/you' },
    lo: { lookup: 'lo', subtitle: 'pron', gloss: 'it, him (direct obj.)' },
    nos: { lookup: 'nos', subtitle: 'pron', gloss: 'us, ourselves' },
    es: { lookup: 'ser', matchedForm: 'es', subtitle: 'ser · 3sg pres.', gloss: 'is (to be)' },
    son: { lookup: 'ser', matchedForm: 'son', subtitle: 'ser · 3pl pres.', gloss: 'are (to be)' },
    soy: { lookup: 'ser', matchedForm: 'soy', subtitle: 'ser · 1sg pres.', gloss: 'am (to be)' },
    eres: { lookup: 'ser', matchedForm: 'eres', subtitle: 'ser · 2sg pres.', gloss: 'are (to be)' },
    fui: { lookup: 'ir', matchedForm: 'fui', subtitle: 'ir / ser · 1sg pret.', gloss: 'went / was' },
    fue: { lookup: 'ir', matchedForm: 'fue', subtitle: 'ir / ser · 3sg pret.', gloss: 'went / was' },
    está: { lookup: 'estar', matchedForm: 'está', subtitle: 'estar · 3sg pres.', gloss: 'is (state/location)' },
    están: { lookup: 'estar', matchedForm: 'están', subtitle: 'estar · 3pl pres.', gloss: 'are (state/location)' },
    estoy: { lookup: 'estar', matchedForm: 'estoy', subtitle: 'estar · 1sg pres.', gloss: 'am (state/location)' },
    estaba: { lookup: 'estar', matchedForm: 'estaba', subtitle: 'estar · 1/3sg imp.', gloss: 'was (ongoing/state)' },
    ha: { lookup: 'haber', matchedForm: 'ha', subtitle: 'haber · 3sg pres.', gloss: 'has (aux.)' },
    he: { lookup: 'haber', matchedForm: 'he', subtitle: 'haber · 1sg pres.', gloss: 'have (aux.)' },
    han: { lookup: 'haber', matchedForm: 'han', subtitle: 'haber · 3pl pres.', gloss: 'have (aux.)' },
    hay: { lookup: 'haber', matchedForm: 'hay', subtitle: 'haber · impers.', gloss: 'there is / there are' },
};

const LANG_CONFIG = {
    fr: {
        code: 'fr',
        name: 'French',
        badge: 'FR',
        diacriticRe: /[àâäçéèêëîïôöùûüÿœæ]/i,
        persons: ['je', 'tu', 'il/elle', 'nous', 'vous', 'ils/elles'],
        col0MinCh: 9,
        primaryRegion: 'FR',
        regionLabels: { FR: 'France', QC: 'Québec', CH: 'Switzerland' },
        grammarGloss: FR_GRAMMAR_GLOSS,
        tenseTips: FR_TENSE_TIPS,
        drillVerbs: [
            'être', 'avoir', 'aller', 'faire', 'pouvoir', 'vouloir', 'devoir', 'savoir',
            'venir', 'prendre', 'voir', 'dire', 'parler', 'finir', 'mettre', 'partir',
            'sortir', 'lire', 'écrire', 'boire', 'croire', 'connaître', 'vivre', 'suivre',
            'tenir', 'ouvrir', 'courir', 'recevoir', "s'en aller"
        ],
        drillTenses: [
            { id: 'all', label: 'All core' },
            { id: 'pres', label: 'Présent', tags: ['indicative', 'present'] },
            { id: 'pcomp', label: 'Passé composé', special: 'pcomp' },
            { id: 'imp', label: 'Imparfait', tags: ['indicative', 'imperfect'] },
            { id: 'fut', label: 'Futur', tags: ['indicative', 'future'] },
            { id: 'subj', label: 'Subjonctif', tags: ['subjunctive', 'present'] },
        ],
    },
    es: {
        code: 'es',
        name: 'Spanish',
        badge: 'ES',
        diacriticRe: /[áéíóúüñ¿¡]/i,
        persons: ['yo', 'tú', 'él/ella/ud.', 'nosotros', 'vosotros', 'ellos/uds.'],
        col0MinCh: 11,
        primaryRegion: 'ES',
        regionLabels: { ES: 'Spain', MX: 'Mexico', CO: 'Colombia', AR: 'Argentina', CL: 'Chile', PE: 'Peru', LATAM: 'Latin America' },
        grammarGloss: ES_GRAMMAR_GLOSS,
        tenseTips: ES_TENSE_TIPS,
        drillVerbs: [
            'ser', 'estar', 'haber', 'tener', 'ir', 'hacer', 'poder', 'querer',
            'deber', 'saber', 'venir', 'decir', 'ver', 'dar', 'poner', 'salir',
            'traer', 'hablar', 'comer', 'vivir', 'dormir', 'pensar', 'pedir',
            'seguir', 'conocer', 'sentir', 'llegar', 'buscar', 'irse', 'llamarse'
        ],
        drillTenses: [
            { id: 'all', label: 'All core' },
            { id: 'pres', label: 'Presente', tags: ['indicative', 'present'], exclude: ['vos-form'] },
            { id: 'pret', label: 'Pretérito', tags: ['indicative', 'preterite'] },
            { id: 'imp', label: 'Imperfecto', tags: ['indicative', 'imperfect'] },
            { id: 'fut', label: 'Futuro', tags: ['indicative', 'future'] },
            { id: 'subj', label: 'Subjuntivo', tags: ['subjunctive', 'present'], exclude: ['vos-form'] },
            { id: 'perf', label: 'Perfecto', special: 'perf' },
        ],
    }
};

function getLangCfg(code = activeLang) {
    return LANG_CONFIG[code] || LANG_CONFIG.fr;
}

// Per-language cache slots
function createLangSlot(code) {
    return {
        code,
        stage: 'idle', // 'idle' | 'loading1' | 'stage1' | 'loading2' | 'full' | 'error'
        dict: null,
        formIndex: null,
        formAudio: null,
        enFrIndex: null,
        wordList: [],
        wordNorms: [],
        wordVulgar: new Uint8Array(0),
        wordRank: new Map(),
        wordNormMap: new Map(),
        formNormMap: new Map(),
        sortedFormNorms: [],
        sortedEnKeys: [],
        stage1Promise: null,
        stage2Promise: null,
    };
}

const langCache = {
    fr: createLangSlot('fr'),
    es: createLangSlot('es'),
};

// DOM handles
const search = document.getElementById('search');
const result = document.getElementById('result');
const status = document.getElementById('status');
const container = document.getElementById('container');
const suggestions = document.getElementById('suggestions');
const langToggle = document.getElementById('langToggle');
const langSwitcher = document.getElementById('langSwitcher');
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
const conjTooltip = document.getElementById('conjTooltip');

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

// --- Indexing & Lazy Multi-Language Loader ---

function buildSlotIndices(slot) {
    const wordsObj = slot.dict.words;
    slot.wordList = Object.keys(wordsObj);
    const n = slot.wordList.length;
    slot.wordNorms = new Array(n);
    slot.wordVulgar = new Uint8Array(n);
    slot.wordRank = new Map();
    slot.wordNormMap = new Map();

    for (let i = 0; i < n; i++) {
        const w = slot.wordList[i];
        const norm = normalize(w);
        slot.wordNorms[i] = norm;
        slot.wordRank.set(w, i);
        if (isVulgarEntries(wordsObj[w])) slot.wordVulgar[i] = 1;
        let bucket = slot.wordNormMap.get(norm);
        if (!bucket) {
            bucket = [];
            slot.wordNormMap.set(norm, bucket);
        }
        bucket.push(w);
    }

    // Compact formNormMap: store string directly for single hits (~98%), Array only on accent collisions
    slot.formNormMap = new Map();
    if (slot.formIndex) {
        for (const f in slot.formIndex) {
            const norm = normalize(f);
            const existing = slot.formNormMap.get(norm);
            if (existing === undefined) {
                slot.formNormMap.set(norm, f);
            } else if (typeof existing === 'string') {
                slot.formNormMap.set(norm, [existing, f]);
            } else {
                existing.push(f);
            }
        }
    }
    slot.sortedFormNorms = Array.from(slot.formNormMap.keys()).sort();

    if (slot.enFrIndex && slot.sortedEnKeys.length === 0) {
        slot.sortedEnKeys = Object.keys(slot.enFrIndex).sort();
    }
}

function activateLangSlot(slot) {
    dict = slot.dict;
    formIndex = slot.formIndex;
    formAudio = slot.formAudio;
    enFrIndex = slot.enFrIndex;
    wordList = slot.wordList;
    wordNorms = slot.wordNorms;
    wordVulgar = slot.wordVulgar;
    wordRank = slot.wordRank;
    wordNormMap = slot.wordNormMap;
    formNormMap = slot.formNormMap;
    sortedFormNorms = slot.sortedFormNorms;
    sortedEnKeys = slot.sortedEnKeys;
    isReady = slot.stage === 'stage1' || slot.stage === 'loading2' || slot.stage === 'full';
    isFullReady = slot.stage === 'full';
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

function syncSwitcherUi() {
    langSwitcher.querySelectorAll('.lang-seg').forEach(btn => {
        const code = btn.dataset.dictLang;
        const isActive = code === activeLang;
        const slot = langCache[code];
        btn.classList.toggle('active', isActive);
        btn.classList.toggle('loading', slot && (slot.stage === 'loading1'));
        btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
    });
}

function syncStatusForActiveLang() {
    const slot = langCache[activeLang];
    const name = getLangCfg(activeLang).name;
    if (slot.stage === 'loading1' || slot.stage === 'idle') {
        setStatus(`Loading ${name} dictionary...`, 'loading');
    } else if (slot.stage === 'stage1' || slot.stage === 'loading2') {
        setStatus(`Ready · loading full ${name} dictionary...`, 'subtle');
    } else if (slot.stage === 'full') {
        setStatus('', '');
    } else if (slot.stage === 'error') {
        setStatus(`Failed to load ${name} dictionary`, 'error', true);
    }
}

async function ensureLangLoaded(code) {
    const slot = langCache[code];
    if (!slot) return;
    if (slot.stage === 'full') {
        if (activeLang === code) {
            activateLangSlot(slot);
            syncStatusForActiveLang();
        }
        return;
    }

    if (!slot.stage1Promise) {
        slot.stage = 'loading1';
        syncSwitcherUi();
        if (activeLang === code) syncStatusForActiveLang();

        slot.stage1Promise = (async () => {
            const [dict10k, forms10k, enData] = await Promise.all([
                fetchGzip(`data/${code}-10k.json.gz`),
                fetchGzip(`data/${code}-10k-forms.json.gz`),
                fetchGzip(`data/en-${code}.json.gz`)
            ]);
            slot.dict = dict10k;
            slot.formIndex = forms10k.forms;
            slot.enFrIndex = enData;
            buildSlotIndices(slot);
            slot.stage = 'stage1';
            syncSwitcherUi();

            if (activeLang === code) {
                activateLangSlot(slot);
                syncStatusForActiveLang();
                const q = search.value.trim();
                if (q) runQueryFromUI(q, { pushHistory: false, allowSuggestions: false });
            }

            // Hydrate Stage 2 in background
            ensureLangFull(code);
        })().catch((e) => {
            console.error(`Stage 1 load failed (${code}):`, e);
            slot.stage = 'error';
            slot.stage1Promise = null;
            syncSwitcherUi();
            if (activeLang === code) syncStatusForActiveLang();
        });
    }

    return slot.stage1Promise;
}

function ensureLangFull(code) {
    const slot = langCache[code];
    if (!slot || slot.stage === 'full' || slot.stage2Promise) return slot?.stage2Promise;
    slot.stage = 'loading2';
    if (activeLang === code) syncStatusForActiveLang();

    slot.stage2Promise = (async () => {
        const [fullDict, fullForms, audioData] = await Promise.all([
            fetchGzip(`data/${code}-dict.json.gz`),
            fetchGzip(`data/${code}-forms.json.gz`),
            fetchGzip(`data/${code}-form-audio.json.gz`).catch(() => ({}))
        ]);
        slot.dict = fullDict;
        slot.formIndex = fullForms.forms;
        slot.formAudio = audioData || {};
        buildSlotIndices(slot);
        slot.stage = 'full';

        if (activeLang === code) {
            activateLangSlot(slot);
            syncStatusForActiveLang();
            const activeQ = search.value.trim();
            if (activeQ && lastSearchMeta && lastSearchMeta.query === activeQ && lastSearchMeta.incomplete) {
                runQueryFromUI(activeQ, { pushHistory: false, allowSuggestions: false });
            } else if (activeQ && suggestions.classList.contains('visible')) {
                showSuggestions(getSuggestions(activeQ));
            }
        }
    })().catch((e) => {
        console.error(`Stage 2 load failed (${code}):`, e);
        slot.stage2Promise = null;
        if (activeLang === code) {
            setStatus(`Core 10k ${getLangCfg(code).name} dictionary ready (full unavailable)`, 'subtle');
        }
    });

    return slot.stage2Promise;
}

function switchDictionaryLanguage(code, { pushHistory = true, nextQuery = undefined, nextMode = undefined } = {}) {
    if (!LANG_CONFIG[code]) return;
    const prevEffectiveMode = lastSearchMeta?.effectiveMode || null;
    const prevQuery = search.value.trim();
    const changed = code !== activeLang;

    activeLang = code;
    try { localStorage.setItem(STORAGE_DICT_LANG, activeLang); } catch (_) {}

    if (activeAudio) {
        activeAudio.pause();
        activeAudio = null;
    }
    hideConjTooltip();
    hideSuggestions();
    renderedEntries.clear();
    conjTooltips.clear();

    if (nextMode !== undefined) setLangMode(nextMode);
    else setLangMode(langMode); // refresh toggle label + placeholder for new language

    syncSwitcherUi();
    renderRecentBar();

    const slot = langCache[code];
    activateLangSlot(slot);
    syncStatusForActiveLang();

    const applyPostSwitchQuery = () => {
        if (activeLang !== code) return;
        if (nextQuery !== undefined) {
            search.value = nextQuery;
            syncClearButton();
            if (nextQuery) runQueryFromUI(nextQuery, { pushHistory, allowSuggestions: false });
            else {
                result.innerHTML = '';
                lastSearchMeta = null;
                container.classList.remove('has-results');
                updateUrl('', langMode, pushHistory);
            }
            return;
        }

        if (!changed) return;

        // If user searched an English word (or a cognate valid in the new language), seamlessly translate it!
        if (prevQuery && (langMode === 'en' || prevEffectiveMode === 'en' || findAllWords(prevQuery).length > 0 || findAllForms(prevQuery).length > 0)) {
            runQueryFromUI(prevQuery, { pushHistory, allowSuggestions: false });
        } else {
            resetToHome(pushHistory);
        }
    };

    if (slot.stage === 'stage1' || slot.stage === 'loading2' || slot.stage === 'full') {
        applyPostSwitchQuery();
    } else {
        result.innerHTML = '';
        lastSearchMeta = null;
        if (nextQuery !== undefined) {
            search.value = nextQuery;
            syncClearButton();
        } else if (changed && prevQuery && langMode !== 'en' && prevEffectiveMode !== 'en') {
            search.value = '';
            syncClearButton();
            container.classList.remove('has-results');
        }
        updateUrl(search.value.trim(), langMode, pushHistory);
        ensureLangLoaded(code).then(() => {
            if (activeLang === code && isReady) applyPostSwitchQuery();
        });
    }
}

// --- Persistence & URL Routing ---

function loadPersistedState() {
    try {
        const rawSaved = JSON.parse(localStorage.getItem(STORAGE_SAVED) || '[]');
        savedWords = Array.isArray(rawSaved)
            ? rawSaved.map(item => ({ ...item, lang: item.lang === 'es' ? 'es' : 'fr' }))
            : [];
    } catch (_) { savedWords = []; }

    try {
        const rawRecent = JSON.parse(localStorage.getItem(STORAGE_RECENT) || 'null');
        if (Array.isArray(rawRecent)) {
            // Migrate legacy flat French recent array
            recentByLang = { fr: rawRecent.slice(0, 8), es: [] };
        } else if (rawRecent && typeof rawRecent === 'object') {
            recentByLang = {
                fr: Array.isArray(rawRecent.fr) ? rawRecent.fr.slice(0, 8) : [],
                es: Array.isArray(rawRecent.es) ? rawRecent.es.slice(0, 8) : [],
            };
        }
    } catch (_) { recentByLang = { fr: [], es: [] }; }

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

function isWordSaved(word, lang = activeLang) {
    const key = word.toLowerCase();
    return savedWords.some(item => (item.lang || 'fr') === lang && item.word.toLowerCase() === key);
}

function toggleSaveEntry(entry, lang = activeLang) {
    const key = entry.word.toLowerCase();
    const idx = savedWords.findIndex(item => (item.lang || 'fr') === lang && item.word.toLowerCase() === key);
    if (idx >= 0) {
        savedWords.splice(idx, 1);
    } else {
        const firstSense = entry.senses?.[0];
        const firstEx = firstSense?.examples?.[0];
        savedWords.unshift({
            lang,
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
    const savedNow = isWordSaved(entry.word, lang);
    result.querySelectorAll('[data-action="toggle-star"]').forEach(btn => {
        if ((btn.dataset.word || '').toLowerCase() === key && (btn.dataset.lang || activeLang) === lang) {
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
    const list = recentByLang[activeLang] || [];
    const filtered = list.filter(r => r.query.toLowerCase() !== clean.toLowerCase());
    filtered.unshift({ query: clean, mode: mode || langMode });
    if (filtered.length > 8) filtered.length = 8;
    recentByLang[activeLang] = filtered;
    try { localStorage.setItem(STORAGE_RECENT, JSON.stringify(recentByLang)); } catch (_) {}
    renderRecentBar();
}

function renderRecentBar() {
    const list = recentByLang[activeLang] || [];
    if (list.length === 0) {
        recentBar.innerHTML = '';
        return;
    }
    let html = '<span class="recent-label">Recent:</span>';
    for (const item of list) {
        html += `<button type="button" class="recent-chip" data-recent-q="${escapeHtml(item.query)}">${escapeHtml(item.query)}</button>`;
    }
    html += '<button type="button" class="recent-clear" id="clearRecentBtn" title="Clear recent searches">clear</button>';
    recentBar.innerHTML = html;
}

function serializeLangModeParam(mode, dictLang = activeLang) {
    if (mode === 'en') return 'en';
    if (mode === 'target' || mode === 'fr' || mode === 'es') return dictLang;
    return '';
}

function updateUrl(query, mode, push = false) {
    const url = new URL(window.location.href);
    if (activeLang === 'es') url.searchParams.set('l', 'es');
    else url.searchParams.delete('l');

    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');

    const serialized = serializeLangModeParam(mode, activeLang);
    if (serialized) url.searchParams.set('lang', serialized);
    else url.searchParams.delete('lang');

    const next = url.pathname + url.search + url.hash;
    const current = window.location.pathname + window.location.search + window.location.hash;
    if (next === current) return;
    if (push) history.pushState({ l: activeLang, q: query, lang: mode }, '', next);
    else history.replaceState({ l: activeLang, q: query, lang: mode }, '', next);
}

function syncClearButton() {
    clearBtn.classList.toggle('visible', search.value.length > 0);
}

function resetToHome(pushHistory = true) {
    search.value = '';
    syncClearButton();
    hideSuggestions();
    hideConjTooltip();
    result.innerHTML = '';
    renderedEntries.clear();
    conjTooltips.clear();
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
    const hit = formNormMap.get(normalize(query));
    if (!hit) return [];
    return typeof hit === 'string' ? [hit] : hit;
}

function bestFrRank(targetList) {
    if (!targetList || targetList.length === 0) return 1e9;
    let best = 1e9;
    for (let i = 0; i < Math.min(3, targetList.length); i++) {
        const r = wordRank.has(targetList[i]) ? wordRank.get(targetList[i]) : 1e9;
        if (r < best) best = r;
    }
    return best;
}

function getTargetQueryBestRank(query) {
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
    return nonSelf.slice(0, 3).some(w => (wordRank.has(w) ? wordRank.get(w) : 1e9) < 5000);
}

function classifyAutoQuery(query) {
    const trimmed = query.trim();
    const hasSpace = /\s/.test(trimmed);
    const cfg = getLangCfg();

    const targetWords = findAllWords(trimmed);
    const targetForms = findAllForms(trimmed);
    const hasTargetDirect = targetWords.length > 0;
    const hasTarget = hasTargetDirect || targetForms.length > 0;

    if (hasSpace) {
        if (hasTargetDirect) return { mode: 'target', alt: null };
        if (/^to\s+[a-z]+$/i.test(trimmed)) {
            const enRes = resolveEnglishQuery(trimmed);
            if (enRes) return { mode: 'en', alt: null };
        }
        const tokens = tokenizeSentence(trimmed);
        if (tokens.length >= 2) {
            const resolvedCount = tokens.filter(t => resolveSentenceToken(t).found).length;
            if (resolvedCount >= 2 || (tokens.length === 2 && resolvedCount >= 1)) {
                return { mode: 'sentence', alt: null };
            }
        }
        return { mode: 'target', alt: null };
    }

    if (cfg.diacriticRe.test(trimmed) && hasTarget) {
        return { mode: 'target', alt: null };
    }

    const enRes = resolveEnglishQuery(trimmed);
    const hasEn = !!(enRes && enRes.results.length > 0);

    if (hasTarget && !hasEn) return { mode: 'target', alt: null };
    if (hasEn && !hasTarget) return { mode: 'en', alt: null };
    if (!hasTarget && !hasEn) return { mode: 'target', alt: null };

    const targetRank = getTargetQueryBestRank(trimmed);
    const enTop1Rank = wordRank.has(enRes.results[0]) ? wordRank.get(enRes.results[0]) : 1e9;

    if (targetRank < 2500) {
        const alt = hasMeaningfulEnglishAlt(trimmed, enRes)
            ? { lang: 'en', preview: enRes.results.filter(w => normalize(w) !== normalize(trimmed)).slice(0, 3) }
            : null;
        return { mode: 'target', alt };
    }

    if (enTop1Rank < targetRank) {
        const previewKey = targetWords[0] || formIndex?.[targetForms[0]]?.[0];
        const entry = previewKey ? dict.words[previewKey]?.[0] : null;
        const alt = entry && !isAltOrNonstandard(entry)
            ? { lang: 'target', word: entry.word, pos: entry.pos, gloss: entry.senses?.[0]?.gloss || '' }
            : null;
        return { mode: 'en', alt };
    }

    const alt = hasMeaningfulEnglishAlt(trimmed, enRes)
        ? { lang: 'en', preview: enRes.results.filter(w => normalize(w) !== normalize(trimmed)).slice(0, 3) }
        : null;
    return { mode: 'target', alt };
}

// --- Rendering Helpers ---

function renderFrequencyBadge(word) {
    const rank = wordRank.get(word.toLowerCase());
    if (rank === undefined) return '';
    const langName = getLangCfg().name;
    if (rank < 500) return `<span class="freq-badge tier-core" title="Among the 500 most common ${langName} words">Top 500</span>`;
    if (rank < 2000) return `<span class="freq-badge tier-common" title="Among the 2,000 most common ${langName} words">Top 2k</span>`;
    if (rank < 5000) return `<span class="freq-badge tier-mid" title="Among the 5,000 most common ${langName} words">Top 5k</span>`;
    if (rank < 10000) return `<span class="freq-badge tier-mid" title="Among the 10,000 most common ${langName} words">Top 10k</span>`;
    return '';
}

function formatInflectionTag(tags) {
    if (!tags || tags.length === 0) return '';
    const s = new Set(tags);
    const parts = [];
    if (s.has('comparative')) return 'comp.';
    const bothGenders = s.has('m') && s.has('f');
    if (!bothGenders) {
        if (s.has('m')) parts.push('m');
        if (s.has('f')) parts.push('f');
    }
    if (s.has('plural')) parts.push('pl');
    else if (s.has('singular') && s.has('before-vowel')) parts.push('sg');
    if (s.has('before-vowel')) parts.push('(vowel)');
    return parts.join('.');
}

function renderInflections(entry) {
    if (entry.pos !== 'noun' && entry.pos !== 'adj') return '';
    if (!entry.forms || entry.forms.length === 0) return '';

    const skipTags = new Set(['alternative', 'nonstandard', 'obsolete', 'archaic', 'dated', 'rare', 'misspelling', 'diminutive', 'augmentative', 'superlative']);
    const items = [];
    const seen = new Set();

    for (const f of entry.forms) {
        const form = (f.form || '').trim();
        const tags = f.tags || [];
        if (!form || form === '-') continue;
        if (tags.some(t => skipTags.has(t))) continue;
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

function renderClickableExample(text) {
    if (!text) return '';
    const tokenRe = /([a-zA-ZÀ-ÖØ-öø-ÿœæŒÆ]+(?:['’-][a-zA-ZÀ-ÖØ-öø-ÿœæŒÆ]+)*)/g;
    let out = '';
    let lastIdx = 0;
    let m;

    const wrapToken = (tok) => {
        const low = tok.toLowerCase();
        if (dict?.words?.[low]) {
            return `<span class="ex-word" data-action="lookup-target" data-word="${escapeHtml(tok)}">${escapeHtml(tok)}</span>`;
        }
        if (activeLang === 'fr') {
            const elision = tok.match(FR_ELISION_RE);
            if (elision) {
                const pre = tok.slice(0, elision[1].length + 1);
                const rest = elision[2];
                return `<span class="ex-word" data-action="lookup-target" data-word="${escapeHtml(pre.replace('’', "'"))}">${escapeHtml(pre)}</span><span class="ex-word" data-action="lookup-target" data-word="${escapeHtml(rest)}">${escapeHtml(rest)}</span>`;
            }
        }
        return `<span class="ex-word" data-action="lookup-target" data-word="${escapeHtml(tok)}">${escapeHtml(tok)}</span>`;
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
            html += `<button type="button" class="lex-chip${g.cls}" data-action="lookup-target" data-word="${escapeHtml(w)}"${hiddenAttr}>${escapeHtml(w)}</button>`;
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
    const cfg = getLangCfg();
    if (entry.audio) {
        if (entry.ra && Object.keys(entry.ra).length > 0) {
            const primaryCode = entry.audioRegion || cfg.primaryRegion;
            const primaryLabel = cfg.regionLabels[primaryCode] || primaryCode;
            let html = `<button type="button" class="audio-btn region-btn" data-action="play-audio" data-audio="${escapeHtml(entry.audio)}" title="${escapeHtml(primaryLabel)} pronunciation">&#9658; ${escapeHtml(primaryCode)}</button>`;
            for (const [region, url] of Object.entries(entry.ra)) {
                const label = cfg.regionLabels[region] || region;
                html += `<button type="button" class="audio-btn region-btn" data-action="play-audio" data-audio="${escapeHtml(url)}" title="${escapeHtml(label)} pronunciation">&#9658; ${escapeHtml(region)}</button>`;
            }
            return html;
        }
        return `<button type="button" class="audio-btn" data-action="play-audio" data-audio="${escapeHtml(entry.audio)}">&#9658; Play</button>`;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const bcp47 = activeLang === 'es' ? 'es-ES' : 'fr-FR';
        return `<button type="button" class="audio-btn" data-action="speak-tts" data-text="${escapeHtml(entry.word)}" data-bcp47="${bcp47}" title="Pronounce via browser speech synthesis">&#9658; Play</button>`;
    }
    return '';
}

function hasConjugatableForms(entry) {
    if (entry.pos !== 'verb' || !entry.forms || entry.forms.length === 0) return false;
    return entry.forms.some(f => {
        const tags = f.tags || [];
        return tags.includes('indicative') || tags.includes('subjunctive') || tags.includes('imperative');
    });
}

function renderEntry(entry, { clickableWord = false, matchedForm = null } = {}) {
    const entryId = 'entry-' + (++entryCounter);
    const lang = activeLang;
    renderedEntries.set(entryId, { entry, matchedForm, lang });

    const saved = isWordSaved(entry.word, lang);
    const langName = getLangCfg(lang).name;
    const wordHtml = clickableWord
        ? `<span class="word word-link" data-action="lookup-target" data-word="${escapeHtml(entry.word)}" title="View full ${langName} entry">${escapeHtml(entry.word)}</span>`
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
    if (hasConjugatableForms(entry)) {
        html += `<button type="button" class="conjugate-btn" data-action="toggle-conjugation" data-entry-id="${entryId}" aria-expanded="false">Conjugate</button>`;
    }
    html += `</span>`;
    html += `<button type="button" class="star-btn${saved ? ' starred' : ''}" data-action="toggle-star" data-entry-id="${entryId}" data-word="${escapeHtml(entry.word)}" data-lang="${lang}" aria-label="${saved ? 'Remove from saved' : 'Save word'}" aria-pressed="${saved ? 'true' : 'false'}" title="Save word (s)">${saved ? '★' : '☆'}</button>`;
    html += `</div>`;

    html += renderInflections(entry);

    if (entry.senses) {
        for (const sense of entry.senses) {
            html += `<div class="sense">`;
            if (sense.tags && sense.tags.length > 0) {
                let displayTags = sense.tags;
                if (entry.pos === 'noun' && entry.gender) {
                    const hasBothGenders = sense.tags.includes('m') && sense.tags.includes('f');
                    if (!hasBothGenders) displayTags = sense.tags.filter(t => t !== entry.gender);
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
            for (let i = 1; i < paras.length - 1; i++) html += `<p>${escapeHtml(paras[i])}</p>`;
            html += `<p>${escapeHtml(paras[paras.length - 1])}<button type="button" id="${etymId}-btn2" class="etymology-toggle" style="display:none" data-action="toggle-etym" data-etym-id="${etymId}" aria-label="Collapse etymology">&#9650;</button></p>`;
            html += `</div></div>`;
        } else if (paras.length === 1) {
            html += `<div class="etymology"><div class="etymology-text"><p>${escapeHtml(paras[0])}</p></div></div>`;
        }
    }

    html += `</div>`;
    return html;
}

// --- Sentence Breakdown (Interlinear Gloss — FR & ES) ---

function tokenizeSentence(sentence) {
    const rawTokens = sentence.match(/[a-zA-ZÀ-ÖØ-öø-ÿœæŒÆ]+(?:['’-][a-zA-ZÀ-ÖØ-öø-ÿœæŒÆ]+)*/g) || [];
    const tokens = [];
    for (const raw of rawTokens) {
        const low = raw.toLowerCase().replace(/’/g, "'");
        if (dict?.words?.[low] || formIndex?.[low]) {
            tokens.push(raw);
            continue;
        }
        if (activeLang === 'fr') {
            const elision = raw.match(FR_ELISION_RE);
            if (elision) {
                tokens.push(raw.slice(0, elision[1].length + 1).replace('’', "'"));
                tokens.push(elision[2]);
                continue;
            }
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

function formatCompactGramTags(tags) {
    if (!tags || tags.length === 0) return '';
    const s = new Set(tags);
    const parts = [];
    const person = s.has('first-person') ? '1' : s.has('second-person') ? '2' : s.has('third-person') ? '3' : '';
    const num = s.has('singular') ? 'sg' : s.has('plural') ? 'pl' : '';
    if (person || num) parts.push(person + num);
    if (s.has('gerund')) parts.push('gerund');
    else if (s.has('participle') && s.has('past')) parts.push('past part.');
    else if (s.has('participle') && s.has('present')) parts.push('pres. part.');
    else if (s.has('preterite')) parts.push('pret.');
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
    const gramMap = getLangCfg().grammarGloss;

    const gram = gramMap[low];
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

    const directKeys = findAllWords(low);
    const stdDirect = directKeys.find(k => dict.words[k]?.some(e => !isAltOrNonstandard(e)));
    const exactDirect = directKeys.includes(low) && dict.words[low]?.some(e => !isAltOrNonstandard(e)) ? low : stdDirect;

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

    hideConjTooltip();
    renderedEntries.clear();
    conjTooltips.clear();
    container.classList.add('has-results');
    updateUrl(sentence, langMode, pushHistory);
    if (pushHistory) recordRecentSearch(sentence, 'auto');

    const tokens = tokenizeSentence(sentence);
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

    const firstInteresting = analyses.findIndex(a => a.found && dict.words[a.lookupKey]?.[0]?.pos && !['det', 'prep', 'pron', 'conj', 'article', 'particle', 'adv'].includes(dict.words[a.lookupKey][0].pos));
    const pickIdx = firstInteresting >= 0 ? firstInteresting : analyses.findIndex(a => a.found);
    if (pickIdx >= 0) {
        inspectSentenceToken(pickIdx, analyses[pickIdx].lookupKey, analyses[pickIdx].matchedForm);
    }

    lastSearchMeta = { query: sentence, effectiveMode: 'sentence', incomplete: !isFullReady && resolvedCount < analyses.length };
}

function inspectSentenceToken(tileIdx, lookupKey, matchedForm) {
    hideConjTooltip();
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
    const cfg = getLangCfg();
    if (alt.lang === 'en') {
        return `<div class="alt-lang-banner"><span>Also in English: <strong>"${escapeHtml(query)}"</strong> → ${escapeHtml(alt.preview.join(', '))}</span><button type="button" class="alt-lang-btn" data-action="force-en" data-query="${escapeHtml(query)}">View EN→${cfg.badge}</button></div>`;
    }
    if (alt.lang === 'target') {
        const glossShort = shortenGloss(alt.gloss);
        return `<div class="alt-lang-banner"><span>Also in ${cfg.name}: <strong>${escapeHtml(alt.word)}</strong> <em>${escapeHtml(alt.pos)}</em>${glossShort ? ' — ' + escapeHtml(glossShort) : ''}</span><button type="button" class="alt-lang-btn" data-action="force-target" data-query="${escapeHtml(query)}">View ${cfg.badge}→EN</button></div>`;
    }
    return '';
}

function doSearch(query, { pushHistory = false, altBanner = null, urlLang = null } = {}) {
    if (!isReady || !query) {
        hideConjTooltip();
        result.innerHTML = '';
        renderedEntries.clear();
        conjTooltips.clear();
        lastSearchMeta = null;
        container.classList.remove('has-results');
        return;
    }

    hideConjTooltip();
    renderedEntries.clear();
    conjTooltips.clear();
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
        lastSearchMeta = { query, effectiveMode: 'target', incomplete: needsFormAudio };
    } else if (!isFullReady) {
        result.innerHTML = `<div class="no-results">Searching full ${getLangCfg().name} dictionary for "${escapeHtml(query)}"...</div>`;
        lastSearchMeta = { query, effectiveMode: 'target', incomplete: true };
    } else {
        result.innerHTML = `<div class="no-results">No results for "${escapeHtml(query)}"</div>`;
        lastSearchMeta = { query, effectiveMode: 'target', incomplete: false };
    }
}

function doEnSearch(query, { pushHistory = false, altBanner = null, urlLang = null } = {}) {
    if (!isReady || !query || !enFrIndex) {
        hideConjTooltip();
        result.innerHTML = '';
        renderedEntries.clear();
        conjTooltips.clear();
        lastSearchMeta = null;
        container.classList.remove('has-results');
        return;
    }

    hideConjTooltip();
    renderedEntries.clear();
    conjTooltips.clear();
    container.classList.add('has-results');
    updateUrl(query, urlLang ?? langMode, pushHistory);
    if (pushHistory) recordRecentSearch(query, urlLang ?? langMode);

    const resolved = resolveEnglishQuery(query);
    if (resolved && resolved.results.length > 0) {
        const targetWords = resolved.results;
        const entries = [];
        let missingCount = 0;
        for (const tw of targetWords) {
            if (dict.words[tw]) {
                for (const entry of dict.words[tw]) entries.push(entry);
            } else {
                missingCount++;
            }
        }

        if (entries.length > 0) {
            const stemBadge = resolved.stemmedFrom && resolved.matched !== query.toLowerCase()
                ? `<span class="stem-note">(→ ${escapeHtml(resolved.matched)})</span>`
                : '';
            const pills = targetWords.map(w =>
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
            result.innerHTML = `<div class="no-results">Loading full ${getLangCfg().name} dictionary entries for "${escapeHtml(query)}"...</div>`;
            lastSearchMeta = { query, effectiveMode: 'en', incomplete: true };
        } else {
            result.innerHTML = `<div class="no-results">No ${getLangCfg().name} entries found for "${escapeHtml(query)}"</div>`;
            lastSearchMeta = { query, effectiveMode: 'en', incomplete: false };
        }
    } else {
        result.innerHTML = `<div class="no-results">No results for "${escapeHtml(query)}"</div>`;
        lastSearchMeta = { query, effectiveMode: 'en', incomplete: false };
    }
}

// --- Audio & Etymology ---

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

function speakTts(text, bcp47, btn) {
    if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (activeAudio) { activeAudio.pause(); activeAudio = null; }
    if (activeAudioBtn) { activeAudioBtn.classList.remove('playing'); activeAudioBtn = null; }
    try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text);
        utt.lang = bcp47 || 'es-ES';
        utt.rate = 0.92;
        activeAudioBtn = btn || null;
        if (btn) btn.classList.add('playing');
        const clear = () => {
            if (btn) btn.classList.remove('playing');
            if (activeAudioBtn === btn) activeAudioBtn = null;
        };
        utt.onend = clear;
        utt.onerror = clear;
        window.speechSynthesis.speak(utt);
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

// --- Instant Conjugation Explanation Portal Tooltip ---

function registerTip(payload) {
    const id = 'ct-' + (++tipCounter);
    conjTooltips.set(id, payload);
    return id;
}

function renderTipHtml(tip) {
    let html = '';
    if (tip.kind === 'header') {
        html += `<div class="tip-head"><span class="tip-title">${escapeHtml(tip.title)}</span>${tip.ipa ? `<span class="tip-ipa">${escapeHtml(tip.ipa)}</span>` : ''}</div>`;
        if (tip.meta) html += `<div class="tip-meta">${escapeHtml(tip.meta)}</div>`;
        if (tip.body) html += `<div class="tip-body">${escapeHtml(tip.body)}</div>`;
        if (tip.cue) html += `<div class="tip-cue">${escapeHtml(tip.cue)}</div>`;
        if (tip.reason) {
            html += `<div class="tip-reason ${tip.isIrregular ? 'irregular' : 'regular'}">${escapeHtml(tip.reason)}</div>`;
        }
        return html;
    }

    // Form cell tooltip
    html += `<div class="tip-head">`;
    if (tip.pronoun) html += `<span class="tip-pronoun">${escapeHtml(tip.pronoun)}</span>`;
    html += `<span class="tip-form">${escapeHtml(tip.form)}</span>`;
    if (tip.ipa) html += `<span class="tip-ipa">${escapeHtml(tip.ipa)}</span>`;
    html += `</div>`;
    if (tip.meta) html += `<div class="tip-meta">${escapeHtml(tip.meta)}</div>`;
    if (tip.reason) {
        html += `<div class="tip-reason ${tip.isIrregular ? 'irregular' : 'regular'}">${escapeHtml(tip.reason)}</div>`;
    }
    if (tip.extra) html += `<div class="tip-extra">${escapeHtml(tip.extra)}</div>`;
    if (tip.hasAudio) html += `<div class="tip-audio">&#9656; Click to listen</div>`;
    return html;
}

function stopTipTracking() {
    if (tipTrackRaf) {
        cancelAnimationFrame(tipTrackRaf);
        tipTrackRaf = 0;
    }
}

function positionConjTooltip(targetEl = activeTipTarget) {
    if (!targetEl || !targetEl.isConnected) return;
    const tipWidth = conjTooltip.offsetWidth;
    const tipHeight = conjTooltip.offsetHeight;
    const rect = targetEl.getBoundingClientRect();
    const pad = 12;
    const gap = 12;

    let top = rect.top - tipHeight - gap;
    let below = false;
    if (top < pad) {
        top = rect.bottom + gap;
        below = true;
    }
    const center = rect.left + rect.width / 2;
    let left = center - tipWidth / 2;
    left = Math.max(pad, Math.min(left, window.innerWidth - tipWidth - pad));
    const arrowX = Math.max(14, Math.min(center - left, tipWidth - 14));

    conjTooltip.style.left = `${Math.round(left)}px`;
    conjTooltip.style.top = `${Math.round(top)}px`;
    conjTooltip.style.setProperty('--arrow-x', `${Math.round(arrowX)}px`);
    conjTooltip.classList.toggle('below', below);
}

function trackTipDuringTransition() {
    stopTipTracking();
    const isAnimating = () =>
        typeof container.getAnimations === 'function' &&
        container.getAnimations().some(a => a.playState === 'running');
    if (!activeTipTarget || !isAnimating()) return;
    const step = () => {
        tipTrackRaf = 0;
        if (!activeTipTarget || !activeTipTarget.isConnected) return;
        positionConjTooltip(activeTipTarget);
        if (isAnimating()) {
            tipTrackRaf = requestAnimationFrame(step);
        }
    };
    tipTrackRaf = requestAnimationFrame(step);
}

function showConjTooltip(targetEl) {
    const tipId = targetEl?.dataset?.tipId;
    if (!tipId) return;
    const tip = conjTooltips.get(tipId);
    if (!tip) return;

    if (activeTipTarget && activeTipTarget !== targetEl) {
        activeTipTarget.removeAttribute('aria-describedby');
    }
    activeTipTarget = targetEl;
    targetEl.setAttribute('aria-describedby', 'conjTooltip');

    conjTooltip.innerHTML = renderTipHtml(tip);
    conjTooltip.classList.remove('below', 'visible');
    conjTooltip.setAttribute('aria-hidden', 'false');

    // Measure off-frame then clamp inside viewport
    conjTooltip.style.left = '-9999px';
    conjTooltip.style.top = '-9999px';
    positionConjTooltip(targetEl);
    conjTooltip.classList.add('visible');
    trackTipDuringTransition();
}

function hideConjTooltip() {
    stopTipTracking();
    if (activeTipTarget) {
        activeTipTarget.removeAttribute('aria-describedby');
        activeTipTarget = null;
    }
    conjTooltip.classList.remove('visible');
    conjTooltip.setAttribute('aria-hidden', 'true');
}

function syncTableScrollHints(outerEl) {
    if (!outerEl) return;
    const wrap = outerEl.querySelector('.conjugation-tables-wrap');
    if (!wrap) return;
    const maxScroll = wrap.scrollWidth - wrap.clientWidth;
    const isScrollable = maxScroll > 2;
    outerEl.classList.toggle('is-scrollable', isScrollable);
    outerEl.classList.toggle('has-overflow-left', isScrollable && wrap.scrollLeft > 2);
    outerEl.classList.toggle('has-overflow-right', isScrollable && wrap.scrollLeft < maxScroll - 2);
}

// --- French Conjugation Engine + Explanations ---

function splitFrPronominalPrefix(form) {
    const m = form.match(/^((?:m'en |t'en |s'en |nous en |vous en |me |te |se |nous |vous |m'|t'|s'))(.*)$/i);
    if (m) return { prefix: m[1], verb: m[2] };
    return { prefix: '', verb: form };
}

function splitFrImperativeSuffix(form) {
    const m = form.match(/^(.*)(-(?:t'en|nous-en|vous-en|toi|nous|vous))$/i);
    if (m) return { verb: m[1], suffix: m[2] };
    return { verb: form, suffix: '' };
}

function computeFrPasseCompose(entry) {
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

function explainFrForm(verbCore, naive, baseVerb, group) {
    if (!naive) return { isIrregular: false, reason: 'Standard conjugation' };
    const low = verbCore.toLowerCase();
    const naiveLow = naive.toLowerCase();
    if (low === naiveLow) {
        return { isIrregular: false, reason: `Regular -${group} ending` };
    }
    if (normalize(low) === normalize(naiveLow)) {
        return { isIrregular: true, reason: `Stem accent shift (regular -${group}: «${naive}»)` };
    }
    if (baseVerb.endsWith('ger') && low === naiveLow.replace(/g([aoâ])/, 'ge$1')) {
        return { isIrregular: true, reason: `Spelling change g→ge to keep soft g (regular: «${naive}»)` };
    }
    if (baseVerb.endsWith('cer') && low === naiveLow.replace(/c([aoâ])/, 'ç$1')) {
        return { isIrregular: true, reason: `Spelling change c→ç to keep soft c (regular: «${naive}»)` };
    }
    if (/([lt])\1e/.test(low) && low.replace(/([lt])\1/, '$1') === naiveLow) {
        return { isIrregular: true, reason: `Doubled stem consonant (regular -${group}: «${naive}»)` };
    }
    if (baseVerb.endsWith('yer') && low.replace('i', 'y') === naiveLow) {
        return { isIrregular: true, reason: `Spelling change y→i before mute e (regular: «${naive}»)` };
    }
    return { isIrregular: true, reason: `Irregular (regular -${group} would be «${naive}»)` };
}

function formatFrPronoun(personIdx, form) {
    if (personIdx === 0 && /^[aeiouhâàéèêëîïôùûœ]/i.test(form)) return "j'";
    return LANG_CONFIG.fr.persons[personIdx];
}

function buildFrConjugationTables(entry, matchedForm = null) {
    const forms = entry.forms;
    const word = entry.word;
    const persons = LANG_CONFIG.fr.persons;
    const tips = FR_TENSE_TIPS;
    const matchedNorm = matchedForm ? normalize(matchedForm) : null;

    const isSenVerb = word.startsWith("s'en ");
    const isSeSpaceVerb = !isSenVerb && word.startsWith('se ');
    const isSApostropheVerb = !isSenVerb && word.startsWith("s'");
    const isPronominal = isSenVerb || isSeSpaceVerb || isSApostropheVerb;
    const baseVerb = isSenVerb ? word.slice(5) : isSeSpaceVerb ? word.slice(3) : isSApostropheVerb ? word.slice(2) : word;
    const group = baseVerb.endsWith('er') ? 'er' : baseVerb.endsWith('ir') ? 'ir' : baseVerb.endsWith('re') ? 're' : null;

    function getNaiveForm(tenseKey, personIdx) {
        if (!group) return null;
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
        return endings[group][tenseKey] ? stem + endings[group][tenseKey][personIdx] : null;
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

    function renderFormInner(form, isIrregular) {
        if (form === '—') return '—';
        if (!isIrregular) return escapeHtml(form);
        if (isPronominal) {
            const { prefix, verb } = splitFrPronominalPrefix(form);
            if (prefix && verb) return `${escapeHtml(prefix)}<span class="irregular">${escapeHtml(verb)}</span>`;
        }
        return `<span class="irregular">${escapeHtml(form)}</span>`;
    }

    const presentPart = forms.find(f => f.tags?.includes('participle') && f.tags?.includes('present'));
    const pcInfo = computeFrPasseCompose(entry);
    const pp = pcInfo.pp;
    const usesEtre = pcInfo.usesEtre;
    const passeCompose = pcInfo.forms;

    const naivePP = group === 'er' ? baseVerb.slice(0, -2) + 'é'
        : group === 'ir' ? baseVerb.slice(0, -2) + 'i'
        : group === 're' ? baseVerb.slice(0, -2) + 'u' : null;
    const ppIrr = !!(pp && pp !== '—' && naivePP && pp !== naivePP);

    const presentPartForm = presentPart?.form || '—';
    const naivePPart = group === 'er' ? baseVerb.slice(0, -2) + 'ant'
        : group === 'ir' ? baseVerb.slice(0, -2) + 'issant'
        : group === 're' ? baseVerb.slice(0, -2) + 'ant' : null;
    const pPartCore = isPronominal ? splitFrPronominalPrefix(presentPartForm).verb : presentPartForm;
    const pPartIrr = !!(presentPartForm !== '—' && naivePPart && pPartCore.toLowerCase() !== naivePPart.toLowerCase());

    let anyAudioInTable = false;

    function renderHeaderTh(label, tipKey, extraCls = '', customTip = null) {
        const base = customTip || tips[tipKey];
        const tipId = registerTip({ kind: 'header', ...base });
        const cls = ['conj-th-tip', extraCls].filter(Boolean).join(' ');
        return `<th class="${cls}" data-tip-id="${tipId}" tabindex="0">${label}</th>`;
    }

    function renderFormCell(fObj, innerHtml, { pronoun, meta, reason, isIrregular, extra = null }) {
        const rawForm = fObj?.form || '—';
        if (rawForm === '—') return '<td>—</td>';
        const ipa = fObj.ipa || '';
        const audioUrl = formAudio?.[rawForm.toLowerCase()] || null;
        if (audioUrl) anyAudioInTable = true;

        const isMatched = matchedNorm && normalize(rawForm) === matchedNorm;
        const classes = ['conj-cell'];
        if (audioUrl) classes.push('has-audio');
        if (isMatched) classes.push('matched-form');

        const tipId = registerTip({
            kind: 'cell',
            pronoun,
            form: rawForm,
            ipa,
            meta,
            reason,
            isIrregular,
            extra,
            hasAudio: !!audioUrl
        });
        const ipaAttr = ipa ? ` data-ipa="${escapeHtml(ipa)}"` : '';
        const audioAttr = audioUrl ? ` data-action="play-audio" data-audio="${escapeHtml(audioUrl)}"` : '';
        return `<td class="${classes.join(' ')}" data-tip-id="${tipId}" tabindex="0"${ipaAttr}${audioAttr}>${innerHtml}</td>`;
    }

    const mainTenses = [
        { tags: ['indicative', 'present'], name: 'Prés', key: 'pres' },
        { tags: ['indicative', 'imperfect'], name: 'Imp', key: 'imp' },
        { tags: ['indicative', 'future'], name: 'Fut', key: 'fut' },
        { tags: ['conditional'], name: 'Cond', key: 'cond' },
        { tags: ['subjunctive', 'present'], name: 'Subj', key: 'subj' },
    ];

    const col0Ch = Math.max(LANG_CONFIG.fr.col0MinCh, Math.min(16, Math.max(word.length, presentPartForm.length)));

    let html = '<div class="conjugation-tables-outer"><div class="conjugation-tables-wrap">';
    html += `<div class="conjugation-tables" style="--conj-col0-ch: ${col0Ch}">`;

    // Table 1
    const infMeta = isPronominal ? `Pronominal${group ? ' · -' + group : ''}` : group ? `-${group} verb` : 'French verb';
    html += '<table><colgroup><col class="col-person"></colgroup><thead><tr>';
    html += renderHeaderTh(escapeHtml(word), 'inf', 'inf-cell', {
        title: word,
        ipa: entry.ipa || '',
        meta: `${tips.inf.title} · ${infMeta}`,
        body: tips.inf.body,
        cue: tips.inf.cue
    });
    for (const t of mainTenses) html += renderHeaderTh(t.name, t.key);
    html += '</tr></thead><tbody>';

    for (let i = 0; i < 6; i++) {
        const zebra = i % 2 === 0 ? ' class="zebra"' : '';
        html += `<tr${zebra}><td class="person-label">${persons[i]}</td>`;
        for (const t of mainTenses) {
            const fObj = getFormObj(t.tags, i);
            const naive = getNaiveForm(t.key, i);
            const core = isPronominal ? splitFrPronominalPrefix(fObj.form).verb : fObj.form;
            const expl = explainFrForm(core, naive, baseVerb, group);
            html += renderFormCell(fObj, renderFormInner(fObj.form, expl.isIrregular), {
                pronoun: formatFrPronoun(i, fObj.form),
                meta: `${tips[t.key].title} · ${PERSON_META_LABELS[i]}`,
                reason: expl.reason,
                isIrregular: expl.isIrregular
            });
        }
        html += '</tr>';
    }
    html += '</tbody></table>';

    // Table 2
    const extraTenses = [
        { tags: ['indicative', 'historic', 'past'], name: 'P.Sim', key: 'psim' },
        { tags: ['subjunctive', 'imperfect'], name: 'S.Imp', key: 'simp' },
    ];
    const imperForms = [
        forms.find(f => f.tags?.includes('imperative') && f.tags?.includes('second-person') && f.tags?.includes('singular')),
        forms.find(f => f.tags?.includes('imperative') && f.tags?.includes('first-person') && f.tags?.includes('plural')),
        forms.find(f => f.tags?.includes('imperative') && f.tags?.includes('second-person') && f.tags?.includes('plural')),
    ];
    const ppAudioUrl = pp !== '—' ? formAudio?.[pp.toLowerCase()] : null;

    html += '<table><colgroup><col class="col-person"></colgroup><thead><tr>';
    html += renderHeaderTh(renderFormInner(presentPartForm, pPartIrr), 'ppres', 'inf-cell', {
        title: presentPartForm !== '—' ? presentPartForm : tips.ppres.title,
        ipa: presentPart?.ipa || '',
        meta: tips.ppres.title,
        body: tips.ppres.body,
        cue: tips.ppres.cue,
        isIrregular: pPartIrr,
        reason: presentPartForm === '—' ? null : pPartIrr ? `Irregular participle (regular: «${naivePPart}»)` : `Regular -${group || 'ant'} participle`
    });
    html += renderHeaderTh('P.Comp', 'pcomp');
    for (const t of extraTenses) html += renderHeaderTh(t.name, t.key);
    html += renderHeaderTh('Impér', 'imper');
    html += '</tr></thead><tbody>';

    const imperPersonIdx = [1, 3, 4];
    for (let i = 0; i < 6; i++) {
        const zebra = i % 2 === 0 ? ' class="zebra"' : '';
        html += `<tr${zebra}><td class="person-label">${persons[i]}</td>`;

        if (passeCompose[i] === '—') {
            html += '<td>—</td>';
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

            const pcReason = usesEtre && ppIrr
                ? `Takes être + agreement · irregular participle (regular: «${naivePP}»)`
                : usesEtre
                    ? 'Takes être auxiliary + gender/number agreement'
                    : ppIrr
                        ? `Irregular past participle (regular -${group}: «${naivePP}»)`
                        : `Regular compound past (avoir + -${group || 'pp'} participle)`;
            const pcTipId = registerTip({
                kind: 'cell',
                pronoun: formatFrPronoun(i, passeCompose[i]),
                form: passeCompose[i],
                ipa: '',
                meta: `${tips.pcomp.title} · ${PERSON_META_LABELS[i]}`,
                reason: pcReason,
                isIrregular: usesEtre || ppIrr,
                hasAudio: !!ppAudioUrl
            });
            const pcAudioAttr = ppAudioUrl ? ` data-action="play-audio" data-audio="${escapeHtml(ppAudioUrl)}"` : '';
            html += `<td class="${pcCls.join(' ')}" data-tip-id="${pcTipId}" tabindex="0"${pcAudioAttr}>${pcInner}</td>`;
        }

        for (const t of extraTenses) {
            const fObj = getFormObj(t.tags, i);
            const naive = getNaiveForm(t.key, i);
            const core = isPronominal ? splitFrPronominalPrefix(fObj.form).verb : fObj.form;
            const expl = explainFrForm(core, naive, baseVerb, group);
            html += renderFormCell(fObj, renderFormInner(fObj.form, expl.isIrregular), {
                pronoun: formatFrPronoun(i, fObj.form),
                meta: `${tips[t.key].title} · ${PERSON_META_LABELS[i]}`,
                reason: expl.reason,
                isIrregular: expl.isIrregular
            });
        }

        const imperIdx = imperPersonIdx.indexOf(i);
        const imperObj = imperIdx >= 0 ? imperForms[imperIdx] : null;
        const imperRaw = imperObj?.form && imperObj.form !== '-' ? imperObj.form : null;
        if (imperRaw) {
            const actualPres = getFormObj(['indicative', 'present'], imperPersonIdx[imperIdx]).form;
            let expected = actualPres !== '—' ? (isPronominal ? splitFrPronominalPrefix(actualPres).verb : actualPres) : '';
            const droppedS = !!(group === 'er' && imperPersonIdx[imperIdx] === 1 && expected.endsWith('s'));
            if (droppedS) expected = expected.slice(0, -1);
            const imperCore = isPronominal ? splitFrImperativeSuffix(imperRaw).verb : imperRaw;
            const isIrr = !!(expected && imperCore.toLowerCase() !== expected.toLowerCase());

            let inner;
            if (isIrr) {
                if (isPronominal) {
                    const { verb, suffix } = splitFrImperativeSuffix(imperRaw);
                    inner = `<span class="irregular">${escapeHtml(verb)}</span>${escapeHtml(suffix)} !`;
                } else {
                    inner = `<span class="irregular">${escapeHtml(imperRaw)}</span> !`;
                }
            } else {
                inner = `${escapeHtml(imperRaw)} !`;
            }
            const reason = isIrr
                ? `Irregular imperative (differs from present «${actualPres}»)`
                : droppedS
                    ? 'Regular -er imperative (matches present, drops final -s)'
                    : 'Regular imperative (matches present indicative)';
            html += renderFormCell({ form: imperRaw, ipa: imperObj.ipa || '' }, inner, {
                pronoun: `(${persons[i]})`,
                meta: `${tips.imper.title} · ${PERSON_META_LABELS[i]}`,
                reason,
                isIrregular: isIrr
            });
        } else {
            html += '<td>—</td>';
        }
        html += '</tr>';
    }
    html += '</tbody></table></div></div>';

    const hint = anyAudioInTable
        ? 'Hover headers & cells for tense and irregularity notes · click ▸ to listen'
        : 'Hover headers & cells for tense and irregularity explanations';
    html += `<div class="conj-hint">${hint}</div></div>`;
    return html;
}

// --- Spanish Conjugation Engine + Explanations ---

const ES_BAD_FORM_TAGS = new Set(['combined-form', 'multiword-construction', 'table-tags', 'inflection-template', 'archaic', 'obsolete', 'dated', 'rare', 'nonstandard']);

function splitEsProclitic(form) {
    const m = form.match(/^((?:me |te |se |nos |os ))(.*)$/i);
    if (m) return { prefix: m[1], verb: m[2] };
    return { prefix: '', verb: form };
}

function splitEsEnclitic(form) {
    const m = form.match(/^(.*?)(te|se|nos|os)$/i);
    if (m && m[1].length >= 1) return { verb: m[1], suffix: m[2] };
    return { verb: form, suffix: '' };
}

function getEsPastParticiple(entry) {
    const forms = entry.forms || [];
    const match = forms.find(f => {
        const t = f.tags || [];
        return t.includes('participle') && t.includes('past') && !t.includes('f') && !t.includes('plural') && !t.some(x => ES_BAD_FORM_TAGS.has(x));
    });
    return match && match.form !== '-' ? match.form : '—';
}

function computeEsPerfecto(entry) {
    const word = entry.word;
    const isReflexive = word.endsWith('se') && word.length > 3;
    const pp = getEsPastParticiple(entry);
    if (pp === '—') return { pp, forms: ['—', '—', '—', '—', '—', '—'] };

    // Detect defective/impersonal verb (missing both 1sg & 2sg present)
    const forms = entry.forms || [];
    const hasPres = (pIdx) => {
        const [p, n] = PERSON_TAGS[pIdx];
        return forms.some(f => {
            const t = f.tags || [];
            return t.includes('indicative') && t.includes('present') && t.includes(p) && t.includes(n) && !t.includes('vos-form') && !t.some(x => ES_BAD_FORM_TAGS.has(x)) && f.form && f.form !== '-';
        });
    };
    const isImpersonal = !hasPres(0) && !hasPres(1) && hasPres(2);
    const aux = isReflexive
        ? ['me he', 'te has', 'se ha', 'nos hemos', 'os habéis', 'se han']
        : ['he', 'has', 'ha', 'hemos', 'habéis', 'han'];

    const out = aux.map((a, i) => (isImpersonal && !hasPres(i)) ? '—' : `${a} ${pp}`);
    return { pp, forms: out };
}

function explainEsForm(verbCore, naive, baseVerb, group, tenseKey, personIdx) {
    if (!naive || !group) return { isIrregular: false, reason: 'Standard conjugation' };
    const low = verbCore.toLowerCase();
    const naiveLow = naive.toLowerCase();
    if (low === naiveLow) {
        return { isIrregular: false, reason: `Regular -${group} ending` };
    }
    // Monosyllable or accent-only shift
    if (normalize(low) === normalize(naiveLow)) {
        if (low.length <= 3) return { isIrregular: true, reason: `No written accent on monosyllable (regular: «${naive}»)` };
        return { isIrregular: true, reason: `Hiatus / stress accent shift (regular -${group}: «${naive}»)` };
    }

    const stem = baseVerb.slice(0, -2);
    const ending = naiveLow.slice(stem.length);
    const actualStem = ending && low.endsWith(ending) ? low.slice(0, low.length - ending.length) : null;

    // 1. Stem-change vowel diff (e->ie, o->ue, e->i, o->u, u->ue, i->ie)
    if (actualStem) {
        const pairs = [
            ['e', 'ie'], ['o', 'ue'], ['e', 'i'], ['o', 'u'], ['u', 'ue'], ['i', 'ie']
        ];
        for (const [fromV, toV] of pairs) {
            const lastIdx = stem.lastIndexOf(fromV);
            if (lastIdx >= 0) {
                const expectedStem = stem.slice(0, lastIdx) + toV + stem.slice(lastIdx + fromV.length);
                if (normalize(actualStem) === normalize(expectedStem)) {
                    return { isIrregular: true, reason: `Stem change ${fromV}→${toV} (regular -${group}: «${naive}»)` };
                }
            }
        }
        // Orthographic consonant preservation changes
        if (baseVerb.endsWith('car') && actualStem === stem.slice(0, -1) + 'qu') {
            return { isIrregular: true, reason: `Spelling change c→qu before e (regular: «${naive}»)` };
        }
        if (baseVerb.endsWith('gar') && actualStem === stem + 'u') {
            return { isIrregular: true, reason: `Spelling change g→gu before e (regular: «${naive}»)` };
        }
        if (baseVerb.endsWith('zar') && actualStem === stem.slice(0, -1) + 'c') {
            return { isIrregular: true, reason: `Spelling change z→c before e (regular: «${naive}»)` };
        }
        if ((baseVerb.endsWith('ger') || baseVerb.endsWith('gir')) && actualStem === stem.slice(0, -1) + 'j') {
            return { isIrregular: true, reason: `Spelling change g→j before a/o (regular: «${naive}»)` };
        }
        if (baseVerb.endsWith('guir') && actualStem === stem.slice(0, -1)) {
            return { isIrregular: true, reason: `Spelling change gu→g before a/o (regular: «${naive}»)` };
        }
        if ((baseVerb.endsWith('cer') || baseVerb.endsWith('cir')) && actualStem.endsWith('zc')) {
            return { isIrregular: true, reason: `Irregular -zc- stem (regular -${group}: «${naive}»)` };
        }
        if (baseVerb.endsWith('uir') && actualStem === stem + 'y') {
            return { isIrregular: true, reason: `Epenthetic -y- stem in -uir verb (regular: «${naive}»)` };
        }
        if (actualStem.endsWith('g') && !stem.endsWith('g') && (tenseKey === 'pres' || tenseKey === 'subj')) {
            return { isIrregular: true, reason: `Irregular -go / -g- stem (regular -${group}: «${naive}»)` };
        }
    }

    // 2. Intervocalic i -> y (leyó, oyeron, leyendo, construyó)
    if (low.includes('y') && !naiveLow.includes('y') && normalize(low.replace('y', 'i')) === normalize(naiveLow)) {
        return { isIrregular: true, reason: `Spelling change i→y between vowels (regular: «${naive}»)` };
    }

    // 3. Syncopated future / conditional stem (tendré, podré, haré, diré, saldré, sabré)
    if (tenseKey === 'fut' || tenseKey === 'cond') {
        return { isIrregular: true, reason: `Irregular future stem (regular -${group}: «${naive}»)` };
    }
    if (tenseKey === 'pret') {
        return { isIrregular: true, reason: `Irregular preterite stem (regular -${group}: «${naive}»)` };
    }
    if (tenseKey === 'simp') {
        return { isIrregular: true, reason: `Built from irregular 3pl preterite stem (regular: «${naive}»)` };
    }
    if (tenseKey === 'pres' && personIdx === 0 && low.endsWith('go') && !naiveLow.endsWith('go')) {
        return { isIrregular: true, reason: `Irregular -go yo-form (regular -${group}: «${naive}»)` };
    }
    return { isIrregular: true, reason: `Irregular (regular -${group} would be «${naive}»)` };
}

function buildEsConjugationTables(entry, matchedForm = null) {
    const forms = entry.forms;
    const word = entry.word;
    const persons = LANG_CONFIG.es.persons;
    const tips = ES_TENSE_TIPS;
    const matchedNorm = matchedForm ? normalize(matchedForm) : null;

    const isReflexive = word.endsWith('se') && word.length > 3;
    const baseVerb = isReflexive ? word.slice(0, -2) : word;
    const group = baseVerb.endsWith('ar') ? 'ar'
        : baseVerb.endsWith('er') ? 'er'
        : (baseVerb.endsWith('ir') || baseVerb.endsWith('ír')) ? 'ir' : null;

    function getNaiveForm(tenseKey, personIdx) {
        if (!group) return null;
        const endings = {
            ar: {
                pres: ['o', 'as', 'a', 'amos', 'áis', 'an'],
                pret: ['é', 'aste', 'ó', 'amos', 'asteis', 'aron'],
                imp: ['aba', 'abas', 'aba', 'ábamos', 'abais', 'aban'],
                fut: ['aré', 'arás', 'ará', 'aremos', 'aréis', 'arán'],
                cond: ['aría', 'arías', 'aría', 'aríamos', 'aríais', 'arían'],
                subj: ['e', 'es', 'e', 'emos', 'éis', 'en'],
                simp: ['ara', 'aras', 'ara', 'áramos', 'arais', 'aran'],
                imper: [null, 'a', 'e', 'emos', 'ad', 'en'],
            },
            er: {
                pres: ['o', 'es', 'e', 'emos', 'éis', 'en'],
                pret: ['í', 'iste', 'ió', 'imos', 'isteis', 'ieron'],
                imp: ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'],
                fut: ['eré', 'erás', 'erá', 'eremos', 'eréis', 'erán'],
                cond: ['ería', 'erías', 'ería', 'eríamos', 'eríais', 'erían'],
                subj: ['a', 'as', 'a', 'amos', 'áis', 'an'],
                simp: ['iera', 'ieras', 'iera', 'iéramos', 'ierais', 'ieran'],
                imper: [null, 'e', 'a', 'amos', 'ed', 'an'],
            },
            ir: {
                pres: ['o', 'es', 'e', 'imos', 'ís', 'en'],
                pret: ['í', 'iste', 'ió', 'imos', 'isteis', 'ieron'],
                imp: ['ía', 'ías', 'ía', 'íamos', 'íais', 'ían'],
                fut: ['iré', 'irás', 'irá', 'iremos', 'iréis', 'irán'],
                cond: ['iría', 'irías', 'iría', 'iríamos', 'iríais', 'irían'],
                subj: ['a', 'as', 'a', 'amos', 'áis', 'an'],
                simp: ['iera', 'ieras', 'iera', 'iéramos', 'ierais', 'ieran'],
                imper: [null, 'e', 'a', 'amos', 'id', 'an'],
            }
        };
        const stem = baseVerb.slice(0, -2);
        const end = endings[group][tenseKey]?.[personIdx];
        return end !== undefined && end !== null ? stem + end : null;
    }

    function findForm(requiredTags, personIdx, excludeTags = []) {
        const [person, number] = PERSON_TAGS[personIdx];
        const match = forms.find(f => {
            const tags = f.tags || [];
            if (tags.some(t => ES_BAD_FORM_TAGS.has(t))) return false;
            if (excludeTags.some(t => tags.includes(t))) return false;
            return requiredTags.every(t => tags.includes(t)) && tags.includes(person) && tags.includes(number);
        });
        if (!match || match.form === '-') return { form: '—', ipa: '' };
        return { form: match.form, ipa: match.ipa || '' };
    }

    function renderFormInner(form, isIrregular) {
        if (form === '—') return '—';
        if (!isIrregular) return escapeHtml(form);
        if (isReflexive) {
            const { prefix, verb } = splitEsProclitic(form);
            if (prefix && verb) return `${escapeHtml(prefix)}<span class="irregular">${escapeHtml(verb)}</span>`;
        }
        return `<span class="irregular">${escapeHtml(form)}</span>`;
    }

    // Gerundio & Past Participle
    const gerObj = forms.find(f => {
        const t = f.tags || [];
        return t.includes('gerund') && !t.includes('first-person') && !t.includes('second-person') && !t.includes('third-person') && !t.some(x => ES_BAD_FORM_TAGS.has(x));
    });
    const gerForm = gerObj?.form && gerObj.form !== '-' ? gerObj.form : '—';
    const naiveGer = group === 'ar' ? baseVerb.slice(0, -2) + 'ando' : group ? baseVerb.slice(0, -2) + 'iendo' : null;
    const gerCore = isReflexive ? splitEsEnclitic(gerForm).verb : gerForm;
    const gerIrr = !!(gerForm !== '—' && naiveGer && normalize(gerCore) !== normalize(naiveGer));

    const perfInfo = computeEsPerfecto(entry);
    const pp = perfInfo.pp;
    const naivePP = group === 'ar' ? baseVerb.slice(0, -2) + 'ado' : group ? baseVerb.slice(0, -2) + 'ido' : null;
    const ppIrr = !!(pp !== '—' && naivePP && pp.toLowerCase() !== naivePP.toLowerCase());
    const ppAudioUrl = pp !== '—' ? formAudio?.[pp.toLowerCase()] : null;

    let anyAudioInTable = false;

    function renderHeaderTh(label, tipKey, extraCls = '', customTip = null) {
        const base = customTip || tips[tipKey];
        const tipId = registerTip({ kind: 'header', ...base });
        const cls = ['conj-th-tip', extraCls].filter(Boolean).join(' ');
        return `<th class="${cls}" data-tip-id="${tipId}" tabindex="0">${label}</th>`;
    }

    function renderFormCell(fObj, innerHtml, { pronoun, meta, reason, isIrregular, extra = null, matchCandidates = [] }) {
        const rawForm = fObj?.form || '—';
        if (rawForm === '—') return '<td>—</td>';
        const ipa = fObj.ipa || '';
        const audioUrl = formAudio?.[rawForm.toLowerCase()] || null;
        if (audioUrl) anyAudioInTable = true;

        const isMatched = matchedNorm && (
            normalize(rawForm) === matchedNorm ||
            matchCandidates.some(c => c && normalize(c) === matchedNorm)
        );
        const classes = ['conj-cell'];
        if (audioUrl) classes.push('has-audio');
        if (isMatched) classes.push('matched-form');

        const tipId = registerTip({
            kind: 'cell',
            pronoun,
            form: rawForm,
            ipa,
            meta,
            reason,
            isIrregular,
            extra,
            hasAudio: !!audioUrl
        });
        const ipaAttr = ipa ? ` data-ipa="${escapeHtml(ipa)}"` : '';
        const audioAttr = audioUrl ? ` data-action="play-audio" data-audio="${escapeHtml(audioUrl)}"` : '';
        return `<td class="${classes.join(' ')}" data-tip-id="${tipId}" tabindex="0"${ipaAttr}${audioAttr}>${innerHtml}</td>`;
    }

    // Option B layout: T1 = 5 Simple Indicative tenses | T2 = Compound + Moods
    const mainTenses = [
        { tags: ['indicative', 'present'], exclude: ['vos-form'], name: 'Pres', key: 'pres' },
        { tags: ['indicative', 'preterite'], exclude: [], name: 'Pret', key: 'pret' },
        { tags: ['indicative', 'imperfect'], exclude: [], name: 'Imp', key: 'imp' },
        { tags: ['indicative', 'future'], exclude: [], name: 'Fut', key: 'fut' },
        { tags: ['conditional'], exclude: [], name: 'Cond', key: 'cond' },
    ];

    const col0Ch = Math.max(LANG_CONFIG.es.col0MinCh, Math.min(16, Math.max(word.length, gerForm.length)));

    let html = '<div class="conjugation-tables-outer"><div class="conjugation-tables-wrap">';
    html += `<div class="conjugation-tables" style="--conj-col0-ch: ${col0Ch}">`;

    // Table 1
    const infMeta = isReflexive ? `Reflexive${group ? ' · -' + group : ''}` : group ? `-${group} verb` : 'Spanish verb';
    html += '<table><colgroup><col class="col-person"></colgroup><thead><tr>';
    html += renderHeaderTh(escapeHtml(word), 'inf', 'inf-cell', {
        title: word,
        ipa: entry.ipa || '',
        meta: `${tips.inf.title} · ${infMeta}`,
        body: tips.inf.body,
        cue: tips.inf.cue
    });
    for (const t of mainTenses) html += renderHeaderTh(t.name, t.key);
    html += '</tr></thead><tbody>';

    for (let i = 0; i < 6; i++) {
        const zebra = i % 2 === 0 ? ' class="zebra"' : '';
        html += `<tr${zebra}><td class="person-label">${persons[i]}</td>`;
        for (const t of mainTenses) {
            const fObj = findForm(t.tags, i, t.exclude);
            // Special case: haber 3sg Pres shows both "ha / hay"
            if (word === 'haber' && t.key === 'pres' && i === 2) {
                html += renderFormCell({ form: 'ha / hay', ipa: fObj.ipa }, '<span class="irregular">ha / hay</span>', {
                    pronoun: persons[i],
                    meta: `${tips.pres.title} · ${PERSON_META_LABELS[i]}`,
                    reason: 'Irregular auxiliary «ha» + impersonal «hay»',
                    isIrregular: true,
                    extra: 'Impersonal: hay ("there is / there are")',
                    matchCandidates: ['ha', 'hay']
                });
                continue;
            }
            const naive = getNaiveForm(t.key, i);
            const core = isReflexive ? splitEsProclitic(fObj.form).verb : fObj.form;
            const expl = explainEsForm(core, naive, baseVerb, group, t.key, i);
            html += renderFormCell(fObj, renderFormInner(fObj.form, expl.isIrregular), {
                pronoun: persons[i],
                meta: `${tips[t.key].title} · ${PERSON_META_LABELS[i]}`,
                reason: expl.reason,
                isIrregular: expl.isIrregular
            });
        }
        html += '</tr>';
    }
    html += '</tbody></table>';

    // Table 2: Gerundio | Perf | Subj | S.Imp | Impér
    const gerDisplay = gerIrr
        ? (isReflexive ? `<span class="irregular">${escapeHtml(splitEsEnclitic(gerForm).verb)}</span>${escapeHtml(splitEsEnclitic(gerForm).suffix)}` : `<span class="irregular">${escapeHtml(gerForm)}</span>`)
        : escapeHtml(gerForm);

    html += '<table><colgroup><col class="col-person"></colgroup><thead><tr>';
    html += renderHeaderTh(gerDisplay, 'ger', 'inf-cell', {
        title: gerForm !== '—' ? gerForm : tips.ger.title,
        ipa: gerObj?.ipa || '',
        meta: tips.ger.title,
        body: tips.ger.body,
        cue: tips.ger.cue,
        isIrregular: gerIrr,
        reason: gerForm === '—' ? null : gerIrr ? `Irregular gerundio (regular: «${naiveGer}»)` : `Regular -${group || 'ndo'} gerundio`
    });
    html += renderHeaderTh('Perf', 'perf');
    html += renderHeaderTh('Subj', 'subj');
    html += renderHeaderTh('S.Imp', 'simp');
    html += renderHeaderTh('Impér', 'imper');
    html += '</tr></thead><tbody>';

    const imperMetaLabels = [null, 'tú (informal)', 'usted (formal)', 'nosotros', 'vosotros (Spain)', 'ustedes'];

    for (let i = 0; i < 6; i++) {
        const zebra = i % 2 === 0 ? ' class="zebra"' : '';
        html += `<tr${zebra}><td class="person-label">${persons[i]}</td>`;

        // Perf
        const perfStr = perfInfo.forms[i];
        if (perfStr === '—') {
            html += '<td>—</td>';
        } else {
            let perfInner;
            if (ppIrr) {
                const parts = perfStr.split(' ');
                const ppPart = parts.pop();
                perfInner = `${escapeHtml(parts.join(' '))} <span class="irregular">${escapeHtml(ppPart)}</span>`;
            } else {
                perfInner = escapeHtml(perfStr);
            }
            const perfMatched = matchedNorm && normalize(pp) === matchedNorm;
            const perfCls = ['conj-cell'];
            if (ppAudioUrl) { perfCls.push('has-audio'); anyAudioInTable = true; }
            if (perfMatched) perfCls.push('matched-form');
            const perfTipId = registerTip({
                kind: 'cell',
                pronoun: persons[i],
                form: perfStr,
                ipa: '',
                meta: `${tips.perf.title} · ${PERSON_META_LABELS[i]}`,
                reason: ppIrr ? `Irregular past participle (regular -${group}: «${naivePP}»)` : `Regular compound past (haber + invariant -${group || 'do'} participle)`,
                isIrregular: ppIrr,
                extra: word === 'haber' && i === 2 ? 'Impersonal: ha habido ("there has/have been")' : null,
                hasAudio: !!ppAudioUrl
            });
            const perfAudioAttr = ppAudioUrl ? ` data-action="play-audio" data-audio="${escapeHtml(ppAudioUrl)}"` : '';
            html += `<td class="${perfCls.join(' ')}" data-tip-id="${perfTipId}" tabindex="0"${perfAudioAttr}>${perfInner}</td>`;
        }

        // Subj
        const subjObj = findForm(['subjunctive', 'present'], i, ['vos-form']);
        const subjNaive = getNaiveForm('subj', i);
        const subjCore = isReflexive ? splitEsProclitic(subjObj.form).verb : subjObj.form;
        const subjExpl = explainEsForm(subjCore, subjNaive, baseVerb, group, 'subj', i);
        html += renderFormCell(subjObj, renderFormInner(subjObj.form, subjExpl.isIrregular), {
            pronoun: persons[i],
            meta: `${tips.subj.title} · ${PERSON_META_LABELS[i]}`,
            reason: subjExpl.reason,
            isIrregular: subjExpl.isIrregular
        });

        // S.Imp (-ra primary, -se alternate in tooltip!)
        const simpObj = findForm(['subjunctive', 'imperfect'], i, ['imperfect-se']);
        const simpSeObj = findForm(['subjunctive', 'imperfect', 'imperfect-se'], i);
        const simpNaive = getNaiveForm('simp', i);
        const simpCore = isReflexive ? splitEsProclitic(simpObj.form).verb : simpObj.form;
        const simpExpl = explainEsForm(simpCore, simpNaive, baseVerb, group, 'simp', i);
        html += renderFormCell(simpObj, renderFormInner(simpObj.form, simpExpl.isIrregular), {
            pronoun: persons[i],
            meta: `${tips.simp.title} · ${PERSON_META_LABELS[i]}`,
            reason: simpExpl.reason,
            isIrregular: simpExpl.isIrregular,
            extra: simpSeObj.form !== '—' ? `Also -se form: ${simpSeObj.form}` : null,
            matchCandidates: simpSeObj.form !== '—' ? [simpSeObj.form] : []
        });

        // Impér (rows 1..5: tú, usted, nosotros, vosotros, ustedes)
        if (i === 0) {
            html += '<td>—</td>';
        } else {
            const excl = (i === 1 || i === 4) ? ['formal', 'negative', 'vos-form'] : ['negative', 'vos-form'];
            const impObj = findForm(['imperative'], i, excl);
            if (impObj.form === '—') {
                html += '<td>—</td>';
            } else {
                const naiveImp = getNaiveForm('imper', i);
                let isIrr = false;
                let reason = `Regular -${group || ''} imperative`;
                let inner = `${escapeHtml(impObj.form)} !`;

                if (naiveImp) {
                    if (isReflexive) {
                        const { verb, suffix } = splitEsEnclitic(impObj.form);
                        let restored = verb;
                        if (suffix === 'nos' && !restored.endsWith('s')) restored += 's';
                        else if (suffix === 'os' && !restored.endsWith('d')) restored += 'd';
                        isIrr = normalize(restored) !== normalize(naiveImp);
                        if (isIrr) {
                            const expl = explainEsForm(restored, naiveImp, baseVerb, group, 'imper', i);
                            reason = expl.reason;
                            inner = `<span class="irregular">${escapeHtml(verb)}</span>${escapeHtml(suffix)} !`;
                        } else {
                            reason = `Regular reflexive imperative (-${group} + ${suffix})`;
                        }
                    } else {
                        const expl = explainEsForm(impObj.form, naiveImp, baseVerb, group, 'imper', i);
                        isIrr = expl.isIrregular;
                        reason = expl.reason;
                        if (isIrr) inner = `<span class="irregular">${escapeHtml(impObj.form)}</span> !`;
                    }
                }

                // Negative imperative cue (Wiktionary stores without leading "no ")
                const negObj = findForm(['imperative', 'negative'], i, ['vos-form']);
                const negRaw = negObj.form !== '—' ? negObj.form : (subjObj.form !== '—' ? subjObj.form : null);
                const negForm = negRaw ? (negRaw.toLowerCase().startsWith('no ') ? negRaw : `no ${negRaw}`) : null;
                html += renderFormCell(impObj, inner, {
                    pronoun: `(${imperMetaLabels[i]})`,
                    meta: `${tips.imper.title} · ${imperMetaLabels[i]}`,
                    reason,
                    isIrregular: isIrr,
                    extra: negForm ? `Negative: ${negForm}` : null
                });
            }
        }
        html += '</tr>';
    }
    html += '</tbody></table></div></div>';

    const hint = anyAudioInTable
        ? 'Hover headers & cells for tense and irregularity notes · click ▸ to listen'
        : 'Hover headers & cells for tense and irregularity explanations';
    html += `<div class="conj-hint">${hint}</div></div>`;
    return html;
}

function toggleConjugation(entryId, btn) {
    const entryEl = document.getElementById(entryId);
    if (!entryEl) return;
    const existing = entryEl.querySelector('.conjugation-tables-outer');
    if (existing) {
        hideConjTooltip();
        existing.remove();
        if (btn) btn.setAttribute('aria-expanded', 'false');
        return;
    }

    const meta = renderedEntries.get(entryId);
    if (!meta || !meta.entry?.forms) return;

    const tablesHtml = meta.lang === 'es'
        ? buildEsConjugationTables(meta.entry, meta.matchedForm)
        : buildFrConjugationTables(meta.entry, meta.matchedForm);

    const header = entryEl.querySelector('.entry-header');
    header.insertAdjacentHTML('afterend', tablesHtml);
    const outerEl = entryEl.querySelector('.conjugation-tables-outer');
    if (outerEl) {
        syncTableScrollHints(outerEl);
        const wrap = outerEl.querySelector('.conjugation-tables-wrap');
        wrap?.addEventListener('scroll', () => {
            syncTableScrollHints(outerEl);
            hideConjTooltip();
        }, { passive: true });
    }
    if (btn) btn.setAttribute('aria-expanded', 'true');
}

// --- Autocomplete (Auto / Target / EN) ---

function getTargetSuggestions(query, limit = 8) {
    const q = normalize(query);
    if (!q) return [];
    const results = [];
    const seen = new Set();
    const tCode = activeLang;

    const exactWords = wordNormMap.get(q);
    if (exactWords) {
        for (const w of exactWords) {
            if (!isVulgarWord(w) && !seen.has(w)) {
                seen.add(w);
                results.push({ word: w, type: 'target', lang: tCode, rank: wordRank.has(w) ? wordRank.get(w) : 1e9, exact: 0 });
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
                results.push({ word: w, type: 'target', lang: tCode, rank: i, exact: 1 });
                if (results.length >= limit) return results;
            }
        }
    }

    if (sortedFormNorms.length > 0) {
        let idx = lowerBoundStrings(sortedFormNorms, q);
        while (idx < sortedFormNorms.length && sortedFormNorms[idx].startsWith(q)) {
            const hit = formNormMap.get(sortedFormNorms[idx]);
            const rawForms = typeof hit === 'string' ? [hit] : (hit || []);
            for (const formWord of rawForms) {
                if (!dict.words[formWord] && !seen.has(formWord)) {
                    const lemmas = formIndex[formWord];
                    if (lemmas && !lemmas.some(isVulgarWord)) {
                        seen.add(formWord);
                        const lemRank = wordRank.has(lemmas[0]) ? wordRank.get(lemmas[0]) : 1e9;
                        results.push({ word: formWord, type: 'form', lang: tCode, lemmas, rank: lemRank + 50, exact: 1 });
                        if (results.length >= limit) return results;
                    }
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
                    results.push({ word: w, type: 'target', lang: tCode, rank: i + 20000, exact: 2 });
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
        const targetList = enFrIndex[enWord];
        if (targetList && targetList.length > 0) {
            if (enWord !== q && (isVulgarWord(enWord) || isVulgarWord(targetList[0]))) {
                idx++;
                scanned++;
                continue;
            }
            const topRank = wordRank.has(targetList[0]) ? wordRank.get(targetList[0]) : 1e9;
            candidates.push({
                word: enWord,
                type: 'en',
                lang: 'en',
                preview: targetList.slice(0, 2),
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
            const targetList = enFrIndex[stemInfo.stem];
            if (targetList && targetList.length > 0 && !isVulgarWord(targetList[0])) {
                candidates.push({
                    word: stemInfo.stem,
                    type: 'en',
                    lang: 'en',
                    preview: targetList.slice(0, 2),
                    exact: 0,
                    rank: bestFrRank(targetList)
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
    if (getLangCfg().diacriticRe.test(query) || /\s/.test(query)) {
        return getTargetSuggestions(query, 8);
    }
    const target = getTargetSuggestions(query, 6);
    const en = getEnSuggestions(query, 6).filter(item => {
        if (target.some(t => t.word === item.word && t.rank < 2000)) return false;
        if (item.preview[0] && normalize(item.preview[0]) === normalize(item.word) && target.some(t => t.word === item.word)) return false;
        return true;
    });
    const combined = [...target, ...en];
    combined.sort((a, b) => {
        if (a.exact !== b.exact) return a.exact - b.exact;
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.word.length - b.word.length;
    });
    return combined.slice(0, 8);
}

function getSuggestions(query) {
    if (!query || !isReady) return [];
    if (langMode === 'target') return getTargetSuggestions(query);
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
        if (item.type === 'target') {
            const entries = dict.words[item.word];
            label = `<span class="pos">${escapeHtml(entries?.[0]?.pos || '')}</span>`;
        } else if (item.type === 'form') {
            label = `<span class="pos">→ ${escapeHtml(item.lemmas.join(', '))}</span>`;
        } else if (item.type === 'en') {
            label = `<span class="pos">→ ${escapeHtml(item.preview.join(', '))}</span>`;
        }
        const badgeCls = item.lang === 'en' ? 'en' : item.lang === 'es' ? 'es' : 'fr';
        const badgeText = item.lang.toUpperCase();
        const badge = showLangBadge ? `<span class="sugg-lang ${badgeCls}">${badgeText}</span>` : '';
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
        hideConjTooltip();
        result.innerHTML = '';
        renderedEntries.clear();
        conjTooltips.clear();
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

    if (langMode === 'target') {
        const hasExact = findAllWords(query).length > 0 || findAllForms(query).length > 0;
        if (hasExact || !allowSuggestions) {
            hideSuggestions();
            if (!hasExact && /\s/.test(query)) {
                const toks = tokenizeSentence(query);
                if (toks.length >= 2 && toks.some(t => resolveSentenceToken(t).found)) {
                    doSentenceBreakdown(query, { pushHistory });
                    return;
                }
            }
            doSearch(query, { pushHistory });
        } else {
            const matches = getTargetSuggestions(query);
            showSuggestions(matches);
            result.innerHTML = '';
            renderedEntries.clear();
            lastSearchMeta = null;
        }
        return;
    }

    // AUTO mode
    const hasTargetExact = findAllWords(query).length > 0 || findAllForms(query).length > 0;
    const enExactList = (enFrIndex && !/\s/.test(query)) ? enFrIndex[query.toLowerCase()] : null;
    const enExactResolved = enExactList ? resolveEnglishQuery(query) : null;
    const hasStrongEnExact = !!(enExactResolved && bestFrRank(enExactResolved.results) < 5000);
    const isSentencePaste = /\s/.test(query) && !hasTargetExact && query.trim().split(/\s+/).length >= 2;

    if (hasTargetExact || hasStrongEnExact || isSentencePaste || !allowSuggestions) {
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

// --- Direction Mode Toggle ---

function setLangMode(mode) {
    const normalized = (mode === 'fr' || mode === 'es' || mode === 'target') ? 'target'
        : mode === 'en' ? 'en' : 'auto';
    langMode = normalized;
    const cfg = getLangCfg();
    langToggle.textContent = langMode === 'en' ? `EN→${cfg.badge}` : langMode === 'target' ? `${cfg.badge}→EN` : 'Auto';
    langToggle.dataset.mode = langMode;
    search.placeholder = langMode === 'en'
        ? 'Search English words...'
        : langMode === 'target'
            ? `Search ${cfg.name} words...`
            : `Search ${cfg.name} or English, or paste a sentence...`;
    try { localStorage.setItem(STORAGE_LANG, langMode); } catch (_) {}
}

function cycleLangMode() {
    const order = ['auto', 'target', 'en'];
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
    hideConjTooltip();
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
    const savedActiveVerbs = savedWords.filter(w => w.pos === 'verb' && (w.lang || 'fr') === activeLang);
    drillSavedBtn.disabled = savedActiveVerbs.length === 0;
    drillSavedBtn.textContent = `Drill Saved ${getLangCfg().badge} Verbs`;

    let html = '<div class="saved-list">';
    for (const item of savedWords) {
        const itemLang = item.lang === 'es' ? 'es' : 'fr';
        const meta = [item.pos, item.gender ? `(${item.gender})` : '', item.ipa].filter(Boolean).join(' · ');
        html += `<div class="saved-item">`;
        html += `<div class="saved-item-main" data-saved-lookup="${escapeHtml(item.word)}" data-saved-lang="${itemLang}">`;
        html += `<div class="saved-item-top"><span class="saved-lang-pill${itemLang === 'es' ? ' es' : ''}">${itemLang.toUpperCase()}</span><span class="saved-item-word">${escapeHtml(item.word)}</span><span class="saved-item-meta">${escapeHtml(meta)}</span></div>`;
        html += `<div class="saved-item-gloss">${escapeHtml(item.gloss)}</div>`;
        html += `</div>`;
        html += `<button type="button" class="saved-remove" data-saved-remove="${escapeHtml(item.word)}" data-saved-lang="${itemLang}" aria-label="Remove">&times;</button>`;
        html += `</div>`;
    }
    html += '</div>';
    savedModalBody.innerHTML = html;
}

function buildAnkiTsv(items) {
    const cleanCell = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();
    const lines = ['#separator:tab', '#html:false', '#columns:Word\tLanguage\tMeta\tIPA\tDefinition\tExample'];
    for (const item of items) {
        const meta = [item.pos, item.gender].filter(Boolean).join(' ');
        const langCode = (item.lang || 'fr').toUpperCase();
        lines.push([
            cleanCell(item.word),
            langCode,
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

// --- Conjugation Drill (Multi-Language FR & ES) ---

const drillState = {
    lang: 'fr',
    pool: 'core',        // 'core' | 'saved' | 'top100'
    tense: 'all',
    streak: 0,
    correct: 0,
    total: 0,
    current: null,       // { verb, gloss, tenseLabel, pronoun, expected }
    answered: false
};

const drillModalTitle = document.getElementById('drillModalTitle');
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
    const cfg = getLangCfg();
    let candidates = [];
    if (drillState.pool === 'saved') {
        candidates = savedWords
            .filter(s => s.pos === 'verb' && (s.lang || 'fr') === activeLang)
            .map(s => s.word.toLowerCase());
    } else if (drillState.pool === 'top100') {
        for (const w of wordList) {
            const ve = dict.words[w]?.find(e => hasConjugatableForms(e) && e.forms.length > 10);
            if (ve) {
                candidates.push(w);
                if (candidates.length >= 100) break;
            }
        }
    } else {
        candidates = cfg.drillVerbs;
    }

    const entries = [];
    for (const w of candidates) {
        const ve = dict.words[w]?.find(e => hasConjugatableForms(e));
        if (ve) entries.push(ve);
    }
    return entries;
}

function renderDrillControls() {
    const cfg = getLangCfg();
    drillModalTitle.textContent = `${cfg.name} Conjugation Drill`;
    const savedVerbCount = savedWords.filter(s => s.pos === 'verb' && (s.lang || 'fr') === activeLang).length;
    const pools = [
        { id: 'core', label: 'Core Irregulars' },
        { id: 'top100', label: 'Top 100 Verbs' },
        { id: 'saved', label: `Saved Verbs (${savedVerbCount})` },
    ];
    drillPoolPills.innerHTML = pools.map(p =>
        `<button type="button" class="drill-pill${drillState.pool === p.id ? ' active' : ''}" data-drill-pool="${p.id}"${p.id === 'saved' && savedVerbCount === 0 ? ' disabled' : ''}>${escapeHtml(p.label)}</button>`
    ).join('');

    drillTensePills.innerHTML = cfg.drillTenses.map(t =>
        `<button type="button" class="drill-pill${drillState.tense === t.id ? ' active' : ''}" data-drill-tense="${t.id}">${escapeHtml(t.label)}</button>`
    ).join('');

    drillStreakEl.textContent = `Streak: ${drillState.streak}`;
    drillScoreEl.textContent = `Score: ${drillState.correct} / ${drillState.total}`;
}

function nextDrillQuestion() {
    const cfg = getLangCfg();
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

    const tenses = cfg.drillTenses;
    const activeTenses = drillState.tense === 'all'
        ? tenses.filter(t => t.id !== 'all')
        : tenses.filter(t => t.id === drillState.tense);

    for (let attempt = 0; attempt < 50; attempt++) {
        const verbEntry = verbs[Math.floor(Math.random() * verbs.length)];
        const tense = activeTenses[Math.floor(Math.random() * activeTenses.length)];
        const personIdx = Math.floor(Math.random() * 6);
        let expected = null;

        if (tense.special === 'pcomp') {
            const pc = computeFrPasseCompose(verbEntry);
            if (pc.plain[personIdx] && pc.plain[personIdx] !== '—') expected = pc.plain[personIdx];
        } else if (tense.special === 'perf') {
            const perf = computeEsPerfecto(verbEntry);
            if (perf.forms[personIdx] && perf.forms[personIdx] !== '—') expected = perf.forms[personIdx];
        } else {
            const [person, number] = PERSON_TAGS[personIdx];
            const excl = tense.exclude || [];
            const match = verbEntry.forms.find(f => {
                const tags = f.tags || [];
                if (activeLang === 'es' && tags.some(t => ES_BAD_FORM_TAGS.has(t))) return false;
                if (excl.some(t => tags.includes(t))) return false;
                return tense.tags.every(t => tags.includes(t)) && tags.includes(person) && tags.includes(number);
            });
            if (match && match.form && match.form !== '-') expected = match.form;
        }

        if (expected) {
            drillState.current = {
                verb: verbEntry.word,
                gloss: shortenGloss(verbEntry.senses?.[0]?.gloss || ''),
                tenseLabel: tense.label,
                pronoun: cfg.persons[personIdx],
                expected
            };
            drillState.answered = false;
            drillTenseLabel.textContent = tense.label;
            drillVerbLabel.textContent = verbEntry.word;
            drillGlossLabel.textContent = drillState.current.gloss;
            drillPronounLabel.textContent = cfg.persons[personIdx];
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
    if (drillState.lang !== activeLang) {
        drillState.lang = activeLang;
        drillState.tense = 'all';
        if (drillState.pool === 'saved' && savedWords.filter(s => s.pos === 'verb' && (s.lang || 'fr') === activeLang).length === 0) {
            drillState.pool = 'core';
        }
    }
    if (pool) drillState.pool = pool;
    openModal(drillModal);
    renderDrillControls();
    nextDrillQuestion();
}

// --- Event Listeners ---

langSwitcher.addEventListener('click', (e) => {
    const btn = e.target.closest('.lang-seg');
    if (btn && btn.dataset.dictLang) {
        switchDictionaryLanguage(btn.dataset.dictLang, { pushHistory: true });
    }
});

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

// Delegated click handler inside #result
result.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'play-audio') {
        playAudio(target.dataset.audio, target);
    } else if (action === 'speak-tts') {
        speakTts(target.dataset.text, target.dataset.bcp47, target);
    } else if (action === 'toggle-conjugation') {
        toggleConjugation(target.dataset.entryId, target);
    } else if (action === 'toggle-etym') {
        toggleEtym(target.dataset.etymId);
    } else if (action === 'toggle-star') {
        const meta = renderedEntries.get(target.dataset.entryId);
        if (meta?.entry) toggleSaveEntry(meta.entry, meta.lang);
    } else if (action === 'expand-lex') {
        const row = document.getElementById(target.dataset.rowId);
        if (row) {
            row.querySelectorAll('[data-lex-extra="1"]').forEach(el => { el.style.display = ''; });
            target.remove();
        }
    } else if (action === 'lookup-target') {
        const word = target.dataset.word;
        if (word) {
            if (langMode === 'en') setLangMode('target');
            search.value = word;
            syncClearButton();
            hideSuggestions();
            doSearch(word, { pushHistory: true, urlLang: langMode === 'auto' ? 'auto' : 'target' });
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
            if (langMode === 'en') setLangMode('target');
            search.value = word;
            syncClearButton();
            hideSuggestions();
            doSearch(word, { pushHistory: true, urlLang: langMode === 'auto' ? 'auto' : 'target' });
        }
    } else if (action === 'force-en') {
        doEnSearch(target.dataset.query, { pushHistory: true, urlLang: 'en' });
    } else if (action === 'force-target') {
        doSearch(target.dataset.query, { pushHistory: true, urlLang: 'target' });
    } else if (action === 'inspect-token') {
        inspectSentenceToken(Number(target.dataset.tokenIdx), target.dataset.word, target.dataset.matchedForm);
    }
});

// Delegated instant conjugation explanation hover + keyboard focus listeners
result.addEventListener('mouseover', (e) => {
    const tipEl = e.target.closest('[data-tip-id]');
    if (tipEl && tipEl !== activeTipTarget) showConjTooltip(tipEl);
});

result.addEventListener('mouseout', (e) => {
    const tipEl = e.target.closest('[data-tip-id]');
    if (!tipEl) return;
    const toEl = e.relatedTarget?.closest?.('[data-tip-id]');
    if (toEl !== tipEl) hideConjTooltip();
});

result.addEventListener('focusin', (e) => {
    const tipEl = e.target.closest('[data-tip-id]');
    if (tipEl) showConjTooltip(tipEl);
});

result.addEventListener('focusout', (e) => {
    const tipEl = e.target.closest('[data-tip-id]');
    if (tipEl && tipEl === activeTipTarget) hideConjTooltip();
});

container.addEventListener('transitionend', () => {
    if (activeTipTarget) positionConjTooltip(activeTipTarget);
});

window.addEventListener('scroll', hideConjTooltip, { passive: true });
window.addEventListener('resize', () => {
    hideConjTooltip();
    result.querySelectorAll('.conjugation-tables-outer').forEach(syncTableScrollHints);
}, { passive: true });

recentBar.addEventListener('click', (e) => {
    if (e.target.id === 'clearRecentBtn') {
        recentByLang[activeLang] = [];
        try { localStorage.setItem(STORAGE_RECENT, JSON.stringify(recentByLang)); } catch (_) {}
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
    if (e.target.id === 'retryBtn') {
        const slot = langCache[activeLang];
        slot.stage = 'idle';
        slot.stage1Promise = null;
        ensureLangLoaded(activeLang);
    }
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
        const l = rem.dataset.savedLang || 'fr';
        savedWords = savedWords.filter(item => !((item.lang || 'fr') === l && item.word.toLowerCase() === w));
        saveSavedWords();
        renderSavedModal();
        return;
    }
    const main = e.target.closest('[data-saved-lookup]');
    if (main) {
        const w = main.dataset.savedLookup;
        const l = main.dataset.savedLang || 'fr';
        closeAllModals();
        if (l !== activeLang) {
            switchDictionaryLanguage(l, { pushHistory: true, nextQuery: w, nextMode: 'auto' });
        } else {
            search.value = w;
            syncClearButton();
            doSearch(w, { pushHistory: true });
        }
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

document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) { closeAllModals(); return; }
    if (e.target.classList.contains('modal-backdrop')) { closeAllModals(); return; }
    if (!e.target.closest('.input-wrapper')) hideSuggestions();
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        hideConjTooltip();
        if (anyModalOpen()) { closeAllModals(); return; }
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
        const audioBtn = result.querySelector('[data-action="play-audio"], [data-action="speak-tts"]');
        if (audioBtn) { e.preventDefault(); audioBtn.click(); }
    } else if (!anyModalOpen() && e.key === 's') {
        const starBtn = result.querySelector('[data-action="toggle-star"]');
        if (starBtn) { e.preventDefault(); starBtn.click(); }
    }
});

window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    const lParam = params.get('l');
    const langParam = params.get('lang');
    const qParam = params.get('q') || '';
    const targetDictLang = (lParam === 'es' || (!lParam && langParam === 'es')) ? 'es' : 'fr';
    const nextMode = langParam === 'en' ? 'en' : (langParam === 'fr' || langParam === 'es' || langParam === 'target') ? 'target' : 'auto';
    switchDictionaryLanguage(targetDictLang, { pushHistory: false, nextQuery: qParam, nextMode });
});

// --- Boot ---
loadPersistedState();
(function initFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const lParam = params.get('l');
    const langParam = params.get('lang');
    const qParam = params.get('q') || '';

    let savedDictLang = 'fr';
    try {
        const stored = localStorage.getItem(STORAGE_DICT_LANG);
        if (stored === 'es' || stored === 'fr') savedDictLang = stored;
    } catch (_) {}

    if (lParam === 'es' || (!lParam && langParam === 'es')) activeLang = 'es';
    else if (lParam === 'fr') activeLang = 'fr';
    else activeLang = savedDictLang;

    if (langParam === 'en' || langParam === 'fr' || langParam === 'es' || langParam === 'target' || langParam === 'auto') {
        setLangMode(langParam);
    } else {
        try {
            const saved = localStorage.getItem(STORAGE_LANG);
            setLangMode(saved || 'auto');
        } catch (_) {
            setLangMode('auto');
        }
    }

    syncSwitcherUi();
    renderRecentBar();
    if (qParam) {
        search.value = qParam;
        syncClearButton();
    }
})();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
}

ensureLangLoaded(activeLang);
