#!/usr/bin/env python3
"""
Build a clean dictionary database from extracted language JSONL (Pipeline Truth Contract v2).

Usage:
    python build_database.py <lang_code> [--input PATH] [--output PATH]

Examples:
    python build_database.py fr
    python build_database.py es --output data/es-dict.json
"""

import argparse
import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

SCHEMA_VERSION = 2

# Words missing proper offensive tags in source data
# These have slurs as glosses but aren't tagged appropriately
MISSING_OFFENSIVE_TAGS = {
    'boucaque': ['ethnic', 'offensive', 'slur'],
}

VULGAR_TAGS = {'vulgar', 'offensive', 'slur', 'ethnic'}
SLANG_TAGS = {'slang', 'colloquial', 'informal', 'familiar', 'humorous', 'pejorative', 'derogatory', 'jocular'}

# Explicit sexual/vulgar parentheticals in Wiktionary glosses that sometimes omit the vulgar tag
EXPLICIT_SEXUAL_GLOSS_RE = re.compile(
    r'\([^)]*\b(?:have sex|having sex|sexual|vulgar|profane|obscene)\b[^)]*\)',
    re.IGNORECASE,
)

# Verified Lingua Libre / Wikimedia Commons speaker region cues (French)
FR_SPEAKERS = (
    '-WikiLucas00-', '-LoquaxFR-', '-Poslovitch-', '-Lepticed7-',
    '-GrandCelinien-', '-Lyokoï-', '-Pamputt-', '-Mecanautes-',
    '-Bananax47-', '-Benoît Prieur-', '-Jérémy-', '-0x010C-',
    '-T. Le Berre-', '-Penegal-', '-Opsylac-',
)

# Verified Lingua Libre / Wikimedia Commons speaker region cues (Spanish)
ES_SPAIN_SPEAKERS = ('-Millars-', '-Ivanhercaz-')
ES_COLOMBIA_SPEAKERS = ('-AdrianAbdulBaha-',)

# Modern Spanish regional tags that override Wiktionary's "archaic" label
# (e.g. "vosotros" is tagged ['Philippines', 'Spain', 'archaic', 'informal'])
ES_MODERN_REGIONAL_TAGS = {
    'Spain', 'Latin-America', 'Mexico', 'Argentina', 'Colombia', 'Chile', 'Peru',
    'Philippines', 'Rioplatense', 'Caribbean', 'Central-America', 'Cuba', 'Uruguay',
    'Venezuela', 'Bolivia', 'Ecuador', 'Paraguay', 'Andalusia', 'Canary-Islands',
    'El-Salvador', 'Guatemala', 'Honduras', 'Nicaragua', 'Panama', 'Costa-Rica',
    'Dominican-Republic', 'Puerto-Rico', 'US', 'Equatorial-Guinea',
}

FR_REGIONAL_TAGS = {
    'Quebec', 'Québec', 'Canada', 'Belgium', 'Switzerland', 'France', 'Africa',
    'Acadia', 'Antilles', 'Reunion', 'Réunion', 'Jersey', 'Guernsey', 'New-Caledonia',
    'regional', 'dialectal',
}

ALL_REGIONAL_TAGS = ES_MODERN_REGIONAL_TAGS | FR_REGIONAL_TAGS | {'regional', 'dialectal'}

# Clean display tag whitelist for sense.tags (strips Wiktionary metadata noise)
DISPLAY_TAG_WHITELIST = (
    ALL_REGIONAL_TAGS
    | VULGAR_TAGS
    | SLANG_TAGS
    | {
        'm', 'f', 'mf', 'plural', 'plural-only', 'uncountable', 'invariable',
        'transitive', 'intransitive', 'reflexive', 'pronominal', 'impersonal', 'auxiliary',
        'figuratively', 'literary', 'formal', 'poetic', 'dated', 'rare', 'euphemistic',
        'ironic', 'childish', 'technical', 'archaic',
        # Common subject/domain labels learners recognize
        'anatomy', 'architecture', 'astronomy', 'aviation', 'botany', 'card-games',
        'chemistry', 'chess', 'computing', 'cooking', 'economics', 'education',
        'film', 'finance', 'gastronomy', 'geography', 'geology', 'grammar',
        'heraldry', 'history', 'internet', 'law', 'linguistics', 'literature',
        'mathematics', 'medicine', 'military', 'music', 'mythology', 'nautical',
        'philosophy', 'photography', 'physics', 'politics', 'psychology',
        'rail-transport', 'religion', 'sports', 'theater', 'video-games', 'zoology',
    }
)

# POS display priority under a shared lowercase key (non-name always before name)
POS_PRIORITY = {
    'verb': 0,
    'noun': 1,
    'adj': 2,
    'adv': 3,
    'prep': 4,
    'conj': 5,
    'pron': 6,
    'det': 7,
    'article': 7,
    'intj': 8,
    'num': 9,
    'phrase': 10,
    'contraction': 11,
    'particle': 12,
    'proverb': 15,
    'prep_phrase': 15,
    'name': 90,
}

# Fallback for core entries missing from upstream Jan 2026 en.wiktionary Spanish dump
# Only inserted if the source JSONL lacks an entry with the same (word, pos).
MISSING_ES_ENTRIES = {
    'pan': {
        'word': 'pan',
        'pos': 'noun',
        'gender': 'm',
        'ipa': '/ˈpan/',
        'senses': [
            {'gloss': 'bread'},
            {'gloss': 'loaf (of bread)'},
        ],
        'forms': [
            {'form': 'panes', 'tags': ['plural']},
        ],
        'etymology': 'Inherited from Latin pānem.',
    },
}

DEFAULT_FREQ_FILES = {
    'fr': 'french_10k_cleaned.tsv',
    'es': 'spanish_10k_cleaned.tsv',
}

ES_REFL_PREFIXES = {
    ('first-person', 'singular'): 'me ',
    ('second-person', 'singular'): 'te ',
    ('third-person', 'singular'): 'se ',
    ('first-person', 'plural'): 'nos ',
    ('second-person', 'plural'): 'os ',
    ('third-person', 'plural'): 'se ',
}

PERSON_TAGS = (
    ('first-person', 'singular'),
    ('second-person', 'singular'),
    ('third-person', 'singular'),
    ('first-person', 'plural'),
    ('second-person', 'plural'),
    ('third-person', 'plural'),
)

# IPA-only symbols that occasionally leak into Wiktionary form arrays (e.g. mɑ̃ʒ, /pɛj.ʁe/)
IPA_FORM_RE = re.compile(r'^/|[\[\]ɑɛʒʁɔʃɥɲŋəøɡɪʊʌθðˈˌː\u0303]')

# Form tags indicating non-primary/deprecated variants
BAD_CONJ_FORM_TAGS = frozenset({
    'combined-form', 'multiword-construction', 'table-tags', 'inflection-template',
    'archaic', 'obsolete', 'dated', 'rare', 'nonstandard', 'class', 'error-unrecognized-form',
})


def strip_accents(text: str) -> str:
    """Fold Unicode diacritics cleanly (NFD + remove combining marks)."""
    return ''.join(ch for ch in unicodedata.normalize('NFD', text) if unicodedata.category(ch) != 'Mn')


def detect_audio_region(sound: dict, lang_code: str = 'fr'):
    """Detect regional accent code from Wikimedia/Lingua Libre metadata."""
    audio_name = sound.get('audio') or ''
    audio_lower = audio_name.lower()
    text = (sound.get('text') or '').lower()
    tags_lower = {t.lower() for t in (sound.get('tags') or [])}

    if lang_code == 'es':
        # 1. Explicit verified speaker allowlists take precedence over any word substrings
        if any(sp in audio_name for sp in ES_SPAIN_SPEAKERS):
            return 'ES'
        if any(sp in audio_name for sp in ES_COLOMBIA_SPEAKERS):
            return 'CO'

        # Strip the recorded word at the end of Lingua Libre filenames ("LL-Q1321 (spa)-Speaker-WORD.wav")
        # so words like "argentina", "rosario", "colombiano" don't spoof the speaker's region.
        audio_prefix = audio_lower.rsplit('-', 1)[0] if '-' in audio_lower else ''

        if (any(p in audio_prefix for p in ('es-mx', 'es_mx', '-mx', 'es-mexico'))
                or any(k in text for k in ('mexico', 'méxico', 'mexican'))
                or 'mexico' in tags_lower):
            return 'MX'
        if (any(p in audio_prefix for p in ('es-co', 'es_co', '-co', 'es-colombia'))
                or any(k in text for k in ('colombia', 'colombian'))
                or 'colombia' in tags_lower):
            return 'CO'
        if (any(p in audio_prefix for p in ('es-ar', 'es_ar', '-ar', 'es-argentina', 'es-rosario', 'buenos aires'))
                or any(k in text for k in ('argentina', 'argentine', 'rioplatense', 'buenos aires'))
                or 'argentina' in tags_lower or 'rioplatense' in tags_lower):
            return 'AR'
        if (any(p in audio_prefix for p in ('es-cl', 'es_cl', '-cl', 'es-chile'))
                or any(k in text for k in ('chile', 'chilean'))
                or 'chile' in tags_lower):
            return 'CL'
        if (audio_name.startswith(('ES-', 'Es-es-', 'es-es-'))
                or any(p in audio_prefix for p in ('es-es', 'es_es', 'es-madrid'))
                or 'es es.' in audio_lower
                or any(k in text for k in ('spain', 'españa', 'castilian', 'peninsular', 'madrid'))
                or 'spain' in tags_lower):
            return 'ES'
        return None

    if (audio_name.startswith(('Qc-', 'QC-', 'FR QC'))
            or '-DenisdeShawi-' in audio_name
            or any(k in text for k in ('canada', 'québec', 'quebec'))):
        return 'QC'
    if '-DSwissK-' in audio_name or any(k in text for k in ('switzerland', 'suisse')):
        return 'CH'
    if (audio_name.startswith(('Fr-', 'FR-', 'fr-'))
            or any(sp in audio_name for sp in FR_SPEAKERS)
            or any(k in text for k in ('france', 'paris', 'lyon', 'vosges', 'standard french'))):
        return 'FR'
    return None


def extract_linked_words(items: list) -> list:
    """Extract lowercase word strings from Wiktionary derived/related/synonym arrays."""
    out = []
    seen = set()
    for item in items or []:
        w = item.get('word') if isinstance(item, dict) else (item if isinstance(item, str) else None)
        if not w:
            continue
        w_clean = unicodedata.normalize('NFC', w.strip()).lower()
        if w_clean and w_clean not in seen:
            seen.add(w_clean)
            out.append(w_clean)
    return out


def load_frequency_ranks(freq_path: Path, lang_code: str = 'fr') -> dict:
    """Load 1-based word frequency ranks (first occurrence wins, NFC, oe->œ ONLY for fr)."""
    if not freq_path or not freq_path.exists():
        return {}

    ranks = {}
    with open(freq_path, 'r', encoding='utf-8') as f:
        next(f, None)  # Skip header
        for i, line in enumerate(f, start=1):
            parts = line.strip().split('\t')
            if len(parts) >= 2:
                word = unicodedata.normalize('NFC', parts[1]).lower()
                if word not in ranks:
                    ranks[word] = i
                if lang_code == 'fr' and 'oe' in word:
                    lig = word.replace('oe', 'œ')
                    if lig not in ranks:
                        ranks[lig] = i
    return ranks


