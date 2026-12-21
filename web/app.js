// Instantdict v4 — Editorial FR/ES ↔ EN offline dictionary PWA
// Consumes Pipeline Truth Contract v2 (pre-sorted senses, explicit rank, mf gender,
// precomputed 3-tier verb irregularity, lemma|pos|form audio, versioned manifest).

// --- Configuration & Linguistic Metadata ---

const LANG_CONFIG = {
    fr: {
        code: 'fr',
        name: 'french',
        short: 'fr',
        ttsLang: 'fr-FR',
        defaultRegion: 'FR',
        regionNames: { FR: 'france', QC: 'québec', CH: 'suisse', BE: 'belgique' },
        regionTts: { FR: 'fr-FR', QC: 'fr-CA', CH: 'fr-CH', BE: 'fr-BE' },
        accents: ['é', 'è', 'ê', 'ë', 'à', 'â', 'ç', 'î', 'ï', 'ô', 'ù', 'û', 'œ'],
        starters: [
            { label: 'apparaître', query: 'apparaître' },
            { label: 'instantané', query: 'instantané' },
            { label: 'je pense, donc je suis', query: 'je pense, donc je suis' },
        ],
        persons: ['je', 'tu', 'il/elle', 'nous', 'vous', 'ils/elles'],
        personLabels: ['1st person singular', '2nd person singular', '3rd person singular', '1st person plural', '2nd person plural', '3rd person plural'],
        imperRows: [1, 3, 4],
        coreIrregulars: [
            'être', 'avoir', 'aller', 'faire', 'dire', 'pouvoir', 'vouloir', 'savoir',
            'voir', 'venir', 'prendre', 'mettre', 'devoir', 'falloir', 'tenir', 'partir',
            'sortir', 'dormir', 'ouvrir', 'écrire', 'lire', 'boire', 'croire', 'connaître',
            'suivre', 'vivre', 'courir', 'mourir', 'recevoir', 'envoyer', 'commencer', 'manger',
        ],
        drillTenses: [
            { key: 'all', label: 'all core tenses' },
            { key: 'pres', label: 'présent' },
            { key: 'imp', label: 'imparfait' },
            { key: 'fut', label: 'futur' },
            { key: 'cond', label: 'conditionnel' },
            { key: 'subj', label: 'subjonctif' },
            { key: 'pcomp', label: 'passé composé' },
        ],
        tenseMeta: {
            pres: { label: 'présent', full: 'présent (indicatif)', usage: 'current actions, habits, or general truths.', cue: 'i speak / i am speaking' },
            imp: { label: 'imparfait', full: 'imparfait (indicatif)', usage: 'ongoing past states, descriptions, or repeated habits.', cue: 'i was speaking / i used to speak' },
            fut: { label: 'futur', full: 'futur simple', usage: 'future actions and predictions.', cue: 'i will speak' },
            cond: { label: 'conditionnel', full: 'conditionnel présent', usage: 'hypotheticals, polite requests, and future-in-the-past.', cue: 'i would speak' },
            subj: { label: 'subjonctif', full: 'subjonctif présent', usage: 'doubt, desire, emotion, or necessity after « que ».', cue: 'that i speak' },
            pcomp: { label: 'passé composé', full: 'passé composé', usage: 'completed past events (avoir or être + past participle).', cue: 'i spoke / i have spoken' },
            psim: { label: 'passé simple', full: 'passé simple', usage: 'literary & historical completed past.', cue: 'i spoke (literary)' },
            simp: { label: 'subj. imparfait', full: 'subjonctif imparfait', usage: 'formal or literary subjunctive in past contexts.', cue: 'that i spoke (literary)' },
            imper: { label: 'impératif', full: 'impératif', usage: 'direct commands, advice, and invitations (tu, nous, vous).', cue: 'speak! / let’s speak!' },
        },
        grammarGloss: {
            'je': { lemma: 'je', pos: 'pron', gloss: 'I' },
            "j'": { lemma: 'je', pos: 'pron', gloss: 'I' },
            'tu': { lemma: 'tu', pos: 'pron', gloss: 'you (sg.)' },
            'il': { lemma: 'il', pos: 'pron', gloss: 'he / it' },
            'elle': { lemma: 'elle', pos: 'pron', gloss: 'she / it' },
            'on': { lemma: 'on', pos: 'pron', gloss: 'we / one' },
            'nous': { lemma: 'nous', pos: 'pron', gloss: 'we / us' },
            'vous': { lemma: 'vous', pos: 'pron', gloss: 'you (pl./frm.)' },
            'ils': { lemma: 'ils', pos: 'pron', gloss: 'they (m.)' },
            'elles': { lemma: 'elles', pos: 'pron', gloss: 'they (f.)' },
            'ne': { lemma: 'ne', pos: 'adv', gloss: 'not (neg.)' },
            "n'": { lemma: 'ne', pos: 'adv', gloss: 'not (neg.)' },
            'pas': { lemma: 'pas', pos: 'adv', gloss: 'not (neg.)' },
            'le': { lemma: 'le', pos: 'art', gloss: 'the (m.) / him' },
            'la': { lemma: 'la', pos: 'art', gloss: 'the (f.) / her' },
            "l'": { lemma: 'le', pos: 'art', gloss: 'the / it' },
            'les': { lemma: 'les', pos: 'art', gloss: 'the (pl.) / them' },
            'un': { lemma: 'un', pos: 'art', gloss: 'a / one (m.)' },
            'une': { lemma: 'une', pos: 'art', gloss: 'a / one (f.)' },
            'des': { lemma: 'des', pos: 'art', gloss: 'some / of the' },
            'du': { lemma: 'du', pos: 'prep', gloss: 'of the / some' },
            'au': { lemma: 'au', pos: 'prep', gloss: 'to / at the' },
            'aux': { lemma: 'aux', pos: 'prep', gloss: 'to / at the (pl.)' },
            'de': { lemma: 'de', pos: 'prep', gloss: 'of / from' },
            "d'": { lemma: 'de', pos: 'prep', gloss: 'of / from' },
            'à': { lemma: 'à', pos: 'prep', gloss: 'to / at / in' },
            'en': { lemma: 'en', pos: 'prep', gloss: 'in / of it' },
            'et': { lemma: 'et', pos: 'conj', gloss: 'and' },
            'ou': { lemma: 'ou', pos: 'conj', gloss: 'or' },
            'mais': { lemma: 'mais', pos: 'conj', gloss: 'but' },
            'que': { lemma: 'que', pos: 'conj', gloss: 'that / whom' },
            "qu'": { lemma: 'que', pos: 'conj', gloss: 'that / whom' },
            'qui': { lemma: 'qui', pos: 'pron', gloss: 'who / which' },
            'ce': { lemma: 'ce', pos: 'det', gloss: 'this / that' },
            "c'": { lemma: 'ce', pos: 'pron', gloss: 'it / this' },
            'se': { lemma: 'se', pos: 'pron', gloss: 'oneself' },
            "s'": { lemma: 'se', pos: 'pron', gloss: 'oneself / if' },
            'me': { lemma: 'me', pos: 'pron', gloss: 'me / myself' },
            "m'": { lemma: 'me', pos: 'pron', gloss: 'me / myself' },
            'te': { lemma: 'te', pos: 'pron', gloss: 'you / yourself' },
            "t'": { lemma: 'te', pos: 'pron', gloss: 'you / yourself' },
            'y': { lemma: 'y', pos: 'pron', gloss: 'there / to it' },
            'suis': { lemma: 'être', pos: 'verb', gloss: 'am (être)' },
            'es': { lemma: 'être', pos: 'verb', gloss: 'are (être)' },
            'est': { lemma: 'être', pos: 'verb', gloss: 'is (être)' },
            'sont': { lemma: 'être', pos: 'verb', gloss: 'are (être)' },
            'ai': { lemma: 'avoir', pos: 'verb', gloss: 'have (avoir)' },
            'as': { lemma: 'avoir', pos: 'verb', gloss: 'have (avoir)' },
            'a': { lemma: 'avoir', pos: 'verb', gloss: 'has (avoir)' },
            'ont': { lemma: 'avoir', pos: 'verb', gloss: 'have (avoir)' },
        },
        fallbacks: {
            dict10k: 'data/fr-10k.json.gz',
            forms10k: 'data/fr-10k-forms.json.gz',
            reverse: 'data/en-fr.json.gz',
            dict: 'data/fr-dict.json.gz',
            forms: 'data/fr-forms.json.gz',
            formAudio: 'data/fr-form-audio.json.gz',
        },
    },
    es: {
        code: 'es',
        name: 'spanish',
        short: 'es',
        ttsLang: 'es-ES',
        defaultRegion: 'ES',
        regionNames: { ES: 'españa', MX: 'méxico', AR: 'argentina', CO: 'colombia', CL: 'chile', PE: 'perú', VE: 'venezuela', LATAM: 'latinoamérica' },
        regionTts: { ES: 'es-ES', MX: 'es-MX', AR: 'es-AR', CO: 'es-CO', CL: 'es-CL', PE: 'es-PE', VE: 'es-VE', LATAM: 'es-419' },
        accents: ['á', 'é', 'í', 'ó', 'ú', 'ü', 'ñ'],
        starters: [
            { label: 'aparecer', query: 'aparecer' },
            { label: 'instantáneo', query: 'instantáneo' },
            { label: 'pienso, luego existo', query: 'pienso, luego existo' },
        ],
        persons: ['yo', 'tú', 'él/ella/ud.', 'nosotros', 'vosotros', 'ellos/uds.'],
        personLabels: ['1st person singular', '2nd person singular', '3rd person singular', '1st person plural', '2nd person plural', '3rd person plural'],
        imperRows: [1, 2, 3, 4, 5],
        coreIrregulars: [
            'ser', 'estar', 'ir', 'tener', 'hacer', 'decir', 'poder', 'poner', 'saber',
            'querer', 'venir', 'dar', 'ver', 'salir', 'traer', 'oír', 'caer', 'haber',
            'pensar', 'pedir', 'dormir', 'sentir', 'jugar', 'empezar', 'seguir', 'elegir',
            'conocer', 'construir', 'vencer', 'despertarse', 'sentarse', 'irse',
        ],
        drillTenses: [
            { key: 'all', label: 'all core tenses' },
            { key: 'pres', label: 'presente' },
            { key: 'pret', label: 'pretérito' },
            { key: 'imp', label: 'imperfecto' },
            { key: 'fut', label: 'futuro' },
            { key: 'cond', label: 'condicional' },
            { key: 'subj', label: 'subjuntivo' },
            { key: 'perf', label: 'perfecto' },
        ],
        tenseMeta: {
            pres: { label: 'presente', full: 'presente (indicativo)', usage: 'current actions, habits, or general truths.', cue: 'i speak / i am speaking' },
            pret: { label: 'pretérito', full: 'pretérito indefinido', usage: 'completed past actions at a specific time.', cue: 'i spoke' },
            imp: { label: 'imperfecto', full: 'pretérito imperfecto', usage: 'ongoing past descriptions, background, or habits.', cue: 'i was speaking / i used to speak' },
            fut: { label: 'futuro', full: 'futuro simple', usage: 'future events, plans, or conjecture.', cue: 'i will speak' },
            cond: { label: 'condicional', full: 'condicional simple', usage: 'hypotheticals, polite requests, and future-in-the-past.', cue: 'i would speak' },
            perf: { label: 'perfecto', full: 'pretérito perfecto compuesto', usage: 'recent or life-experience past (haber + participio).', cue: 'i have spoken' },
            subj: { label: 'subjuntivo', full: 'presente de subjuntivo', usage: 'wishes, doubt, emotion, or necessity (que…).', cue: 'that i speak' },
            simp: { label: 'subj. imp.', full: 'imperfecto de subjuntivo (-ra)', usage: 'past subjunctive and « si » hypothetical clauses.', cue: 'if i spoke / were to speak' },
            imper: { label: 'imperativo', full: 'imperativo afirmativo', usage: 'direct commands and requests.', cue: 'speak! / let’s speak!' },
        },
        grammarGloss: {
            'yo': { lemma: 'yo', pos: 'pron', gloss: 'I' },
            'tú': { lemma: 'tú', pos: 'pron', gloss: 'you (sg.)' },
            'él': { lemma: 'él', pos: 'pron', gloss: 'he / him' },
            'ella': { lemma: 'ella', pos: 'pron', gloss: 'she / her' },
            'usted': { lemma: 'usted', pos: 'pron', gloss: 'you (frm.)' },
            'nosotros': { lemma: 'nosotros', pos: 'pron', gloss: 'we (m.)' },
            'nosotras': { lemma: 'nosotras', pos: 'pron', gloss: 'we (f.)' },
            'vosotros': { lemma: 'vosotros', pos: 'pron', gloss: 'you all (ES)' },
            'ellos': { lemma: 'ellos', pos: 'pron', gloss: 'they (m.)' },
            'ellas': { lemma: 'ellas', pos: 'pron', gloss: 'they (f.)' },
            'ustedes': { lemma: 'ustedes', pos: 'pron', gloss: 'you all' },
            'el': { lemma: 'el', pos: 'art', gloss: 'the (m.)' },
            'la': { lemma: 'la', pos: 'art', gloss: 'the (f.) / her' },
            'los': { lemma: 'los', pos: 'art', gloss: 'the (m.pl.) / them' },
            'las': { lemma: 'las', pos: 'art', gloss: 'the (f.pl.) / them' },
            'un': { lemma: 'un', pos: 'art', gloss: 'a / one (m.)' },
            'una': { lemma: 'una', pos: 'art', gloss: 'a / one (f.)' },
            'de': { lemma: 'de', pos: 'prep', gloss: 'of / from' },
            'del': { lemma: 'del', pos: 'prep', gloss: 'of / from the' },
            'a': { lemma: 'a', pos: 'prep', gloss: 'to / at' },
            'al': { lemma: 'al', pos: 'prep', gloss: 'to / at the' },
            'en': { lemma: 'en', pos: 'prep', gloss: 'in / on / at' },
            'por': { lemma: 'por', pos: 'prep', gloss: 'for / by / through' },
            'para': { lemma: 'para', pos: 'prep', gloss: 'for / in order to' },
            'con': { lemma: 'con', pos: 'prep', gloss: 'with' },
            'sin': { lemma: 'sin', pos: 'prep', gloss: 'without' },
            'y': { lemma: 'y', pos: 'conj', gloss: 'and' },
            'o': { lemma: 'o', pos: 'conj', gloss: 'or' },
            'pero': { lemma: 'pero', pos: 'conj', gloss: 'but' },
            'que': { lemma: 'que', pos: 'conj', gloss: 'that / which' },
            'porque': { lemma: 'porque', pos: 'conj', gloss: 'because' },
            'no': { lemma: 'no', pos: 'adv', gloss: 'no / not' },
            'sí': { lemma: 'sí', pos: 'adv', gloss: 'yes' },
            'muy': { lemma: 'muy', pos: 'adv', gloss: 'very' },
            'me': { lemma: 'me', pos: 'pron', gloss: 'me / myself' },
            'te': { lemma: 'te', pos: 'pron', gloss: 'you / yourself' },
            'se': { lemma: 'se', pos: 'pron', gloss: 'oneself' },
            'nos': { lemma: 'nos', pos: 'pron', gloss: 'us / ourselves' },
            'lo': { lemma: 'lo', pos: 'pron', gloss: 'it / him' },
            'le': { lemma: 'le', pos: 'pron', gloss: 'to him/her' },
            'fui': { lemma: 'ir', lemmas: ['ir', 'ser'], pos: 'verb', gloss: 'went / was' },
            'fue': { lemma: 'ir', lemmas: ['ir', 'ser'], pos: 'verb', gloss: 'went / was' },
            'fueron': { lemma: 'ir', lemmas: ['ir', 'ser'], pos: 'verb', gloss: 'went / were' },
            'estaba': { lemma: 'estar', pos: 'verb', gloss: 'was (estar)' },
            'soy': { lemma: 'ser', pos: 'verb', gloss: 'am (ser)' },
            'eres': { lemma: 'ser', pos: 'verb', gloss: 'are (ser)' },
            'es': { lemma: 'ser', pos: 'verb', gloss: 'is (ser)' },
            'son': { lemma: 'ser', pos: 'verb', gloss: 'are (ser)' },
            'estoy': { lemma: 'estar', pos: 'verb', gloss: 'am (estar)' },
            'está': { lemma: 'estar', pos: 'verb', gloss: 'is (estar)' },
            'están': { lemma: 'estar', pos: 'verb', gloss: 'are (estar)' },
            'hay': { lemma: 'haber', pos: 'verb', gloss: 'there is/are' },
        },
        fallbacks: {
            dict10k: 'data/es-10k.json.gz',
            forms10k: 'data/es-10k-forms.json.gz',
            reverse: 'data/en-es.json.gz',
            dict: 'data/es-dict.json.gz',
            forms: 'data/es-forms.json.gz',
            formAudio: 'data/es-form-audio.json.gz',
        },
    },
};

const EN_STOPWORDS = new Set([
    'a', 'an', 'the', 'my', 'your', 'his', 'her', 'its', 'our', 'their',
    'this', 'that', 'these', 'those', 'i', 'you', 'he', 'she', 'it', 'we', 'they',
    'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on', 'for', 'with',
    'at', 'by', 'from', 'and', 'or', 'not', 'very', 'good', 'bad', 'big', 'small',
]);

const IRREGULAR_EN_FORMS = {
    children: 'child', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth',
    geese: 'goose', mice: 'mouse', people: 'person', leaves: 'leaf', knives: 'knife',
    wives: 'wife', lives: 'life', wolves: 'wolf', went: 'go', gone: 'go', did: 'do',
    done: 'do', had: 'have', was: 'be', were: 'be', been: 'be', ate: 'eat', eaten: 'eat',
    saw: 'see', seen: 'see', took: 'take', taken: 'take', gave: 'give', given: 'give',
    came: 'come', knew: 'know', known: 'know', thought: 'think', made: 'make',
    said: 'say', told: 'tell', found: 'find', bought: 'buy', brought: 'bring',
    wrote: 'write', written: 'write', spoke: 'speak', spoken: 'speak', broke: 'break',
    broken: 'break', ran: 'run', swam: 'swim', drank: 'drink', drunk: 'drink',
    sang: 'sing', sung: 'sing', slept: 'sleep', felt: 'feel', kept: 'keep',
    left: 'leave', lost: 'lose', met: 'meet', paid: 'pay', read: 'read',
    sent: 'send', sat: 'sit', stood: 'stand', understood: 'understand', won: 'win',
    better: 'good', best: 'good', worse: 'bad', worst: 'bad',
};

