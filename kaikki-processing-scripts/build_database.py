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

# Verified Lingua Libre / Wikimedia Commons speaker region cues
FR_SPEAKERS = (
    '-WikiLucas00-', '-LoquaxFR-', '-Poslovitch-', '-Lepticed7-',
    '-GrandCelinien-', '-Lyokoï-', '-Pamputt-', '-Mecanautes-',
    '-Bananax47-', '-Benoît Prieur-', '-Jérémy-', '-0x010C-',
    '-T. Le Berre-', '-Penegal-', '-Opsylac-',
)


def detect_audio_region(sound: dict):
    """Detect regional accent code ('FR', 'QC', 'CH') from Wikimedia/Lingua Libre metadata."""
    audio_name = sound.get('audio') or ''
    text = (sound.get('text') or '').lower()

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

def load_frequency_ranks(freq_path: Path) -> dict:
    """Load word frequency ranks (lower = more common), normalizing oe -> œ."""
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
                if 'oe' in word:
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

def simplify_entry(entry: dict) -> dict:
    """Extract only the fields we need for the dictionary."""
    result = {
        'word': entry.get('word'),
        'pos': entry.get('pos'),
    }

    # Senses (definitions)
    senses = []
    for sense in entry.get('senses', []):
        # Skip Louisiana-specific definitions
        if 'Louisiana' in sense.get('tags', []):
            continue
        # Skip obsolete/archaic senses
        tags_lower = [t.lower() for t in sense.get('tags', [])]
        glosses = sense.get('glosses') or ['']
        gloss_lower = (glosses[0] or '').lower()
        if 'obsolete' in tags_lower or 'obsolete' in gloss_lower:
            continue
        if 'archaic' in tags_lower or 'archaic' in gloss_lower:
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

    # Audio URLs: pick primary (prefer FR) + optional extra regional accents (QC, CH)
    regional_urls = {}
    fallback_audio = None
    for sound in entry.get('sounds', []):
        url = sound.get('mp3_url')
        if not url:
            continue
        if fallback_audio is None:
            fallback_audio = url
        reg = detect_audio_region(sound)
        if reg and reg not in regional_urls:
            regional_urls[reg] = url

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
        forms = []
        for form in entry['forms']:
            if 'form' in form:
                # Skip meta entries
                tags = form.get('tags', [])
                if any(t in tags for t in ['table-tags', 'inflection-template']):
                    continue
                if 'multiword-construction' in tags:
                    continue
                f = {'form': form['form']}
                if tags:
                    f['tags'] = normalize_tags(tags)
                if 'ipa' in form:
                    f['ipa'] = form['ipa']
                forms.append(f)
        if forms:
            result['forms'] = forms

    # Gender for nouns
    if entry.get('pos') == 'noun':
        for cat in entry.get('categories', []):
            if 'masculine' in cat.lower():
                result['gender'] = 'm'
                break
            elif 'feminine' in cat.lower():
                result['gender'] = 'f'
                break

    # Auxiliary and irregularity for verbs
    if entry.get('pos') == 'verb':
        for cat in entry.get('categories', []):
            if 'verbs taking être as auxiliary' in cat.lower():
                result['aux'] = 'être'
            if cat == 'French irregular verbs':
                result['irregular'] = True

    return result

def build_database(input_path: Path, output_path: Path, lang_code: str, freq_path: Path = None):
    """Build dictionary database from extracted JSONL."""

    print(f"Building database from {input_path}...")
    freq_ranks = load_frequency_ranks(freq_path)
    if freq_ranks:
        print(f"  Loaded {len(freq_ranks):,} frequency ranks from {freq_path.name}")

    # Group entries by word
    words = defaultdict(list)
    count = 0

    with open(input_path, 'r', encoding='utf-8') as f:
        for line in f:
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue

            word = entry.get('word', '').lower()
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
            def is_obsolete_or_archaic(sense):
                gloss = ((sense.get('glosses') or [''])[0] or '').lower()
                tags = [t.lower() for t in sense.get('tags', [])]
                return 'obsolete' in gloss or 'obsolete' in tags or 'archaic' in gloss or 'archaic' in tags
            if senses and all(is_obsolete_or_archaic(s) for s in senses):
                continue

            # Skip "form-of" entries (e.g., "vis" as verb form of vivre)
            # These just say "inflection of X" rather than actual definitions
            # But keep form-of for determiners and pronouns (vos, mes, ceux, etc.)
            pos = entry.get('pos', '')
            if pos not in ('det', 'pron'):
                is_form_of = False
                for sense in entry.get('senses', []):
                    if 'form-of' in sense.get('tags', []):
                        is_form_of = True
                        break
                if is_form_of:
                    continue

            simplified = simplify_entry(entry)
            if simplified.get('senses'):  # Only keep entries with definitions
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

    print(f"\nProcessed {count:,} entries into {len(words):,} unique words")

    # Post-pass: resolve lexical links (synonyms, antonyms, derived expressions, related)
    # strictly against words present in our final dictionary, keeping vulgar words out
    # of non-vulgar entries.
    valid_words = set(words.keys())
    vulgar_words = set()
    for w, entries in words.items():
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
    if args.freq_list is None and args.lang_code == 'fr':
        default_freq = repo_root / 'french_10k_cleaned.tsv'
        if default_freq.exists():
            args.freq_list = default_freq

    if not args.input.exists():
        print(f"Error: Input file not found: {args.input}", file=sys.stderr)
        print(f"Run extract_language.py {args.lang_code} first", file=sys.stderr)
        sys.exit(1)

    build_database(args.input, args.output, args.lang_code, args.freq_list)

if __name__ == '__main__':
    main()