def normalize_tags(tags: list) -> list:
    """Normalize tags: m/f first, remove by-personal-gender, shorten gender names."""
    result = []
    gender_tags = []
    seen = set()

    for tag in tags:
        if tag == 'masculine':
            if 'm' not in gender_tags:
                gender_tags.append('m')
        elif tag == 'feminine':
            if 'f' not in gender_tags:
                gender_tags.append('f')
        elif tag == 'by-personal-gender':
            continue
        elif tag not in seen:
            seen.add(tag)
            result.append(tag)

    gender_tags.sort(key=lambda x: 0 if x == 'm' else 1)
    return gender_tags + result


def _leading_paren_tokens(gloss_lower: str) -> set:
    m = re.match(r'^\(([^)]+)\)', gloss_lower)
    return set(re.findall(r'[a-z]+', m.group(1))) if m else set()


def is_sense_obsolete_or_archaic(sense: dict, lang_code: str = 'fr') -> bool:
    """Return True if a sense is obsolete or archaic using Wiktionary tags or leading parentheticals."""
    gloss_lower = ((sense.get('glosses') or [''])[0] or '').strip().lower()
    raw_tags = sense.get('tags', [])
    tags_lower = {t.lower() for t in raw_tags}
    paren_tokens = _leading_paren_tokens(gloss_lower)

    if ('obsolete' in tags_lower
            or 'obsolete' in paren_tokens
            or gloss_lower.startswith(('obsolete form of ', 'obsolete spelling of '))):
        return True
    if ('archaic' in tags_lower
            or 'archaic' in paren_tokens
            or gloss_lower.startswith(('archaic form of ', 'archaic spelling of '))):
        if lang_code == 'es' and (set(raw_tags) & ES_MODERN_REGIONAL_TAGS):
            return False
        return True
    return False


def is_sense_dated(sense: dict) -> bool:
    """Return True if a sense is tagged dated or opens with (dated)."""
    gloss_lower = ((sense.get('glosses') or [''])[0] or '').strip().lower()
    tags_lower = {t.lower() for t in sense.get('tags', [])}
    return 'dated' in tags_lower or 'dated' in _leading_paren_tokens(gloss_lower)


NON_ABBREV_SUBTYPES = frozenset({'contraction', 'apocopic', 'clipping', 'ellipsis'})


def is_sense_abbreviation(sense: dict) -> bool:
    """Return True if a sense is a true abbreviation entry.

    Preserves contractions (al, du, au, aux, des), apocopic function/adjective forms
    (mi, tu, buen, gran, l', d'), lexical clippings (bici, moto), and words like
    abréviation / abreviatura.
    """
    gloss_lower = ((sense.get('glosses') or [''])[0] or '').strip().lower()
    tags_lower = {t.lower() for t in sense.get('tags', [])}
    if tags_lower & NON_ABBREV_SUBTYPES:
        return False
    paren_tokens = _leading_paren_tokens(gloss_lower)
    return (
        'abbreviation' in tags_lower
        or 'abbreviation' in paren_tokens
        or gloss_lower.startswith(('abbreviation of ', 'abbreviated form of '))
    )


def detect_noun_gender(entry: dict, lang_code: str = 'fr'):
    """Detect noun gender ('m', 'f', or 'mf' for epicene/dual-gender nouns)."""
    # 1. Head templates (most authoritative in Wiktionary)
    expected_hts = ('es-noun', 'es-proper noun', 'head') if lang_code == 'es' else ('fr-noun', 'fr-proper noun', 'head')
    for ht in entry.get('head_templates', []):
        if ht.get('name') not in expected_hts:
            continue
        args = ht.get('args', {}) or {}
        if ht.get('name') == 'head':
            g = (args.get('g') or '').strip().lower()
            g2 = (args.get('g2') or '').strip().lower()
        else:
            g = (args.get('1') or args.get('g') or '').strip().lower()
            g2 = (args.get('g2') or '').strip().lower()
        if not g:
            continue
        base_g = g.split('<', 1)[0].strip()
        base_g2 = g2.split('<', 1)[0].strip() if g2 else ''
        if any(k in base_g for k in ('mfbysense', 'mf', 'fm', 'm-f', 'f-m', 'm,f', 'f,m', 'gneut', 'c')):
            if base_g != 'c' or lang_code == 'es':
                return 'mf'
        if base_g in ('m', 'm-p') and base_g2 in ('f', 'f-p'):
            return 'mf'
        if base_g in ('f', 'f-p') and base_g2 in ('m', 'm-p'):
            return 'mf'
        if base_g in ('m', 'm-p'):
            return 'm'
        if base_g in ('f', 'f-p'):
            return 'f'

    # 2. Sense tags (non-form-of senses first, fallback to all senses)
    senses = entry.get('senses', [])
    non_fo = [s for s in senses if 'form-of' not in s.get('tags', [])]
    check_senses = non_fo or senses
    saw_m = False
    saw_f = False
    for s in check_senses:
        stags = set(s.get('tags', []))
        if 'by-personal-gender' in stags or 'epicene' in stags:
            return 'mf'
        if 'masculine' in stags and 'feminine' in stags:
            return 'mf'
        if 'masculine' in stags:
            saw_m = True
        if 'feminine' in stags:
            saw_f = True
    if saw_m and saw_f:
        return 'mf'
    if saw_m:
        return 'm'
    if saw_f:
        return 'f'

    # 3. Categories fallback
    all_cats = [c.lower() for c in entry.get('categories', [])]
    for s in senses:
        all_cats.extend(c.lower() for c in s.get('categories', []))
    has_both = any(
        'masculine and feminine' in c or 'multiple genders' in c or 'epicene' in c or 'by sense' in c
        for c in all_cats
    )
    has_m = any('masculine nouns' in c for c in all_cats)
    has_f = any('feminine nouns' in c for c in all_cats)
    if has_both or (has_m and has_f):
        return 'mf'
    if has_m:
        return 'm'
    if has_f:
        return 'f'
    return None


def classify_sense_register(gloss: str, tags: list) -> tuple:
    """Classify a sense into register ('clean'|'regional'|'slang'|'vulgar') and add vulgar tag if sexual slang."""
    tset = set(tags)
    is_sexual_gloss = bool(EXPLICIT_SEXUAL_GLOSS_RE.search(gloss or ''))
    if (tset & VULGAR_TAGS) or is_sexual_gloss:
        if 'vulgar' not in tset and is_sexual_gloss:
            tags = list(tags) + ['vulgar']
        return 'vulgar', tags
    if tset & SLANG_TAGS:
        return 'slang', tags
    if tset & ALL_REGIONAL_TAGS or 'dated' in tset:
        return 'regional', tags
    return 'clean', tags


REGISTER_ORDER = {'clean': 0, 'regional': 1, 'slang': 2, 'vulgar': 3}


def clean_display_tags(tags: list, entry_pos: str, entry_gender: str, is_reflexive_headword: bool) -> list:
    """Filter sense.tags to a clean learner-facing whitelist and strip redundant gender/reflexive tags."""
    out = []
    seen = set()
    for t in tags:
        if t not in DISPLAY_TAG_WHITELIST:
            continue
        if entry_pos == 'noun' and entry_gender:
            if t == entry_gender:
                continue
            if entry_gender == 'mf' and t in ('m', 'f'):
                continue
        if is_reflexive_headword and t in ('reflexive', 'pronominal'):
            continue
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


def is_reflexive_verb_word(word: str, lang_code: str) -> bool:
    w = (word or '').lower()
    if lang_code == 'fr':
        return w.startswith(("s'en ", 'se ', "s'", "s’"))
    if lang_code == 'es':
        return ' ' not in w and w.endswith('se') and len(w) >= 4
    return False


# =============================================================================
# Deterministic 3-Tier Verb Irregularity Classifier (FR & ES)
# =============================================================================

FR_ENDINGS = {
    'er': {
        'pres': ('e', 'es', 'e', 'ons', 'ez', 'ent'),
        'imp': ('ais', 'ais', 'ait', 'ions', 'iez', 'aient'),
        'fut': ('erai', 'eras', 'era', 'erons', 'erez', 'eront'),
        'cond': ('erais', 'erais', 'erait', 'erions', 'eriez', 'eraient'),
        'subj': ('e', 'es', 'e', 'ions', 'iez', 'ent'),
        'psim': ('ai', 'as', 'a', 'âmes', 'âtes', 'èrent'),
        'simp': ('asse', 'asses', 'ât', 'assions', 'assiez', 'assent'),
        'pp': 'é',
    },
    'ir': {
        'pres': ('is', 'is', 'it', 'issons', 'issez', 'issent'),
        'imp': ('issais', 'issais', 'issait', 'issions', 'issiez', 'issaient'),
        'fut': ('irai', 'iras', 'ira', 'irons', 'irez', 'iront'),
        'cond': ('irais', 'irais', 'irait', 'irions', 'iriez', 'iraient'),
        'subj': ('isse', 'isses', 'isse', 'issions', 'issiez', 'issent'),
        'psim': ('is', 'is', 'it', 'îmes', 'îtes', 'irent'),
        'simp': ('isse', 'isses', 'ît', 'issions', 'issiez', 'issent'),
        'pp': 'i',
    },
    're': {
        'pres': ('s', 's', '', 'ons', 'ez', 'ent'),
        'imp': ('ais', 'ais', 'ait', 'ions', 'iez', 'aient'),
        'fut': ('rai', 'ras', 'ra', 'rons', 'rez', 'ront'),
        'cond': ('rais', 'rais', 'rait', 'rions', 'riez', 'raient'),
        'subj': ('e', 'es', 'e', 'ions', 'iez', 'ent'),
        'psim': ('is', 'is', 'it', 'îmes', 'îtes', 'irent'),
        'simp': ('isse', 'isses', 'ît', 'issions', 'issiez', 'issent'),
        'pp': 'u',
    },
}

FR_TENSE_SPECS = (
    ('pres', ('indicative', 'present')),
    ('imp', ('indicative', 'imperfect')),
    ('fut', ('indicative', 'future')),
    ('cond', ('conditional',)),
    ('subj', ('subjunctive', 'present')),
    ('psim', ('indicative', 'historic', 'past')),
    ('simp', ('subjunctive', 'imperfect')),
)

FR_DRILL_TENSES = ('pres', 'imp', 'fut', 'cond', 'subj')

FR_PRONOMINAL_PREFIX_RE = re.compile(
    r"^(?:m'en |t'en |s'en |nous en |vous en |me |te |se |nous |vous |m'|t'|s'|m’|t’|s’)(.*)$",
    re.IGNORECASE,
)
FR_IMPER_SUFFIX_RE = re.compile(
    r"^(.*)(?:-(?:t'en|t’en|nous-en|vous-en|toi|nous|vous))$",
    re.IGNORECASE,
)