const FR_ELISION_RE = /^(l|d|j|m|t|s|n|c|qu|jusqu|lorsqu|puisqu|quoiqu)['’](.+)$/i;

const POS_ABBR = {
    noun: 'n.', verb: 'v.', adj: 'adj.', adv: 'adv.', prep: 'prep.',
    conj: 'conj.', pron: 'pron.', det: 'det.', intj: 'intj.', num: 'num.',
    name: 'prop. n.', phrase: 'phrase', article: 'art.',
};

// --- Storage Keys & State ---

const STORAGE = {
    dictLang: 'instantdict_dict_lang_v4',
    mode: 'instantdict_mode_v4',
    saved: 'instantdict_saved_v1',
    recent: 'instantdict_recent_v4',
    regions: 'instantdict_audio_regions_v4',
    vosotros: 'instantdict_drill_vosotros_v4',
};

function createLangSlot(code) {
    return {
        code,
        stage: 'idle', // 'idle' | 'loading1' | 'stage1' | 'loading2' | 'full' | 'error'
        stage1Promise: null,
        stage2Promise: null,
        dict: null,
        formIndex: {},
        enIndex: {},
        formAudio: {},
        wordList: [],
        wordRank: new Map(),       // lowercase key -> explicit entry rank (or fallback order)
        wordsByFreq: [],           // [{ w, norm, rank }] sorted ascending by rank
        wordNormMap: new Map(),    // normalized -> string | string[]
        formNormMap: new Map(),    // normalized -> string | string[]
        formKeys: [],              // inflected form keys in lemma-frequency order
        formNorms: [],             // normalized form keys parallel to formKeys
        sortedWordNorms: [],
        sortedFormNorms: [],
        enWordsByFreq: [],         // English reverse-index keys in salience/frequency order
        enRank: new Map(),         // English key -> 1-based salience/frequency rank
        sortedEnWords: [],
        top100Verbs: null,
        coreIrregVerbs: null,
    };
}

const langCache = { fr: createLangSlot('fr'), es: createLangSlot('es') };
let dataManifest = null;
let manifestPromise = null;

let activeLang = 'es';
let langMode = 'auto'; // 'auto' | 'target' | 'en'
let selectedIdx = -1;
let currentSuggestions = [];
let lastQueryState = null; // { query, mode, isSentence, hadResults }
let renderedEntries = new Map();
let entryCounter = 0;

let activeAudio = null;
let activeAudioBtn = null;
let popoverAnchorBtn = null;
let debounceTimer = 0;
let layoutAnimTimer = 0;
let searchBoxOutOfView = false;
let openDialogBefore = null;
let dialogHistoryPushed = false;

let savedWords = [];
let recentByLang = { fr: [], es: [] };
let preferredRegionByLang = { fr: 'FR', es: 'ES' };
let includeVosotros = false;

// --- DOM References ---

const langSwitcher = document.getElementById('langSwitcher');
const searchContainer = document.getElementById('searchContainer');
const brand = document.getElementById('brand');
const searchInput = document.getElementById('search');
const clearBtn = document.getElementById('clearBtn');
const langToggle = document.getElementById('langToggle');
const suggestionsEl = document.getElementById('suggestions');
const starterRow = document.getElementById('starterRow');
const recentBar = document.getElementById('recentBar');
const statusEl = document.getElementById('status');
const srStatusEl = document.getElementById('srStatus');
const resultEl = document.getElementById('result');
const mobileSearchDock = document.getElementById('mobileSearchDock');
const mobileDockLabel = document.getElementById('mobileDockLabel');
const audioPopover = document.getElementById('audioPopover');

const savedOpenBtn = document.getElementById('savedOpenBtn');
const savedCountEl = document.getElementById('savedCount');
const drillOpenBtn = document.getElementById('drillOpenBtn');
const shortcutsOpenBtn = document.getElementById('shortcutsOpenBtn');

const savedModal = document.getElementById('savedModal');
const savedModalBody = document.getElementById('savedModalBody');
const exportAnkiBtn = document.getElementById('exportAnkiBtn');
const drillSavedBtn = document.getElementById('drillSavedBtn');

const drillModal = document.getElementById('drillModal');
const drillModalTitle = document.getElementById('drillModalTitle');
const drillPoolSelect = document.getElementById('drillPoolSelect');
const drillTenseSelect = document.getElementById('drillTenseSelect');
const drillVosotrosWrap = document.getElementById('drillVosotrosWrap');
const drillVosotros = document.getElementById('drillVosotros');
const drillVerbEl = document.getElementById('drillVerb');
const drillGlossEl = document.getElementById('drillGloss');
const drillCueEl = document.getElementById('drillCue');
const drillInput = document.getElementById('drillInput');
const drillAccentsEl = document.getElementById('drillAccents');
const drillSubmitBtn = document.getElementById('drillSubmitBtn');
const drillSkipBtn = document.getElementById('drillSkipBtn');
const drillFeedbackEl = document.getElementById('drillFeedback');
const drillInspectBtn = document.getElementById('drillInspectBtn');
const drillStatsEl = document.getElementById('drillStats');

const shortcutsModal = document.getElementById('shortcutsModal');

// --- Utilities ---

function getCfg(code = activeLang) {
    return LANG_CONFIG[code] || LANG_CONFIG.fr;
}

function getSlot(code = activeLang) {
    return langCache[code] || langCache.fr;
}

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
    return String(str || '')
        .toLowerCase()
        .replace(/œ/g, 'oe')
        .replace(/æ/g, 'ae')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function announceSr(msg) {
    if (!srStatusEl) return;
    srStatusEl.textContent = '';
    requestAnimationFrame(() => { srStatusEl.textContent = msg; });
}

function setStatus(msg = '', kind = '', { retryAction = null } = {}) {
    statusEl.className = 'status' + (kind ? ` ${kind}` : '');
    if (!msg) {
        statusEl.textContent = '';
        return;
    }
    if (retryAction) {
        statusEl.innerHTML = `${escapeHtml(msg)} <button type="button" data-action="${escapeHtml(retryAction)}">retry</button>`;
    } else {
        statusEl.textContent = msg;
    }
}

function addNormEntry(map, normKey, value) {
    const existing = map.get(normKey);
    if (existing === undefined) {
        map.set(normKey, value);
    } else if (typeof existing === 'string') {
        if (existing !== value) map.set(normKey, [existing, value]);
    } else if (!existing.includes(value)) {
        existing.push(value);
    }
}

function readNormValues(map, normKey) {
    const v = map.get(normKey);
    if (v === undefined) return [];
    return typeof v === 'string' ? [v] : v;
}

function binarySearchPrefix(sortedArr, prefix) {
    let lo = 0;
    let hi = sortedArr.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sortedArr[mid] < prefix) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

function binarySearchPrefixRange(sortedArr, prefix) {
    const lo = binarySearchPrefix(sortedArr, prefix);
    if (!prefix || lo >= sortedArr.length || !sortedArr[lo].startsWith(prefix)) return [lo, lo];
    const lastCode = prefix.charCodeAt(prefix.length - 1);
    if (lastCode >= 0xFFFF) return [lo, sortedArr.length];
    const hiPrefix = prefix.slice(0, -1) + String.fromCharCode(lastCode + 1);
    const hi = binarySearchPrefix(sortedArr, hiPrefix);
    return [lo, hi];
}

function shouldPinExactMatch(normStr, isExact, rank) {
    return Boolean(isExact && (normStr.length >= 3 || rank <= 2500));
}

function shortenGloss(gloss, maxLen = 46) {
    if (!gloss) return '';
    let s = gloss.split(';')[0].trim();
    s = s.replace(/\s*\([^)]{16,}\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (s.length > maxLen) {
        const cut = s.lastIndexOf(' ', maxLen - 1);
        const head = s.slice(0, cut > Math.floor(maxLen * 0.5) ? cut : maxLen - 1);
        s = head.replace(/[,;:.\s]+$/, '') + '…';
    }
    return s;
}

const CLOSED_CLASS_POS = new Set(['article', 'det', 'pron', 'prep', 'conj', 'particle']);
const LETTER_OR_NOTE_RE = /^(?:(?:the )?name of the (?:latin|greek|arabic)|the (?:first|second|third|fourth|fifth|sixth|seventh) (?:note|letter)|(?:do|re|mi|fa|sol|la|si|ti),?\s+the note)/i;

function getEntryRank(entry, slot, key) {
    if (typeof entry?.rank === 'number') return entry.rank;
    if (entry?.pos === 'name') return Infinity;
    const r = slot?.wordRank?.get(key || entry?.word?.toLowerCase());
    return typeof r === 'number' ? r : Infinity;
}

function getEntryPosPriority(entry, slot, key) {
    const cfg = getCfg(slot.code);
    const k = (key || entry?.word || '').toLowerCase();
    const gram = cfg.grammarGloss?.[k];
    if (gram?.pos) {
        const gp = gram.pos === 'art' ? 'article' : gram.pos;
        if (entry.pos === gp || (gp === 'article' && entry.pos === 'det')) return 0;
    }
    const gloss0 = entry?.senses?.[0]?.gloss || '';
    if (entry.pos === 'noun' && LETTER_OR_NOTE_RE.test(gloss0)) return 4;
    const r = getEntryRank(entry, slot, k);
    if (r <= 250 && CLOSED_CLASS_POS.has(entry.pos)) return 1;
    if (r <= 110 && entry.pos === 'adv') return 1;
    if (entry.pos === 'name') return 5;
    return 2;
}

function pickPrimaryEntry(slot, word) {
    const list = slot.dict?.words?.[word];
    if (!list?.length) return null;
    if (list.length === 1) return list[0];
    let best = list[0];
    let bestRank = getEntryRank(best, slot, word);
    let bestPrio = getEntryPosPriority(best, slot, word);
    for (let i = 1; i < list.length; i++) {
        const e = list[i];
        const r = getEntryRank(e, slot, word);
        const p = getEntryPosPriority(e, slot, word);
        if (r < bestRank || (r === bestRank && p < bestPrio)) {
            best = e;
            bestRank = r;
            bestPrio = p;
        }
    }
    return best;
}

function formatFreqLabel(rank) {
    if (typeof rank !== 'number' || !Number.isFinite(rank)) return '';
    if (rank <= 500) return 'top 500';
    if (rank <= 2000) return 'top 2k';
    if (rank <= 5000) return 'top 5k';
    if (rank <= 10000) return 'top 10k';
    return '';
}

function formatPosMeta(entry) {
    const pos = POS_ABBR[entry.pos] || entry.pos || '';
    if (entry.pos === 'noun' && entry.gender) {
        const g = entry.gender === 'mf' ? 'm./f.' : `${entry.gender}.`;
        return `n.${g}`;
    }
    if (entry.gender) {
        const g = entry.gender === 'mf' ? 'm./f.' : `${entry.gender}.`;
        return pos ? `${pos} ${g}` : g;
    }
    return pos;
}

function speakerSvg(size = 16) {
    return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path class="audio-wave" d="M15.5 8.5a5 5 0 0 1 0 7"/><path class="audio-wave" d="M19 5a9.5 9.5 0 0 1 0 14"/></svg>`;
}

function chevronSvg(size = 14) {
    return `<svg class="disclosure-chevron" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>`;
}

function starSvg(filled = false) {
    return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="M12 2 15.1 8.4 22.2 9.4 17.1 14.4 18.3 21.4 12 18.1 5.7 21.4 6.9 14.4 1.8 9.4 8.9 8.4Z"/></svg>`;
}

// --- Persistence & Validation ---

function loadPersistedState() {
    try {
        const rawSaved = JSON.parse(localStorage.getItem(STORAGE.saved) || '[]');
        if (Array.isArray(rawSaved)) {
            savedWords = rawSaved
                .filter((x) => x && typeof x === 'object' && typeof x.word === 'string' && x.word.trim())
                .map((x) => ({
                    word: x.word.trim(),
                    lang: x.lang === 'es' ? 'es' : 'fr',
                    pos: typeof x.pos === 'string' ? x.pos : '',
                    ipa: typeof x.ipa === 'string' ? x.ipa : '',
                    gloss: typeof x.gloss === 'string' ? x.gloss : '',
                    savedAt: typeof x.savedAt === 'number' ? x.savedAt : Date.now(),
                }));
        }
    } catch (_) { savedWords = []; }

    try {
        const rawRecent = JSON.parse(localStorage.getItem(STORAGE.recent) || '{}');
        if (rawRecent && typeof rawRecent === 'object' && !Array.isArray(rawRecent)) {
            for (const code of ['fr', 'es']) {
                const list = Array.isArray(rawRecent[code]) ? rawRecent[code] : [];
                recentByLang[code] = list
                    .map((item) => {
                        if (typeof item === 'string') return { q: item.trim(), mode: 'auto' };
                        if (item && typeof item.q === 'string') return { q: item.q.trim(), mode: item.mode || 'auto' };
                        return null;
                    })
                    .filter((item) => item && item.q)
                    .slice(0, 6);
            }
        }
    } catch (_) { recentByLang = { fr: [], es: [] }; }

    try {
        const rawRegions = JSON.parse(localStorage.getItem(STORAGE.regions) || '{}');
        if (rawRegions && typeof rawRegions === 'object') {
            if (typeof rawRegions.fr === 'string') preferredRegionByLang.fr = rawRegions.fr;
            if (typeof rawRegions.es === 'string') preferredRegionByLang.es = rawRegions.es;
        }
    } catch (_) {}

    try {
        includeVosotros = localStorage.getItem(STORAGE.vosotros) === '1';
    } catch (_) { includeVosotros = false; }

    try {
        const savedLang = localStorage.getItem(STORAGE.dictLang);
        if (savedLang === 'fr' || savedLang === 'es') activeLang = savedLang;
    } catch (_) {}

    try {
        const savedMode = localStorage.getItem(STORAGE.mode);
        if (savedMode === 'auto' || savedMode === 'target' || savedMode === 'en') langMode = savedMode;
    } catch (_) {}
}

function savePersistedSaved() {
    try { localStorage.setItem(STORAGE.saved, JSON.stringify(savedWords)); } catch (_) {}
    syncSavedBadge();
}

function syncSavedBadge() {
    savedCountEl.textContent = savedWords.length > 0 ? String(savedWords.length) : '';
}

function isWordSaved(word, lang = activeLang) {
    const low = String(word || '').toLowerCase();
    return savedWords.some((s) => s.word.toLowerCase() === low && s.lang === lang);
}

function toggleSaveWord(entry, lang = activeLang) {
    const low = entry.word.toLowerCase();
    const idx = savedWords.findIndex((s) => s.word.toLowerCase() === low && s.lang === lang);
    let savedNow;
    if (idx >= 0) {
        savedWords.splice(idx, 1);
        savedNow = false;
    } else {
        savedWords.unshift({
            word: entry.word,
            lang,
            pos: entry.pos || '',
            ipa: entry.ipa || '',
            gloss: shortenGloss(entry.senses?.[0]?.gloss || '', 80),
            savedAt: Date.now(),
        });
        savedNow = true;
    }
    savePersistedSaved();
    resultEl.querySelectorAll('[data-action="toggle-star"]').forEach((btn) => {
        if (btn.dataset.word?.toLowerCase() === low && (btn.dataset.lang || activeLang) === lang) {
            btn.setAttribute('aria-pressed', savedNow ? 'true' : 'false');
            btn.setAttribute('aria-label', savedNow ? `Remove ${entry.word} from saved` : `Save ${entry.word}`);
            btn.innerHTML = starSvg(savedNow);
        }
    });
    return savedNow;
}

function recordRecentSearch(query, mode = 'auto', lang = activeLang) {
    const clean = String(query || '').trim();
    if (!clean || clean.length < 2) return;
    const list = recentByLang[lang] || [];
    const next = [{ q: clean, mode }, ...list.filter((x) => x.q.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    recentByLang[lang] = next;
    try { localStorage.setItem(STORAGE.recent, JSON.stringify(recentByLang)); } catch (_) {}
    renderHomeHelpers();
}

function renderHomeHelpers() {
    const cfg = getCfg(activeLang);
    starterRow.innerHTML = cfg.starters
        .map((s) => `<button type="button" data-action="starter" data-query="${escapeHtml(s.query)}" lang="${cfg.code}">${escapeHtml(s.label)}</button>`)
        .join('<span aria-hidden="true">·</span>');

    const recent = recentByLang[activeLang] || [];
    if (!recent.length) {
        recentBar.innerHTML = '';
        return;
    }
    recentBar.innerHTML =
        `<span>recent:</span>` +
        recent
            .map((r) => `<button type="button" data-action="recent" data-query="${escapeHtml(r.q)}">${escapeHtml(r.q)}</button>`)
            .join('<span aria-hidden="true">·</span>') +
        `<button type="button" class="recent-clear-btn" data-action="clear-recent" aria-label="clear recent searches">clear</button>`;
}

// --- URL & History Routing ---

function parseUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const l = params.get('l');
    const q = params.get('q') || '';
    const langParam = params.get('lang');
    let parsedMode = null;
    if (langParam === 'en') parsedMode = 'en';
    else if (langParam === 'fr' || langParam === 'es' || langParam === 'target') parsedMode = 'target';
    else if (langParam === 'auto') parsedMode = 'auto';
    return {
        dictLang: l === 'es' ? 'es' : l === 'fr' ? 'fr' : null,
        query: q,
        mode: parsedMode,
    };
}

function updateUrl(query, mode = langMode, pushHistory = false) {
    const params = new URLSearchParams();
    if (activeLang !== 'es') params.set('l', activeLang);
    if (query) params.set('q', query);
    if (mode !== 'auto') params.set('lang', mode === 'target' ? activeLang : 'en');
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    const state = { l: activeLang, q: query || '', mode };
    try {
        if (pushHistory) history.pushState(state, '', nextUrl);
        else history.replaceState(state, '', nextUrl);
    } catch (_) {}
}

// --- Versioned Data Loader & Indexing ---

async function ensureManifest() {
    if (dataManifest) return dataManifest;
    if (!manifestPromise) {
        manifestPromise = fetch('./data/manifest.json')
            .then((r) => (r.ok ? r.json() : null))
            .then((m) => { dataManifest = m; return m; })
            .catch(() => null);
    }
    return manifestPromise;
}

function resolveDataUrl(code, fileKey) {
    const entry = dataManifest?.[code]?.files?.[fileKey];
    if (entry?.path) {
        return `./${entry.path}${entry.hash ? `?v=${entry.hash}` : ''}`;
    }
    return `./${getCfg(code).fallbacks[fileKey]}`;
}

async function fetchGzJson(url) {
    if (typeof DecompressionStream === 'undefined') {
        throw new Error('Your browser does not support DecompressionStream (required for offline dictionaries).');
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const ds = new DecompressionStream('gzip');
    const stream = res.body.pipeThrough(ds);
    const text = await new Response(stream).text();
    return JSON.parse(text);
}

function buildSlotIndices(slot, { rebuildEn = false } = {}) {
    const wordsObj = slot.dict?.words || {};
    const keys = Object.keys(wordsObj);
    slot.wordList = keys;
    slot.wordRank = new Map();
    slot.wordNormMap = new Map();
    slot.top100Verbs = null;
    slot.coreIrregVerbs = null;

    const wordsByFreq = new Array(keys.length);
    for (let i = 0; i < keys.length; i++) {
        const w = keys[i];
        const entries = wordsObj[w];
        let explicitRank = null;
        if (Array.isArray(entries)) {
            for (let j = 0; j < entries.length; j++) {
                if (typeof entries[j].rank === 'number') {
                    explicitRank = entries[j].rank;
                    break;
                }
            }
        }
        const rank = explicitRank !== null ? explicitRank : (i + 1);
        const norm = normalize(w);
        slot.wordRank.set(w, rank);
        addNormEntry(slot.wordNormMap, norm, w);
        wordsByFreq[i] = { w, norm, rank };
    }
    wordsByFreq.sort((a, b) => a.rank - b.rank);
    slot.wordsByFreq = wordsByFreq;
    slot.sortedWordNorms = Array.from(slot.wordNormMap.keys()).sort();

    slot.formNormMap = new Map();
    const formKeys = Object.keys(slot.formIndex || {});
    slot.formKeys = formKeys;
    slot.formNorms = new Array(formKeys.length);
    for (let i = 0; i < formKeys.length; i++) {
        const fk = formKeys[i];
        const nf = normalize(fk);
        slot.formNorms[i] = nf;
        addNormEntry(slot.formNormMap, nf, fk);
    }
    slot.sortedFormNorms = Array.from(slot.formNormMap.keys()).sort();

    if (rebuildEn && slot.enIndex) {
        const enKeys = Object.keys(slot.enIndex);
        slot.enWordsByFreq = enKeys;
        slot.enRank = new Map();
        for (let i = 0; i < enKeys.length; i++) {
            slot.enRank.set(enKeys[i], i + 1);
        }
        slot.sortedEnWords = [...enKeys].sort();
    }
}

async function ensureLangLoaded(code) {
    const slot = getSlot(code);
    if (slot.stage === 'stage1' || slot.stage === 'loading2' || slot.stage === 'full') {
        if (slot.stage === 'stage1') ensureLangFull(code);
        return slot;
    }
    if (slot.stage1Promise) {
        if (activeLang === code && searchInput.value.trim()) {
            setStatus(`loading ${getCfg(code).name} dictionary…`);
        }
        return slot.stage1Promise;
    }

    slot.stage = 'loading1';
    if (activeLang === code && searchInput.value.trim()) {
        setStatus(`loading ${getCfg(code).name} dictionary…`);
    }

    slot.stage1Promise = (async () => {
        await ensureManifest();
        const [d10, f10, enIdx] = await Promise.all([
            fetchGzJson(resolveDataUrl(code, 'dict10k')),
            fetchGzJson(resolveDataUrl(code, 'forms10k')),
            fetchGzJson(resolveDataUrl(code, 'reverse')),
        ]);
        slot.dict = d10;
        slot.formIndex = f10.forms || f10 || {};
        slot.enIndex = enIdx || {};
        buildSlotIndices(slot, { rebuildEn: true });
        slot.stage = 'stage1';
        slot.stage1Promise = null;

        if (activeLang === code) {
            setStatus('');
            const q = searchInput.value.trim();
            if (q && !lastQueryState?.hadResults) {
                runQuery(q, { pushHistory: false, showSuggestions: false });
            }
        }
        ensureLangFull(code);
        return slot;
    })().catch((err) => {
        console.error(`Stage 1 load failed (${code}):`, err);
        slot.stage = 'error';
        slot.stage1Promise = null;
        if (activeLang === code) {
            setStatus(`could not load ${getCfg(code).name} dictionary.`, 'error', { retryAction: 'retry-stage1' });
        }
        throw err;
    });

    return slot.stage1Promise;
}

function ensureLangFull(code, { isRetry = false } = {}) {
    const slot = getSlot(code);
    if (slot.stage === 'full' || slot.stage2Promise) return slot.stage2Promise;
    if (slot.stage !== 'stage1') return null;

    slot.stage = 'loading2';
    slot.stage2Promise = (async () => {
        await ensureManifest();
        const [fullDict, fullForms, audioMap] = await Promise.all([
            fetchGzJson(resolveDataUrl(code, 'dict')),
            fetchGzJson(resolveDataUrl(code, 'forms')),
            fetchGzJson(resolveDataUrl(code, 'formAudio')).catch(() => ({})),
        ]);
        slot.dict = fullDict;
        slot.formIndex = fullForms.forms || fullForms || {};
        slot.formAudio = audioMap || {};
        buildSlotIndices(slot, { rebuildEn: false });
        slot.stage = 'full';
        slot.stage2Promise = null;

        if (activeLang === code) {
            // Only clear status or re-run if the user's current query had NO results yet.
            // Never disrupt an open entry/conjugation table while the user is reading.
            setStatus('');
            const q = searchInput.value.trim();
            if (q && lastQueryState && lastQueryState.query === q && !lastQueryState.hadResults) {
                runQuery(q, { pushHistory: false, showSuggestions: false });
            }
        }
        return slot;
    })().catch((err) => {
        console.error(`Stage 2 load failed (${code}):`, err);
        // Reset stage back to 'stage1' so retry works and spinner never sticks.
        slot.stage = 'stage1';
        slot.stage2Promise = null;
        // Silently retry once if online (recovers cleanly from Service Worker takeover aborts or brief blips).
        if (!isRetry && navigator.onLine !== false) {
            setTimeout(() => {
                if (getSlot(code).stage === 'stage1') ensureLangFull(code, { isRetry: true });
            }, 600);
            return null;
        }
        if (activeLang === code) {
            const name = getCfg(code).name;
            if (navigator.onLine === false) {
                setStatus(`core 10k ${name} dictionary ready (offline).`);
            } else {
                setStatus(`core 10k ${name} dictionary ready — couldn’t load full dictionary.`, 'error', { retryAction: 'retry-stage2' });
            }
        }
        return null;
    });

    return slot.stage2Promise;
}

function syncSwitcherUi() {
    langSwitcher.querySelectorAll('.lang-seg').forEach((btn) => {
        const isCurrent = btn.dataset.dictLang === activeLang;
        btn.classList.toggle('active', isCurrent);
        btn.setAttribute('aria-checked', isCurrent ? 'true' : 'false');
        btn.tabIndex = isCurrent ? 0 : -1;
        if (!isCurrent && document.activeElement === btn) btn.blur();
    });
}

function syncModeUi({ persist = false } = {}) {
    const cfg = getCfg(activeLang);
    let label = 'auto';
    let placeholder = `search ${cfg.name}, english, or a sentence…`;
    if (langMode === 'target') {
        label = `${cfg.short}→en`;
        placeholder = `search ${cfg.name} or a sentence…`;
    } else if (langMode === 'en') {
        label = `en→${cfg.short}`;
        placeholder = `search english to ${cfg.name}…`;
    }
    langToggle.innerHTML = `${escapeHtml(label)} <span aria-hidden="true">▾</span>`;
    langToggle.setAttribute('aria-label', `search direction: ${label}. press alt+m to change`);
    searchInput.placeholder = placeholder;
    if (persist) {
        try { localStorage.setItem(STORAGE.mode, langMode); } catch (_) {}
    }
}

function setLangMode(nextMode, { persist = true, rerun = false } = {}) {
    langMode = nextMode;
    syncModeUi({ persist });
    if (rerun) {
        const q = searchInput.value.trim();
        if (q) runQuery(q, { pushHistory: false, showSuggestions: false });
    }
}

function cycleLangMode() {
    const order = ['auto', 'target', 'en'];
    const next = order[(order.indexOf(langMode) + 1) % order.length];
    setLangMode(next, { persist: true, rerun: true });
    const q = searchInput.value.trim();
    updateUrl(q, langMode, false);
}

function syncMobileDock() {
    if (!mobileSearchDock) return;
    const active = Boolean(
        searchContainer.classList.contains('has-results')
        && lastQueryState?.hadResults
        && searchBoxOutOfView
    );
    mobileSearchDock.hidden = !active;
    if (active && mobileDockLabel) {
        mobileDockLabel.textContent = searchInput.value.trim() || 'search…';
    }
}

function enterSearchMode({ animate = true } = {}) {
    if (searchContainer.classList.contains('has-results')) {
        syncMobileDock();
        return;
    }
    clearTimeout(layoutAnimTimer);
    searchContainer.classList.remove('home-entering');
    searchContainer.classList.add('has-results');
    if (animate) {
        searchContainer.classList.add('search-entering');
        layoutAnimTimer = setTimeout(() => {
            searchContainer.classList.remove('search-entering');
        }, 320);
    }
    syncMobileDock();
}

function clearResultsView({ toHome = true, animateHome = true } = {}) {
    stopAllAudio();
    closeAudioPopover();
    hideSuggestions();
    resultEl.innerHTML = '';
    renderedEntries.clear();
    lastQueryState = null;
    if (toHome) {
        if (!statusEl.classList.contains('error')) setStatus('');
        const wasSearching = searchContainer.classList.contains('has-results');
        clearTimeout(layoutAnimTimer);
        searchContainer.classList.remove('has-results', 'search-entering');
        if (isCompactMobile() && document.activeElement === searchInput) {
            searchInput.blur();
        }
        if (wasSearching && animateHome) {
            searchContainer.classList.add('home-entering');
            layoutAnimTimer = setTimeout(() => {
                searchContainer.classList.remove('home-entering');
            }, 260);
        }
        renderHomeHelpers();
    }
    syncMobileDock();
}

async function switchDictionaryLanguage(code, { pushHistory = true, keepQuery = true, nextQuery = undefined, nextMode = undefined, persistLang = true } = {}) {
    if (code !== 'fr' && code !== 'es') return;
    stopAllAudio();
    closeAudioPopover();
    hideSuggestions();

    const queryToKeep = nextQuery !== undefined ? nextQuery : (keepQuery ? searchInput.value.trim() : '');
    const changed = activeLang !== code;
    activeLang = code;
    if (persistLang) {
        try { localStorage.setItem(STORAGE.dictLang, code); } catch (_) {}
    }
    if (changed) resetDrillScore();

    if (nextMode !== undefined) setLangMode(nextMode, { persist: false });
    else syncModeUi({ persist: false });
    syncSwitcherUi();
    renderHomeHelpers();

    searchInput.value = queryToKeep;
    syncClearButton();
    updateUrl(queryToKeep, langMode, pushHistory);

    const slot = getSlot(code);
    if (slot.stage === 'stage1' || slot.stage === 'loading2' || slot.stage === 'full') {
        if (slot.stage === 'stage1') ensureLangFull(code);
        setStatus('');
        if (queryToKeep) {
            runQuery(queryToKeep, { pushHistory: false, showSuggestions: false });
        } else {
            clearResultsView({ toHome: true });
        }
        return;
    }

    // Preserve the query while loading the new language cleanly.
    clearResultsView({ toHome: !queryToKeep, animateHome: false });
    if (queryToKeep) enterSearchMode({ animate: false });
    try {
        await ensureLangLoaded(code);
        if (activeLang === code) {
            const currentQ = searchInput.value.trim();
            if (currentQ) runQuery(currentQ, { pushHistory: false, showSuggestions: false });
            else clearResultsView({ toHome: true });
        }
    } catch (_) {}
}

// --- Lookup, Stemming & Ranking Engine ---

function findWordsInSlot(slot, query) {
    const words = slot.dict?.words;
    if (!words) return [];
    const low = query.toLowerCase();
    const norm = normalize(low);
    const out = [];
    const seen = new Set();

    const addKey = (k, isAlt) => {
        if (seen.has(k) || !words[k]) return;
        seen.add(k);
        for (const entry of words[k]) {
            out.push({ key: k, entry, isAlt, exact: k === low });
        }
    };

    if (words[low]) addKey(low, false);
    const normMatches = readNormValues(slot.wordNormMap, norm);
    for (const k of normMatches) addKey(k, k !== low);
    return out;
}

function stripSpanishEnclitic(slot, formLow) {
    // Deterministic fallback for Spanish combined clitics (dame, dímelo, hazlo, vámonos, siéntate)
    if (slot.code !== 'es' || formLow.length < 4) return [];
    const enclitics = [
        'melo', 'mela', 'melos', 'melas', 'telo', 'tela', 'telos', 'telas',
        'selo', 'sela', 'selos', 'selas', 'noslo', 'nosla', 'noslos', 'noslas',
        'me', 'te', 'se', 'lo', 'la', 'los', 'las', 'le', 'les', 'nos', 'os',
    ];
    const deaccent = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const results = [];
    for (const cl of enclitics) {
        if (!formLow.endsWith(cl)) continue;
        const base = formLow.slice(0, -cl.length);
        if (base.length < 2) continue;
        const candidates = [base, deaccent(base)];
        if (cl === 'nos' && base.endsWith('mo')) candidates.push(base + 's', deaccent(base) + 's');
        for (const cand of candidates) {
            if (slot.formIndex[cand]) {
                for (const lem of slot.formIndex[cand]) {
                    if (!results.includes(lem)) results.push(lem);
                }
            } else {
                const normHits = readNormValues(slot.formNormMap, normalize(cand));
                for (const fk of normHits) {
                    for (const lem of (slot.formIndex[fk] || [])) {
                        if (!results.includes(lem)) results.push(lem);
                    }
                }
            }
        }
        if (results.length) break;
    }
    return results;
}

function findFormsInSlot(slot, query) {
    const low = query.toLowerCase();
    const norm = normalize(low);
    const exactLemmas = [];
    const altLemmas = [];
    const seen = new Set();

    const add = (target, list) => {
        for (const lem of (list || [])) {
            if (seen.has(lem)) continue;
            seen.add(lem);
            target.push(lem);
        }
    };

    if (slot.formIndex[low]) add(exactLemmas, slot.formIndex[low]);
    const normKeys = readNormValues(slot.formNormMap, norm);
    for (const fk of normKeys) {
        if (fk !== low) add(altLemmas, slot.formIndex[fk]);
    }
    if (!exactLemmas.length && !altLemmas.length && slot.code === 'es') {
        add(exactLemmas, stripSpanishEnclitic(slot, low));
    }
    return { exactLemmas, altLemmas };
}

function getEnglishStemCandidates(word) {
    const out = [];
    if (IRREGULAR_EN_FORMS[word]) out.push(IRREGULAR_EN_FORMS[word]);
    if (word.endsWith('ies') && word.length > 4) out.push(word.slice(0, -3) + 'y');
    if (word.endsWith('es') && word.length > 3) out.push(word.slice(0, -2), word.slice(0, -1));
    if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) out.push(word.slice(0, -1));
    if (word.endsWith('ied') && word.length > 4) out.push(word.slice(0, -3) + 'y');
    if (word.endsWith('ed') && word.length > 4) {
        const stem = word.slice(0, -2);
        out.push(stem, stem + 'e');
        if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) out.push(stem.slice(0, -1));
    }
    if (word.endsWith('ing') && word.length > 5) {
        const stem = word.slice(0, -3);
        out.push(stem, stem + 'e');
        if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) out.push(stem.slice(0, -1));
    }
    if (word.endsWith('ier') && word.length > 4) out.push(word.slice(0, -3) + 'y');
    if (word.endsWith('iest') && word.length > 5) out.push(word.slice(0, -4) + 'y');
    return [...new Set(out)];
}

function resolveEnglishQuery(slot, query) {
    const low = query.toLowerCase().trim();
    const enIndex = slot.enIndex;
    if (!enIndex || !low) return null;

    // P1 fix: NEVER overwrite a real English dictionary headword with a stem (fixes seed, butter, news, bed).
    if (enIndex[low]?.length) {
        return { words: enIndex[low], stemmedFrom: null, canonical: low };
    }
    const stripped = low.replace(/^to\s+/, '');
    if (stripped !== low && enIndex[stripped]?.length) {
        return { words: enIndex[stripped], stemmedFrom: low, canonical: stripped };
    }
    for (const cand of getEnglishStemCandidates(stripped)) {
        if (enIndex[cand]?.length) {
            return { words: enIndex[cand], stemmedFrom: low, canonical: cand };
        }
    }
    return null;
}

function isSentenceQuery(slot, query) {
    if (langMode === 'en') return false;
    const trimmed = query.trim();
    const tokens = trimmed.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu) || [];
    if (tokens.length < 2) return false;
    // Exact dictionary lexical items (e.g. "pomme de terre", "par cœur", "por favor") are NOT sentences,
    // while 3+ word dictionary phrases/proverbs (e.g. "pienso, luego existo", "je pense, donc je suis")
    // still get a full interlinear breakdown alongside their idiomatic phrase translation.
    const exactEntries = slot.dict?.words?.[trimmed.toLowerCase()];
    if (exactEntries?.length) {
        const isSentencePhrase = tokens.length >= 3 && exactEntries.every((e) => e.pos === 'phrase' || e.pos === 'proverb');
        if (!isSentencePhrase) return false;
    }
    if (langMode === 'auto' && slot.enIndex?.[trimmed.toLowerCase()]) return false;

    // P1 fix: prevent 2-word English phrases ("a dog", "the house") from triggering target sentence glossing.
    if (tokens.length === 2) {
        const low0 = tokens[0].toLowerCase();
        const low1 = tokens[1].toLowerCase();
        if (EN_STOPWORDS.has(low0) && slot.enIndex?.[low1]?.length) {
            // Check if token 1 is genuinely a target-language word with stronger rank; if not, it's English.
            if (!slot.dict?.words?.[low1] && !slot.formIndex?.[low1]) return false;
        }
    }

    const cfg = getCfg(slot.code);
    let targetHits = 0;
    let enOnlyHits = 0;
    for (const tok of tokens) {
        const low = tok.toLowerCase();
        const isTarget = Boolean(
            cfg.grammarGloss[low] ||
            slot.dict?.words?.[low] ||
            slot.formIndex?.[low] ||
            (slot.code === 'fr' && FR_ELISION_RE.test(tok))
        );
        const isEn = Boolean(EN_STOPWORDS.has(low) || slot.enIndex?.[low]);
        if (isTarget) targetHits++;
        if (isEn && !isTarget) enOnlyHits++;
    }
    if (enOnlyHits > 0 && targetHits <= enOnlyHits) return false;
    return targetHits >= Math.max(2, Math.ceil(tokens.length * 0.5));
}

