#!/usr/bin/env python3
"""
Build a clean dictionary database from extracted language JSONL.

Usage:
    python build_database.py <lang_code> [--input PATH] [--output PATH]

Examples:
    python build_database.py fr
    python build_database.py fr --output data/french-dict.json
"""

import argparse
import json
import sys
from pathlib import Path
from collections import defaultdict

# Words missing proper offensive tags in source data
# These have slurs as glosses but aren't tagged appropriately
MISSING_OFFENSIVE_TAGS = {
    'boucaque': ['ethnic', 'offensive', 'slur'],
}

VULGAR_TAGS = {'vulgar', 'offensive', 'slur', 'ethnic'}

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

# Fallback for core entries missing from upstream Jan 2026 en.wiktionary Spanish dump
# Only inserted if the source JSONL lacks an entry with the same (word, pos).
MISSING_ES_ENTRIES = {
    'pan': {
        'word': 'pan',
        'pos': 'noun',
        'gender': 'm',
        'ipa': '/ˈpan/',
        'senses': [
            {'gloss': 'bread', 'tags': ['m']},
            {'gloss': 'loaf (of bread)', 'tags': ['m']},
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


def detect_audio_region(sound: dict, lang_code: str = 'fr'):
    """Detect regional accent code from Wikimedia/Lingua Libre metadata."""
    audio_name = sound.get('audio') or ''
    audio_lower = audio_name.lower()
    text = (sound.get('text') or '').lower()
    tags_lower = {t.lower() for t in (sound.get('tags') or [])}

    if lang_code == 'es':
        if (any(p in audio_lower for p in ('es-mx', 'es_mx', '-mx-'))
                or any(k in text for k in ('mexico', 'méxico', 'mexican'))
                or 'mexico' in tags_lower):
            return 'MX'
        if (any(p in audio_lower for p in ('es-co', 'es_co', '-co-', 'colombia'))
                or any(sp in audio_name for sp in ES_COLOMBIA_SPEAKERS)
                or any(k in text for k in ('colombia', 'colombian'))
                or 'colombia' in tags_lower):
            return 'CO'
        if (any(p in audio_lower for p in ('es-ar', 'es_ar', '-ar-', 'argentina', 'rosario', 'buenos aires'))
                or any(k in text for k in ('argentina', 'argentine', 'rioplatense', 'buenos aires'))
                or 'argentina' in tags_lower or 'rioplatense' in tags_lower):
            return 'AR'
        if (any(p in audio_lower for p in ('es-cl', 'es_cl', '-cl-', 'es-chile'))
                or any(k in text for k in ('chile', 'chilean'))
                or 'chile' in tags_lower):
            return 'CL'
        if (audio_name.startswith(('ES-', 'Es-es-', 'es-es-'))
                or any(p in audio_lower for p in ('es-es', 'es_es', 'es es.'))
                or any(sp in audio_name for sp in ES_SPAIN_SPEAKERS)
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
        w_clean = w.strip().lower()
        if w_clean and w_clean not in seen:
            seen.add(w_clean)
            out.append(w_clean)
    return out

def load_frequency_ranks(freq_path: Path, lang_code: str = 'fr') -> dict:
    """Load word frequency ranks (lower = more common), normalizing oe -> œ for French."""
    if not freq_path or not freq_path.exists():
        return {}

    ranks = {}
    with open(freq_path, 'r', encoding='utf-8') as f:
        next(f, None)  # Skip header
        for i, line in enumerate(f):
            parts = line.strip().split('\t')
            if len(parts) >= 2:
                word = parts[1].lower()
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

    for tag in tags:
        if tag == 'masculine':
            gender_tags.append('m')
        elif tag == 'feminine':
            gender_tags.append('f')
        elif tag == 'by-personal-gender':
            continue  # Remove this tag
        else:
            result.append(tag)

    # Gender tags first (m before f), then others
    gender_tags.sort(key=lambda x: 0 if x == 'm' else 1)
    return gender_tags + result

def is_sense_obsolete_or_archaic(sense: dict, lang_code: str = 'fr') -> bool:
    """Return True if a sense is obsolete or archaic (preserving active regional ES usages like vosotros)."""
    gloss_lower = ((sense.get('glosses') or [''])[0] or '').lower()
    raw_tags = sense.get('tags', [])
    tags_lower = [t.lower() for t in raw_tags]
    if 'obsolete' in tags_lower or 'obsolete' in gloss_lower:
        return True
    if 'archaic' in tags_lower or 'archaic' in gloss_lower:
        if lang_code == 'es' and (set(raw_tags) & ES_MODERN_REGIONAL_TAGS):
            return False
        return True
    return False


def detect_es_noun_gender(entry: dict):
    """Detect Spanish noun gender ('m' or 'f'); omit for dual-gender nouns (mfbysense, mf, etc.)."""
    for ht in entry.get('head_templates', []):
        if ht.get('name') in ('es-noun', 'es-proper noun'):
            g = (ht.get('args', {}).get('1') or '').strip()
            if not g:
                continue
            base_g = g.split('<', 1)[0].strip()
            if base_g in ('m', 'm-p'):
                return 'm'
            if base_g in ('f', 'f-p'):
                return 'f'
            if any(k in base_g for k in ('mf', 'fm', 'm,f', 'f,m', 'gneut')):
                return None

    senses = entry.get('senses', [])
    if senses:
        stags = set(senses[0].get('tags', []))
        if 'masculine' in stags and 'feminine' not in stags:
            return 'm'
        if 'feminine' in stags and 'masculine' not in stags:
            return 'f'
        if 'masculine' in stags and 'feminine' in stags:
            return None

    all_cats = [c.lower() for c in entry.get('categories', [])]
    for s in senses:
        all_cats.extend(c.lower() for c in s.get('categories', []))
    has_m = any('spanish masculine nouns' in c for c in all_cats)
    has_f = any('spanish feminine nouns' in c for c in all_cats)
    has_both = any('multiple genders' in c or 'by sense' in c for c in all_cats)
    if has_m and not has_f and not has_both:
        return 'm'
    if has_f and not has_m and not has_both:
        return 'f'
    return None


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


def simplify_entry(entry: dict, lang_code: str = 'fr') -> dict:
    """Extract only the fields we need for the dictionary."""
    result = {
        'word': entry.get('word'),
        'pos': entry.get('pos'),
    }

    # Senses (definitions)
    keep_fo_senses = entry.get('pos') in ('det', 'pron', 'article', 'contraction')
    raw_senses = entry.get('senses', [])
    has_non_fo = any('form-of' not in s.get('tags', []) for s in raw_senses)
    senses = []
    for sense in raw_senses:
        # Skip Louisiana-specific definitions
        if 'Louisiana' in sense.get('tags', []):
            continue
        # Skip obsolete/archaic senses
        if is_sense_obsolete_or_archaic(sense, lang_code):
            continue
        # For Spanish mixed entries (e.g. carretera = "road, highway" + "female equivalent of carretero"),
        # drop redundant form-of senses while keeping all real definitions.
        if lang_code == 'es' and not keep_fo_senses and has_non_fo and 'form-of' in sense.get('tags', []):
            continue
        s = {}
        if 'glosses' in sense:
            s['gloss'] = sense['glosses'][0] if sense['glosses'] else None
        if 'tags' in sense:
            tags = [t for t in sense['tags'] if t != 'Louisiana']
            tags = normalize_tags(tags)
            if tags:
                s['tags'] = tags
        if 'examples' in sense:
            examples = []
            for ex in sense['examples'][:2]:  # Limit to 2 examples
                e = {'text': ex.get('text')}
                if 'english' in ex:
                    e['en'] = ex['english']
                elif 'translation' in ex:
                    e['en'] = ex['translation']
                if e.get('text'):
                    examples.append(e)
            if examples:
                s['examples'] = examples
        if s.get('gloss'):
            senses.append(s)

    if senses:
        result['senses'] = senses

    # Pronunciation (IPA only, skip audio for now)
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
            # Store additional distinct regional recordings only (e.g., QC, CH alongside FR)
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
    if entry.get('pos') in ('verb', 'adj', 'noun') and 'forms' in entry:
        skip_tags = {'table-tags', 'inflection-template', 'multiword-construction'}
        if lang_code == 'es':
            skip_tags |= {'combined-form', 'class', 'error-unrecognized-form', 'obsolete'}
        forms = []
        for form in entry['forms']:
            if 'form' in form:
                tags = form.get('tags', [])
                if any(t in skip_tags for t in tags):
                    continue
                f = {'form': form['form']}
                if tags:
                    f['tags'] = normalize_tags(tags)
                if 'ipa' in form:
                    f['ipa'] = form['ipa']
                forms.append(f)
        # For Spanish single-word non-reflexive verbs with an embedded reflexive
        # table (e.g. estar, ir, llamar, acordar), split the reflexive table off
        # cleanly so base verbs stay clean and reflexive -se entries can reuse it.
        if lang_code == 'es' and entry.get('pos') == 'verb':
            word_lower = (entry.get('word') or '').lower()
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

    # Gender for nouns
    if entry.get('pos') == 'noun':
        if lang_code == 'es':
            g = detect_es_noun_gender(entry)
            if g:
                result['gender'] = g
        else:
            for cat in entry.get('categories', []):
                if 'masculine' in cat.lower():
                    result['gender'] = 'm'
                    break
                elif 'feminine' in cat.lower():
                    result['gender'] = 'f'
                    break

    # Auxiliary and irregularity for verbs
    if entry.get('pos') == 'verb':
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

    # Group entries by word
    words = defaultdict(list)
    count = 0

    # Spanish reflexive -se metadata caches (populated only for lang_code == 'es')
    es_se_cache = {}          # se_word -> {'ipa', 'audio', 'ra', 'forms'}
    es_base_refl_clitics = {} # base_word -> clitics dict from combined-form

    keep_form_of_pos = ('det', 'pron', 'article', 'contraction') if lang_code == 'es' else ('det', 'pron')

    with open(input_path, 'r', encoding='utf-8') as f:
        for line in f:
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue

            raw_word = entry.get('word', '')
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

            # Skip character entries
            if entry.get('pos') == 'character':
                continue

            # Skip entries where all senses are abbreviations
            senses = entry.get('senses', [])
            if senses and all('abbreviation' in ((s.get('glosses') or [''])[0] or '').lower() for s in senses):
                continue

            # Skip entries where all senses are obsolete or archaic
            if senses and all(is_sense_obsolete_or_archaic(s, lang_code) for s in senses):
                continue

            # Skip "form-of" entries (e.g., "vis" as verb form of vivre)
            # These just say "inflection of X" rather than actual definitions
            # But keep form-of for essential function words (det, pron, plus article/contraction for es).
            # For Spanish, only skip when ALL senses are form-of (rescuing mixed entries like
            # música, carretera, mayor, paraguas, nevera, muñeca that have both real + form-of senses).
            pos = entry.get('pos', '')
            if pos not in keep_form_of_pos:
                if lang_code == 'es':
                    non_fo_senses = [
                        s for s in senses
                        if 'form-of' not in s.get('tags', [])
                        and not is_sense_obsolete_or_archaic(s, lang_code)
                    ]
                    if pos == 'verb':
                        non_fo_senses = [
                            s for s in non_fo_senses
                            if not ((s.get('glosses') or [''])[0] or '').lower().startswith('only used in ')
                        ]
                    is_form_of = bool(senses) and len(non_fo_senses) == 0
                else:
                    is_form_of = any('form-of' in sense.get('tags', []) for sense in senses)
                if is_form_of:
                    # Cache Spanish reflexive -se form-of entries (e.g. llamarse, irse, levantarse)
                    # so we can synthesize first-class reflexive entries with base verb senses.
                    if (lang_code == 'es' and pos == 'verb' and ' ' not in word
                            and word.endswith('se') and len(word) >= 4
                            and word not in es_se_cache):
                        meta = simplify_entry(entry, lang_code)
                        es_se_cache[word] = {
                            k: meta[k] for k in ('ipa', 'audio', 'ra', 'forms') if k in meta
                        }
                    continue

            simplified = simplify_entry(entry, lang_code)
            if simplified.get('senses'):  # Only keep entries with definitions
                # Cache combined-form reflexive clitics for Spanish base verbs with reflexive senses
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
                        if 'tags' not in sense:
                            sense['tags'] = []
                        for tag in MISSING_OFFENSIVE_TAGS[word]:
                            if tag not in sense['tags']:
                                sense['tags'].append(tag)

                words[word].append(simplified)
                count += 1

            if count % 50000 == 0:
                print(f"  Processed {count:,} entries...")

    # Synthesize first-class Spanish reflexive -se verb entries (e.g. llamarse, irse,
    # levantarse, acordarse, sentarse, quedarse, ponerse, hacerse, darse, sentirse)
    # from base verbs that carry reflexive senses in Wiktionary.
    if lang_code == 'es':
        synth_count = 0
        for base_word in list(words.keys()):
            if ' ' in base_word or base_word.endswith('se'):
                continue
            for base_entry in words[base_word]:
                embedded_refl = base_entry.pop('_embedded_refl_forms', None)
                if base_entry.get('pos') != 'verb':
                    continue
                refl_senses = [
                    dict(s) for s in base_entry.get('senses', [])
                    if 'reflexive' in s.get('tags', []) or 'pronominal' in s.get('tags', [])
                ]
                if not refl_senses:
                    continue
                se_word = base_word + 'se'
                if any(e.get('pos') == 'verb' for e in words.get(se_word, [])):
                    continue

                cached = es_se_cache.get(se_word, {})
                se_forms = cached.get('forms') or embedded_refl
                if not se_forms and base_entry.get('forms'):
                    se_forms = synthesize_es_reflexive_forms(
                        se_word, base_entry['forms'], es_base_refl_clitics.get(base_word, {})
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
            print(f"  Synthesized {synth_count:,} Spanish reflexive -se verb entries")

        # Insert fallback entries for core words missing from upstream dump (e.g. pan = bread)
        for fallback_word, fallback_entry in MISSING_ES_ENTRIES.items():
            if not any(e.get('pos') == fallback_entry['pos'] for e in words.get(fallback_word, [])):
                words[fallback_word].insert(0, dict(fallback_entry))
                count += 1
                print(f"  Added fallback entry for missing core Spanish word: {fallback_word}")

    for entries in words.values():
        for e in entries:
            e.pop('_embedded_refl_forms', None)

    print(f"\nProcessed {count:,} entries into {len(words):,} unique words")

    # Post-pass: resolve lexical links (synonyms, antonyms, derived expressions, related)
    # strictly against words present in our final dictionary, keeping vulgar words out
    # of non-vulgar entries.
    valid_words = set(words.keys())
    vulgar_words = set()
    for w, entries in words.items():
        if lang_code == 'es':
            # In Spanish, everyday words like ir, dar, madre, negro, gato, leche have secondary
            # vulgar slang senses; only treat a word as vulgar if all senses are vulgar or its
            # primary entry's first sense is vulgar and it has no clean non-vulgar entry.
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
        else:
            for e in entries:
                for s in e.get('senses', []):
                    if set(s.get('tags', [])) & VULGAR_TAGS:
                        vulgar_words.add(w)
                        break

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

    # Order dictionary keys: frequency-ranked words first, then single words before
    # phrases (shorter before longer, then alphabetical) so autocomplete prioritizes
    # common vocabulary naturally.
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

    # Build output structure
    database = {
        'lang': lang_code,
        'version': '1.0',
        'entry_count': count,
        'word_count': len(ordered_words),
        'words': ordered_words
    }

    # Write output
    print(f"Writing to {output_path}...")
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