def split_fr_pronominal_prefix(form: str) -> str:
    m = FR_PRONOMINAL_PREFIX_RE.match(form)
    return m.group(1) if m else form


def split_fr_imperative_suffix(form: str) -> str:
    m = FR_IMPER_SUFFIX_RE.match(form)
    return m.group(1) if m else form


def _find_fr_form(forms: list, required_tags: tuple, person_idx: int, is_pronominal: bool):
    person, number = PERSON_TAGS[person_idx]
    req = set(required_tags) | {person, number}
    fallback = None
    for fm in forms:
        fstr = (fm.get('form') or '').strip()
        if not fstr or fstr == '-':
            continue
        tset = set(fm.get('tags', []))
        if tset & BAD_CONJ_FORM_TAGS:
            continue
        if req <= tset:
            if not is_pronominal and FR_PRONOMINAL_PREFIX_RE.match(fstr):
                if fallback is None:
                    fallback = fstr
                continue
            return fstr
    return fallback


def _find_fr_pp(forms: list):
    for fm in forms:
        fstr = (fm.get('form') or '').strip()
        if not fstr or fstr == '-':
            continue
        tset = set(fm.get('tags', []))
        if tset & BAD_CONJ_FORM_TAGS:
            continue
        if 'participle' in tset and 'past' in tset and 'f' not in tset and 'plural' not in tset:
            return fstr
    return None


def _fr_tier2_reason(tense_key: str, base_verb: str) -> str:
    if base_verb in ('aller', 'être', 'avoir'):
        if tense_key == 'pres':
            return f'Suppletive present stem ({base_verb})'
        if tense_key == 'fut':
            return f'Suppletive future stem ({base_verb})'
        if tense_key == 'cond':
            return f'Suppletive conditional stem ({base_verb})'
        if tense_key == 'subj':
            return f'Suppletive subjunctive stem ({base_verb})'
    labels = {
        'pres': 'Irregular present stem',
        'imp': 'Irregular imperfect stem',
        'fut': 'Irregular future stem',
        'cond': 'Irregular conditional stem',
        'subj': 'Irregular subjunctive stem',
        'psim': 'Irregular past historic stem',
        'simp': 'Irregular imperfect subjunctive stem',
        'imper': 'Irregular imperative',
        'pp': 'Irregular past participle',
    }
    return labels.get(tense_key, 'Irregular form')


def compute_fr_verb_irr(word: str, forms: list) -> tuple:
    """Compute deterministic 3-tier (irr, irr_tenses) for a French verb entry."""
    if not forms:
        return {}, []

    w_low = word.lower()
    is_sen = w_low.startswith("s'en ")
    is_se_space = not is_sen and w_low.startswith('se ')
    is_s_apos = not is_sen and w_low.startswith(("s'", "s’"))
    is_pronominal = is_sen or is_se_space or is_s_apos
    base_verb = w_low[5:] if is_sen else (w_low[3:] if is_se_space else (w_low[2:] if is_s_apos else w_low))

    # Multi-word verb phrases (e.g. "faire attention") don't follow single-verb stem rules
    if ' ' in base_verb:
        return {}, []

    if base_verb.endswith('oir'):
        group = 'oir'
        stem = base_verb[:-3]
    elif base_verb.endswith('er'):
        group = 'er'
        stem = base_verb[:-2]
    elif base_verb.endswith('ir'):
        group = 'ir'
        stem = base_verb[:-2]
    elif base_verb.endswith('re'):
        group = 're'
        stem = base_verb[:-2]
    else:
        return {}, []

    # Collect present forms up front for structural family detection & imperative comparison
    pres_cores = {}
    for p_idx in range(6):
        raw = _find_fr_form(forms, ('indicative', 'present'), p_idx, is_pronominal)
        if raw:
            pres_cores[p_idx] = (split_fr_pronominal_prefix(raw) if is_pronominal else raw).lower()

    # Detect structural 3rd-group families (zero hardcoded verb lists needed!)
    is_partir_family = (
        group == 'ir'
        and len(stem) >= 2
        and pres_cores.get(3) == stem + 'ons'
        and pres_cores.get(0) == stem[:-1] + 's'
        and pres_cores.get(2) == stem[:-1] + 't'
    )
    is_ouvrir_family = (
        group == 'ir'
        and pres_cores.get(0) == stem + 'e'
        and pres_cores.get(3) == stem + 'ons'
    )
    is_ttre_family = base_verb.endswith('ttre') and len(stem) >= 3
    is_indre_family = base_verb.endswith(('aindre', 'eindre', 'oindre'))
    is_uire_family = base_verb.endswith('uire')
    is_aitre_family = base_verb.endswith(('aître', 'aitre', 'oître', 'oitre'))

    irr = {}

    def classify_finite(tense_key: str, p_idx: int, core: str):
        if group == 'oir':
            # -oir verbs are 3rd group; standard imp/pres-pl on stem+ons/ais may still be 3rd-group irregular
            if tense_key in ('imp', 'pres') and p_idx in (3, 4) and core == stem + ('ons' if p_idx == 3 else 'ez') and tense_key == 'pres':
                return None
            if tense_key == 'imp' and core == stem + FR_ENDINGS['re']['imp'][p_idx]:
                return None
            if base_verb.endswith('cevoir'):
                if core.startswith(stem[:-2] + 'çoi') or core.startswith(stem[:-2] + 'çoiv'):
                    return [1, '3rd-group -cevoir pattern (stem change + c→ç)']
                if core.startswith(stem[:-2] + 'çu'):
                    return [1, '3rd-group -cevoir pattern (c→ç)']
            return [2, _fr_tier2_reason(tense_key, base_verb)]

        ending = FR_ENDINGS[group][tense_key][p_idx]
        # Regular -re 3sg takes 't' unless stem ends in d/t/c
        if group == 're' and tense_key == 'pres' and p_idx == 2 and stem and stem[-1] not in 'dtc':
            ending = 't'
        naive = stem + ending

        if core == naive:
            return None

        # --- Tier 1 spelling & stem-change rules for -er verbs ---
        if group == 'er':
            # 1. -cer: c -> ç before a/o/â (MUST run before accent-strip!)
            if base_verb.endswith('cer') and ending and ending[0] in 'aoâ':
                if core == stem[:-1] + 'ç' + ending:
                    return [1, 'Spelling change c→ç before a/o (keeps soft c)']

            # 2. -ger: g -> ge before a/o/â (uses stem directly, fixing engager!)
            if base_verb.endswith('ger') and ending and ending[0] in 'aoâ':
                if core == stem + 'e' + ending:
                    return [1, 'Spelling change g→ge before a/o (keeps soft g)']

            # 3. -eler / -eter: doubled consonant l->ll, t->tt before mute e
            if base_verb.endswith(('eler', 'eter')) and len(stem) >= 2:
                last_c = stem[-1]
                if core == stem + last_c + ending:
                    return [1, f'Doubled stem consonant {last_c}→{last_c}{last_c} before mute e']

            # 4. -yer: y -> i before mute e
            if base_verb.endswith('yer') and stem.endswith('y'):
                if core == stem[:-1] + 'i' + ending:
                    if base_verb.endswith('ayer'):
                        return [1, 'Spelling change y→i before mute e (y-form also valid)']
                    return [1, 'Spelling change y→i before mute e']

            # 5. Stem accent shift e->è or é->è before mute e (acheter, lever, préférer, céder, protéger)
            if core.endswith(ending) and len(core) > len(ending):
                actual_stem = core[:-len(ending)] if ending else core
                if strip_accents(actual_stem) == strip_accents(stem) and actual_stem != stem:
                    idx_e = stem.rfind('e')
                    idx_ea = stem.rfind('é')
                    if idx_ea >= 0 and actual_stem == stem[:idx_ea] + 'è' + stem[idx_ea + 1:]:
                        return [1, 'Stem accent change é→è before mute e']
                    if idx_e >= 0 and actual_stem == stem[:idx_e] + 'è' + stem[idx_e + 1:]:
                        return [1, 'Stem accent change e→è before mute e']
                    return [1, 'Stem accent shift']
                # Combined é->è + g->ge (e.g. protéger) shouldn't normally co-occur, handle just in case
                if base_verb.endswith('ger') and ending and ending[0] in 'aoâ' and actual_stem.endswith('ge'):
                    if strip_accents(actual_stem[:-1]) == strip_accents(stem):
                        return [1, 'Stem accent shift + spelling change g→ge']

            # 6. -éer / -uer / -ouer diaeresis or minor spelling
            if strip_accents(core) == strip_accents(naive):
                return [1, 'Accent shift in stem']

            return [2, _fr_tier2_reason(tense_key, base_verb)]

        # --- Tier 1 structural 3rd-group -ir families ---
        if group == 'ir':
            if is_partir_family:
                if tense_key == 'pres':
                    if p_idx in (0, 1, 2) and core == stem[:-1] + ('s', 's', 't')[p_idx]:
                        return [1, '3rd-group -ir pattern (like partir/dormir: drops stem consonant in singular)']
                    if p_idx in (3, 4, 5) and core == stem + ('ons', 'ez', 'ent')[p_idx - 3]:
                        return [1, '3rd-group -ir pattern (like partir/dormir: no -iss- infix)']
                if tense_key == 'imp' and core == stem + FR_ENDINGS['re']['imp'][p_idx]:
                    return [1, '3rd-group -ir pattern (like partir/dormir: no -iss- infix)']
                if tense_key == 'subj' and core == stem + FR_ENDINGS['re']['subj'][p_idx]:
                    return [1, '3rd-group -ir pattern (like partir/dormir: no -iss- infix)']

            if is_ouvrir_family:
                if tense_key == 'pres' and core == stem + FR_ENDINGS['er']['pres'][p_idx]:
                    return [1, '3rd-group -ir pattern (like ouvrir: takes -er endings in present)']
                if tense_key == 'imp' and core == stem + FR_ENDINGS['re']['imp'][p_idx]:
                    return [1, '3rd-group -ir pattern (like ouvrir: no -iss- infix)']
                if tense_key == 'subj' and core == stem + FR_ENDINGS['er']['subj'][p_idx]:
                    return [1, '3rd-group -ir pattern (like ouvrir: takes -er endings)']
                if tense_key in ('fut', 'cond') and core == stem + FR_ENDINGS['er'][tense_key][p_idx]:
                    return [1, '3rd-group -ir pattern (like cueillir: -er future stem)']

            # -venir / -tenir family
            if base_verb.endswith(('venir', 'tenir')):
                if tense_key == 'pres' and p_idx in (3, 4) and core == stem + ('ons', 'ez')[p_idx - 3]:
                    return [1, '3rd-group -venir/-tenir pattern (no -iss- infix)']
                if tense_key == 'imp' and core == stem + FR_ENDINGS['re']['imp'][p_idx]:
                    return [1, '3rd-group -venir/-tenir pattern (no -iss- infix)']
                if tense_key == 'subj' and p_idx in (3, 4) and core == stem + ('ions', 'iez')[p_idx - 3]:
                    return [1, '3rd-group -venir/-tenir pattern']

            # Regular non-iss imperfect/plural (e.g. courir, mourir, fuir)
            if tense_key == 'imp' and core == stem + FR_ENDINGS['re']['imp'][p_idx]:
                return [1, '3rd-group -ir pattern (no -iss- infix)']
            if tense_key == 'pres' and p_idx in (3, 4, 5) and core == stem + ('ons', 'ez', 'ent')[p_idx - 3]:
                return [1, '3rd-group -ir pattern (no -iss- infix)']
            if tense_key == 'subj' and core == stem + FR_ENDINGS['re']['subj'][p_idx]:
                return [1, '3rd-group -ir pattern (no -iss- infix)']

            return [2, _fr_tier2_reason(tense_key, base_verb)]

        # --- Tier 1 structural 3rd-group -re families ---
        if group == 're':
            if is_ttre_family and tense_key == 'pres' and p_idx in (0, 1, 2):
                expected_ttre = stem[:-1] + ('s', 's', '')[p_idx]
                if core == expected_ttre:
                    return [1, 'Drops second -t in singular present (-ttre pattern)']

            if is_indre_family:
                base_n = stem[:-2]  # e.g. crain / pein / join
                if tense_key == 'pres' and p_idx in (0, 1, 2) and core == base_n + 'n' + ('s', 's', 't')[p_idx]:
                    return [1, '3rd-group -indre pattern (drops -d in singular)']
                if tense_key in ('pres', 'imp', 'subj', 'psim', 'simp') and core.startswith(base_n + 'gn'):
                    return [1, '3rd-group -indre pattern (nd→gn before vowels)']

            if is_uire_family:
                if tense_key == 'pres' and p_idx in (0, 1, 2) and core == stem + ('s', 's', 't')[p_idx]:
                    return None
                if tense_key in ('pres', 'imp', 'subj', 'psim', 'simp') and core.startswith(stem + 's'):
                    return [1, '3rd-group -uire pattern (inserts -s- before vowels)']

            if is_aitre_family:
                base_a = stem[:-2]  # e.g. conn / par
                if tense_key == 'pres' and p_idx in (0, 1) and core == base_a + 'ais':
                    return [1, '3rd-group -aître pattern']
                if tense_key == 'pres' and p_idx == 2 and core == base_a + 'aît':
                    return [1, '3rd-group -aître pattern (circumflex î before t)']
                if tense_key in ('pres', 'imp', 'subj') and core.startswith(base_a + 'aiss'):
                    return [1, '3rd-group -aître pattern (-ss- before vowels)']

            if base_verb.endswith('prendre') and len(stem) >= 5:
                p_stem = stem[:-1]  # prend -> pren
                if tense_key == 'pres' and p_idx in (3, 4) and core == p_stem + ('ons', 'ez')[p_idx - 3]:
                    return [1, '3rd-group -prendre pattern (drops -d in plural)']
                if tense_key == 'pres' and p_idx == 5 and core == p_stem + 'nent':
                    return [1, '3rd-group -prendre pattern (drops -d, doubles -n-)']
                if tense_key == 'imp' and core == p_stem + FR_ENDINGS['re']['imp'][p_idx]:
                    return [1, '3rd-group -prendre pattern (drops -d)']
                if tense_key == 'subj' and core.startswith(p_stem):
                    return [1, '3rd-group -prendre pattern']

            if strip_accents(core) == strip_accents(naive):
                return [1, 'Accent shift in stem']

            return [2, _fr_tier2_reason(tense_key, base_verb)]

        return [2, _fr_tier2_reason(tense_key, base_verb)]

    # Evaluate all finite tenses
    for tense_key, req_tags in FR_TENSE_SPECS:
        for p_idx in range(6):
            raw = _find_fr_form(forms, req_tags, p_idx, is_pronominal)
            if not raw:
                continue
            core = (split_fr_pronominal_prefix(raw) if is_pronominal else raw).lower()
            res = classify_finite(tense_key, p_idx, core)
            if res:
                irr[f'{tense_key}:{p_idx}'] = res

    # Evaluate imperative (persons 1, 3, 4: tu, nous, vous)
    for p_idx in (1, 3, 4):
        raw_imp = _find_fr_form(forms, ('imperative',), p_idx, is_pronominal)
        if not raw_imp:
            continue
        imp_core = (split_fr_imperative_suffix(raw_imp) if is_pronominal else raw_imp).lower()
        pres_core = pres_cores.get(p_idx)
        if not pres_core:
            continue
        expected_imp = pres_core
        # Standard French imperative rule: 2sg drops final -s when 2sg present ends in -es or -as (aller, ouvrir, all -er)
        if p_idx == 1 and expected_imp.endswith(('es', 'as')):
            expected_imp = expected_imp[:-1]
        if imp_core != expected_imp:
            irr[f'imper:{p_idx}'] = [2, 'Irregular imperative (differs from present)']

    # Evaluate past participle (taking être auxiliary is NOT an irregular past participle!)
    pp = _find_fr_pp(forms)
    if pp:
        pp_low = pp.lower()
        naive_pp = (stem + FR_ENDINGS[group]['pp']) if group in FR_ENDINGS else None
        if naive_pp is None or pp_low != naive_pp:
            if group == 'oir' and base_verb.endswith('cevoir') and pp_low == stem[:-2] + 'çu':
                irr['pp:0'] = [1, '3rd-group -cevoir past participle (c→ç)']
            elif is_uire_family and pp_low == stem + 't':
                irr['pp:0'] = [1, '3rd-group -uire past participle (-uit)']
            elif is_indre_family and pp_low == stem[:-2] + 'nt':
                irr['pp:0'] = [1, '3rd-group -indre past participle (-nt)']
            else:
                irr['pp:0'] = [2, 'Irregular past participle']

    # Build sorted core drillable irr_tenses
    irr_tenses = sorted({
        *(t for t in FR_DRILL_TENSES if any(k.startswith(f'{t}:') for k in irr)),
        *(('pcomp',) if 'pp:0' in irr else ()),
    })
    return irr, irr_tenses