function classifyAutoQuery(slot, query) {
    const low = query.toLowerCase().trim();
    const targetWords = findWordsInSlot(slot, low);
    const targetForms = findFormsInSlot(slot, low);
    const hasTarget = targetWords.length > 0 || targetForms.exactLemmas.length > 0 || targetForms.altLemmas.length > 0;
    const enRes = resolveEnglishQuery(slot, low);
    const hasEn = Boolean(enRes && enRes.words.length > 0);

    if (hasTarget && !hasEn) return { mode: 'target', altBanner: null };
    if (!hasTarget && hasEn) return { mode: 'en', altBanner: null };
    if (!hasTarget && !hasEn) return { mode: 'target', altBanner: null };

    // Both exist (e.g. pain, red, chat, pan, house)
    let bestTargetRank = Infinity;
    for (const w of targetWords) {
        if (w.exact) bestTargetRank = Math.min(bestTargetRank, getEntryRank(w.entry, slot, w.key));
    }
    for (const lem of targetForms.exactLemmas) {
        const r = slot.wordRank.get(lem);
        if (typeof r === 'number') bestTargetRank = Math.min(bestTargetRank, r);
    }

    const topEnTarget = enRes.words[0];
    const bestEnRank = slot.wordRank.get(topEnTarget) ?? Infinity;

    // Prefer exact target match when it is common or accented; show one quiet alt banner if the other language is also common.
    const hasAccent = normalize(low) !== low;
    const enWins = !hasAccent && !targetWords.some((w) => w.exact) && !targetForms.exactLemmas.length
        ? true
        : (!hasAccent && bestEnRank < 2500 && bestTargetRank > bestEnRank * 4);

    if (enWins) {
        const targetPreview = targetWords[0]?.entry?.word || targetForms.exactLemmas[0];
        const alt = bestTargetRank <= 5000 && targetPreview
            ? { targetMode: 'target', label: `also in ${getCfg(slot.code).name}: ${targetPreview}`, actionLabel: `view ${getCfg(slot.code).short}→en` }
            : null;
        return { mode: 'en', altBanner: alt };
    }

    const alt = !enRes.stemmedFrom && bestEnRank <= 5000
        ? { targetMode: 'en', label: `also english: “${low}” → ${topEnTarget}`, actionLabel: `view en→${getCfg(slot.code).short}` }
        : null;
    return { mode: 'target', altBanner: alt };
}

// --- Audio & TTS Engine (Offline-Resilient) ---

function stopAllAudio() {
    if (activeAudio) {
        try { activeAudio.pause(); } catch (_) {}
        activeAudio = null;
    }
    if (activeAudioBtn) {
        activeAudioBtn.classList.remove('is-playing');
        activeAudioBtn = null;
    }
    if ('speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch (_) {}
    }
}

function speakTts(text, langCode, region, btn = null) {
    if (!('speechSynthesis' in window) || !text) {
        setStatus('audio unavailable offline.');
        return false;
    }
    stopAllAudio();
    const cfg = getCfg(langCode);
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = cfg.regionTts?.[region] || cfg.ttsLang;
    utt.rate = 0.94;
    if (btn) {
        btn.classList.add('is-playing');
        activeAudioBtn = btn;
    }
    const clear = () => {
        if (activeAudioBtn === btn && btn) {
            btn.classList.remove('is-playing');
            activeAudioBtn = null;
        }
    };
    utt.onend = clear;
    utt.onerror = clear;
    window.speechSynthesis.speak(utt);
    return true;
}

function playAudioUrl(url, { fallbackText = '', lang = activeLang, region = null, btn = null } = {}) {
    stopAllAudio();
    if (!url) {
        speakTts(fallbackText, lang, region, btn);
        return;
    }
    const audio = new Audio(url);
    activeAudio = audio;
    if (btn) {
        btn.classList.add('is-playing');
        activeAudioBtn = btn;
    }
    const cleanup = () => {
        if (activeAudio === audio) activeAudio = null;
        if (activeAudioBtn === btn && btn) {
            btn.classList.remove('is-playing');
            activeAudioBtn = null;
        }
    };
    audio.addEventListener('ended', cleanup);
    audio.addEventListener('error', () => {
        cleanup();
        if (fallbackText) {
            speakTts(fallbackText, lang, region, btn);
        } else {
            setStatus('audio recording unavailable offline.');
        }
    });
    audio.play().catch(() => {
        cleanup();
        if (fallbackText) speakTts(fallbackText, lang, region, btn);
    });
}

function getEntryAudioOptions(entry, lang) {
    const cfg = getCfg(lang);
    const opts = [];
    if (entry.audio) {
        opts.push({ code: cfg.defaultRegion, name: cfg.regionNames[cfg.defaultRegion] || cfg.defaultRegion, url: entry.audio });
    }
    if (entry.ra && typeof entry.ra === 'object') {
        for (const [rc, url] of Object.entries(entry.ra)) {
            if (url && !opts.some((o) => o.code === rc)) {
                opts.push({ code: rc, name: cfg.regionNames[rc] || rc, url });
            }
        }
    }
    return opts;
}

function getPreferredAudio(entry, lang) {
    const opts = getEntryAudioOptions(entry, lang);
    if (!opts.length) return null;
    const pref = preferredRegionByLang[lang];
    return opts.find((o) => o.code === pref) || opts[0];
}

function openAudioPopover(anchorBtn, entryId) {
    const meta = renderedEntries.get(entryId);
    if (!meta) return;
    const opts = getEntryAudioOptions(meta.entry, meta.lang);
    if (opts.length < 2) return;

    const current = getPreferredAudio(meta.entry, meta.lang);
    popoverAnchorBtn = anchorBtn;
    anchorBtn.setAttribute('aria-expanded', 'true');
    audioPopover.innerHTML = opts
        .map((o) => {
            const active = current && current.code === o.code;
            return `<button type="button" class="audio-opt${active ? ' is-active' : ''}" role="menuitemradio" aria-checked="${active ? 'true' : 'false'}" data-entry-id="${escapeHtml(entryId)}" data-region="${escapeHtml(o.code)}" data-url="${escapeHtml(o.url)}"><span>${escapeHtml(o.name)}</span><span class="audio-opt-code">${escapeHtml(o.code.toLowerCase())}</span></button>`;
        })
        .join('');
    audioPopover.hidden = false;

    const r = anchorBtn.getBoundingClientRect();
    const popW = audioPopover.offsetWidth || 200;
    const popH = audioPopover.offsetHeight || 130;
    let left = Math.min(Math.max(8, r.left), window.innerWidth - popW - 8);
    let top = r.bottom + 6;
    if (top + popH > window.innerHeight - 8) top = Math.max(8, r.top - popH - 6);
    audioPopover.style.left = `${Math.round(left)}px`;
    audioPopover.style.top = `${Math.round(top)}px`;

    const first = audioPopover.querySelector('.audio-opt.is-active') || audioPopover.querySelector('.audio-opt');
    first?.focus();
}

function closeAudioPopover({ restoreFocus = false } = {}) {
    if (audioPopover.hidden) return;
    audioPopover.hidden = true;
    audioPopover.innerHTML = '';
    if (popoverAnchorBtn) {
        popoverAnchorBtn.setAttribute('aria-expanded', 'false');
        if (restoreFocus) popoverAnchorBtn.focus();
        popoverAnchorBtn = null;
    }
}

// --- Unified Conjugation Plate + Inspector Strip (FR & ES) ---

const FR_IMPERATIVE_STRIP_RE = /-(?:t'en|nous-en|vous-en|toi|nous|vous)$/i;
const FR_PRONOMINAL_PREFIX_RE = /^(?:m'en |t'en |s'en |nous en |vous en |me |te |se |nous |vous |m'|t'|s')/i;
const ES_REFLEXIVE_PREFIX_RE = /^(?:me |te |se |nos |os )/i;

function formatFrPronoun(personIdx, form) {
    if (personIdx === 0 && /^[aeiouhâàéèêëîïôùûœ]/i.test(form)) return "j'";
    return LANG_CONFIG.fr.persons[personIdx];
}

function findFormByTags(forms, reqTags, excludeTags = []) {
    if (!forms) return null;
    for (const f of forms) {
        const t = f.tags;
        if (!t || !f.form || f.form === '-') continue;
        if (reqTags.every((r) => t.includes(r)) && !excludeTags.some((e) => t.includes(e))) {
            return f;
        }
    }
    return null;
}

function extractFrConjugationData(entry, slot) {
    const forms = entry.forms || [];
    const word = entry.word;
    const pTags = [
        ['first-person', 'singular'], ['second-person', 'singular'], ['third-person', 'singular'],
        ['first-person', 'plural'], ['second-person', 'plural'], ['third-person', 'plural'],
    ];
    const get = (tenseTags, personIdx, excl = []) => findFormByTags(forms, [...tenseTags, ...pTags[personIdx]], excl);

    const presPartObj = findFormByTags(forms, ['participle', 'present']);
    const presPart = presPartObj?.form || '';
    const pastPartObj = findFormByTags(forms, ['participle', 'past'], ['f', 'plural']);
    const pp = pastPartObj?.form || '';

    const isSen = word.startsWith("s'en ");
    const isPronom = isSen || word.startsWith('se ') || word.startsWith("s'");
    const usesEtre = entry.aux === 'être' || isPronom;

    // Detect truly impersonal verbs (ONLY 3rd sg exists in present, never defective verbs like clore!)
    const presentCounts = [0, 1, 2, 3, 4, 5].map((i) => Boolean(get(['indicative', 'present'], i)));
    const isImpersonal = presentCounts[2] && !presentCounts[0] && !presentCounts[1] && !presentCounts[3] && !presentCounts[4] && !presentCounts[5];

    const buildTense = (tenseKey, reqTags, excl = []) =>
        [0, 1, 2, 3, 4, 5].map((i) => {
            const f = get(reqTags, i, excl);
            if (!f) return null;
            return { form: f.form, ipa: f.ipa || '', audioUrl: slot.formAudio[`${word}|verb|${f.form}`] || null };
        });

    const pcomp = [0, 1, 2, 3, 4, 5].map((i) => {
        if (!pp) return null;
        if (isImpersonal && i !== 2) return null;
        if (usesEtre) {
            const agr = ['(e)', '(e)', '(e)', '(e)s', '(e)(s)', '(e)s'][i];
            const aux = isSen
                ? ["m'en suis", "t'en es", "s'en est", 'nous en sommes', 'vous en êtes', "s'en sont"][i]
                : isPronom
                    ? ['me suis', "t'es", "s'est", 'nous sommes', 'vous êtes', 'se sont'][i]
                    : ['suis', 'es', 'est', 'sommes', 'êtes', 'sont'][i];
            const plainAux = `${aux} ${pp}`;
            return { form: `${aux} ${pp}${agr}`, plain: plainAux, ipa: pastPartObj?.ipa || '', audioUrl: null, auxNote: isPronom ? 'pronominal verb: auxiliary être (agreement depends on direct object)' : 'movement/state verb: auxiliary être + agreement' };
        }
        const aux = ['ai', 'as', 'a', 'avons', 'avez', 'ont'][i];
        return { form: `${aux} ${pp}`, plain: `${aux} ${pp}`, ipa: pastPartObj?.ipa || '', audioUrl: null, auxNote: 'auxiliary avoir + past participle' };
    });

    const imper = [0, 1, 2, 3, 4, 5].map((i) => {
        if (![1, 3, 4].includes(i)) return null;
        const f = get(['imperative'], i, ['past', 'negative']);
        if (!f) return null;
        return { form: f.form, ipa: f.ipa || '', audioUrl: slot.formAudio[`${word}|verb|${f.form}`] || null };
    });

    const data = {
        pres: buildTense('pres', ['indicative', 'present']),
        imp: buildTense('imp', ['indicative', 'imperfect']),
        fut: buildTense('fut', ['indicative', 'future']),
        cond: buildTense('cond', ['conditional']),
        subj: buildTense('subj', ['subjunctive', 'present']),
        pcomp,
        psim: buildTense('psim', ['indicative', 'past', 'historic']),
        simp: buildTense('simp', ['subjunctive', 'imperfect']),
        imper,
    };

    const baseInf = word.replace(/^(?:s'en |se |s')/i, '');
    const grp = baseInf.endsWith('er') ? '-er' : baseInf.endsWith('ir') ? '-ir' : baseInf.endsWith('re') ? '-re' : '';
    const hasIrr = Boolean(entry.irr && Object.keys(entry.irr).length);
    const infDesc = [
        isPronom ? 'pronominal' : (hasIrr ? 'irregular / pattern' : 'regular'),
        grp ? `${grp} verb` : 'verb',
        usesEtre ? '· used with être' : '· used with avoir',
    ].join(' ');
    const ppIrr = getIrrMeta(entry, 'pcomp', 0);
    const metaForms = {
        inf: {
            key: 'meta:inf',
            form: word,
            speakText: word,
            pronoun: '',
            personLabel: '',
            tenseLabel: 'infinitive',
            ipa: entry.ipa || '',
            audioUrl: getPreferredAudio(entry, 'fr')?.url || null,
            tier: 0,
            reason: infDesc,
            extra: '',
        },
        presp: presPart ? {
            key: 'meta:presp',
            form: presPart,
            speakText: presPart,
            pronoun: '',
            personLabel: '',
            tenseLabel: 'present participle',
            ipa: presPartObj?.ipa || '',
            audioUrl: slot.formAudio[`${word}|verb|${presPart}`] || null,
            tier: 0,
            reason: `used with « en » (« en ${presPart} ») or as an adjective`,
            extra: '',
        } : null,
        pastp: pp ? {
            key: 'meta:pastp',
            form: pp,
            speakText: pp,
            pronoun: '',
            personLabel: '',
            tenseLabel: 'past participle',
            ipa: pastPartObj?.ipa || '',
            audioUrl: slot.formAudio[`${word}|verb|${pp}`] || null,
            tier: ppIrr.tier,
            reason: ppIrr.reason || (usesEtre ? 'regular · used with être' : 'regular · used with avoir'),
            extra: '',
        } : null,
    };

    return {
        data,
        metaForms,
        sections: [
            ['pres', 'imp', 'fut', 'cond', 'subj'],
            ['psim', 'simp', 'imper', 'pcomp'],
        ],
        wideTense: 'pcomp',
        allTenses: ['pres', 'imp', 'fut', 'cond', 'subj', 'psim', 'simp', 'imper', 'pcomp'],
    };
}

function extractEsConjugationData(entry, slot) {
    const forms = entry.forms || [];
    const word = entry.word;
    const isReflexive = word.endsWith('se') && word.length > 3;

    const pTags = [
        ['first-person', 'singular'],
        ['second-person', 'singular'],
        ['third-person', 'singular'],
        ['first-person', 'plural'],
        ['second-person', 'plural'],
        ['third-person', 'plural'],
    ];

    const get = (tenseTags, personIdx, excl = []) => {
        const extraExcl = personIdx === 1 ? ['vos-form', 'formal', 'second-person-semantically', ...excl] : excl;
        return findFormByTags(forms, [...tenseTags, ...pTags[personIdx]], extraExcl);
    };

    const gerundObj = findFormByTags(forms, ['gerund']);
    const gerund = gerundObj?.form || '';
    const pastPartObj = findFormByTags(forms, ['participle', 'past'], ['f', 'plural']);
    const pp = pastPartObj?.form || '';

    const presentCounts = [0, 1, 2, 3, 4, 5].map((i) => Boolean(get(['indicative', 'present'], i)));
    const isImpersonal = presentCounts[2] && !presentCounts[0] && !presentCounts[1] && !presentCounts[3] && !presentCounts[4] && !presentCounts[5];

    const buildTense = (reqTags, excl = [], altExtraFn = null) =>
        [0, 1, 2, 3, 4, 5].map((i) => {
            const f = get(reqTags, i, excl);
            if (!f) return null;
            let formText = f.form;
            if (word === 'haber' && reqTags.includes('present') && reqTags.includes('indicative') && i === 2 && formText === 'ha') {
                formText = 'ha / hay';
            }
            const extra = altExtraFn ? altExtraFn(i) : '';
            return { form: formText, ipa: f.ipa || '', audioUrl: slot.formAudio[`${word}|verb|${f.form}`] || null, extra };
        });

    const haberAux = ['he', 'has', 'ha', 'hemos', 'habéis', 'han'];
    const reflPron = ['me', 'te', 'se', 'nos', 'os', 'se'];
    const perf = [0, 1, 2, 3, 4, 5].map((i) => {
        if (!pp) return null;
        if (isImpersonal && i !== 2) return null;
        const form = isReflexive ? `${reflPron[i]} ${haberAux[i]} ${pp}` : `${haberAux[i]} ${pp}`;
        return { form, plain: form, ipa: pastPartObj?.ipa || '', audioUrl: null, auxNote: 'auxiliary haber + participio' };
    });

    const simp = buildTense(['subjunctive', 'imperfect'], ['imperfect-se'], (i) => {
        const seForm = get(['subjunctive', 'imperfect-se'], i);
        return seForm ? `alternate -se form: ${seForm.form}` : '';
    });

    const imper = [0, 1, 2, 3, 4, 5].map((i) => {
        if (i === 0) return null;
        let f = null;
        if (i === 1) f = get(['imperative', 'affirmative'], 1) || get(['imperative'], 1, ['negative']);
        else if (i === 2) f = findFormByTags(forms, ['imperative', 'affirmative', 'formal', 'singular']) || get(['imperative', 'affirmative'], 2) || get(['imperative'], 2, ['negative']);
        else if (i === 3) f = get(['imperative', 'affirmative'], 3) || get(['imperative'], 3, ['negative']);
        else if (i === 4) f = get(['imperative', 'affirmative'], 4) || get(['imperative'], 4, ['negative']);
        else if (i === 5) f = findFormByTags(forms, ['imperative', 'affirmative', 'formal', 'plural']) || get(['imperative', 'affirmative'], 5) || get(['imperative'], 5, ['negative']);
        if (!f) return null;
        const neg = get(['imperative', 'negative'], i) || (i === 2 ? findFormByTags(forms, ['imperative', 'negative', 'formal', 'singular']) : i === 5 ? findFormByTags(forms, ['imperative', 'negative', 'formal', 'plural']) : null);
        const extra = neg ? `negative: no ${neg.form}` : '';
        return { form: f.form, ipa: f.ipa || '', audioUrl: slot.formAudio[`${word}|verb|${f.form}`] || null, extra };
    });

    const data = {
        pres: buildTense(['indicative', 'present']),
        pret: buildTense(['indicative', 'preterite']),
        imp: buildTense(['indicative', 'imperfect']),
        fut: buildTense(['indicative', 'future']),
        cond: buildTense(['conditional']),
        perf,
        subj: buildTense(['subjunctive', 'present']),
        simp,
        imper,
    };

    const baseInf = isReflexive ? word.slice(0, -2) : word;
    const grp = baseInf.endsWith('ar') ? '-ar' : baseInf.endsWith('er') ? '-er' : (baseInf.endsWith('ir') || baseInf.endsWith('ír')) ? '-ir' : '';
    const hasIrr = Boolean(entry.irr && Object.keys(entry.irr).length);
    const infDesc = [
        isReflexive ? 'reflexive' : (hasIrr ? 'irregular / pattern' : 'regular'),
        grp ? `${grp} verb` : 'verb',
    ].join(' ');
    const ppIrr = getIrrMeta(entry, 'perf', 0);
    const metaForms = {
        inf: {
            key: 'meta:inf',
            form: word,
            speakText: word,
            pronoun: '',
            personLabel: '',
            tenseLabel: 'infinitive',
            ipa: entry.ipa || '',
            audioUrl: getPreferredAudio(entry, 'es')?.url || null,
            tier: 0,
            reason: infDesc,
            extra: '',
        },
        presp: gerund ? {
            key: 'meta:presp',
            form: gerund,
            speakText: gerund,
            pronoun: '',
            personLabel: '',
            tenseLabel: 'gerund',
            ipa: gerundObj?.ipa || '',
            audioUrl: slot.formAudio[`${word}|verb|${gerund}`] || null,
            tier: 0,
            reason: `used with estar for ongoing actions (« estoy ${gerund} »)`,
            extra: '',
        } : null,
        pastp: pp ? {
            key: 'meta:pastp',
            form: pp,
            speakText: pp,
            pronoun: '',
            personLabel: '',
            tenseLabel: 'past participle',
            ipa: pastPartObj?.ipa || '',
            audioUrl: slot.formAudio[`${word}|verb|${pp}`] || null,
            tier: ppIrr.tier,
            reason: ppIrr.reason || 'regular · used with haber',
            extra: '',
        } : null,
    };

    return {
        data,
        metaForms,
        sections: [
            ['pres', 'pret', 'imp', 'fut', 'cond'],
            ['subj', 'simp', 'imper', 'perf'],
        ],
        wideTense: 'perf',
        allTenses: ['pres', 'pret', 'imp', 'fut', 'cond', 'subj', 'simp', 'imper', 'perf'],
    };
}

function formatLearnerRule(reason) {
    if (!reason) return '';
    return reason
        .replace(/\bSuppletive\b/gi, 'irregular')
        .replace(/\bEpenthetic -y- stem\b/gi, 'adds -y- to stem')
        .replace(/\bSyncopated\b/gi, 'shortened')
        .toLowerCase();
}

const ES_IRREG_TU_IMPER = new Set(['ve', 'sé', 'di', 'haz', 'pon', 'sal', 'ten', 'ven']);

function getIrrMeta(entry, tenseKey, personIdx, lang = '', form = '') {
    const irr = entry.irr;
    if (!irr) return { tier: 0, reason: '' };
    if (tenseKey === 'pcomp' || tenseKey === 'perf') {
        const ppIrr = irr['pp:0'];
        if (ppIrr) return { tier: ppIrr[0], reason: formatLearnerRule(ppIrr[1]) };
        return { tier: 0, reason: '' };
    }
    const hit = irr[`${tenseKey}:${personIdx}`];
    if (hit) return { tier: hit[0], reason: formatLearnerRule(hit[1]) };
    if (tenseKey === 'imper') {
        if (lang === 'fr') {
            const base = irr[`pres:${personIdx}`] || (['être', 'avoir', 'savoir', 'vouloir'].includes(entry.word) ? irr[`subj:${personIdx}`] : null);
            if (base) return { tier: base[0], reason: formatLearnerRule(base[1]) };
        } else if (lang === 'es') {
            if (personIdx === 1) {
                const fLow = (form || '').split(' / ')[0].toLowerCase();
                if (ES_IRREG_TU_IMPER.has(fLow)) return { tier: 2, reason: 'irregular tú imperative' };
                const base = irr['pres:2'];
                if (base) return { tier: base[0], reason: formatLearnerRule(base[1]) };
            } else if (personIdx === 2 || personIdx === 3 || personIdx === 5) {
                const base = irr[`subj:${personIdx}`];
                if (base) return { tier: base[0], reason: formatLearnerRule(base[1]) };
            }
        }
    }
    return { tier: 0, reason: '' };
}

function cellMatchesQuery(cell, queryLow, lang, exactOnly) {
    if (!cell || !queryLow) return false;
    const rawForms = [cell.plain || cell.form];
    if (rawForms[0].includes(' / ')) {
        rawForms.push(...rawForms[0].split(' / ').map((s) => s.trim()));
    }
    const stripRe = lang === 'fr' ? FR_PRONOMINAL_PREFIX_RE : ES_REFLEXIVE_PREFIX_RE;
    const candidates = [];
    for (const f of rawForms) {
        const low = f.toLowerCase();
        candidates.push(low);
        const stripped = low.replace(stripRe, '');
        if (stripped !== low) candidates.push(stripped);
        if (lang === 'fr') {
            const noImp = low.replace(FR_IMPERATIVE_STRIP_RE, '');
            if (noImp !== low) candidates.push(noImp);
        }
    }
    if (exactOnly) return candidates.includes(queryLow);
    const normQ = normalize(queryLow);
    return candidates.some((c) => normalize(c) === normQ);
}

function countConjugationIrregulars(entry, lang, slot) {
    const conj = lang === 'es' ? extractEsConjugationData(entry, slot) : extractFrConjugationData(entry, slot);
    let totalCells = 0;
    let irrCells = 0;
    for (const tk of conj.allTenses) {
        const arr = conj.data[tk] || [];
        for (let i = 0; i < 6; i++) {
            const c = arr[i];
            if (!c) continue;
            totalCells++;
            const irr = getIrrMeta(entry, tk, i, lang, c.plain || c.form);
            if (irr.tier > 0) irrCells++;
        }
    }
    return { totalCells, irrCells };
}

function buildConjugationPlate(entry, { lang, slot, matchedForm = null }) {
    const cfg = getCfg(lang);
    const conj = lang === 'es' ? extractEsConjugationData(entry, slot) : extractFrConjugationData(entry, slot);

    // Build cell model + accent-aware matched cell selection
    const qLow = matchedForm ? matchedForm.toLowerCase() : null;
    const cellsByKey = new Map();
    const matchedExact = new Set();
    const matchedLoose = new Set();

    for (const tk of conj.allTenses) {
        const arr = conj.data[tk] || [];
        for (let i = 0; i < 6; i++) {
            const c = arr[i];
            if (!c) continue;
            const key = `${tk}:${i}`;
            const irr = getIrrMeta(entry, tk, i, lang, c.plain || c.form);
            const pronoun = lang === 'fr' ? formatFrPronoun(i, c.form) : cfg.persons[i];
            const tenseInfo = cfg.tenseMeta[tk];
            const isCompound = tk === 'pcomp' || tk === 'perf';
            const reason = irr.reason || c.auxNote || (isCompound ? 'regular compound tense' : 'regular conjugation');
            const model = {
                key,
                tenseKey: tk,
                personIdx: i,
                form: c.form,
                speakText: c.plain || c.form.split(' / ')[0],
                pronoun: tk === 'imper' ? '' : pronoun,
                personLabel: cfg.personLabels[i],
                tenseLabel: tenseInfo.full,
                ipa: c.ipa || '',
                audioUrl: c.audioUrl || null,
                tier: irr.tier,
                reason,
                extra: c.extra || '',
            };
            cellsByKey.set(key, model);
            if (qLow) {
                if (cellMatchesQuery(c, qLow, lang, true)) matchedExact.add(key);
                else if (cellMatchesQuery(c, qLow, lang, false)) matchedLoose.add(key);
            }
        }
    }

    // Register infinitive & participles so hovering/clicking corner cells populates the Inspector Strip!
    for (const mk of ['inf', 'presp', 'pastp']) {
        const mf = conj.metaForms?.[mk];
        if (!mf) continue;
        cellsByKey.set(mf.key, mf);
        if (qLow && mk !== 'inf') {
            if (cellMatchesQuery({ form: mf.form }, qLow, lang, true)) matchedExact.add(mf.key);
            else if (cellMatchesQuery({ form: mf.form }, qLow, lang, false)) matchedLoose.add(mf.key);
        }
    }

    const activeMatches = matchedExact.size > 0 ? matchedExact : matchedLoose;
    const matchedKey = Array.from(activeMatches)[0] || null;
    const firstGridKey = Array.from(cellsByKey.keys()).find((k) => !k.startsWith('meta:')) || null;
    const initialFocusKey = (matchedKey && !matchedKey.startsWith('meta:')) ? matchedKey : firstGridKey;
    const defaultTense = matchedKey
        ? (matchedKey.startsWith('meta:') ? 'meta' : matchedKey.split(':')[0])
        : conj.allTenses[0];

    const renderCellButton = (tk, i, isColspan) => {
        const key = `${tk}:${i}`;
        const m = cellsByKey.get(key);
        const colAttr = isColspan ? ' colspan="2"' : '';
        if (!m) return `<td${colAttr}><span class="conj-cell" aria-hidden="true">—</span></td>`;
        const tierCls = m.tier === 2 ? ' form--irregular' : m.tier === 1 ? ' form--pattern' : '';
        const tab = key === initialFocusKey ? '0' : '-1';
        return `<td${colAttr}><button type="button" class="conj-cell${tierCls}" data-conj-key="${key}" data-tense="${tk}" data-row="${i}" tabindex="${tab}" lang="${lang}">${escapeHtml(m.form)}</button></td>`;
    };

    const renderCorner1 = () => {
        const m = conj.metaForms?.inf;
        if (!m) return `<span class="conj-corner" lang="${lang}">${escapeHtml(entry.word)}</span>`;
        return `<button type="button" class="conj-th-btn conj-corner-btn" data-conj-key="meta:inf" lang="${lang}">${escapeHtml(m.form)}</button>`;
    };

    const renderCorner2 = () => {
        const p1 = conj.metaForms?.presp;
        if (!p1) return `<span class="conj-corner">—</span>`;
        return `<button type="button" class="conj-th-btn conj-corner-btn" data-conj-key="meta:presp" lang="${lang}">${escapeHtml(p1.form)}</button>`;
    };

    const renderHeaderRow = (cornerHtml, tenseKeys) => {
        let html = `<tr><th scope="col">${cornerHtml}</th>`;
        for (const tk of tenseKeys) {
            const colAttr = tk === conj.wideTense ? ' colspan="2"' : '';
            html += `<th scope="col"${colAttr}><button type="button" class="conj-th-btn" data-tense-tip="${tk}">${escapeHtml(cfg.tenseMeta[tk].label)}</button></th>`;
        }
        return html + '</tr>';
    };

    // Desktop unified single 6-column table
    let tbody1 = renderHeaderRow(renderCorner1(), conj.sections[0]);
    for (let i = 0; i < 6; i++) {
        tbody1 += `<tr><th scope="row">${escapeHtml(cfg.persons[i])}</th>`;
        for (const tk of conj.sections[0]) tbody1 += renderCellButton(tk, i, false);
        tbody1 += '</tr>';
    }

    let tbody2 = `<tr class="conj-section-gap" aria-hidden="true"><td colspan="6"></td></tr>`;
    tbody2 += renderHeaderRow(renderCorner2(), conj.sections[1]);
    for (let i = 0; i < 6; i++) {
        tbody2 += `<tr><th scope="row">${escapeHtml(cfg.persons[i])}</th>`;
        for (const tk of conj.sections[1]) tbody2 += renderCellButton(tk, i, tk === conj.wideTense);
        tbody2 += '</tr>';
    }

    // Mobile single-tense selector (includes infinitive & participles!)
    const mobileTenseList = [...conj.allTenses, 'meta'];
    const tenseOptions = mobileTenseList
        .map((tk) => {
            const label = tk === 'meta' ? 'infinitive & participles' : cfg.tenseMeta[tk].label;
            return `<option value="${tk}"${tk === defaultTense ? ' selected' : ''}>${escapeHtml(label)}</option>`;
        })
        .join('');

    const region = document.createElement('div');
    region.className = 'conj-region';
    region.innerHTML = `
        <div class="conj-plate-body">
            <table class="conj-table" aria-label="conjugation of ${escapeHtml(entry.word)}">
                <tbody>${tbody1}</tbody>
                <tbody>${tbody2}</tbody>
            </table>
            <div class="conj-mobile" data-active-tense="${defaultTense}">
                <div class="conj-mobile-nav">
                    <button type="button" data-mobile-tense-step="-1" aria-label="previous tense">‹</button>
                    <select class="conj-tense-select" aria-label="select tense">${tenseOptions}</select>
                    <button type="button" data-mobile-tense-step="1" aria-label="next tense">›</button>
                </div>
                <table class="conj-mobile-table" aria-label="conjugation of ${escapeHtml(entry.word)}"><tbody></tbody></table>
            </div>
        </div>
        <div class="conj-inspector">
            <div class="insp-content"></div>
            <div class="sr-only insp-live" role="status" aria-live="polite"></div>
        </div>
    `;

    const desktopTable = region.querySelector('.conj-table');
    const inspContent = region.querySelector('.insp-content');
    const inspLive = region.querySelector('.insp-live');
    const mobileWrap = region.querySelector('.conj-mobile');
    const mobileSelect = region.querySelector('.conj-tense-select');
    const mobileTbody = region.querySelector('.conj-mobile-table tbody');

    let selectedKey = null;
    let selectedTense = null;
    let hoveredInspectId = null;

    // Measure the unwrapped table independently of the currently visible layout.
    let cachedTableNeed = 0;
    let cachedFontSize = 0;
    const measureTableNeed = () => {
        const fs = parseFloat(getComputedStyle(region).fontSize) || 16;
        if (cachedTableNeed > 0 && Math.abs(fs - cachedFontSize) < 0.25) return cachedTableNeed;

        region.classList.add('is-measuring');
        cachedTableNeed = Math.ceil(desktopTable.scrollWidth) + 34; // Wide padding and both borders.
        region.classList.remove('is-measuring');
        cachedFontSize = fs;
        return cachedTableNeed;
    };

    const renderInspectorEmpty = () => {
        inspContent.innerHTML = `<div class="insp-empty">hover or click a form to inspect</div>`;
    };

    const restoreInspector = () => {
        hoveredInspectId = null;
        if (selectedKey) renderInspectorForKey(selectedKey, { announce: false });
        else if (selectedTense) renderInspectorForTense(selectedTense, { announce: false });
        else renderInspectorEmpty();
    };

    const clearSelection = () => {
        const hadSelection = Boolean(selectedKey || selectedTense);
        selectedKey = null;
        selectedTense = null;
        hoveredInspectId = null;
        region.querySelectorAll('.conj-cell.is-selected, .conj-th-btn.is-selected').forEach((el) => el.classList.remove('is-selected'));
        if (hadSelection || !inspContent.querySelector('.insp-empty')) {
            renderInspectorEmpty();
        }
    };
    region._clearSelection = clearSelection;

    const renderInspectorForKey = (key, { announce = false } = {}) => {
        const m = cellsByKey.get(key);
        if (!m) return;
        const formDisplay = m.pronoun ? `${m.pronoun} ${m.form}` : m.form;
        const tierClass = m.tier === 2 ? ' form--irregular' : m.tier === 1 ? ' form--pattern' : '';
        const isTts = !m.audioUrl;
        const playCls = isTts ? 'insp-play insp-play--tts' : 'insp-play';
        const playLabel = isTts ? `pronounce ${formDisplay} (synthesized voice)` : `pronounce ${formDisplay}`;
        const playInner = isTts ? `${speakerSvg(14)}<span>tts</span>` : speakerSvg(15);
        const tenseInfoText = [m.tenseLabel, m.personLabel].filter(Boolean).join(', ');
        inspContent.innerHTML = `
            <div class="insp-top">
                <span class="insp-form${tierClass}" lang="${lang}">${escapeHtml(formDisplay)}</span>
                ${m.ipa ? `<span class="insp-ipa">${escapeHtml(m.ipa)}</span>` : ''}
                <span class="insp-sep" aria-hidden="true">·</span>
                <span class="insp-tense">${escapeHtml(tenseInfoText)}</span>
                <button type="button" class="${playCls}" data-insp-play="${escapeHtml(key)}" title="${escapeHtml(playLabel)}" aria-label="${escapeHtml(playLabel)}">${playInner}</button>
            </div>
            <div class="insp-rule">${escapeHtml(m.reason)}${m.extra ? `<span class="insp-extra"> · ${escapeHtml(m.extra)}</span>` : ''}</div>
        `;
        if (announce) {
            inspLive.textContent = `${formDisplay}. ${tenseInfoText}. ${m.reason}`;
        }
    };

    const renderInspectorForTense = (tk, { announce = false } = {}) => {
        const info = cfg.tenseMeta[tk];
        if (!info) return;
        const sample = [0, 1, 2, 3, 4, 5].map((i) => cellsByKey.get(`${tk}:${i}`)).find(Boolean);
        const exStr = sample ? `${sample.pronoun ? sample.pronoun + ' ' : ''}${sample.form}` : '';
        inspContent.innerHTML = `
            <div class="insp-top">
                <span class="insp-form">${escapeHtml(info.full)}</span>
                <span class="insp-sep" aria-hidden="true">·</span>
                <span class="insp-tense">${escapeHtml(info.cue)}</span>
            </div>
            <div class="insp-rule">${escapeHtml(info.usage)}${exStr ? `<span class="insp-extra" lang="${lang}"> · e.g. ${escapeHtml(exStr)}</span>` : ''}</div>
        `;
        if (announce) inspLive.textContent = `${info.full}: ${info.usage}`;
    };

    const renderMobileTense = (tk) => {
        mobileWrap.dataset.activeTense = tk;
        mobileSelect.value = tk;
        let rows = '';
        if (tk === 'meta') {
            const metaRows = [
                { label: 'infinitive', key: 'meta:inf' },
                { label: lang === 'es' ? 'gerund' : 'present part.', key: 'meta:presp' },
                { label: 'past part.', key: 'meta:pastp' },
            ];
            for (const mr of metaRows) {
                const m = cellsByKey.get(mr.key);
                if (!m) continue;
                const tierCls = m.tier === 2 ? ' form--irregular' : m.tier === 1 ? ' form--pattern' : '';
                const selCls = mr.key === selectedKey ? ' is-selected' : '';
                rows += `<tr><th scope="row">${escapeHtml(mr.label)}</th><td><button type="button" class="conj-cell${tierCls}${selCls}" data-conj-key="${mr.key}" lang="${lang}">${escapeHtml(m.form)}</button></td></tr>`;
            }
            mobileTbody.innerHTML = rows;
            return;
        }
        for (let i = 0; i < 6; i++) {
            const key = `${tk}:${i}`;
            const m = cellsByKey.get(key);
            if (!m) {
                rows += `<tr><th scope="row">${escapeHtml(cfg.persons[i])}</th><td><span class="conj-cell" aria-hidden="true">—</span></td></tr>`;
                continue;
            }
            const tierCls = m.tier === 2 ? ' form--irregular' : m.tier === 1 ? ' form--pattern' : '';
            const selCls = key === selectedKey ? ' is-selected' : '';
            rows += `<tr><th scope="row">${escapeHtml(cfg.persons[i])}</th><td><button type="button" class="conj-cell${tierCls}${selCls}" data-conj-key="${key}" lang="${lang}">${escapeHtml(m.form)}</button></td></tr>`;
        }
        mobileTbody.innerHTML = rows;
    };

    const selectCellKey = (key, { announce = true, focusDesktop = false } = {}) => {
        if (!cellsByKey.has(key)) return;
        selectedKey = key;
        selectedTense = null;
        hoveredInspectId = null;
        region.querySelectorAll('.conj-cell.is-selected, .conj-th-btn.is-selected').forEach((el) => el.classList.remove('is-selected'));
        if (!key.startsWith('meta:')) {
            region.querySelectorAll('.conj-table .conj-cell[tabindex="0"]').forEach((el) => { el.tabIndex = -1; });
        }
        region.querySelectorAll(`[data-conj-key="${CSS.escape(key)}"]`).forEach((el) => {
            el.classList.add('is-selected');
            if (el.closest('.conj-table') && el.classList.contains('conj-cell')) {
                el.tabIndex = 0;
                if (focusDesktop) el.focus();
            }
        });
        renderInspectorForKey(key, { announce });
        if (announce && (region.dataset.layout === 'compact' || window.matchMedia('(max-width: 899px)').matches)) {
            region.querySelector('.conj-inspector')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    };

    const selectTenseKey = (tk, { announce = true } = {}) => {
        if (!cfg.tenseMeta[tk]) return;
        selectedKey = null;
        selectedTense = tk;
        hoveredInspectId = null;
        region.querySelectorAll('.conj-cell.is-selected, .conj-th-btn.is-selected').forEach((el) => el.classList.remove('is-selected'));
        const th = region.querySelector(`.conj-th-btn[data-tense-tip="${CSS.escape(tk)}"]`);
        if (th) th.classList.add('is-selected');
        renderInspectorForTense(tk, { announce });
    };

    const syncPlateLayout = () => {
        if (!region.isConnected) {
            layoutObserver.disconnect();
            return;
        }
        const prevLayout = region.dataset.layout;
        let nextLayout = 'compact';
        if (window.innerWidth >= 900) {
            const maxAvailable = Math.min(960, Math.max(0, document.documentElement.clientWidth - 64));
            const needed = measureTableNeed();
            nextLayout = needed > maxAvailable ? 'compact' : 'wide';
        }
        region.dataset.layout = nextLayout;
        if (nextLayout === 'compact' && prevLayout !== 'compact') {
            const activeTense = selectedKey
                ? (selectedKey.startsWith('meta:') ? 'meta' : selectedKey.split(':')[0])
                : selectedTense;
            if (activeTense && mobileWrap.dataset.activeTense !== activeTense) {
                renderMobileTense(activeTense);
            }
        }
    };

    // Initial state: nothing selected by default
    renderInspectorEmpty();
    renderMobileTense(defaultTense);

    // The root tracks viewport changes even when the reading column is capped.
    // Observing the plate also catches removal when the page size stays the same.
    const layoutObserver = new ResizeObserver(() => requestAnimationFrame(syncPlateLayout));
    layoutObserver.observe(document.documentElement);
    layoutObserver.observe(region);
    requestAnimationFrame(syncPlateLayout);

    // Hover previews immediately (even after scroll, Esc, or click-outside); pointer exit restores selection or idle hint
    const resolveInspectTarget = (rawTarget) => {
        const el = rawTarget instanceof Element ? rawTarget : rawTarget?.parentElement;
        if (!el) return null;
        const directCell = el.closest('[data-conj-key]');
        if (directCell) return { kind: 'cell', id: `cell:${directCell.dataset.conjKey}`, value: directCell.dataset.conjKey };
        const directTh = el.closest('.conj-th-btn[data-tense-tip]');
        if (directTh) return { kind: 'tense', id: `tense:${directTh.dataset.tenseTip}`, value: directTh.dataset.tenseTip };
        const box = el.closest('td, th');
        if (box) {
            const innerCell = box.querySelector('[data-conj-key]');
            if (innerCell) return { kind: 'cell', id: `cell:${innerCell.dataset.conjKey}`, value: innerCell.dataset.conjKey };
            const innerTh = box.querySelector('.conj-th-btn[data-tense-tip]');
            if (innerTh) return { kind: 'tense', id: `tense:${innerTh.dataset.tenseTip}`, value: innerTh.dataset.tenseTip };
        }
        return null;
    };

    const handleHoverInspect = (e) => {
        if (e.pointerType === 'touch') return;
        const target = resolveInspectTarget(e.target);
        if (!target || target.id === hoveredInspectId) return;
        hoveredInspectId = target.id;
        if (target.kind === 'cell') renderInspectorForKey(target.value, { announce: false });
        else renderInspectorForTense(target.value, { announce: false });
    };

    region.addEventListener('pointerover', handleHoverInspect);
    region.addEventListener('pointermove', handleHoverInspect);
    region.addEventListener('mouseover', handleHoverInspect);

    region.addEventListener('pointerleave', () => {
        restoreInspector();
    });
    region.addEventListener('mouseleave', () => {
        restoreInspector();
    });

    region.addEventListener('focusin', (e) => {
        hoveredInspectId = null;
        const cell = e.target.closest('[data-conj-key]');
        if (cell) renderInspectorForKey(cell.dataset.conjKey, { announce: false });
        const th = e.target.closest('.conj-th-btn[data-tense-tip]');
        if (th) renderInspectorForTense(th.dataset.tenseTip, { announce: false });
    });

    region.addEventListener('focusout', (e) => {
        if (!region.contains(e.relatedTarget)) {
            restoreInspector();
        }
    });

    region.addEventListener('click', (e) => {
        const playBtn = e.target.closest('[data-insp-play]');
        if (playBtn) {
            const m = cellsByKey.get(playBtn.dataset.inspPlay);
            if (m) playAudioUrl(m.audioUrl, { fallbackText: m.speakText, lang, region: preferredRegionByLang[lang], btn: playBtn });
            return;
        }
        if (e.target.closest('.conj-inspector')) return;
        const stepBtn = e.target.closest('[data-mobile-tense-step]');
        if (stepBtn) {
            const delta = Number(stepBtn.dataset.mobileTenseStep);
            const idx = mobileTenseList.indexOf(mobileWrap.dataset.activeTense);
            const nextIdx = (idx + delta + mobileTenseList.length) % mobileTenseList.length;
            const nextTense = mobileTenseList[nextIdx];
            clearSelection();
            renderMobileTense(nextTense);
            return;
        }
        if (e.target.closest('.conj-mobile-nav')) return;
        const th = e.target.closest('.conj-th-btn[data-tense-tip]');
        if (th) {
            selectTenseKey(th.dataset.tenseTip, { announce: true });
            return;
        }
        const cell = e.target.closest('[data-conj-key]');
        if (cell) {
            selectCellKey(cell.dataset.conjKey, { announce: true });
            return;
        }
        clearSelection();
    });

    mobileSelect.addEventListener('change', () => {
        const nextTense = mobileSelect.value;
        clearSelection();
        renderMobileTense(nextTense);
    });

    // Roving arrow-key navigation across desktop table cells (1 tab stop for entire grid!)
    desktopTable.addEventListener('keydown', (e) => {
        const cell = e.target.closest('.conj-cell[data-conj-key]');
        if (!cell) return;
        const rows = Array.from(region.querySelectorAll('.conj-table tr')).filter((tr) => tr.querySelector('.conj-cell[data-conj-key]'));
        const curTr = cell.closest('tr');
        const rIdx = rows.indexOf(curTr);
        const rowCells = Array.from(curTr.querySelectorAll('.conj-cell[data-conj-key]'));
        const cIdx = rowCells.indexOf(cell);
        let nextEl = null;

        if (e.key === 'ArrowRight') nextEl = rowCells[cIdx + 1];
        else if (e.key === 'ArrowLeft') nextEl = rowCells[cIdx - 1];
        else if (e.key === 'ArrowDown' && rIdx + 1 < rows.length) {
            const targetRow = Array.from(rows[rIdx + 1].querySelectorAll('.conj-cell[data-conj-key]'));
            nextEl = targetRow[Math.min(cIdx, targetRow.length - 1)];
        } else if (e.key === 'ArrowUp' && rIdx > 0) {
            const targetRow = Array.from(rows[rIdx - 1].querySelectorAll('.conj-cell[data-conj-key]'));
            nextEl = targetRow[Math.min(cIdx, targetRow.length - 1)];
        } else if (e.key === 'Home') nextEl = rowCells[0];
        else if (e.key === 'End') nextEl = rowCells[rowCells.length - 1];
        else return;

        if (nextEl) {
            e.preventDefault();
            selectCellKey(nextEl.dataset.conjKey, { announce: false, focusDesktop: true });
        }
    });

    return region;
}

// --- Editorial Entry Rendering ("Meaning First, One Screen") ---

function renderClickableExample(text, slot) {
    const tokenRe = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
    const wordsObj = slot.dict?.words || {};
    const formsObj = slot.formIndex || {};
    const cfg = getCfg(slot.code);

    const isKnown = (tok) => {
        const low = tok.toLowerCase();
        return Boolean(wordsObj[low] || formsObj[low] || cfg.grammarGloss[low]);
    };

    const wrap = (tok) => {
        if (slot.code === 'fr') {
            const el = tok.match(FR_ELISION_RE);
            if (el) {
                const pre = tok.slice(0, el[1].length + 1);
                const rest = el[2];
                const restHtml = isKnown(rest)
                    ? `<button type="button" class="ex-word" data-action="lookup-target" data-word="${escapeHtml(rest)}">${escapeHtml(rest)}</button>`
                    : escapeHtml(rest);
                return `${escapeHtml(pre)}${restHtml}`;
            }
        }
        // P1 fix: ONLY words actually in the dictionary become interactive buttons!
        if (isKnown(tok)) {
            return `<button type="button" class="ex-word" data-action="lookup-target" data-word="${escapeHtml(tok)}">${escapeHtml(tok)}</button>`;
        }
        return escapeHtml(tok);
    };

    let out = '';
    let last = 0;
    let m;
    while ((m = tokenRe.exec(text)) !== null) {
        if (m.index > last) out += escapeHtml(text.slice(last, m.index));
        out += wrap(m[0]);
        last = tokenRe.lastIndex;
    }
    if (last < text.length) out += escapeHtml(text.slice(last));
    return out;
}

const EN_CLICK_SKIP = new Set([
    'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'from', 'with', 'or', 'and', 'as', 'is', 'are', 'was', 'were',
    'be', 'been', 'being', 'it', 'its', 'that', 'this', 'these', 'those', 'not', 'no', 'nor', 'so', 'if', 'but', 'than', 'into',
    'onto', 'upon', 'per', 'via', 'etc', 'eg', 'ie', 'cf', 'esp', 'fig', 'lit', 'usu', 'colloq', 'slang', 'vulgar', 'formal',
    'informal', 'archaic', 'dated', 'rare', 'poetic', 'humorous', 'derogatory', 'offensive', 'pejorative', 'plural', 'singular',
    'masculine', 'feminine', 'neuter', 'transitive', 'intransitive', 'reflexive', 'pronominal', 'impersonal', 'invariable',
    'countable', 'uncountable', 'literally', 'figuratively', 'especially', 'usually', 'someone', 'something', 'oneself', 'one', 'ones',
]);

const ASCII_EN_WORD_RE = /^[A-Za-z]+(?:['’-][A-Za-z]+)*$/;

function renderClickableEnglish(text, slot) {
    if (!text) return '';
    // Tokenize whole Unicode words so accented names/loanwords (e.g. "María") are never sliced mid-word.
    const tokenRe = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
    let out = '';
    let last = 0;
    let m;
    while ((m = tokenRe.exec(text)) !== null) {
        if (m.index > last) out += escapeHtml(text.slice(last, m.index));
        const tok = m[0];
        const low = tok.toLowerCase();
        if (low.length >= 2 && ASCII_EN_WORD_RE.test(tok) && !EN_CLICK_SKIP.has(low) && resolveEnglishQuery(slot, low)?.words?.length) {
            out += `<button type="button" class="ex-word" data-action="lookup-en" data-word="${escapeHtml(tok)}">${escapeHtml(tok)}</button>`;
        } else {
            out += escapeHtml(tok);
        }
        last = tokenRe.lastIndex;
    }
    if (last < text.length) out += escapeHtml(text.slice(last));
    return out;
}

function getInflectionItems(entry, slot) {
    if (entry.pos === 'verb' || !entry.forms?.length) return [];
    const seen = new Set([entry.word.toLowerCase()]);
    const items = [];
    for (const f of entry.forms) {
        if (!f.form || f.form === '-' || seen.has(f.form.toLowerCase())) continue;
        const tags = f.tags || [];
        if (tags.includes('canonical') || tags.includes('table-tags') || tags.includes('inflection-template')) continue;
        seen.add(f.form.toLowerCase());
        const parts = [];
        if (tags.includes('f')) parts.push('f.');
        else if (tags.includes('m')) parts.push('m.');
        if (tags.includes('plural')) parts.push('pl.');
        else if (tags.includes('singular') && parts.length) parts.push('sg.');
        const label = parts.join(' ');
        const audioUrl = slot.formAudio[`${entry.word}|${entry.pos}|${f.form}`] || null;
        items.push({ form: f.form, label, audioUrl });
        if (items.length >= 6) break;
    }
    return items;
}

function renderEntryHtml(entry, { lang, slot, matchedForm = null, openConj = false, maxSenses = null }) {
    const id = 'e-' + (++entryCounter);
    renderedEntries.set(id, { entry, lang, slot, matchedForm });

    const saved = isWordSaved(entry.word, lang);
    const posStr = formatPosMeta(entry);
    const rankStr = formatFreqLabel(entry.rank);
    const audioOpts = getEntryAudioOptions(entry, lang);
    const prefAudio = getPreferredAudio(entry, lang);

    // One quiet metadata line: /kœʁ/ · n.m. · [speaker ▾] · Top 500
    const metaParts = [];
    if (entry.ipa) metaParts.push(`<span class="meta-ipa">${escapeHtml(entry.ipa)}</span>`);
    if (posStr) metaParts.push(`<span>${escapeHtml(posStr)}</span>`);

    const audioLabel = prefAudio
        ? `pronounce ${entry.word} (${prefAudio.name})`
        : `pronounce ${entry.word} (synthesized voice)`;
    const ttsTag = prefAudio ? '' : `<span class="audio-tts-tag" aria-hidden="true">tts</span>`;
    let audioHtml = `<span class="audio-group"><button type="button" class="audio-play-btn" data-action="play-entry" data-entry-id="${id}" title="${escapeHtml(audioLabel)}" aria-label="${escapeHtml(audioLabel)}">${speakerSvg(16)}${ttsTag}</button>`;
    if (audioOpts.length > 1) {
        audioHtml += `<button type="button" class="audio-chevron-btn" data-action="open-audio-menu" data-entry-id="${id}" aria-haspopup="menu" aria-expanded="false" aria-label="Choose pronunciation region (${escapeHtml(prefAudio.code)})"><span aria-hidden="true">▾</span></button>`;
    }
    audioHtml += '</span>';
    metaParts.push(audioHtml);
    if (rankStr) metaParts.push(`<span>${escapeHtml(rankStr)}</span>`);

    // Numbered senses (meaning first! Deduplicate grammar tags shared by every shown sense)
    const allSenses = entry.senses || [];
    const effectiveMax = maxSenses || (openConj ? 2 : 6);
    const maxExPerSense = openConj ? 1 : 2;
    const shownSlice = allSenses.slice(0, effectiveMax);
    const sharedTags = new Set();
    const sharedTagSet = new Set(['transitive', 'intransitive', 'reflexive', 'invariable', 'countable', 'uncountable']);
    if (shownSlice.length >= 2) {
        for (const t of (shownSlice[0].tags || [])) {
            if (sharedTagSet.has(t) && shownSlice.every((s) => (s.tags || []).includes(t))) {
                sharedTags.add(t);
            }
        }
    }
    if (sharedTags.size) {
        metaParts.splice(entry.ipa ? 2 : 1, 0, `<span>${escapeHtml(Array.from(sharedTags).join(', '))}</span>`);
    }
    const renderSenseLi = (s, idx) => {
        const tags = (s.tags || []).filter((t) => t && !sharedTags.has(t));
        const tagPrefix = tags.length ? `<span class="sense-tag">(${escapeHtml(tags.join(', '))})</span> ` : '';
        const examples = s.examples || [];
        const translated = examples.filter((ex) => ex.en);
        const untranslated = examples.filter((ex) => !ex.en);

        let exHtml = '';
        for (const ex of translated.slice(0, maxExPerSense)) {
            exHtml += `<p class="sense-example" lang="${lang}">${renderClickableExample(ex.text, slot)}</p>`;
            exHtml += `<p class="sense-translation">${renderClickableEnglish(ex.en, slot)}</p>`;
        }
        if (untranslated.length && !openConj) {
            const exId = `${id}-uex-${idx}`;
            exHtml += `<button type="button" class="more-examples-btn" data-action="toggle-untranslated" data-target="${exId}" aria-expanded="false">show untranslated example</button>`;
            exHtml += `<div id="${exId}" hidden>`;
            for (const ex of untranslated.slice(0, 2)) {
                exHtml += `<p class="sense-example" lang="${lang}">${renderClickableExample(ex.text, slot)}</p>`;
            }
            exHtml += '</div>';
        }

        return `<li class="sense-item"><span class="sense-num" aria-hidden="true">${idx + 1}</span><p class="sense-gloss">${tagPrefix}${renderClickableEnglish(s.gloss, slot)}</p>${exHtml}</li>`;
    };

    let sensesHtml = '<ol class="sense-list">' + allSenses.slice(0, effectiveMax).map((s, idx) => renderSenseLi(s, idx)).join('') + '</ol>';
    if (allSenses.length > effectiveMax) {
        const moreId = `${id}-more-senses`;
        const extraLis = allSenses.slice(effectiveMax).map((s, j) => renderSenseLi(s, effectiveMax + j)).join('');
        sensesHtml += `<ol class="sense-list" id="${moreId}" hidden>${extraLis}</ol>`;
        sensesHtml += `<p style="margin-top:10px"><button type="button" class="link-btn" data-action="expand-senses" data-target="${moreId}" data-count="${allSenses.length}" aria-expanded="false">show all ${allSenses.length} senses</button></p>`;
    }

    // Disclosures BELOW senses (Conjugation, Inflections, Expressions, Synonyms, Related)
    let discHtml = '';
    const hasConj = entry.pos === 'verb' && entry.forms?.length > 4;
    if (hasConj) {
        const { totalCells, irrCells } = countConjugationIrregulars(entry, lang, slot);
        const preview = irrCells > 0 ? `${irrCells} irregular` : (totalCells > 0 ? 'regular' : '');
        discHtml += `
            <div class="disclosure-item${openConj ? ' is-open' : ''}" data-disclosure="conj" data-entry-id="${id}">
                <button type="button" class="disclosure-trigger" data-action="toggle-disclosure" aria-expanded="${openConj ? 'true' : 'false'}">
                    ${chevronSvg()}<span>conjugation</span>${preview ? `<span class="disclosure-preview">${escapeHtml(preview)}</span>` : ''}
                </button>
                <div class="disclosure-panel"><div class="disclosure-inner" data-conj-mount="${id}"></div></div>
            </div>`;
    }

    const inflItems = getInflectionItems(entry, slot);
    if (inflItems.length) {
        const preview = inflItems.slice(0, 3).map((x) => x.form).join(', ');
        const body = `<ul class="infl-list">${inflItems
            .map((x) => `<li><button type="button" class="infl-btn" data-action="play-infl" data-word="${escapeHtml(x.form)}" data-url="${escapeHtml(x.audioUrl || '')}" data-lang="${lang}" lang="${lang}">${x.label ? `<span class="sense-tag">${escapeHtml(x.label)}</span> ` : ''}${escapeHtml(x.form)}</button></li>`)
            .join('')}</ul>`;
        discHtml += `
            <div class="disclosure-item">
                <button type="button" class="disclosure-trigger" data-action="toggle-disclosure" aria-expanded="false">
                    ${chevronSvg()}<span>inflections</span><span class="disclosure-preview" lang="${lang}">${escapeHtml(preview)}</span>
                </button>
                <div class="disclosure-panel"><div class="disclosure-inner">${body}</div></div>
            </div>`;
    }

    const linkGroups = [
        { key: 'der', title: 'expressions' },
        { key: 'syn', title: 'synonyms' },
        { key: 'rel', title: 'related words' },
    ];
    for (const grp of linkGroups) {
        const arr = (entry[grp.key] || []).filter((w) => typeof w === 'string' && w.trim());
        if (!arr.length) continue;
        const btns = arr.slice(0, 16)
            .map((w) => `<button type="button" data-action="lookup-target" data-word="${escapeHtml(w)}" lang="${lang}">${escapeHtml(w)}</button>`)
            .join('');
        discHtml += `
            <div class="disclosure-item">
                <button type="button" class="disclosure-trigger" data-action="toggle-disclosure" aria-expanded="false">
                    ${chevronSvg()}<span>${grp.title}</span><span class="disclosure-preview">${arr.length}</span>
                </button>
                <div class="disclosure-panel"><div class="disclosure-inner"><div class="inline-links">${btns}</div></div></div>
            </div>`;
    }

    let etymHtml = '';
    if (entry.etymology) {
        const full = entry.etymology.trim();
        if (full.length > 220) {
            const cut = full.lastIndexOf(' ', 200);
            let head = full.slice(0, cut > 120 ? cut : 200).trimEnd();
            head = head.replace(/(?:,\s*|\s+)(?:i\.e|e\.g|cf|etc|lit|approx)\.?$/i, '').replace(/[,;:.\-–—…\s]+$/, '');
            const shortText = head + '…';
            const etymId = `${id}-etym`;
            etymHtml = `<div class="etymology"><p id="${etymId}-short">${escapeHtml(shortText)} <button type="button" class="etymology-toggle" data-action="toggle-etym" data-target="${etymId}" aria-expanded="false">more</button></p><p id="${etymId}-full" hidden>${escapeHtml(full)} <button type="button" class="etymology-toggle" data-action="toggle-etym" data-target="${etymId}" aria-expanded="true">less</button></p></div>`;
        } else {
            etymHtml = `<div class="etymology"><p>${escapeHtml(full)}</p></div>`;
        }
    }

    return `
        <article class="entry" data-entry-id="${id}">
            <div class="entry-head">
                <h2 class="headword" lang="${lang}"><button type="button" class="headword-btn" data-action="lookup-target" data-word="${escapeHtml(entry.word)}">${escapeHtml(entry.word)}</button></h2>
                <button type="button" class="star-btn" data-action="toggle-star" data-entry-id="${id}" data-word="${escapeHtml(entry.word)}" data-lang="${lang}" aria-pressed="${saved ? 'true' : 'false'}" aria-label="${escapeHtml(saved ? `Remove ${entry.word} from saved` : `Save ${entry.word}`)}">${starSvg(saved)}</button>
            </div>
            <div class="meta-line">${metaParts.join(' ')}</div>
            ${sensesHtml}
            ${discHtml ? `<div class="disclosures">${discHtml}</div>` : ''}
            ${etymHtml}
        </article>`;
}

function hydrateAutoOpenConjugations(containerEl) {
    containerEl.querySelectorAll('.disclosure-item.is-open[data-disclosure="conj"]').forEach((item) => {
        mountConjugationForItem(item);
    });
}

function mountConjugationForItem(item) {
    const id = item.dataset.entryId;
    const mount = item.querySelector(`[data-conj-mount="${CSS.escape(id)}"]`);
    if (!mount || mount.childElementCount > 0) return;
    const meta = renderedEntries.get(id);
    if (!meta) return;
    mount.appendChild(buildConjugationPlate(meta.entry, {
        lang: meta.lang,
        slot: meta.slot,
        matchedForm: meta.matchedForm,
    }));
}

// --- On-Device Sentence Translation (Tier 1: Native Translator API -> Tier 2: Bergamot WASM Worker) ---

const nativeTranslators = new Map();
const sentenceTranslationCache = new Map();
let mtWorker = null;
let mtReqSeq = 0;
const mtPending = new Map();

function getMtWorker() {
    if (mtWorker) return mtWorker;
    mtWorker = new Worker('./translate-worker.js');
    mtWorker.addEventListener('message', (event) => {
        const msg = event.data || {};
        const req = mtPending.get(msg.id);
        if (!req) return;
        if (msg.type === 'progress') {
            if (msg.phase === 'downloading') req.onProgress?.(`downloading offline translator… ${msg.pct}%`);
            else if (msg.phase === 'initializing') req.onProgress?.('loading translator…');
            else if (msg.phase === 'translating') req.onProgress?.('translating…');
            else req.onProgress?.('loading translator…');
            return;
        }
        mtPending.delete(msg.id);
        if (msg.type === 'result') req.resolve({ text: String(msg.text || '').trim(), engine: 'wasm' });
        else req.reject(new Error(msg.message || 'translation failed'));
    });
    mtWorker.addEventListener('error', (err) => {
        const message = err?.message || 'translator worker failed';
        for (const req of mtPending.values()) req.reject(new Error(message));
        mtPending.clear();
        try { mtWorker.terminate(); } catch (_) {}
        mtWorker = null;
    });
    return mtWorker;
}

function translateViaWasmWorker(srcLang, text, onProgress) {
    return new Promise((resolve, reject) => {
        const worker = getMtWorker();
        const id = ++mtReqSeq;
        mtPending.set(id, { resolve, reject, onProgress });
        worker.postMessage({ id, type: 'translate', from: srcLang, to: 'en', text });
    });
}

function withTimeout(promise, ms, label = 'timeout') {
    let timer = null;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(label)), ms);
        }),
    ]).finally(() => { if (timer) clearTimeout(timer); });
}