# =============================================================================
# Spanish Verb Irregularity Classifier
# =============================================================================

ES_ENDINGS = {
    'ar': {
        'pres': ('o', 'as', 'a', 'amos', 'áis', 'an'),
        'pret': ('é', 'aste', 'ó', 'amos', 'asteis', 'aron'),
        'imp': ('aba', 'abas', 'aba', 'ábamos', 'abais', 'aban'),
        'fut': ('aré', 'arás', 'ará', 'aremos', 'aréis', 'arán'),
        'cond': ('aría', 'arías', 'aría', 'aríamos', 'aríais', 'arían'),
        'subj': ('e', 'es', 'e', 'emos', 'éis', 'en'),
        'simp': ('ara', 'aras', 'ara', 'áramos', 'arais', 'aran'),
        'imper': (None, 'a', 'e', 'emos', 'ad', 'en'),
        'pp': 'ado',
    },
    'er': {
        'pres': ('o', 'es', 'e', 'emos', 'éis', 'en'),
        'pret': ('í', 'iste', 'ió', 'imos', 'isteis', 'ieron'),
        'imp': ('ía', 'ías', 'ía', 'íamos', 'íais', 'ían'),
        'fut': ('eré', 'erás', 'erá', 'eremos', 'eréis', 'erán'),
        'cond': ('ería', 'erías', 'ería', 'eríamos', 'eríais', 'erían'),
        'subj': ('a', 'as', 'a', 'amos', 'áis', 'an'),
        'simp': ('iera', 'ieras', 'iera', 'iéramos', 'ierais', 'ieran'),
        'imper': (None, 'e', 'a', 'amos', 'ed', 'an'),
        'pp': 'ido',
    },
    'ir': {
        'pres': ('o', 'es', 'e', 'imos', 'ís', 'en'),
        'pret': ('í', 'iste', 'ió', 'imos', 'isteis', 'ieron'),
        'imp': ('ía', 'ías', 'ía', 'íamos', 'íais', 'ían'),
        'fut': ('iré', 'irás', 'irá', 'iremos', 'iréis', 'irán'),
        'cond': ('iría', 'irías', 'iría', 'iríamos', 'iríais', 'irían'),
        'subj': ('a', 'as', 'a', 'amos', 'áis', 'an'),
        'simp': ('iera', 'ieras', 'iera', 'iéramos', 'ierais', 'ieran'),
        'imper': (None, 'e', 'a', 'amos', 'id', 'an'),
        'pp': 'ido',
    },
}

ES_TENSE_SPECS = (
    ('pres', ('indicative', 'present'), ('vos-form',)),
    ('pret', ('indicative', 'preterite'), ()),
    ('imp', ('indicative', 'imperfect'), ()),
    ('fut', ('indicative', 'future'), ()),
    ('cond', ('conditional',), ()),
    ('subj', ('subjunctive', 'present'), ('vos-form',)),
    ('simp', ('subjunctive', 'imperfect'), ('imperfect-se',)),
)

ES_DRILL_TENSES = ('pres', 'pret', 'imp', 'fut', 'cond', 'subj')

ES_PROCLITIC_RE = re.compile(r'^(?:me |te |se |nos |os )(.*)$', re.IGNORECASE)
ES_ENCLITIC_RE = re.compile(r'^(.*?)(te|se|nos|os)$', re.IGNORECASE)

ES_VOWELS = set('aeiouáéíóúü')
ES_STRONG_VOWELS = set('aeoáéó')
ES_ACCENTED_WEAK = set('íú')
ES_UNACCENTED_WEAK = set('iuü')


def is_es_monosyllable(word: str) -> bool:
    """True if Spanish word is monosyllabic under 2010 RAE diphthong/triphthong rules."""
    w = re.sub(r'([gq])u(?=[eiéí])', r'\1', word.lower())
    syllables = 0
    i = 0
    n = len(w)
    while i < n:
        if w[i] not in ES_VOWELS:
            i += 1
            continue
        j = i
        while j < n and w[j] in ES_VOWELS:
            j += 1
        cluster = w[i:j]
        k = 0
        m = len(cluster)
        while k < m:
            ch = cluster[k]
            if ch in ES_ACCENTED_WEAK:
                syllables += 1
                k += 1
            elif ch in ES_STRONG_VOWELS:
                syllables += 1
                k += 1
                if k < m and cluster[k] in ES_UNACCENTED_WEAK:
                    k += 1
            else:
                if k + 1 < m and cluster[k + 1] in ES_STRONG_VOWELS:
                    syllables += 1
                    k += 2
                    if k < m and cluster[k] in ES_UNACCENTED_WEAK:
                        k += 1
                elif k + 1 < m and cluster[k + 1] in ES_UNACCENTED_WEAK:
                    syllables += 1
                    k += 2
                else:
                    syllables += 1
                    k += 1
        i = j
    return syllables == 1


def split_es_proclitic(form: str) -> str:
    m = ES_PROCLITIC_RE.match(form)
    return m.group(1) if m else form


def split_es_enclitic(form: str) -> tuple:
    m = ES_ENCLITIC_RE.match(form)
    if m and len(m.group(1)) >= 1:
        return m.group(1), m.group(2)
    return form, ''


def _find_es_form(forms: list, required_tags: tuple, person_idx: int, exclude_tags: tuple = ()):
    person, number = PERSON_TAGS[person_idx]
    req = set(required_tags) | {person, number}
    excl = BAD_CONJ_FORM_TAGS | set(exclude_tags)
    for fm in forms:
        fstr = (fm.get('form') or '').strip()
        if not fstr or fstr == '-':
            continue
        tset = set(fm.get('tags', []))
        if tset & excl:
            continue
        if req <= tset:
            return fstr
    return None


def _find_es_pp(forms: list):
    for fm in forms:
        fstr = (fm.get('form') or '').strip()
        if not fstr or fstr == '-':
            continue
        tset = set(fm.get('tags', []))
        if tset & BAD_CONJ_FORM_TAGS:
            continue
        if 'participle' in tset and 'past' in tset and 'f' not in tset and 'plural' not in tset:
            return fstr
    return None


def _es_ortho_transforms(base_verb: str, ending: str) -> list:
    """Return list of (transform_fn, label) orthographic consonant changes valid for base_verb + ending."""
    out = [(lambda s: s, None)]
    if not ending:
        return out
    first = ending[0]
    if base_verb.endswith('car') and first in 'eé':
        out.append((lambda s: s[:-1] + 'qu' if s.endswith('c') else s, 'spelling change c→qu'))
    if base_verb.endswith('guar') and first in 'eé':
        out.append((lambda s: s[:-1] + 'ü' if s.endswith('gu') else s, 'spelling change gu→gü'))
    elif base_verb.endswith('gar') and first in 'eé':
        out.append((lambda s: s + 'u' if s.endswith('g') else s, 'spelling change g→gu'))
    if base_verb.endswith('zar') and first in 'eé':
        out.append((lambda s: s[:-1] + 'c' if s.endswith('z') else s, 'spelling change z→c'))
    if base_verb.endswith(('ger', 'gir')) and first in 'aoáó':
        out.append((lambda s: s[:-1] + 'j' if s.endswith('g') else s, 'spelling change g→j'))
    if base_verb.endswith('guir') and first in 'aoáó':
        out.append((lambda s: s[:-1] if s.endswith('gu') else s, 'spelling change gu→g'))
    if base_verb.endswith(('cer', 'cir')) and first in 'aoáó':
        out.append((lambda s: s[:-1] + 'z' if s.endswith('c') else s, 'spelling change c→z'))
        out.append((lambda s: s[:-1] + 'zc' if s.endswith('c') else s, '-zc- stem'))
    if base_verb.endswith('uir') and not base_verb.endswith(('guir', 'quir')) and first in 'aoeáóé':
        out.append((lambda s: s + 'y', '-y- stem in -uir verb'))
    return out


def _es_stem_vowel_variants(stem: str) -> list:
    """Return list of (transformed_stem, label) vowel stem changes on the last matching stem vowel."""
    variants = [(stem, None)]
    pairs = (
        ('e', 'ie'), ('o', 'ue'), ('e', 'i'), ('o', 'u'), ('u', 'ue'), ('i', 'ie'),
        ('o', 'üe'),  # avergonzar -> avergüenzo, degollar -> degüello
    )
    for fv, tv in pairs:
        idx = stem.rfind(fv)
        if idx >= 0:
            variants.append((stem[:idx] + tv + stem[idx + len(fv):], f'{fv}→{tv}'))
    # Initial e->ye (errar -> yerro) and o->hue (oler -> huelo)
    if stem.startswith('e'):
        variants.append(('y' + stem, 'e→ye'))
    if stem.startswith('o'):
        variants.append(('hu' + stem[1:], 'o→hue'))
    return variants


def _detect_hiatus_change(naive: str, actual: str):
    """If actual differs from naive only by adding an accent on i/u, return e.g. 'i→í'."""
    if len(naive) != len(actual):
        return None
    diffs = [(a, b) for a, b in zip(naive, actual) if a != b]
    if len(diffs) == 1:
        a, b = diffs[0]
        if (a, b) in (('i', 'í'), ('u', 'ú')):
            return f'{a}→{b}'
    return None


def compute_es_verb_irr(word: str, forms: list) -> tuple:
    """Compute deterministic 3-tier (irr, irr_tenses) for a Spanish verb entry."""
    if not forms:
        return {}, []

    w_low = word.lower()
    is_reflexive = ' ' not in w_low and w_low.endswith('se') and len(w_low) > 3
    base_verb = w_low[:-2] if is_reflexive else w_low
    if ' ' in base_verb:
        return {}, []

    if base_verb.endswith('ar'):
        group = 'ar'
    elif base_verb.endswith('er'):
        group = 'er'
    elif base_verb.endswith(('ir', 'ír')):
        group = 'ir'
    else:
        return {}, []

    stem = base_verb[:-2]
    irr = {}

    def classify_es_form(tense_key: str, p_idx: int, core: str, ignore_enclitic_accent: bool = False):
        ending = ES_ENDINGS[group][tense_key][p_idx]
        if ending is None:
            return None
        naive = stem + ending

        if core == naive:
            return None
        if ignore_enclitic_accent and strip_accents(core) == strip_accents(naive):
            return None

        # Special-case haber 3sg present ("ha" / "hay")
        if base_verb == 'haber' and tense_key == 'pres' and p_idx == 2:
            return [2, 'Irregular auxiliary «ha» + impersonal «hay»']

        # 1. Orthographic gu->gü diaeresis BEFORE accent-strip check! (averiguar -> averigüe)
        if base_verb.endswith('guar') and 'gü' in core and core.replace('gü', 'gu') == naive:
            return [1, 'Spelling change gu→gü before e (keeps pronounced u)']

        # 2. Accent-only difference: monosyllable vs hiatus vs stress shift
        if strip_accents(core) == strip_accents(naive):
            if is_es_monosyllable(core) and core == strip_accents(core):
                return [1, 'No written accent on monosyllable']
            hiatus = _detect_hiatus_change(naive, core)
            if hiatus:
                return [1, f'Hiatus accent {hiatus}']
            if is_es_monosyllable(core) and base_verb in ('dar', 'ser', 'ver', 'ir'):
                return [1, 'Diacritic accent on monosyllable']
            return [1, 'Stress accent shift']

        # 3. Orthogonal composition: stem vowel change x orthographic consonant change!
        # Handles single changes (pensar, pedir, vencer, conocer, construir, averiguar)
        # AND combined changes (jugar->juegue, empezar->empiece, seguir->sigo, elegir->elijo, torcer->tuerzo)!
        if ending and (core.endswith(ending) or (ignore_enclitic_accent and strip_accents(core).endswith(strip_accents(ending)))):
            actual_stem = core[:-len(ending)]
            ortho_list = _es_ortho_transforms(base_verb, ending)
            vowel_list = _es_stem_vowel_variants(stem)
            for v_stem, v_label in vowel_list:
                for o_fn, o_label in ortho_list:
                    if v_label is None and o_label is None:
                        continue
                    cand = o_fn(v_stem)
                    if actual_stem == cand or (ignore_enclitic_accent and strip_accents(actual_stem) == strip_accents(cand)):
                        if v_label and o_label:
                            return [1, f'Stem change {v_label} + {o_label}']
                        if v_label:
                            return [1, f'Stem change {v_label}']
                        # Capitalize first letter of standalone ortho label
                        if o_label.startswith('-'):
                            return [1, f'Pattern {o_label}']
                        return [1, o_label[0].upper() + o_label[1:]]
                    # Handle stem change + hiatus accent (e.g. reír -> río, ríes, ríe, ríen)
                    if v_label and o_label is None and strip_accents(actual_stem) == strip_accents(cand):
                        if any(c in actual_stem for c in 'íú'):
                            return [1, f'Stem change {v_label} (with hiatus accent)']

        # 4. Intervocalic i -> y (leer->leyó, oír->oyeron, construir->construyó, caer->cayó)
        if ending.startswith('i') and core == stem + 'y' + ending[1:]:
            return [1, 'Spelling change i→y between vowels']
        # Monosyllabic i->y without accent (huir->huyo? handled above; oír/fluir)
        if ending.startswith('i') and is_es_monosyllable(core) and strip_accents(core) == strip_accents(stem + 'y' + ending[1:]):
            return [1, 'Spelling change i→y (no accent on monosyllable)']

        # 5. Stems ending in ll/ñ/j absorbing unstressed i in preterite/imp.subj (bullir->bulló, gruñir->gruñeron, teñir->tiñó)
        if ending.startswith('i') and len(ending) >= 2 and ending[1] in 'eóo':
            absorbed_end = ending[1:]
            if core.endswith(absorbed_end):
                a_stem = core[:-len(absorbed_end)]
                if a_stem == stem and stem.endswith(('ll', 'ñ')):
                    return [1, 'Absorbs unstressed i after ll/ñ']
                # e->i + absorbed i (teñir->tiñó, reír->rió/rio, sonreír->sonrió, freír->frió)
                idx_e = stem.rfind('e')
                if idx_e >= 0 and a_stem == stem[:idx_e] + 'i' + stem[idx_e + 1:]:
                    if is_es_monosyllable(core) and core == strip_accents(core):
                        return [1, 'Stem change e→i (absorbs unstressed i, monosyllable)']
                    return [1, 'Stem change e→i (absorbs unstressed i)']

        # 6. Regular -ír verbs like reír/sonreír/freír in pret/imp/pres:1pl where stem 'e' + 'í' has hiatus accent
        if base_verb.endswith('ír') and strip_accents(core) == strip_accents(naive):
            return [1, 'Hiatus accent i→í']

        # --- Tier 2 truly irregular forms (clean, NEVER emitting fake words) ---
        if base_verb == 'decir' and tense_key == 'pres' and p_idx == 0 and core == 'digo':
            return [2, 'Irregular -go yo-form + stem change e→i']
        if tense_key == 'pres' and p_idx == 0 and core.endswith('go') and not naive.endswith('go'):
            return [2, 'Irregular -go yo-form']
        if tense_key == 'pres' and p_idx == 0 and core.endswith('oy') and not naive.endswith('oy'):
            return [2, 'Irregular -oy yo-form']
        if base_verb == 'dar' and tense_key == 'pret':
            return [2, 'Uses -er/-ir preterite endings']
        if tense_key == 'fut':
            return [2, 'Irregular future stem']
        if tense_key == 'cond':
            return [2, 'Irregular conditional stem']
        if tense_key == 'pret':
            return [2, 'Irregular preterite stem']
        if tense_key == 'simp':
            return [2, 'Built from irregular 3pl preterite stem']
        if tense_key == 'imp':
            return [2, 'Irregular imperfect']
        if tense_key == 'subj':
            return [2, 'Irregular subjunctive stem']
        if tense_key == 'imper' and p_idx == 1:
            return [2, 'Short irregular tú imperative']
        if tense_key == 'imper':
            return [2, 'Irregular imperative']
        return [2, 'Irregular present stem']

    # Evaluate finite tenses
    for tense_key, req_tags, excl_tags in ES_TENSE_SPECS:
        for p_idx in range(6):
            raw = _find_es_form(forms, req_tags, p_idx, excl_tags)
            if not raw:
                continue
            core = (split_es_proclitic(raw) if is_reflexive else raw).lower()
            res = classify_es_form(tense_key, p_idx, core)
            if res:
                irr[f'{tense_key}:{p_idx}'] = res

    # Special guarantee for haber 3sg present even if Wiktionary omits or splits hay/ha
    if base_verb == 'haber' and 'pres:2' not in irr:
        irr['pres:2'] = [2, 'Irregular auxiliary «ha» + impersonal «hay»']

    # Evaluate affirmative imperatives (persons 1..5: tú, usted, nosotros, vosotros, ustedes)
    for p_idx in range(1, 6):
        excl = ('formal', 'negative', 'vos-form') if p_idx in (1, 4) else ('negative', 'vos-form')
        raw_imp = _find_es_form(forms, ('imperative',), p_idx, excl)
        if not raw_imp:
            continue
        if is_reflexive:
            verb_part, suffix = split_es_enclitic(raw_imp.lower())
            restored = verb_part
            if suffix == 'nos' and not restored.endswith('s'):
                restored += 's'
            elif suffix == 'os' and not restored.endswith('d'):
                restored += 'd'
            res = classify_es_form('imper', p_idx, restored, ignore_enclitic_accent=True)
        else:
            res = classify_es_form('imper', p_idx, raw_imp.lower(), ignore_enclitic_accent=False)
        if res:
            # For usted/nosotros/ustedes imperatives derived from subjunctive, reuse clean subjunctive reason when tier matches
            if p_idx in (2, 3, 5) and f'subj:{p_idx}' in irr and res[0] == 2:
                irr[f'imper:{p_idx}'] = list(irr[f'subj:{p_idx}'])
            else:
                irr[f'imper:{p_idx}'] = res

    # Evaluate past participle
    pp = _find_es_pp(forms)
    if pp:
        pp_low = pp.lower()
        naive_pp = stem + ES_ENDINGS[group]['pp']
        if pp_low != naive_pp:
            hiatus = _detect_hiatus_change(naive_pp, pp_low)
            if hiatus:
                irr['pp:0'] = [1, f'Hiatus accent {hiatus} in past participle']
            else:
                irr['pp:0'] = [2, 'Irregular past participle']

    # Build sorted core drillable irr_tenses
    irr_tenses = sorted({
        *(t for t in ES_DRILL_TENSES if any(k.startswith(f'{t}:') for k in irr)),
        *(('perf',) if 'pp:0' in irr else ()),
    })
    return irr, irr_tenses