async function tryNativeBrowserTranslate(srcLang, text, onProgress) {
    if (typeof self === 'undefined' || !('Translator' in self)) return null;
    const Api = self.Translator;
    if (typeof Api?.availability !== 'function' || typeof Api?.create !== 'function') return null;

    let translator = nativeTranslators.get(srcLang);
    if (!translator) {
        const opts = { sourceLanguage: srcLang, targetLanguage: 'en' };
        // Local availability lookup should be near-instant; guard against browsers where the AI service stalls.
        const availability = await withTimeout(Api.availability(opts), 1500, 'translator availability timeout');
        if (!availability || availability === 'unavailable') return null;
        if (availability !== 'available' && navigator.onLine === false) return null;
        if (availability !== 'available') {
            onProgress?.('downloading browser translator…');
        }
        let sawProgress = false;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const stallTimer = setTimeout(() => {
            if (!sawProgress) controller?.abort();
        }, 6000);
        try {
            translator = await Api.create({
                ...opts,
                ...(controller ? { signal: controller.signal } : {}),
                monitor(m) {
                    m?.addEventListener?.('downloadprogress', (e) => {
                        sawProgress = true;
                        const loaded = Number(e?.loaded) || 0;
                        const total = Number(e?.total) || 0;
                        const rawPct = total > 0 ? (loaded / total) * 100 : (loaded <= 1 ? loaded * 100 : 0);
                        const pct = Math.min(100, Math.max(0, Math.round(rawPct)));
                        onProgress?.(`downloading browser translator… ${pct}%`);
                    });
                },
            });
        } finally {
            clearTimeout(stallTimer);
        }
        nativeTranslators.set(srcLang, translator);
    }

    onProgress?.('translating…');
    const out = (await withTimeout(translator.translate(text), 10000, 'translator translate timeout'))?.trim();
    if (!out) return null;
    return { text: out, engine: 'browser' };
}