def extract_es_refl_clitics_from_combined(raw_forms: list) -> dict:
    """Extract exact Wiktionary-accented reflexive gerund and affirmative imperatives from combined-form."""
    clitics = {}
    for fm in raw_forms:
        fstr = (fm.get('form') or '').strip()
        tags = fm.get('tags', [])
        if not fstr or fstr == '-' or 'combined-form' not in tags or 'dative' not in tags:
            continue
        tset = set(tags)
        if 'gerund' in tset and 'object-third-person' in tset and 'object-singular' in tset and fstr.endswith('se'):
            clitics.setdefault('gerund', fstr)
        elif 'imperative' in tset:
            if {'second-person', 'singular', 'object-second-person', 'object-singular', 'with-tú'} <= tset:
                clitics.setdefault('imp_tu', fstr)
            elif {'second-person', 'singular', 'object-second-person', 'object-singular', 'with-vos'} <= tset:
                clitics.setdefault('imp_vos', fstr)
            elif {'formal', 'second-person', 'singular', 'object-third-person', 'object-singular'} <= tset and fstr.endswith('se'):
                clitics.setdefault('imp_usted', fstr)
            elif {'first-person', 'plural', 'object-first-person', 'object-plural'} <= tset:
                clitics.setdefault('imp_nos', fstr)
            elif {'informal', 'second-person', 'plural', 'object-second-person', 'object-plural'} <= tset:
                clitics.setdefault('imp_vosotros', fstr)
            elif {'formal', 'second-person', 'plural', 'object-third-person', 'object-plural'} <= tset and fstr.endswith('se'):
                clitics.setdefault('imp_ustedes', fstr)
    return clitics


def synthesize_es_reflexive_forms(se_word: str, base_forms: list, clitics: dict) -> list:
    """Synthesize a clean reflexive conjugation table matching Wiktionary's Spanish reflexive tag schema."""
    out = [{'form': se_word, 'tags': ['infinitive']}]
    if 'gerund' in clitics:
        out.append({'form': clitics['gerund'], 'tags': ['gerund']})

    seen_non_finite = set()
    for fm in base_forms:
        tags = fm.get('tags', [])
        fstr = fm.get('form', '')
        if not fstr or fstr == '-':
            continue
        tset = set(tags)
        if 'participle' in tset and 'past' in tset:
            key = (fstr, tuple(tags))
            if key not in seen_non_finite:
                seen_non_finite.add(key)
                out.append({'form': fstr, 'tags': list(tags)})

    mood_tags = {'indicative', 'subjunctive', 'conditional'}
    seen_finite = set()
    for fm in base_forms:
        tags = fm.get('tags', [])
        fstr = fm.get('form', '')
        if not fstr or fstr == '-':
            continue
        tset = set(tags)
        if not (tset & mood_tags) or 'imperative' in tset:
            continue
        person = next((p for p in ('first-person', 'second-person', 'third-person') if p in tset), None)
        number = next((n for n in ('singular', 'plural') if n in tset), None)
        prefix = ES_REFL_PREFIXES.get((person, number))
        if not prefix:
            continue
        refl_form = prefix + fstr
        key = (refl_form, tuple(tags))
        if key not in seen_finite:
            seen_finite.add(key)
            out.append({'form': refl_form, 'tags': list(tags)})

    if 'imp_tu' in clitics:
        out.append({'form': clitics['imp_tu'], 'tags': ['imperative', 'informal', 'second-person', 'singular']})
    if 'imp_vos' in clitics:
        out.append({'form': clitics['imp_vos'], 'tags': ['imperative', 'informal', 'second-person', 'singular', 'vos-form']})
    if 'imp_usted' in clitics:
        out.append({'form': clitics['imp_usted'], 'tags': ['formal', 'imperative', 'second-person-semantically', 'singular', 'third-person']})
    if 'imp_nos' in clitics:
        out.append({'form': clitics['imp_nos'], 'tags': ['first-person', 'imperative', 'plural']})
    if 'imp_vosotros' in clitics:
        out.append({'form': clitics['imp_vosotros'], 'tags': ['imperative', 'plural', 'second-person']})
    if 'imp_ustedes' in clitics:
        out.append({'form': clitics['imp_ustedes'], 'tags': ['formal', 'imperative', 'plural', 'second-person-semantically', 'third-person']})

    seen_neg = set()
    for fm in base_forms:
        tags = fm.get('tags', [])
        fstr = fm.get('form', '')
        if not fstr or fstr == '-':
            continue
        tset = set(tags)
        if 'imperative' not in tset or 'negative' not in tset:
            continue
        person = next((p for p in ('first-person', 'second-person', 'third-person') if p in tset), None)
        number = next((n for n in ('singular', 'plural') if n in tset), None)
        prefix = ES_REFL_PREFIXES.get((person, number))
        if not prefix:
            continue
        refl_form = prefix + fstr
        key = (refl_form, tuple(tags))
        if key not in seen_neg:
            seen_neg.add(key)
            out.append({'form': refl_form, 'tags': list(tags)})

    return out


def _es_reflexive_forms_disagree(cached_forms: list, base_forms: list) -> bool:
    """Detect upstream Wiktionary typos on Spanish -se verbs (e.g. despertarse 'me desperto', reírse 'me reo')."""
    if not cached_forms or not base_forms:
        return False
    for p_idx in (0, 2):
        base_f = _find_es_form(base_forms, ('indicative', 'present'), p_idx, ('vos-form',))
        cached_f = _find_es_form(cached_forms, ('indicative', 'present'), p_idx, ('vos-form',))
        if base_f and cached_f:
            cached_core = split_es_proclitic(cached_f).lower()
            if cached_core != base_f.lower():
                return True
    return False


def _prefer_fr_ayer_i_forms(word: str, forms: list) -> list:
    """For French -ayer verbs (payer, essayer, etc.), list standard y->i variant before y-variant while keeping both."""
    w_low = word.lower()
    base = w_low[5:] if w_low.startswith("s'en ") else (w_low[3:] if w_low.startswith('se ') else (w_low[2:] if w_low.startswith(("s'", "s’")) else w_low))
    if not base.endswith('ayer'):
        return forms

    # Group consecutive forms with identical tag tuples and put the 'ai' variant before 'ay'
    out = list(forms)
    i = 0
    while i + 1 < len(out):
        f1, f2 = out[i], out[i + 1]
        if f1.get('tags') == f2.get('tags'):
            s1, s2 = f1.get('form', ''), f2.get('form', '')
            if 'ay' in s1 and 'ai' in s2 and s1.replace('ay', 'ai') == s2:
                out[i], out[i + 1] = f2, f1
                i += 2
                continue
        i += 1
    return out