async function translateSentenceOnDevice(srcLang, text, onProgress) {
    const cacheKey = `${srcLang}:${text}`;
    const cached = sentenceTranslationCache.get(cacheKey);
    if (cached) return cached;

    try {
        const nativeRes = await tryNativeBrowserTranslate(srcLang, text, onProgress);
        if (nativeRes?.text) {
            sentenceTranslationCache.set(cacheKey, nativeRes);
            return nativeRes;
        }
    } catch (_) {
        // Tier 1 unavailable, blocked, or hardware unsupported — fall back cleanly to Tier 2 WASM.
    }

    const wasmRes = await translateViaWasmWorker(srcLang, text, onProgress);
    if (!wasmRes?.text) throw new Error('empty translation');
    sentenceTranslationCache.set(cacheKey, wasmRes);
    return wasmRes;
}

function renderSentenceTranslationHtml(res, slot) {
    const engineHint = res.engine === 'browser'
        ? 'translated on-device (browser)'
        : 'translated on-device (local wasm)';
    const body = slot ? renderClickableEnglish(res.text, slot) : escapeHtml(res.text);
    return `<p class="sentence-phrase-gloss sentence-translation"><span class="sentence-phrase-tag" title="${escapeHtml(engineHint)}">translation</span><span aria-hidden="true"> · </span>${body}</p>`;
}

// --- De-Boxed Interlinear Sentence Breakdown ---

function tokenizeSentenceWithPunct(sentence) {
    // Bind trailing punctuation to the preceding word so natural reading & copy order is preserved.
    const re = /([^\s\p{L}\p{M}]*)([\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*)([^\s\p{L}\p{M}]*)/gu;
    const tokens = [];
    let m;
    while ((m = re.exec(sentence)) !== null) {
        const [, lead, word, trail] = m;
        tokens.push({ display: `${lead}${word}${trail}`, word, lead, trail });
    }
    return tokens;
}

const DETERMINER_PREV = new Set([
    'le', 'la', 'les', 'un', 'une', 'des', 'du', 'au', 'aux', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'ce', 'cet', 'cette', 'ces',
    'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'del', 'al', 'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'este', 'esta', 'ese', 'esa',
]);

function analyzeSentenceToken(slot, tok, prevWord = '') {
    const cfg = getCfg(slot.code);
    const low = tok.word.toLowerCase();
    const gram = cfg.grammarGloss[low];
    if (gram) {
        return {
            display: tok.display,
            word: tok.word,
            lemmas: gram.lemmas || [gram.lemma],
            gloss: gram.gloss,
            known: true,
        };
    }

    // French elision: l'homme -> l' + homme
    if (slot.code === 'fr') {
        const el = tok.word.match(FR_ELISION_RE);
        if (el) {
            const rest = el[2];
            const inner = analyzeSentenceToken(slot, { display: rest, word: rest }, el[1]);
            const preGloss = cfg.grammarGloss[(el[1] + "'").toLowerCase()]?.gloss || '';
            return {
                display: tok.display,
                word: rest,
                lemmas: inner.lemmas,
                gloss: [preGloss, inner.gloss].filter(Boolean).join(' ') || inner.gloss,
                known: inner.known,
            };
        }
    }

    const direct = findWordsInSlot(slot, low);
    const forms = findFormsInSlot(slot, low);
    const lemmas = [];
    const seen = new Set();

    // Rank common verb lemma ahead of obscure homograph noun (3x threshold),
    // unless preceded by an article/determiner ("la casa" -> house, never "marries"!).
    const exactFormRanks = forms.exactLemmas
        .map((lem) => ({ lem, rank: slot.wordRank.get(lem) ?? Infinity }))
        .sort((a, b) => a.rank - b.rank);
    const exactDirectRank = direct.length ? Math.min(...direct.map((d) => getEntryRank(d.entry, slot, d.key))) : Infinity;
    const afterDet = DETERMINER_PREV.has(prevWord.toLowerCase());
    const hasDirectNoun = direct.some((d) => d.entry.pos === 'noun' || d.entry.pos === 'adj');

    const pushLem = (l) => { if (l && !seen.has(l)) { seen.add(l); lemmas.push(l); } };
    if (!afterDet && exactFormRanks.length && exactFormRanks[0].rank * 3 < exactDirectRank) {
        for (const f of exactFormRanks.slice(0, 2)) pushLem(f.lem);
        for (const d of direct.slice(0, 1)) pushLem(d.key);
    } else if (afterDet && hasDirectNoun) {
        for (const d of direct.slice(0, 2)) pushLem(d.key);
        for (const f of exactFormRanks.slice(0, 1)) pushLem(f.lem);
    } else {
        for (const d of direct.slice(0, 2)) pushLem(d.key);
        for (const f of exactFormRanks.slice(0, 2)) pushLem(f.lem);
    }
    for (const lem of forms.altLemmas.slice(0, 2)) pushLem(lem);

    if (!lemmas.length) {
        return { display: tok.display, word: tok.word, lemmas: [], gloss: '—', known: false };
    }
    const primaryEntry = slot.dict?.words?.[lemmas[0]]?.[0];
    const gloss = shortenGloss(primaryEntry?.senses?.[0]?.gloss || '—', 24);
    return { display: tok.display, word: tok.word, lemmas, gloss, known: true };
}

function renderSentenceBreakdown(slot, sentence, { pushHistory = false } = {}) {
    stopAllAudio();
    closeAudioPopover();
    hideSuggestions();
    renderedEntries.clear();
    enterSearchMode({ animate: true });
    updateUrl(sentence, langMode, pushHistory);
    if (pushHistory) recordRecentSearch(sentence, langMode, slot.code);

    const tokens = tokenizeSentenceWithPunct(sentence);
    const analyzed = tokens.map((t, i) => analyzeSentenceToken(slot, t, i > 0 ? tokens[i - 1].word : ''));
    const unknownCount = analyzed.filter((a) => !a.known).length;

    // Auto-select first meaningful content word (verb/noun/adj) or first known word
    let initialIdx = analyzed.findIndex((a) => {
        if (!a.known || !a.lemmas.length) return false;
        const pos = slot.dict?.words?.[a.lemmas[0]]?.[0]?.pos;
        return pos === 'verb' || pos === 'noun' || pos === 'adj';
    });
    if (initialIdx < 0) initialIdx = analyzed.findIndex((a) => a.known);

    const flowHtml = analyzed
        .map((a, i) => {
            const active = i === initialIdx;
            const unkCls = a.known ? '' : ' sentence-unknown';
            const tok = tokens[i];
            const leadSpan = tok.lead ? `<span class="gloss-punct">${escapeHtml(tok.lead)}</span>` : '';
            const trailSpan = tok.trail ? `<span class="gloss-punct">${escapeHtml(tok.trail)}</span>` : '';
            return `<span class="gloss-pair${active ? ' is-active' : ''}${unkCls}" data-gloss-idx="${i}"><span class="gloss-source">${leadSpan}<button type="button" class="gloss-word" data-action="select-gloss" data-gloss-idx="${i}" ${a.known ? '' : 'disabled'} ${active ? 'aria-current="true"' : ''}>${escapeHtml(tok.word)}</button>${trailSpan}</span><span class="gloss-def">${escapeHtml(a.gloss)}</span></span>`;
        })
        .join(' ');

    const unknownNote = unknownCount > 0
        ? `<p class="alt-banner">${unknownCount} unrecognized ${unknownCount === 1 ? 'word' : 'words'}</p>`
        : '';

    const exactPhrase = slot.dict?.words?.[sentence.trim().toLowerCase()]
        ?.find((e) => (e.pos === 'phrase' || e.pos === 'proverb') && e.senses?.[0]?.gloss);
    const phraseNote = exactPhrase
        ? `<p class="sentence-phrase-gloss"><span class="sentence-phrase-tag">${escapeHtml(exactPhrase.pos)}</span><span aria-hidden="true"> · </span>${renderClickableEnglish(exactPhrase.senses[0].gloss, slot)}</p>`
        : '';

    const translateCacheKey = `${slot.code}:${sentence}`;
    const cachedTranslation = sentenceTranslationCache.get(translateCacheKey);
    const translateRowHtml = cachedTranslation
        ? renderSentenceTranslationHtml(cachedTranslation, slot)
        : `<button type="button" class="sentence-translate-btn" data-action="translate-sentence" aria-label="translate sentence to english">translate</button>`;

    resultEl.innerHTML = `<section class="sentence-block" aria-label="Sentence breakdown">${unknownNote}<div class="sentence-flow" lang="${slot.code}">${flowHtml}</div>${phraseNote}<div class="sentence-translate-row" id="sentenceTranslateRow" data-translate-key="${escapeHtml(translateCacheKey)}">${translateRowHtml}</div><div class="sentence-detail" id="sentenceDetail"></div></section>`;

    let activeTranslateAttempt = 0;
    const triggerSentenceTranslate = async () => {
        const rowEl = document.getElementById('sentenceTranslateRow');
        if (!rowEl || rowEl.dataset.translateKey !== translateCacheKey) return;
        const attempt = ++activeTranslateAttempt;
        const setRowStatus = (msg) => {
            const cur = document.getElementById('sentenceTranslateRow');
            if (!cur || cur.dataset.translateKey !== translateCacheKey || attempt !== activeTranslateAttempt) return;
            cur.innerHTML = `<span class="sentence-translate-status" role="status" aria-live="polite">${escapeHtml(msg)}</span>`;
        };
        setRowStatus('loading translator…');
        try {
            const res = await translateSentenceOnDevice(slot.code, sentence, setRowStatus);
            const cur = document.getElementById('sentenceTranslateRow');
            if (!cur || cur.dataset.translateKey !== translateCacheKey || attempt !== activeTranslateAttempt) return;
            cur.innerHTML = renderSentenceTranslationHtml(res, slot);
            announceSr(`Translation: ${res.text}`);
        } catch (_) {
            const cur = document.getElementById('sentenceTranslateRow');
            if (!cur || cur.dataset.translateKey !== translateCacheKey || attempt !== activeTranslateAttempt) return;
            const offlineMsg = navigator.onLine === false
                ? 'offline — connect once to download translator'
                : 'couldn’t load on-device translator';
            cur.innerHTML = `<p class="sentence-translate-err"><span>${escapeHtml(offlineMsg)}</span><span aria-hidden="true"> · </span><button type="button" class="inline-action-btn" data-action="translate-sentence">retry</button></p>`;
        }
    };
    resultEl._sentenceTranslate = triggerSentenceTranslate;

    const detailEl = document.getElementById('sentenceDetail');
    const showTokenDetail = (idx, lemmaPick = 0) => {
        const a = analyzed[idx];
        if (!a || !a.known) {
            detailEl.innerHTML = '';
            return;
        }
        resultEl.querySelectorAll('.gloss-pair').forEach((pair, pi) => {
            const isAct = pi === idx;
            pair.classList.toggle('is-active', isAct);
            const btn = pair.querySelector('.gloss-word');
            if (btn) {
                if (isAct) btn.setAttribute('aria-current', 'true');
                else btn.removeAttribute('aria-current');
            }
        });

        renderedEntries.clear();
        const lemmas = a.lemmas.slice(0, 3).filter((l) => slot.dict?.words?.[l]?.length);
        const chosenIdx = Math.min(lemmaPick, Math.max(0, lemmas.length - 1));
        const lemmaTabs = lemmas.length > 1
            ? `<div class="sentence-lemma-bar" role="group" aria-label="possible lemmas"><span>from:</span>${lemmas
                .map((lem, li) => `<button type="button" class="sentence-lemma-tab${li === chosenIdx ? ' is-active' : ''}" data-action="pick-sentence-lemma" data-gloss-idx="${idx}" data-lemma-idx="${li}" lang="${slot.code}">${escapeHtml(lem)}</button>`)
                .join('')}</div>`
            : '';

        const lem = lemmas[chosenIdx];
        const entries = lem ? (slot.dict?.words?.[lem] || []).slice(0, 2) : [];
        const cards = entries.map((e) =>
            renderEntryHtml(e, { lang: slot.code, slot, matchedForm: a.word, openConj: false, maxSenses: 3 })
        );
        detailEl.innerHTML = lemmaTabs + cards.join('');
    };

    if (initialIdx >= 0) showTokenDetail(initialIdx);
    resultEl._sentenceSelect = showTokenDetail;
    lastQueryState = { query: sentence, mode: 'sentence', isSentence: true, hadResults: true };
    syncMobileDock();
    setStatus('');
    announceSr(`Sentence breakdown, ${analyzed.length} words`);
}

// --- Core Search Execution ---

function renderBannerHtml(altBanner) {
    if (!altBanner) return '';
    return `<div class="alt-banner">${escapeHtml(altBanner.label)} · <button type="button" class="inline-action-btn" data-action="switch-search-mode" data-mode="${escapeHtml(altBanner.targetMode)}">${escapeHtml(altBanner.actionLabel)}</button></div>`;
}

function buildInflectionSummary(slot, query, lemmaEntry) {
    const forms = lemmaEntry.forms || [];
    const low = query.toLowerCase();
    const hit = forms.find((f) => f.form?.toLowerCase() === low) || forms.find((f) => normalize(f.form) === normalize(low));
    const tags = hit?.tags || [];
    const cfg = getCfg(slot.code);
    let tense = '';
    if (tags.includes('subjunctive') && tags.includes('imperfect')) tense = cfg.tenseMeta.simp?.label || 'imperfect subjunctive';
    else if (tags.includes('subjunctive')) tense = cfg.tenseMeta.subj?.label || 'subjunctive';
    else if (tags.includes('conditional')) tense = cfg.tenseMeta.cond?.label || 'conditional';
    else if (tags.includes('future')) tense = cfg.tenseMeta.fut?.label || 'future';
    else if (tags.includes('imperfect')) tense = cfg.tenseMeta.imp?.label || 'imperfect';
    else if (tags.includes('preterite')) tense = cfg.tenseMeta.pret?.label || 'preterite';
    else if (tags.includes('historic')) tense = cfg.tenseMeta.psim?.label || 'passé simple';
    else if (tags.includes('imperative')) tense = cfg.tenseMeta.imper?.label || 'imperative';
    else if (tags.includes('present')) tense = cfg.tenseMeta.pres?.label || 'present';
    else if (tags.includes('participle') && tags.includes('past')) tense = 'past participle';
    else if (tags.includes('gerund') || (tags.includes('participle') && tags.includes('present'))) tense = 'gerund / participle';

    let person = '';
    if (tags.includes('first-person')) person = tags.includes('plural') ? cfg.personLabels[3] : cfg.personLabels[0];
    else if (tags.includes('second-person')) person = tags.includes('plural') ? cfg.personLabels[4] : cfg.personLabels[1];
    else if (tags.includes('third-person')) person = tags.includes('plural') ? cfg.personLabels[5] : cfg.personLabels[2];

    const detail = [tense, person].filter(Boolean).join(', ');
    return `${escapeHtml(query)} → <button type="button" class="ex-word" data-action="lookup-target" data-word="${escapeHtml(lemmaEntry.word)}" lang="${slot.code}">${escapeHtml(lemmaEntry.word)}</button>${detail ? ` · ${escapeHtml(detail)}` : ''}`;
}

function doTargetSearch(slot, query, { pushHistory = false, altBanner = null } = {}) {
    stopAllAudio();
    closeAudioPopover();
    renderedEntries.clear();
    enterSearchMode({ animate: true });
    updateUrl(query, langMode, pushHistory);
    if (pushHistory) recordRecentSearch(query, langMode, slot.code);

    const low = query.toLowerCase();
    const directHits = findWordsInSlot(slot, low);
    const { exactLemmas, altLemmas } = findFormsInSlot(slot, low);

    const seenEntries = new Set();
    const candidates = [];

    const addCandidate = (entry, { key, isForm, exact, lemmaSource }) => {
        if (!entry || seenEntries.has(entry)) return;
        seenEntries.add(entry);
        const rank = getEntryRank(entry, slot, key);
        candidates.push({ entry, key, isForm, exact, lemmaSource, rank });
    };

    for (const hit of directHits) {
        addCandidate(hit.entry, { key: hit.key, isForm: false, exact: hit.exact, lemmaSource: null });
    }
    const addLemmaEntries = (lem, exact) => {
        const list = slot.dict?.words?.[lem] || [];
        const normQ = normalize(low);
        const matching = list.filter((e) =>
            e.forms?.some((f) => f.form && (exact ? f.form.toLowerCase() === low : normalize(f.form) === normQ))
        );
        const chosen = matching.length ? matching : list.filter((e) => e.pos === 'verb');
        for (const e of (chosen.length ? chosen : list.slice(0, 1))) {
            addCandidate(e, { key: lem, isForm: true, exact, lemmaSource: lem });
        }
    };

    for (const lem of exactLemmas) addLemmaEntries(lem, true);
    for (const lem of altLemmas) addLemmaEntries(lem, false);

    // P0 fix: Rank common verb lemma ahead of obscure homograph noun (pienso -> pensar, vino -> venir, suis -> être).
    candidates.sort((a, b) => {
        // 1. Exact matches (direct or exact inflected form) before accent-altered matches
        if (a.exact !== b.exact) return a.exact ? -1 : 1;
        // 2. Non-proper nouns before proper nouns
        const aName = a.entry.pos === 'name';
        const bName = b.entry.pos === 'name';
        if (aName !== bName) return aName ? 1 : -1;
        // 3. When comparing a direct headword vs an inflected verb lemma, let explicit lemma frequency decide!
        if (a.isForm !== b.isForm) {
            const verbSide = a.isForm ? a : b;
            const directSide = a.isForm ? b : a;
            // If the inflected verb lemma is significantly more common than the homograph headword, verb wins.
            if (verbSide.entry.pos === 'verb' && verbSide.rank * 3 < directSide.rank) {
                return a.isForm ? -1 : 1;
            }
            // Otherwise exact direct headword stays first (e.g., "parle" / "livre" noun vs verb "livrer").
            return a.isForm ? 1 : -1;
        }
        if (a.rank !== b.rank) return a.rank - b.rank;
        return getEntryPosPriority(a.entry, slot, a.key) - getEntryPosPriority(b.entry, slot, b.key);
    });

    if (!candidates.length) {
        lastQueryState = { query, mode: 'target', isSentence: false, hadResults: false };
        if (slot.stage === 'loading2') {
            resultEl.innerHTML = `<p class="alt-banner">searching full ${escapeHtml(getCfg(slot.code).name)} dictionary…</p>`;
        } else {
            resultEl.innerHTML = `${renderBannerHtml(altBanner)}<p class="alt-banner">no ${escapeHtml(getCfg(slot.code).name)} entry found for “${escapeHtml(query)}”.</p>`;
            setStatus(`no results for ${query}`);
        }
        return;
    }

    const top = candidates[0];
    const isInflectedLead = top.isForm && top.entry.pos === 'verb';
    const lemmaBanner = isInflectedLead
        ? `<div class="lemma-banner">${buildInflectionSummary(slot, query, top.entry)}</div>`
        : '';

    const html =
        renderBannerHtml(altBanner) +
        lemmaBanner +
        candidates
            .slice(0, 6)
            .map((c, idx) =>
                renderEntryHtml(c.entry, {
                    lang: slot.code,
                    slot,
                    matchedForm: c.isForm ? query : null,
                    openConj: idx === 0 && isInflectedLead,
                })
            )
            .join('');

    resultEl.innerHTML = html;
    hydrateAutoOpenConjugations(resultEl);
    lastQueryState = { query, mode: 'target', isSentence: false, hadResults: true };
    syncMobileDock();
    setStatus('');
    announceSr(`${candidates.length} ${candidates.length === 1 ? 'entry' : 'entries'} for ${query}`);
}

function doEnSearch(slot, query, { pushHistory = false, altBanner = null, explicitMode = null } = {}) {
    stopAllAudio();
    closeAudioPopover();
    renderedEntries.clear();
    enterSearchMode({ animate: true });
    const urlMode = explicitMode || ((langMode === 'auto' && findWordsInSlot(slot, query.toLowerCase()).length > 0) ? 'en' : langMode);
    updateUrl(query, urlMode, pushHistory);
    if (pushHistory) recordRecentSearch(query, urlMode, slot.code);

    const resolved = resolveEnglishQuery(slot, query);
    if (!resolved || !resolved.words.length) {
        lastQueryState = { query, mode: 'en', isSentence: false, hadResults: false };
        resultEl.innerHTML = `${renderBannerHtml(altBanner)}<p class="alt-banner">no ${escapeHtml(getCfg(slot.code).name)} translation found for “${escapeHtml(query)}”.</p>`;
        setStatus(`no translations for ${query}`);
        return;
    }

    const entries = [];
    for (const w of resolved.words.slice(0, 8)) {
        const primary = pickPrimaryEntry(slot, w);
        if (primary) entries.push(primary);
        if (entries.length >= 6) break;
    }

    if (!entries.length) {
        lastQueryState = { query, mode: 'en', isSentence: false, hadResults: false };
        if (slot.stage === 'loading2') {
            resultEl.innerHTML = `<p class="alt-banner">searching full ${escapeHtml(getCfg(slot.code).name)} dictionary…</p>`;
        } else {
            resultEl.innerHTML = `<p class="alt-banner">no loaded entry for “${escapeHtml(query)}”.</p>`;
        }
        return;
    }

    const stemNote = resolved.stemmedFrom
        ? `<div class="lemma-banner">${escapeHtml(resolved.stemmedFrom)} → <button type="button" class="ex-word" data-action="lookup-en" data-word="${escapeHtml(resolved.canonical)}">${escapeHtml(resolved.canonical)}</button></div>`
        : '';

    resultEl.innerHTML =
        renderBannerHtml(altBanner) +
        stemNote +
        entries.map((e) => renderEntryHtml(e, { lang: slot.code, slot })).join('');
    lastQueryState = { query, mode: 'en', isSentence: false, hadResults: true };
    syncMobileDock();
    setStatus('');
    announceSr(`${entries.length} ${entries.length === 1 ? 'translation' : 'translations'} for ${query}`);
}

function runQuery(rawQuery, { pushHistory = false, showSuggestions = false } = {}) {
    const query = String(rawQuery || '').trim();
    const slot = getSlot(activeLang);
    if (!query) {
        clearResultsView({ toHome: true });
        updateUrl('', langMode, pushHistory);
        return;
    }
    if (slot.stage === 'idle' || slot.stage === 'loading1' || slot.stage === 'error') {
        setStatus(`loading ${getCfg(activeLang).name} dictionary…`);
        ensureLangLoaded(activeLang);
        return;
    }

    if (showSuggestions) {
        updateSuggestions(slot, query);
    } else {
        hideSuggestions();
    }

    if (isSentenceQuery(slot, query)) {
        hideSuggestions();
        renderSentenceBreakdown(slot, query, { pushHistory });
        return;
    }

    if (langMode === 'en') {
        doEnSearch(slot, query, { pushHistory });
        return;
    }
    if (langMode === 'target') {
        doTargetSearch(slot, query, { pushHistory });
        return;
    }

    const cls = classifyAutoQuery(slot, query);
    if (cls.mode === 'en') doEnSearch(slot, query, { pushHistory, altBanner: cls.altBanner });
    else doTargetSearch(slot, query, { pushHistory, altBanner: cls.altBanner });
}

// --- Accessible Combobox Autocomplete ---

function hideSuggestions() {
    suggestionsEl.innerHTML = '';
    suggestionsEl.hidden = true;
    currentSuggestions = [];
    selectedIdx = -1;
    searchInput.setAttribute('aria-expanded', 'false');
    searchInput.removeAttribute('aria-activedescendant');
}

function gatherTargetSuggestions(slot, query, limit = 6) {
    const norm = normalize(query);
    if (!norm) return [];
    const results = [];
    const seen = new Set();

    // 1. Prefix headwords ranked by true corpus frequency across ALL matches (hybrid O(log N) / freq-walk)
    const [wLo, wHi] = binarySearchPrefixRange(slot.sortedWordNorms, norm);
    const wordCands = [];
    const pushWord = (w, nk) => {
        if (seen.has(w)) return;
        seen.add(w);
        const r = slot.wordRank.get(w) ?? 100000;
        const isExact = nk === norm;
        wordCands.push({ word: w, rank: r, isExact, pinExact: shouldPinExactMatch(norm, isExact, r), isForm: false });
    };
    if (wHi - wLo <= 300) {
        for (let i = wLo; i < wHi; i++) {
            const nk = slot.sortedWordNorms[i];
            for (const w of readNormValues(slot.wordNormMap, nk)) pushWord(w, nk);
        }
    } else {
        for (const w of readNormValues(slot.wordNormMap, norm)) pushWord(w, norm);
        const need = limit + 6;
        for (let i = 0; i < slot.wordsByFreq.length && wordCands.length < need; i++) {
            const item = slot.wordsByFreq[i];
            if (item.norm.startsWith(norm)) pushWord(item.w, item.norm);
        }
    }
    wordCands.sort((a, b) => (a.pinExact !== b.pinExact ? (a.pinExact ? -1 : 1) : a.rank - b.rank));

    // 2. Inflected forms ranked by lemma frequency across ALL matches (always reserve room so forms aren't crowded out)
    const [fLo, fHi] = binarySearchPrefixRange(slot.sortedFormNorms, norm);
    const formCands = [];
    const pushForm = (fk, nk) => {
        if (seen.has(fk)) return;
        const lem = slot.formIndex[fk]?.[0];
        if (!lem) return;
        seen.add(fk);
        const baseRank = slot.wordRank.get(lem) ?? 100000;
        const r = baseRank + 120;
        const isExact = nk === norm;
        formCands.push({ word: fk, lemma: lem, rank: r, isExact, pinExact: shouldPinExactMatch(norm, isExact, baseRank), isForm: true });
    };
    if (fHi - fLo <= 300) {
        for (let i = fLo; i < fHi; i++) {
            const nk = slot.sortedFormNorms[i];
            for (const fk of readNormValues(slot.formNormMap, nk)) pushForm(fk, nk);
        }
    } else {
        for (const fk of readNormValues(slot.formNormMap, norm)) pushForm(fk, norm);
        const need = 8;
        for (let i = 0; i < slot.formNorms.length && formCands.length < need; i++) {
            const nf = slot.formNorms[i];
            if (nf.startsWith(norm)) pushForm(slot.formKeys[i], nf);
        }
    }
    formCands.sort((a, b) => (a.pinExact !== b.pinExact ? (a.pinExact ? -1 : 1) : a.rank - b.rank));

    const merged = [...wordCands.slice(0, limit), ...formCands.slice(0, 3)]
        .sort((a, b) => (a.pinExact !== b.pinExact ? (a.pinExact ? -1 : 1) : a.rank - b.rank))
        .slice(0, limit);

    const cfg = getCfg(slot.code);
    for (const c of merged) {
        const entry = c.isForm ? pickPrimaryEntry(slot, c.lemma) : pickPrimaryEntry(slot, c.word);
        const gramGloss = !c.isForm ? cfg.grammarGloss?.[c.word.toLowerCase()]?.gloss : '';
        const meta = c.isForm ? `→ ${c.lemma}` : (gramGloss || shortenGloss(entry?.senses?.[0]?.gloss || '', 36));
        results.push({
            word: c.word,
            meta,
            lang: slot.code,
            badge: cfg.short,
            mode: 'target',
            rank: c.rank,
            isExact: c.isExact,
            pinExact: c.pinExact,
        });
    }
    return results;
}

function gatherEnSuggestions(slot, query, limit = 5) {
    const low = query.toLowerCase().trim();
    if (!low || !/^[a-z][a-z'\-\s]*$/i.test(low)) return [];
    const [eLo, eHi] = binarySearchPrefixRange(slot.sortedEnWords, low);
    const cands = [];
    const seen = new Set();
    const pushEn = (ew) => {
        if (seen.has(ew)) return;
        const targets = slot.enIndex[ew];
        if (!targets?.length) return;
        seen.add(ew);
        const r = slot.enRank.get(ew) ?? 100000;
        const isExact = ew === low;
        cands.push({
            word: ew,
            meta: `→ ${targets.slice(0, 2).join(', ')}`,
            lang: 'en',
            badge: 'en',
            mode: 'en',
            rank: r,
            isExact,
            pinExact: shouldPinExactMatch(low, isExact, r),
        });
    };
    if (eHi - eLo <= 300) {
        for (let i = eLo; i < eHi; i++) pushEn(slot.sortedEnWords[i]);
    } else {
        if (slot.enIndex[low]) pushEn(low);
        const need = limit + 6;
        for (let i = 0; i < slot.enWordsByFreq.length && cands.length < need; i++) {
            const ew = slot.enWordsByFreq[i];
            if (ew.startsWith(low)) pushEn(ew);
        }
    }
    cands.sort((a, b) => (a.pinExact !== b.pinExact ? (a.pinExact ? -1 : 1) : a.rank - b.rank));
    return cands.slice(0, limit);
}

function updateSuggestions(slot, query) {
    const q = query.trim();
    if (!q || q.includes(' ')) {
        hideSuggestions();
        return;
    }

    let items = [];
    if (langMode === 'target') {
        items = gatherTargetSuggestions(slot, q, 8);
    } else if (langMode === 'en') {
        items = gatherEnSuggestions(slot, q, 8);
    } else {
        const tItems = gatherTargetSuggestions(slot, q, 6);
        const eItems = gatherEnSuggestions(slot, q, 4);
        // P1 fix: dedupe by (word, mode) so same-spelled bilingual words (pain, red, chat) keep BOTH options!
        const seenKey = new Set();
        for (const it of [...tItems, ...eItems]) {
            const dk = `${it.mode}:${it.word.toLowerCase()}`;
            if (seenKey.has(dk)) continue;
            seenKey.add(dk);
            items.push(it);
        }
        items.sort((a, b) => (a.pinExact !== b.pinExact ? (a.pinExact ? -1 : 1) : a.rank - b.rank));
        items = items.slice(0, 8);
    }

    if (!items.length) {
        hideSuggestions();
        return;
    }

    currentSuggestions = items;
    selectedIdx = -1;
    suggestionsEl.hidden = false;
    suggestionsEl.innerHTML = items
        .map((it, idx) =>
            `<div class="suggestion-item" id="sugg-opt-${idx}" role="option" aria-selected="false" data-sugg-idx="${idx}"><span class="sugg-word" lang="${it.lang}">${escapeHtml(it.word)}</span><span class="sugg-meta">${escapeHtml(it.meta)}</span><span class="sugg-badge">${escapeHtml(it.badge)}</span></div>`
        )
        .join('');
    searchInput.setAttribute('aria-expanded', 'true');
    searchInput.removeAttribute('aria-activedescendant');
}

function setSelectedSuggestion(idx) {
    selectedIdx = idx;
    suggestionsEl.querySelectorAll('.suggestion-item').forEach((el, i) => {
        const sel = i === idx;
        el.classList.toggle('selected', sel);
        el.setAttribute('aria-selected', sel ? 'true' : 'false');
    });
    if (idx >= 0) {
        const activeId = `sugg-opt-${idx}`;
        searchInput.setAttribute('aria-activedescendant', activeId);
        document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
    } else {
        searchInput.removeAttribute('aria-activedescendant');
    }
}

function previewSuggestion(idx) {
    const item = currentSuggestions[idx];
    if (!item) return;
    const slot = getSlot(activeLang);
    if (item.mode === 'en') doEnSearch(slot, item.word, { pushHistory: false });
    else doTargetSearch(slot, item.word, { pushHistory: false });
}

function stepSuggestion(delta) {
    if (!currentSuggestions.length) return;
    clearTimeout(debounceTimer);
    let nextIdx;
    if (selectedIdx < 0) {
        nextIdx = delta > 0 ? 0 : currentSuggestions.length - 1;
    } else {
        nextIdx = (selectedIdx + delta + currentSuggestions.length) % currentSuggestions.length;
    }
    setSelectedSuggestion(nextIdx);
    previewSuggestion(nextIdx);
}

function commitSuggestion(idx) {
    const item = currentSuggestions[idx];
    if (!item) return;
    searchInput.value = item.word;
    syncClearButton();
    hideSuggestions();
    const slot = getSlot(activeLang);
    if (item.mode === 'en') doEnSearch(slot, item.word, { pushHistory: true });
    else doTargetSearch(slot, item.word, { pushHistory: true });
}

// --- Native <dialog> Modals + History Back Integration ---

function openDialog(dialogEl, focusEl = null) {
    closeAudioPopover();
    if (dialogEl.open) return;
    openDialogBefore = document.activeElement;
    dialogEl.showModal();
    if (!dialogHistoryPushed) {
        try {
            history.pushState({ modal: dialogEl.id, l: activeLang, q: searchInput.value.trim(), mode: langMode }, '', window.location.href);
            dialogHistoryPushed = true;
        } catch (_) {}
    }
    if (focusEl) requestAnimationFrame(() => focusEl.focus());
}

function closeOpenDialogs({ fromPopstate = false } = {}) {
    let closedAny = false;
    for (const d of [savedModal, drillModal, shortcutsModal]) {
        if (d.open) {
            d.close();
            closedAny = true;
        }
    }
    if (closedAny && dialogHistoryPushed && !fromPopstate) {
        dialogHistoryPushed = false;
        try { history.back(); } catch (_) {}
    } else if (fromPopstate) {
        dialogHistoryPushed = false;
    }
    if (closedAny && openDialogBefore && openDialogBefore.isConnected) {
        openDialogBefore.focus();
        openDialogBefore = null;
    }
}

// --- Saved Words & Anki Export ---

function renderSavedModal() {
    if (!savedWords.length) {
        savedModalBody.innerHTML = '<p class="saved-empty">no saved words yet. star any dictionary entry to build your study deck.</p>';
        exportAnkiBtn.disabled = true;
        drillSavedBtn.disabled = true;
        return;
    }
    exportAnkiBtn.disabled = false;
    const hasVerbs = savedWords.some((s) => s.lang === activeLang && s.pos === 'verb');
    drillSavedBtn.disabled = !hasVerbs;

    savedModalBody.innerHTML = savedWords
        .map((s, idx) =>
            `<div class="saved-item"><button type="button" class="saved-item-btn" data-action="open-saved" data-word="${escapeHtml(s.word)}" data-lang="${escapeHtml(s.lang)}"><strong lang="${escapeHtml(s.lang)}">${escapeHtml(s.word)}</strong><span class="saved-lang-tag">${escapeHtml(s.lang)}</span><span class="sugg-meta">${escapeHtml(s.gloss)}</span></button><button type="button" class="saved-remove-btn" data-action="remove-saved" data-idx="${idx}" aria-label="remove ${escapeHtml(s.word)}">&times;</button></div>`
        )
        .join('');
}

function escapeTsvField(str) {
    const clean = String(str || '').replace(/[\t\r\n]+/g, ' ').trim();
    if (clean.startsWith('"') || clean.includes('"')) {
        return `"${clean.replace(/"/g, '""')}"`;
    }
    return clean;
}

function buildAnkiTsv(items) {
    // P1/P2 fix: language-scoped uniqueness key + #tags column + RFC quoting!
    const header = [
        '#separator:tab',
        '#html:false',
        '#tags column:5',
    ];
    const rows = items.map((s) => {
        const front = `${s.word} [${s.lang.toUpperCase()}]`;
        const back = s.gloss || '';
        const ipa = s.ipa || '';
        const pos = s.pos || '';
        const tags = `instantdict instantdict::${s.lang}${pos ? ` ${pos}` : ''}`;
        return [front, back, ipa, pos, tags].map(escapeTsvField).join('\t');
    });
    return [...header, ...rows].join('\n') + '\n';
}

function downloadAnkiTsv() {
    if (!savedWords.length) return;
    const tsv = buildAnkiTsv(savedWords);
    const blob = new Blob([tsv], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `instantdict-saved-${dateStr}.tsv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- Conjugation Drill (Pipeline-Backed Irregulars + Strict Accent Grading) ---

const drillState = {
    pool: 'irregulars', // 'irregulars' | 'top100' | 'saved'
    tense: 'all',
    streak: 0,
    correct: 0,
    total: 0,
    answered: false,
    current: null, // { verb, lang, gloss, tenseKey, tenseLabel, personIdx, pronoun, expected, allVerbForms }
};

function resetDrillScore() {
    drillState.streak = 0;
    drillState.correct = 0;
    drillState.total = 0;
    drillState.current = null;
    drillState.answered = false;
}

function getDrillPoolVerbs(slot) {
    const cfg = getCfg(slot.code);
    const wordsObj = slot.dict?.words || {};

    if (drillState.pool === 'saved') {
        return savedWords
            .filter((s) => s.lang === slot.code)
            .map((s) => wordsObj[s.word.toLowerCase()]?.find((e) => e.pos === 'verb' && e.forms?.length > 4))
            .filter(Boolean);
    }

    if (drillState.pool === 'top100') {
        if (!slot.top100Verbs) {
            const verbs = [];
            for (const w of slot.wordList) {
                const v = wordsObj[w]?.find((e) => e.pos === 'verb' && e.forms?.length > 4);
                if (v) verbs.push(v);
                if (verbs.length >= 100) break;
            }
            slot.top100Verbs = verbs;
        }
        return slot.top100Verbs;
    }

    if (!slot.coreIrregVerbs) {
        slot.coreIrregVerbs = cfg.coreIrregulars
            .map((w) => wordsObj[w]?.find((e) => e.pos === 'verb' && e.forms?.length > 4 && e.irr_tenses?.length))
            .filter(Boolean);
    }
    return slot.coreIrregVerbs;
}

function collectAllVerbFormSet(conjData) {
    const set = new Set();
    for (const arr of Object.values(conjData)) {
        for (const c of (arr || [])) {
            if (!c) continue;
            const raw = (c.plain || c.form).toLowerCase();
            set.add(raw);
            if (raw.includes(' / ')) raw.split(' / ').forEach((p) => set.add(p.trim()));
        }
    }
    return set;
}

function syncDrillChrome() {
    const cfg = getCfg(activeLang);
    drillModalTitle.textContent = `${cfg.name} drill`;
    drillPoolSelect.value = drillState.pool;

    // Populate tense dropdown for active language
    const validKeys = cfg.drillTenses.map((t) => t.key);
    if (!validKeys.includes(drillState.tense)) drillState.tense = 'all';
    drillTenseSelect.innerHTML = cfg.drillTenses
        .map((t) => `<option value="${t.key}"${t.key === drillState.tense ? ' selected' : ''}>${escapeHtml(t.label)}</option>`)
        .join('');

    // Vosotros opt-in ONLY for Spanish (off by default!)
    drillVosotrosWrap.hidden = activeLang !== 'es';
    drillVosotros.checked = includeVosotros;

    // Accent helper keys
    drillAccentsEl.innerHTML = cfg.accents
        .map((ch) => `<button type="button" class="accent-key" data-accent-char="${escapeHtml(ch)}" aria-label="Insert ${escapeHtml(ch)}">${escapeHtml(ch)}</button>`)
        .join('');

    drillStatsEl.textContent = drillState.total > 0
        ? `${drillState.correct}/${drillState.total} · ${drillState.streak} in a row`
        : '';
}

function nextDrillQuestion() {
    const slot = getSlot(activeLang);
    const cfg = getCfg(activeLang);
    const verbs = getDrillPoolVerbs(slot);
    drillState.answered = false;
    drillState.current = null;
    drillFeedbackEl.textContent = '';
    drillFeedbackEl.className = 'drill-feedback';
    drillInspectBtn.hidden = true;
    drillSubmitBtn.textContent = 'check';
    drillInput.value = '';

    if (!verbs.length) {
        const msg = slot.stage === 'loading1'
            ? 'loading dictionary…'
            : drillState.pool === 'saved'
                ? `no saved ${cfg.name} verbs yet.`
                : 'no verbs available for this pool.';
        drillVerbEl.textContent = '—';
        drillGlossEl.textContent = msg;
        drillCueEl.textContent = '';
        drillInput.disabled = true;
        drillSubmitBtn.disabled = true;
        return;
    }

    const coreTenseKeys = cfg.drillTenses.filter((t) => t.key !== 'all').map((t) => t.key);
    const allowedPersons = activeLang === 'es' && !includeVosotros ? [0, 1, 2, 3, 5] : [0, 1, 2, 3, 4, 5];

    let chosen = null;
    for (let attempt = 0; attempt < 80; attempt++) {
        const entry = verbs[Math.floor(Math.random() * verbs.length)];
        const conj = activeLang === 'es' ? extractEsConjugationData(entry, slot) : extractFrConjugationData(entry, slot);

        // Core Irregulars ONLY drills tenses & persons that actually have pipeline-verified irregularity (tier >= 1)!
        const candidateTenses = drillState.tense !== 'all'
            ? [drillState.tense]
            : (drillState.pool === 'irregulars' && entry.irr_tenses?.length ? entry.irr_tenses : coreTenseKeys);
        if (!candidateTenses.length) continue;

        const tk = candidateTenses[Math.floor(Math.random() * candidateTenses.length)];
        const rowArr = conj.data[tk];
        if (!rowArr) continue;

        const validPersons = allowedPersons.filter((i) => {
            if (!rowArr[i]) return false;
            if (drillState.pool === 'irregulars' && drillState.tense === 'all') {
                return getIrrMeta(entry, tk, i).tier >= 1;
            }
            return true;
        });
        if (!validPersons.length) continue;

        const pIdx = validPersons[Math.floor(Math.random() * validPersons.length)];
        const cell = rowArr[pIdx];
        const expected = (cell.plain || cell.form).split(' / ')[0].trim();
        const pronoun = activeLang === 'fr' ? formatFrPronoun(pIdx, expected) : cfg.persons[pIdx];
        const irr = getIrrMeta(entry, tk, pIdx);

        chosen = {
            verb: entry.word,
            lang: activeLang,
            gloss: shortenGloss(entry.senses?.[0]?.gloss || '', 38),
            tenseKey: tk,
            tenseLabel: cfg.tenseMeta[tk].label,
            personIdx: pIdx,
            pronoun,
            expected,
            reason: irr.reason || '',
            allForms: collectAllVerbFormSet(conj.data),
        };
        break;
    }

    if (!chosen) {
        // P1 fix: never leave a stale prompt wired to an old answer!
        drillVerbEl.textContent = '—';
        drillGlossEl.textContent = 'no matching forms for this tense and pool.';
        drillCueEl.textContent = '';
        drillInput.disabled = true;
        drillSubmitBtn.disabled = true;
        return;
    }

    drillState.current = chosen;
    drillVerbEl.textContent = chosen.verb;
    drillVerbEl.setAttribute('lang', activeLang);
    drillGlossEl.textContent = chosen.gloss;
    drillCueEl.textContent = `${chosen.pronoun} · ${chosen.tenseLabel}`;
    drillInput.disabled = false;
    drillSubmitBtn.disabled = false;
    drillInput.focus();
}

function checkDrillAnswer() {
    if (drillState.answered) {
        nextDrillQuestion();
        return;
    }
    const cur = drillState.current;
    if (!cur) return;

    const raw = drillInput.value.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
    if (!raw) return;

    // Strip any variant of the subject pronoun (splitting on '/', supporting él/ella/usted/on/nosotras/j’)
    const pronVariants = [];
    for (const part of cur.pronoun.toLowerCase().split('/')) {
        const p = part.trim();
        if (!p) continue;
        pronVariants.push(p);
        if (p === 'ud.') pronVariants.push('ud', 'usted');
        if (p === 'uds.') pronVariants.push('uds', 'ustedes');
        if (p === 'il' || p === 'elle') pronVariants.push('on');
        if (p === 'nosotros') pronVariants.push('nosotras');
        if (p === 'vosotros') pronVariants.push('vosotras');
        if (p === 'ellos') pronVariants.push('ellas');
    }
    let cleaned = raw;
    for (const pv of pronVariants) {
        if (pv.endsWith("'") && cleaned.startsWith(pv)) {
            cleaned = cleaned.slice(pv.length).trim();
            break;
        }
        if (cleaned.startsWith(pv + ' ')) {
            cleaned = cleaned.slice(pv.length + 1).trim();
            break;
        }
    }

    const expected = cur.expected.toLowerCase().replace(/[’‘]/g, "'");
    drillState.total++;
    drillState.answered = true;

    if (cleaned === expected) {
        drillState.correct++;
        drillState.streak++;
        drillFeedbackEl.className = 'drill-feedback correct';
        drillFeedbackEl.textContent = `✓ ${cur.pronoun} ${cur.expected}`;
    } else if (normalize(cleaned) === normalize(expected)) {
        // P0 fix: NEVER count an accent-stripped answer as correct!
        drillState.streak = 0;
        if (cur.allForms.has(cleaned)) {
            drillFeedbackEl.className = 'drill-feedback wrong';
            drillFeedbackEl.textContent = `✗ “${cleaned}” is a different form — expected ${cur.pronoun} ${cur.expected}`;
        } else {
            drillFeedbackEl.className = 'drill-feedback almost';
            drillFeedbackEl.textContent = `check the accent: ${cur.pronoun} ${cur.expected}`;
        }
    } else {
        drillState.streak = 0;
        drillFeedbackEl.className = 'drill-feedback wrong';
        drillFeedbackEl.textContent = `✗ ${cur.pronoun} ${cur.expected}${cur.reason ? ` — ${cur.reason}` : ''}`;
    }

    drillSubmitBtn.textContent = 'next →';
    drillInspectBtn.hidden = false;
    syncDrillChrome();
}

function openDrillModal(pool = null) {
    if (pool) drillState.pool = pool;
    syncDrillChrome();
    openDialog(drillModal, drillInput);
    nextDrillQuestion();
}

// --- Event Listeners ---

function syncClearButton() {
    clearBtn.hidden = !searchInput.value;
}

langSwitcher.addEventListener('click', (e) => {
    const btn = e.target.closest('.lang-seg[data-dict-lang]');
    if (!btn) return;
    switchDictionaryLanguage(btn.dataset.dictLang, { pushHistory: true, keepQuery: true });
});

// Radiogroup arrow-key support (WCAG roving tabindex)
langSwitcher.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = activeLang === 'fr' ? 'es' : 'fr';
    switchDictionaryLanguage(next, { pushHistory: true, keepQuery: true });
    langSwitcher.querySelector(`[data-dict-lang="${next}"]`)?.focus();
});

const isCompactMobile = () => window.matchMedia('(max-width: 599px)').matches;
const isDesktopPointer = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

brand.addEventListener('click', () => {
    searchInput.value = '';
    syncClearButton();
    clearResultsView({ toHome: true });
    updateUrl('', langMode, true);
    if (!isCompactMobile() && isDesktopPointer()) searchInput.focus();
    else searchInput.blur();
});

clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    syncClearButton();
    if (isCompactMobile()) {
        clearResultsView({ toHome: false });
        updateUrl('', langMode, false);
        searchInput.focus();
    } else {
        clearResultsView({ toHome: true });
        updateUrl('', langMode, false);
        searchInput.focus();
    }
});

mobileSearchDock?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    enterSearchMode({ animate: false });
    searchInput.focus();
    searchInput.select();
});

// Idle-low, active-top on mobile: switch synchronously before the virtual keyboard rises.
const promoteMobileSearch = () => {
    if (isCompactMobile() && !searchContainer.classList.contains('has-results')) {
        enterSearchMode({ animate: true });
        window.scrollTo(0, 0);
    }
};
searchInput.addEventListener('pointerdown', promoteMobileSearch);
searchInput.addEventListener('focus', promoteMobileSearch);

searchInput.addEventListener('blur', () => {
    if (!isCompactMobile()) return;
    setTimeout(() => {
        if (isCompactMobile() && !searchInput.value.trim() && !lastQueryState && !searchContainer.contains(document.activeElement)) {
            clearResultsView({ toHome: true });
        }
    }, 120);
});

langToggle.addEventListener('click', cycleLangMode);

// P1 fix: instant top-view switch on first keystroke (logo glides in from left) + 120ms debounced full render!
searchInput.addEventListener('input', () => {
    syncClearButton();
    clearTimeout(debounceTimer);
    const q = searchInput.value.trim();
    if (!q) {
        if (isCompactMobile() && document.activeElement === searchInput) {
            clearResultsView({ toHome: false });
        } else {
            clearResultsView({ toHome: true });
        }
        updateUrl('', langMode, false);
        return;
    }
    enterSearchMode({ animate: true });
    const slot = getSlot(activeLang);
    if (slot.stage !== 'stage1' && slot.stage !== 'loading2' && slot.stage !== 'full') {
        setStatus(`loading ${getCfg(activeLang).name} dictionary…`);
        if (slot.stage === 'idle' || slot.stage === 'error') ensureLangLoaded(activeLang);
        return;
    }

    // Immediate suggestions update on single-word typing; debounced full render!
    if (!q.includes(' ')) updateSuggestions(slot, q);
    else hideSuggestions();

    debounceTimer = setTimeout(() => {
        if (searchInput.value.trim() !== q) return;
        runQuery(q, { pushHistory: false, showSuggestions: !q.includes(' ') });
    }, 120);
});

// When suggestions are open, Tab / Shift+Tab / Arrows / Ctrl+N / Ctrl+P cycle and live-preview results.
// When closed (e.g. empty search or after Esc/Enter), Tab moves focus normally (never a focus trap).
searchInput.addEventListener('keydown', (e) => {
    const hasOpen = currentSuggestions.length > 0 && searchInput.getAttribute('aria-expanded') === 'true';
    const isNext = (e.key === 'ArrowDown' && !e.altKey && !e.ctrlKey && !e.metaKey)
        || (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey)
        || (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'n' || e.key === 'N'));
    const isPrev = (e.key === 'ArrowUp' && !e.altKey && !e.ctrlKey && !e.metaKey)
        || (e.key === 'Tab' && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey)
        || (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'p' || e.key === 'P'));

    if (hasOpen && isNext) {
        e.preventDefault();
        stepSuggestion(1);
        return;
    }
    if (hasOpen && isPrev) {
        e.preventDefault();
        stepSuggestion(-1);
        return;
    }
    if (!hasOpen && e.key === 'ArrowDown' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const q = searchInput.value.trim();
        const slot = getSlot(activeLang);
        if (q && !q.includes(' ') && (slot.stage === 'stage1' || slot.stage === 'loading2' || slot.stage === 'full')) {
            updateSuggestions(slot, q);
            if (currentSuggestions.length) {
                e.preventDefault();
                stepSuggestion(1);
                return;
            }
        }
    }
    if (e.key === 'Enter') {
        clearTimeout(debounceTimer);
        e.preventDefault();
        if (hasOpen && selectedIdx >= 0) {
            commitSuggestion(selectedIdx);
        } else {
            runQuery(searchInput.value.trim(), { pushHistory: true, showSuggestions: false });
        }
        return;
    }
    if (e.key === 'Escape') {
        if (hasOpen) {
            e.preventDefault();
            hideSuggestions();
        } else if (searchInput.value) {
            e.preventDefault();
            searchInput.value = '';
            syncClearButton();
            clearResultsView({ toHome: true });
            updateUrl('', langMode, false);
        }
    }
});

suggestionsEl.addEventListener('mousedown', (e) => {
    const item = e.target.closest('.suggestion-item[data-sugg-idx]');
    if (!item) return;
    e.preventDefault();
    commitSuggestion(Number(item.dataset.suggIdx));
});

starterRow.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="starter"]');
    if (!btn) return;
    searchInput.value = btn.dataset.query;
    syncClearButton();
    runQuery(btn.dataset.query, { pushHistory: true, showSuggestions: false });
});

recentBar.addEventListener('click', (e) => {
    const clear = e.target.closest('[data-action="clear-recent"]');
    if (clear) {
        recentByLang[activeLang] = [];
        try { localStorage.setItem(STORAGE.recent, JSON.stringify(recentByLang)); } catch (_) {}
        renderHomeHelpers();
        return;
    }
    const btn = e.target.closest('[data-action="recent"]');
    if (!btn) return;
    searchInput.value = btn.dataset.query;
    syncClearButton();
    runQuery(btn.dataset.query, { pushHistory: true, showSuggestions: false });
});

statusEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (btn.dataset.action === 'retry-stage1') {
        const slot = getSlot(activeLang);
        slot.stage = 'idle';
        slot.stage1Promise = null;
        ensureLangLoaded(activeLang);
    } else if (btn.dataset.action === 'retry-stage2') {
        const slot = getSlot(activeLang);
        slot.stage = 'stage1';
        slot.stage2Promise = null;
        setStatus(`retrying full ${getCfg(activeLang).name} dictionary…`);
        ensureLangFull(activeLang);
    }
});

resultEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'toggle-star') {
        const meta = renderedEntries.get(btn.dataset.entryId);
        if (meta) toggleSaveWord(meta.entry, meta.lang);
        return;
    }
    if (action === 'play-entry') {
        const meta = renderedEntries.get(btn.dataset.entryId);
        if (!meta) return;
        const pref = getPreferredAudio(meta.entry, meta.lang);
        playAudioUrl(pref?.url || null, {
            fallbackText: meta.entry.word,
            lang: meta.lang,
            region: pref?.code || preferredRegionByLang[meta.lang],
            btn,
        });
        return;
    }
    if (action === 'open-audio-menu') {
        if (!audioPopover.hidden && popoverAnchorBtn === btn) closeAudioPopover({ restoreFocus: true });
        else openAudioPopover(btn, btn.dataset.entryId);
        return;
    }
    if (action === 'toggle-disclosure') {
        const item = btn.closest('.disclosure-item');
        if (!item) return;
        const willOpen = !item.classList.contains('is-open');
        item.classList.toggle('is-open', willOpen);
        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen && item.dataset.disclosure === 'conj') {
            mountConjugationForItem(item);
        }
        return;
    }
    if (action === 'expand-senses') {
        const target = document.getElementById(btn.dataset.target);
        if (!target) return;
        const willOpen = target.hidden;
        target.hidden = !willOpen;
        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        btn.textContent = willOpen ? 'show fewer senses' : `show all ${btn.dataset.count} senses`;
        return;
    }
    if (action === 'toggle-untranslated') {
        const target = document.getElementById(btn.dataset.target);
        if (!target) return;
        const willShow = target.hidden;
        target.hidden = !willShow;
        btn.setAttribute('aria-expanded', willShow ? 'true' : 'false');
        btn.textContent = willShow ? 'hide untranslated example' : 'show untranslated example';
        return;
    }
    if (action === 'toggle-etym') {
        const base = btn.dataset.target;
        const shortP = document.getElementById(`${base}-short`);
        const fullP = document.getElementById(`${base}-full`);
        if (!shortP || !fullP) return;
        const expanding = fullP.hidden;
        shortP.hidden = expanding;
        fullP.hidden = !expanding;
        return;
    }
    if (action === 'play-infl') {
        playAudioUrl(btn.dataset.url || null, { fallbackText: btn.dataset.word, lang: btn.dataset.lang || activeLang, btn });
        return;
    }
    if (action === 'lookup-target') {
        if (btn.classList.contains('ex-word') && window.getSelection?.().toString().trim()) return;
        const w = btn.dataset.word;
        if (!w) return;
        if (langMode === 'en') setLangMode('auto', { persist: false });
        searchInput.value = w;
        syncClearButton();
        doTargetSearch(getSlot(activeLang), w, { pushHistory: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }
    if (action === 'lookup-en') {
        if (btn.classList.contains('ex-word') && window.getSelection?.().toString().trim()) return;
        const w = btn.dataset.word;
        if (!w) return;
        if (langMode === 'target') setLangMode('auto', { persist: false });
        searchInput.value = w;
        syncClearButton();
        doEnSearch(getSlot(activeLang), w, { pushHistory: true, explicitMode: 'en' });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }
    if (action === 'switch-search-mode') {
        const targetMode = btn.dataset.mode;
        const q = searchInput.value.trim();
        const slot = getSlot(activeLang);
        if (targetMode === 'en') doEnSearch(slot, q, { pushHistory: true });
        else doTargetSearch(slot, q, { pushHistory: true });
        return;
    }
    if (action === 'select-gloss') {
        resultEl._sentenceSelect?.(Number(btn.dataset.glossIdx), 0);
        return;
    }
    if (action === 'pick-sentence-lemma') {
        resultEl._sentenceSelect?.(Number(btn.dataset.glossIdx), Number(btn.dataset.lemmaIdx));
        return;
    }
    if (action === 'translate-sentence') {
        resultEl._sentenceTranslate?.();
    }
});

// Audio region popover selection & keyboard dismiss
audioPopover.addEventListener('click', (e) => {
    const opt = e.target.closest('.audio-opt');
    if (!opt) return;
    const meta = renderedEntries.get(opt.dataset.entryId);
    if (!meta) return;
    preferredRegionByLang[meta.lang] = opt.dataset.region;
    try { localStorage.setItem(STORAGE.regions, JSON.stringify(preferredRegionByLang)); } catch (_) {}
    const playBtn = resultEl.querySelector(`[data-action="play-entry"][data-entry-id="${CSS.escape(opt.dataset.entryId)}"]`);
    closeAudioPopover({ restoreFocus: true });
    playAudioUrl(opt.dataset.url, { fallbackText: meta.entry.word, lang: meta.lang, region: opt.dataset.region, btn: playBtn });
});

audioPopover.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        e.preventDefault();
        closeAudioPopover({ restoreFocus: true });
    }
});

// Top utility bar & modal controls
savedOpenBtn.addEventListener('click', () => {
    renderSavedModal();
    openDialog(savedModal);
});

drillOpenBtn.addEventListener('click', () => openDrillModal());
shortcutsOpenBtn.addEventListener('click', () => openDialog(shortcutsModal));

for (const d of [savedModal, drillModal, shortcutsModal]) {
    d.addEventListener('click', (e) => {
        if (e.target === d || e.target.closest('[data-close-modal]')) {
            closeOpenDialogs();
        }
    });
    d.addEventListener('cancel', (e) => {
        e.preventDefault();
        closeOpenDialogs();
    });
}

savedModalBody.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-action="remove-saved"]');
    if (rm) {
        const idx = Number(rm.dataset.idx);
        if (idx >= 0 && idx < savedWords.length) {
            savedWords.splice(idx, 1);
            savePersistedSaved();
            renderSavedModal();
            const nextBtn = savedModalBody.querySelector('.saved-item-btn') || savedModal.querySelector('[data-close-modal]');
            nextBtn?.focus();
        }
        return;
    }
    const open = e.target.closest('[data-action="open-saved"]');
    if (open) {
        const w = open.dataset.word;
        const l = open.dataset.lang;
        closeOpenDialogs();
        if (l !== activeLang) {
            switchDictionaryLanguage(l, { pushHistory: true, nextQuery: w, nextMode: 'target' });
        } else {
            if (langMode === 'en') setLangMode('auto', { persist: false });
            searchInput.value = w;
            syncClearButton();
            doTargetSearch(getSlot(activeLang), w, { pushHistory: true });
        }
    }
});

exportAnkiBtn.addEventListener('click', downloadAnkiTsv);
drillSavedBtn.addEventListener('click', () => {
    closeOpenDialogs();
    openDrillModal('saved');
});

drillPoolSelect.addEventListener('change', () => {
    drillState.pool = drillPoolSelect.value;
    nextDrillQuestion();
});

drillTenseSelect.addEventListener('change', () => {
    drillState.tense = drillTenseSelect.value;
    nextDrillQuestion();
});

drillVosotros.addEventListener('change', () => {
    includeVosotros = drillVosotros.checked;
    try { localStorage.setItem(STORAGE.vosotros, includeVosotros ? '1' : '0'); } catch (_) {}
    nextDrillQuestion();
});

drillAccentsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-accent-char]');
    if (!btn || drillInput.disabled) return;
    const ch = btn.dataset.accentChar;
    const start = drillInput.selectionStart ?? drillInput.value.length;
    const end = drillInput.selectionEnd ?? drillInput.value.length;
    drillInput.value = drillInput.value.slice(0, start) + ch + drillInput.value.slice(end);
    drillInput.focus();
    drillInput.setSelectionRange(start + ch.length, start + ch.length);
});

drillSubmitBtn.addEventListener('click', checkDrillAnswer);

// P1 fix: Skip after a correct answer does NOT zero streak!
drillSkipBtn.addEventListener('click', () => {
    if (!drillState.answered) {
        drillState.streak = 0;
        syncDrillChrome();
    }
    nextDrillQuestion();
});

// P1 fix: See table exits EN mode cleanly and opens the verb's conjugation plate!
drillInspectBtn.addEventListener('click', () => {
    if (!drillState.current) return;
    const verb = drillState.current.verb;
    const targetForm = drillState.current.expected;
    closeOpenDialogs();
    if (langMode === 'en') setLangMode('auto', { persist: false });
    searchInput.value = verb;
    syncClearButton();
    doTargetSearch(getSlot(activeLang), verb, { pushHistory: true });
    const conjItem = resultEl.querySelector('.disclosure-item[data-disclosure="conj"]');
    if (conjItem) {
        const meta = renderedEntries.get(conjItem.dataset.entryId);
        if (meta) meta.matchedForm = targetForm;
        conjItem.classList.add('is-open');
        conjItem.querySelector('.disclosure-trigger')?.setAttribute('aria-expanded', 'true');
        mountConjugationForItem(conjItem);
        conjItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
});

drillInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        checkDrillAnswer();
    }
});

// Global shortcuts (respecting inputs & open dialogs)
document.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyM' || e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        cycleLangMode();
        return;
    }
    const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    const anyDialog = savedModal.open || drillModal.open || shortcutsModal.open;
    if (inField || anyDialog || e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === '/') {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
    } else if (e.key === '?') {
        e.preventDefault();
        openDialog(shortcutsModal);
    } else if (e.key === 's') {
        const star = resultEl.querySelector('[data-action="toggle-star"]');
        if (star) { e.preventDefault(); star.click(); }
    } else if (e.key === 'c') {
        const conjBtn = resultEl.querySelector('.disclosure-item[data-disclosure="conj"] .disclosure-trigger');
        if (conjBtn) { e.preventDefault(); conjBtn.click(); }
    } else if (e.key === 'd') {
        e.preventDefault();
        openDrillModal();
    } else if (e.key === 'Escape') {
        resultEl.querySelectorAll('.conj-region').forEach((region) => region._clearSelection?.());
    }
});

document.addEventListener('click', (e) => {
    if (!audioPopover.hidden && !audioPopover.contains(e.target) && !e.target.closest('[data-action="open-audio-menu"]')) {
        closeAudioPopover();
    }
    if (currentSuggestions.length && !searchContainer.contains(e.target)) {
        hideSuggestions();
    }
    resultEl.querySelectorAll('.conj-region').forEach((region) => {
        if (!region.contains(e.target)) region._clearSelection?.();
    });
});

window.addEventListener('popstate', () => {
    if (savedModal.open || drillModal.open || shortcutsModal.open) {
        closeOpenDialogs({ fromPopstate: true });
        return;
    }
    const { dictLang, query, mode } = parseUrlParams();
    const nextLang = dictLang || 'es';
    const nextMode = mode || 'auto';
    switchDictionaryLanguage(nextLang, { pushHistory: false, nextQuery: query, nextMode, persistLang: false });
});

// --- Boot ---

function boot() {
    loadPersistedState();
    syncSavedBadge();

    const urlParams = parseUrlParams();
    if (urlParams.dictLang) activeLang = urlParams.dictLang;
    // P2 fix: shared ?lang=en URL does NOT overwrite persisted localStorage mode!
    if (urlParams.mode) langMode = urlParams.mode;

    syncSwitcherUi();
    syncModeUi({ persist: false });
    renderHomeHelpers();

    if (urlParams.query) {
        searchInput.value = urlParams.query;
        syncClearButton();
        enterSearchMode({ animate: false });
    } else if (!isCompactMobile() && isDesktopPointer()) {
        searchInput.focus();
    }

    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            const slot = getSlot(activeLang);
            if (slot.stage === 'stage1' && !slot.stage2Promise) {
                ensureLangFull(activeLang, { isRetry: true });
            }
        });
    }

    if ('IntersectionObserver' in window) {
        const box = searchContainer.querySelector('.search-box');
        if (box) {
            const obs = new IntersectionObserver((entries) => {
                searchBoxOutOfView = !entries[0]?.isIntersecting;
                syncMobileDock();
            }, { threshold: 0 });
            obs.observe(box);
        }
    }

    ensureLangLoaded(activeLang).catch(() => {});
}

// Expose read-only diagnostics for E2E verification harness
window.__instantdict = {
    get activeLang() { return activeLang; },
    get langMode() { return langMode; },
    get langCache() { return langCache; },
    get savedWords() { return savedWords; },
    get drillState() { return drillState; },
    setLangMode,
    switchDictionaryLanguage,
    buildAnkiTsv,
    runQuery,
};

boot();