def simplify_entry(entry: dict, lang_code: str = 'fr') -> dict:
    """Extract, normalize, and enrich a dictionary entry."""
    word_val = unicodedata.normalize('NFC', entry.get('word') or '')
    pos = entry.get('pos')
    result = {
        'word': word_val,
        'pos': pos,
    }

    # Gender for nouns (computed BEFORE sense tag cleanup so redundant gender tags can be stripped)
    noun_gender = None
    if pos == 'noun':
        noun_gender = detect_noun_gender(entry, lang_code)
        if noun_gender:
            result['gender'] = noun_gender

    is_refl_head = (pos == 'verb') and is_reflexive_verb_word(word_val, lang_code)

    # Senses (definitions)
    keep_fo_senses = pos in ('det', 'pron', 'article', 'contraction')
    raw_senses = entry.get('senses', [])
    non_obsolete_senses = [
        s for s in raw_senses
        if 'Louisiana' not in s.get('tags', [])
        and not is_sense_obsolete_or_archaic(s, lang_code)
    ]
    has_non_fo = any('form-of' not in s.get('tags', []) for s in non_obsolete_senses)
    has_non_dated = any(
        not is_sense_dated(s) and (keep_fo_senses or not has_non_fo or 'form-of' not in s.get('tags', []))
        for s in non_obsolete_senses
    )

    senses_with_reg = []
    for sense in non_obsolete_senses:
        raw_tags = sense.get('tags', [])
        # Drop individual form-of senses for BOTH fr and es when real senses exist
        # (rescues lunettes, ciseaux in FR and carretera, música in ES)
        if not keep_fo_senses and has_non_fo and 'form-of' in raw_tags:
            continue
        # Drop individual dated senses when modern non-dated senses exist on the same entry
        if has_non_dated and not keep_fo_senses and is_sense_dated(sense):
            continue

        gloss = (sense.get('glosses') or [None])[0]
        if not gloss:
            continue

        norm_tags = normalize_tags([t for t in raw_tags if t != 'Louisiana'])
        reg, reg_tags = classify_sense_register(gloss, norm_tags)
        display_tags = clean_display_tags(reg_tags, pos, noun_gender, is_refl_head)

        s = {'gloss': gloss}
        if display_tags:
            s['tags'] = display_tags
        if 'examples' in sense:
            examples = []
            for ex in sense['examples'][:2]:
                e = {'text': ex.get('text')}
                if 'english' in ex:
                    e['en'] = ex['english']
                elif 'translation' in ex:
                    e['en'] = ex['translation']
                if e.get('text'):
                    examples.append(e)
            if examples:
                s['examples'] = examples
        senses_with_reg.append((REGISTER_ORDER[reg], s))

    if senses_with_reg:
        # Stable sort: clean < regional < slang < vulgar
        senses_with_reg.sort(key=lambda pair: pair[0])
        result['senses'] = [s for _, s in senses_with_reg]

    # Pronunciation (IPA)
    for sound in entry.get('sounds', []):
        if 'ipa' in sound:
            result['ipa'] = sound['ipa']
            break

    # Audio URLs: pick primary + optional extra regional accents
    regional_urls = {}
    fallback_audio = None
    for sound in entry.get('sounds', []):
        url = sound.get('mp3_url')
        if not url:
            continue
        if fallback_audio is None:
            fallback_audio = url
        reg = detect_audio_region(sound, lang_code)
        if reg and reg not in regional_urls:
            regional_urls[reg] = url

    if lang_code == 'es':
        primary_audio = regional_urls.get('ES') or regional_urls.get('MX') or fallback_audio
        if primary_audio:
            result['audio'] = primary_audio
            extra_ra = {}
            for reg in ('ES', 'MX', 'CO', 'AR', 'CL'):
                if reg in regional_urls and regional_urls[reg] != primary_audio:
                    extra_ra[reg] = regional_urls[reg]
            if extra_ra:
                result['ra'] = extra_ra
    else:
        primary_audio = regional_urls.get('FR') or fallback_audio
        if primary_audio:
            result['audio'] = primary_audio
            extra_ra = {}
            if 'FR' in regional_urls:
                for reg in ('QC', 'CH'):
                    if reg in regional_urls and regional_urls[reg] != primary_audio:
                        extra_ra[reg] = regional_urls[reg]
            elif len(regional_urls) >= 2:
                for reg in ('FR', 'QC', 'CH'):
                    if reg in regional_urls and regional_urls[reg] != primary_audio:
                        extra_ra[reg] = regional_urls[reg]
            if extra_ra:
                result['ra'] = extra_ra

    # Raw lexical links (filtered against final dictionary in post-pass)
    raw_syn = extract_linked_words(entry.get('synonyms', []))
    for sense in entry.get('senses', []):
        for w in extract_linked_words(sense.get('synonyms', [])):
            if w not in raw_syn:
                raw_syn.append(w)
    if raw_syn:
        result['_syn'] = raw_syn

    raw_ant = extract_linked_words(entry.get('antonyms', []))
    for sense in entry.get('senses', []):
        for w in extract_linked_words(sense.get('antonyms', [])):
            if w not in raw_ant:
                raw_ant.append(w)
    if raw_ant:
        result['_ant'] = raw_ant

    raw_der = extract_linked_words(entry.get('derived', []))
    if raw_der:
        result['_der'] = raw_der

    raw_rel = extract_linked_words(entry.get('related', []))
    if raw_rel:
        result['_rel'] = raw_rel

    # Etymology
    if 'etymology_text' in entry:
        result['etymology'] = entry['etymology_text']

    # Forms (for verbs, adjectives, nouns)
    if pos in ('verb', 'adj', 'noun') and 'forms' in entry:
        skip_tags = {'table-tags', 'inflection-template', 'multiword-construction'}
        if lang_code == 'es':
            skip_tags |= {'combined-form', 'class', 'error-unrecognized-form', 'obsolete'}
        forms = []
        for form in entry['forms']:
            fstr = form.get('form')
            if not fstr:
                continue
            # Filter leaked IPA transcriptions in forms (e.g. mɑ̃ʒ, /pɛj.ʁe/)
            if fstr != '-' and IPA_FORM_RE.search(fstr):
                continue
            tags = form.get('tags', [])
            if any(t in skip_tags for t in tags):
                continue
            f = {'form': unicodedata.normalize('NFC', fstr)}
            if tags:
                f['tags'] = normalize_tags(tags)
            if 'ipa' in form:
                f['ipa'] = form['ipa']
            forms.append(f)

        if lang_code == 'fr' and pos == 'verb':
            forms = _prefer_fr_ayer_i_forms(word_val, forms)

        # Split embedded reflexive table from Spanish base verbs
        if lang_code == 'es' and pos == 'verb':
            word_lower = word_val.lower()
            if ' ' not in word_lower and not word_lower.endswith('se'):
                se_target = word_lower + 'se'
                split_idx = next(
                    (idx for idx, fm in enumerate(forms)
                     if fm.get('tags') == ['infinitive'] and fm.get('form', '').lower() == se_target),
                    None,
                )
                if split_idx is not None:
                    result['_embedded_refl_forms'] = forms[split_idx:]
                    forms = forms[:split_idx]
        if forms:
            result['forms'] = forms

    # Auxiliary and irregularity flags for verbs
    if pos == 'verb':
        if lang_code == 'es':
            all_cats = list(entry.get('categories', []))
            for s in entry.get('senses', []):
                all_cats.extend(s.get('categories', []))
            if 'Spanish irregular verbs' in all_cats:
                result['irregular'] = True
        else:
            for cat in entry.get('categories', []):
                if 'verbs taking être as auxiliary' in cat.lower():
                    result['aux'] = 'être'
                if cat == 'French irregular verbs':
                    result['irregular'] = True

    return result


def build_database(input_path: Path, output_path: Path, lang_code: str, freq_path: Path = None):
    """Build dictionary database from extracted JSONL."""

    print(f"Building database from {input_path}...")
    freq_ranks = load_frequency_ranks(freq_path, lang_code)
    if freq_ranks:
        print(f"  Loaded {len(freq_ranks):,} frequency ranks from {freq_path.name}")

    words = defaultdict(list)
    count = 0

    # Caches for synthesizing first-class reflexive verbs (ES) and pluralia tantum nouns (FR)
    es_se_cache = {}          # se_word -> {'ipa', 'audio', 'ra', 'forms'}
    es_base_refl_clitics = {} # base_word -> clitics dict from combined-form
    fr_pl_cache = {}          # plural_word -> {'ipa', 'audio', 'ra'}

    keep_form_of_pos = ('det', 'pron', 'article', 'contraction') if lang_code == 'es' else ('det', 'pron')

    with open(input_path, 'r', encoding='utf-8') as f:
        for line in f:
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue

            raw_word = unicodedata.normalize('NFC', entry.get('word', ''))
            # Rescue Wiktionary split pages like "a/languages M to Z" -> "a"
            if lang_code == 'es' and '/languages ' in raw_word:
                raw_word = raw_word.split('/languages ', 1)[0]
                entry['word'] = raw_word

            word = raw_word.lower()
            if not word:
                continue

            # Skip junk entries with / in the word
            if '/' in word:
                continue

            # Ban numeric-only keys (e.g. '2', '06', '311', '404', '911')
            if re.fullmatch(r'\d+', word):
                continue

            # Skip character entries
            pos = entry.get('pos', '')
            if pos == 'character':
                continue

            senses = entry.get('senses', [])

            # Skip entries where ALL senses are abbreviations (tag / leading paren / "Abbreviation of")
            if senses and all(is_sense_abbreviation(s) for s in senses):
                continue

            # Skip entries where ALL senses are obsolete or archaic
            if senses and all(is_sense_obsolete_or_archaic(s, lang_code) for s in senses):
                continue

            # Skip pure "form-of" entries for BOTH fr and es when ALL non-obsolete senses are form-of,
            # while rescuing mixed entries (lunettes, ciseaux in FR; carretera, música in ES).
            if pos not in keep_form_of_pos:
                non_fo_senses = [
                    s for s in senses
                    if 'form-of' not in s.get('tags', [])
                    and not is_sense_obsolete_or_archaic(s, lang_code)
                    and 'Louisiana' not in s.get('tags', [])
                ]
                if pos == 'verb':
                    non_fo_senses = [
                        s for s in non_fo_senses
                        if not ((s.get('glosses') or [''])[0] or '').lower().startswith('only used in ')
                    ]
                is_form_of = bool(senses) and len(non_fo_senses) == 0
                if is_form_of:
                    if (lang_code == 'es' and pos == 'verb' and ' ' not in word
                            and word.endswith('se') and len(word) >= 4
                            and word not in es_se_cache):
                        meta = simplify_entry(entry, lang_code)
                        es_se_cache[word] = {
                            k: meta[k] for k in ('ipa', 'audio', 'ra', 'forms') if k in meta
                        }
                    elif lang_code == 'fr' and pos == 'noun' and word not in fr_pl_cache:
                        meta = simplify_entry(entry, lang_code)
                        fr_pl_cache[word] = {
                            k: meta[k] for k in ('ipa', 'audio', 'ra') if k in meta
                        }
                    continue

            simplified = simplify_entry(entry, lang_code)
            if simplified.get('senses'):
                if (lang_code == 'es' and pos == 'verb' and ' ' not in word
                        and not word.endswith('se') and word not in es_base_refl_clitics):
                    if any('reflexive' in s.get('tags', []) or 'pronominal' in s.get('tags', [])
                           for s in simplified['senses']):
                        clitics = extract_es_refl_clitics_from_combined(entry.get('forms', []))
                        if clitics:
                            es_base_refl_clitics[word] = clitics

                # Add missing offensive tags for known problematic words
                if word in MISSING_OFFENSIVE_TAGS:
                    for sense in simplified['senses']:
                        tags = sense.setdefault('tags', [])
                        for tag in MISSING_OFFENSIVE_TAGS[word]:
                            if tag not in tags:
                                tags.append(tag)

                words[word].append(simplified)
                count += 1

            if count % 50000 == 0:
                print(f"  Processed {count:,} entries...")

    # Synthesize first-class French pluralia tantum nouns (e.g. vacances from vacance,
    # informations from information) where singular carries plural-only senses.
    if lang_code == 'fr':
        pl_synth_count = 0
        for sg_word in list(words.keys()):
            for sg_entry in words[sg_word]:
                if sg_entry.get('pos') != 'noun':
                    continue
                pl_only_senses = [
                    dict(s) for s in sg_entry.get('senses', [])
                    if 'plural-only' in s.get('tags', [])
                ]
                if not pl_only_senses:
                    continue
                pl_form = next(
                    (fm.get('form', '').lower() for fm in sg_entry.get('forms', [])
                     if 'plural' in fm.get('tags', []) and fm.get('form') and fm.get('form') != '-'),
                    None,
                )
                if not pl_form or pl_form == sg_word:
                    continue
                if any(e.get('pos') == 'noun' for e in words.get(pl_form, [])):
                    continue

                cached_pl = fr_pl_cache.get(pl_form, {})
                pl_entry = {
                    'word': pl_form,
                    'pos': 'noun',
                    'senses': pl_only_senses,
                }
                if sg_entry.get('gender'):
                    pl_entry['gender'] = sg_entry['gender']
                if cached_pl.get('ipa'):
                    pl_entry['ipa'] = cached_pl['ipa']
                if cached_pl.get('audio'):
                    pl_entry['audio'] = cached_pl['audio']
                if cached_pl.get('ra'):
                    pl_entry['ra'] = cached_pl['ra']
                pl_entry['_rel'] = [sg_word]
                sg_rel = sg_entry.setdefault('_rel', [])
                if pl_form not in sg_rel:
                    sg_rel.append(pl_form)
                words[pl_form].append(pl_entry)
                count += 1
                pl_synth_count += 1
                break
        if pl_synth_count:
            print(f"  Synthesized {pl_synth_count:,} French plural-only noun entries (e.g. vacances)")

    # Synthesize first-class Spanish reflexive -se verb entries (e.g. llamarse, irse,
    # levantarse, sentarse, despertarse, reírse) from base verbs with reflexive senses.
    if lang_code == 'es':
        synth_count = 0
        fixed_typo_count = 0
        for base_word in list(words.keys()):
            if ' ' in base_word or base_word.endswith('se'):
                continue
            for base_entry in words[base_word]:
                embedded_refl = base_entry.pop('_embedded_refl_forms', None)
                if base_entry.get('pos') != 'verb':
                    continue
                raw_refl_senses = [
                    dict(s) for s in base_entry.get('senses', [])
                    if 'reflexive' in s.get('tags', []) or 'pronominal' in s.get('tags', [])
                ]
                if not raw_refl_senses:
                    continue
                se_word = base_word + 'se'
                if any(e.get('pos') == 'verb' for e in words.get(se_word, [])):
                    continue

                # Strip redundant 'reflexive'/'pronominal' tags on the reflexive -se headword
                # and re-sort senses stably by register (clean < regional < slang < vulgar)
                cleaned_refl_senses = []
                for s in raw_refl_senses:
                    s_copy = dict(s)
                    s_tags = list(s_copy.get('tags', []))
                    reg, s_tags = classify_sense_register(s_copy.get('gloss', ''), s_tags)
                    disp = clean_display_tags(s_tags, 'verb', None, is_reflexive_headword=True)
                    if disp:
                        s_copy['tags'] = disp
                    else:
                        s_copy.pop('tags', None)
                    cleaned_refl_senses.append((REGISTER_ORDER[reg], s_copy))
                cleaned_refl_senses.sort(key=lambda pair: pair[0])
                refl_senses = [s for _, s in cleaned_refl_senses]

                cached = es_se_cache.get(se_word, {})
                cached_forms = cached.get('forms')
                base_forms = base_entry.get('forms') or []

                # Fix Wiktionary upstream typos (e.g. despertarse 'me desperto', reírse 'me reo'):
                # if cached reflexive forms contradict the clean base verb's present indicative,
                # prefer embedded_refl or synthesize cleanly from base_forms!
                if cached_forms and base_forms and _es_reflexive_forms_disagree(cached_forms, base_forms):
                    cached_forms = None
                    fixed_typo_count += 1

                se_forms = cached_forms or embedded_refl
                if not se_forms and base_forms:
                    se_forms = synthesize_es_reflexive_forms(
                        se_word, base_forms, es_base_refl_clitics.get(base_word, {})
                    )

                se_entry = {
                    'word': se_word,
                    'pos': 'verb',
                    'senses': refl_senses,
                }
                if cached.get('ipa'):
                    se_entry['ipa'] = cached['ipa']
                if cached.get('audio'):
                    se_entry['audio'] = cached['audio']
                if cached.get('ra'):
                    se_entry['ra'] = cached['ra']
                if se_forms:
                    se_entry['forms'] = se_forms
                if base_entry.get('irregular'):
                    se_entry['irregular'] = True
                se_entry['_rel'] = [base_word]

                base_rel = base_entry.setdefault('_rel', [])
                if se_word not in base_rel:
                    base_rel.append(se_word)

                words[se_word].append(se_entry)
                count += 1
                synth_count += 1
                break
        if synth_count:
            print(f"  Synthesized {synth_count:,} Spanish reflexive -se verb entries (fixed {fixed_typo_count} upstream typos)")

        # Insert fallback entries for core words missing from upstream dump (e.g. pan = bread)
        for fallback_word, fallback_entry in MISSING_ES_ENTRIES.items():
            if not any(e.get('pos') == fallback_entry['pos'] for e in words.get(fallback_word, [])):
                words[fallback_word].insert(0, dict(fallback_entry))
                count += 1
                print(f"  Added fallback entry for missing core Spanish word: {fallback_word}")

    for entries in words.values():
        for e in entries:
            e.pop('_embedded_refl_forms', None)

    # Precompute deterministic 3-tier verb irregularity metadata (entry.irr & entry.irr_tenses)
    print(f"  Computing 3-tier verb irregularity metadata ({lang_code})...")
    irr_verb_count = 0
    total_verb_count = 0
    for w, entries in words.items():
        for e in entries:
            if e.get('pos') != 'verb' or not e.get('forms'):
                continue
            total_verb_count += 1
            if lang_code == 'fr':
                irr_map, irr_tenses = compute_fr_verb_irr(e['word'], e['forms'])
            else:
                irr_map, irr_tenses = compute_es_verb_irr(e['word'], e['forms'])
            if irr_map:
                e['irr'] = irr_map
                irr_verb_count += 1
            if irr_tenses:
                e['irr_tenses'] = irr_tenses
    print(f"  Precomputed irregularities for {irr_verb_count:,} / {total_verb_count:,} verbs")

    # Sort entries under each lowercase key (non-name first, common POS before minor POS)
    # and attach explicit 1-based rank ONLY to non-name entries (or name-only keys).
    for w, entries in words.items():
        entries.sort(key=lambda e: (
            1 if e.get('pos') == 'name' else 0,
            POS_PRIORITY.get(e.get('pos', ''), 50),
        ))
        r = freq_ranks.get(w)
        if r is not None:
            has_non_name = any(e.get('pos') != 'name' for e in entries)
            for e in entries:
                if e.get('pos') != 'name' or not has_non_name:
                    e['rank'] = r

    print(f"\nProcessed {count:,} entries into {len(words):,} unique words")

    # Post-pass: resolve lexical links strictly against valid dictionary words,
    # using per-sense vulgarity cleanly for BOTH fr and es (so queue/moule/pipe stay intact).
    valid_words = set(words.keys())
    vulgar_words = set()
    for w, entries in words.items():
        all_senses = [s for e in entries for s in e.get('senses', [])]
        has_clean_entry = any(
            e.get('senses') and not (set(e['senses'][0].get('tags', [])) & VULGAR_TAGS)
            for e in entries
        )
        if all_senses and (
            all(set(s.get('tags', [])) & VULGAR_TAGS for s in all_senses)
            or not has_clean_entry
        ):
            vulgar_words.add(w)

    INF = 10**9
    ra_entries = 0
    syn_entries = 0
    der_entries = 0
    rel_entries = 0

    for w, entries in words.items():
        w_is_vulgar = w in vulgar_words
        for e in entries:
            if e.get('ra'):
                ra_entries += 1

            used = {w}

            def filter_links(raw_list, limit, prefer_phrases=False):
                cands = [
                    x for x in raw_list
                    if x in valid_words and x not in used and (w_is_vulgar or x not in vulgar_words)
                ]
                if not cands:
                    return []
                if prefer_phrases:
                    cands.sort(key=lambda x: (
                        0 if x in freq_ranks else (1 if (' ' in x or "'" in x) else 2),
                        freq_ranks.get(x, INF),
                        len(x),
                        x,
                    ))
                else:
                    cands.sort(key=lambda x: (
                        0 if x in freq_ranks else 1,
                        freq_ranks.get(x, INF),
                        len(x),
                        x,
                    ))
                picked = cands[:limit]
                used.update(picked)
                return picked

            raw_syn = e.pop('_syn', None)
            if raw_syn:
                syn = filter_links(raw_syn, 6)
                if syn:
                    e['syn'] = syn
                    syn_entries += 1

            raw_ant = e.pop('_ant', None)
            if raw_ant:
                ant = filter_links(raw_ant, 4)
                if ant:
                    e['ant'] = ant

            raw_der = e.pop('_der', None)
            if raw_der:
                der = filter_links(raw_der, 10, prefer_phrases=True)
                if der:
                    e['der'] = der
                    der_entries += 1

            raw_rel = e.pop('_rel', None)
            if raw_rel:
                rel = filter_links(raw_rel, 6)
                if rel:
                    e['rel'] = rel
                    rel_entries += 1

    print(f"  Enriched entries: {ra_entries:,} regional-audio, {syn_entries:,} syn, {der_entries:,} derived, {rel_entries:,} related")

    # Order dictionary keys: frequency-ranked words first, then single words before phrases
    ordered_keys = sorted(
        words.keys(),
        key=lambda w: (
            0 if w in freq_ranks else 1,
            freq_ranks.get(w, INF),
            1 if ' ' in w else 0,
            len(w),
            w,
        ),
    )
    ordered_words = {w: words[w] for w in ordered_keys}

    database = {
        'lang': lang_code,
        'schema_version': SCHEMA_VERSION,
        'version': '2.0',
        'entry_count': count,
        'word_count': len(ordered_words),
        'words': ordered_words,
    }

    print(f"Writing to {output_path}...")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(database, f, ensure_ascii=False, separators=(',', ':'))

    size_mb = output_path.stat().st_size / (1024 * 1024)
    print(f"Done! Output size: {size_mb:.1f} MB")

    return database


def main():
    parser = argparse.ArgumentParser(description='Build dictionary database from extracted JSONL')
    parser.add_argument('lang_code', help='Language code (e.g., fr, es, de)')
    parser.add_argument('--input', '-i', type=Path, default=None,
                        help='Input JSONL path (default: data/<lang_code>.jsonl)')
    parser.add_argument('--output', '-o', type=Path, default=None,
                        help='Output JSON path (default: data/<lang_code>-dict.json)')
    parser.add_argument('--freq-list', '-f', type=Path, default=None,
                        help='Optional frequency TSV path for key ordering')

    args = parser.parse_args()

    repo_root = Path(__file__).parent.parent
    base_dir = repo_root / 'data'

    if args.input is None:
        args.input = base_dir / f'{args.lang_code}.jsonl'
    if args.output is None:
        args.output = base_dir / f'{args.lang_code}-dict.json'
    if args.freq_list is None and args.lang_code in DEFAULT_FREQ_FILES:
        default_freq = repo_root / DEFAULT_FREQ_FILES[args.lang_code]
        if default_freq.exists():
            args.freq_list = default_freq

    if not args.input.exists():
        print(f"Error: Input file not found: {args.input}", file=sys.stderr)
        print(f"Run extract_language.py {args.lang_code} first", file=sys.stderr)
        sys.exit(1)

    build_database(args.input, args.output, args.lang_code, args.freq_list)


if __name__ == '__main__':
    main()
