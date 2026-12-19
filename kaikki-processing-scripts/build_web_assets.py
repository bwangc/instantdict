#!/usr/bin/env python3
"""
Unified build script that generates all compressed web assets in web/data/
from extracted language JSONL (e.g., data/fr.jsonl).

Outputs (for lang=fr):
  - web/data/fr-dict.json.gz       Full dictionary, frequency-ordered
  - web/data/fr-forms.json.gz      Full inflected forms -> lemmas (verb/adj/noun)
  - web/data/fr-form-audio.json.gz Audio URLs for inflected forms (from raw JSONL)
  - web/data/fr-10k.json.gz        Top 10k frequency subset for instant startup
  - web/data/fr-10k-forms.json.gz  Inflected forms for the 10k subset
  - web/data/en-fr.json.gz         English -> French reverse index (for fr)

Usage:
    python3 kaikki-processing-scripts/build_web_assets.py fr
    python3 kaikki-processing-scripts/build_web_assets.py fr --skip-db
"""

import argparse
import gzip
import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).parent
REPO_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

import build_database
import build_en_fr_index

FREQ_FILES = {
    'fr': 'french_10k_cleaned.tsv',
    'es': 'spanish_10k_cleaned.tsv',
}

COMMON_ES_REFLEXIVE_VERBS = (
    'llamarse', 'irse', 'levantarse', 'acordarse', 'sentarse', 'quedarse',
    'ponerse', 'hacerse', 'darse', 'sentirse', 'dormirse', 'olvidarse',
    'casarse', 'ducharse', 'vestirse', 'despertarse', 'acostarse', 'bañarse',
    'lavarse', 'reírse', 'preocuparse', 'divertirse', 'encontrarse', 'parecerse',
    'atreverse', 'enterarse', 'quejarse', 'arrepentirse',
)


def write_json_gz(path: Path, data: dict) -> float:
    """Write compact UTF-8 JSON gzipped with deterministic mtime=0."""
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    with open(path, 'wb') as raw_f:
        with gzip.GzipFile(filename='', mode='wb', fileobj=raw_f, compresslevel=9, mtime=0) as gz:
            gz.write(raw)
    return path.stat().st_size / 1024


def build_forms_index(words: dict) -> dict:
    """Build inflected form -> [lemma, ...] index for verbs, adjectives, and nouns.

    Preserves the key order of `words` (frequency-ordered), so more common lemmas
    appear first when a form is ambiguous (e.g. suis -> ['être', 'suivre']).
    """
    forms = {}
    for word, entries in words.items():
        for entry in entries:
            if entry.get('pos') in ('verb', 'adj', 'noun') and 'forms' in entry:
                for form_data in entry['forms']:
                    form = (form_data.get('form') or '').lower().strip()
                    if not form or form == word or form == '-':
                        continue
                    # Filter single-letter junk forms except "a" (avoir)
                    if len(form) == 1 and form != 'a':
                        continue
                    lemma_list = forms.setdefault(form, [])
                    if word not in lemma_list:
                        lemma_list.append(word)
    return {'forms': forms}


def build_form_audio_index(jsonl_path: Path, valid_forms: set) -> dict:
    """Extract first MP3 audio URL per inflected form from extracted JSONL."""
    form_audio = {}
    with open(jsonl_path, 'r', encoding='utf-8') as f:
        for line in f:
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue
            word = (entry.get('word') or '').lower()
            if not word or word not in valid_forms or word in form_audio:
                continue
            for sound in entry.get('sounds', []):
                if 'mp3_url' in sound:
                    form_audio[word] = sound['mp3_url']
                    break
    return form_audio


def build_10k_subset(full_dict: dict, freq_path: Path, lang_code: str = 'fr') -> dict:
    """Extract top-10k frequency subset (plus s'en verbs for fr / reflexive -se verbs for es)."""
    freq_words = []
    seen = set()
    with open(freq_path, 'r', encoding='utf-8') as f:
        next(f, None)
        for line in f:
            parts = line.strip().split('\t')
            if len(parts) >= 2:
                w = parts[1].lower()
                if w not in seen:
                    seen.add(w)
                    freq_words.append(w)
                if 'oe' in w:
                    lig = w.replace('oe', 'œ')
                    if lig not in seen:
                        seen.add(lig)
                        freq_words.append(lig)

    all_words = full_dict['words']
    words_10k = {}
    for w in freq_words:
        if w in all_words:
            words_10k[w] = all_words[w]

    if lang_code == 'fr':
        # Include s'en [verb] entries when base verb is in 10k
        for w, entries in all_words.items():
            if w.startswith("s'en ") and w not in words_10k:
                parts = w.split()
                if len(parts) >= 2 and parts[1] in words_10k:
                    words_10k[w] = entries
    elif lang_code == 'es':
        # Include common reflexive -se verbs (and any -se verb whose base verb is in 10k)
        for w in COMMON_ES_REFLEXIVE_VERBS:
            if w in all_words and w not in words_10k:
                words_10k[w] = all_words[w]
        for w, entries in all_words.items():
            if (w not in words_10k and ' ' not in w and w.endswith('se')
                    and len(w) >= 4 and w[:-2] in words_10k
                    and any(e.get('pos') == 'verb' for e in entries)):
                words_10k[w] = entries

    return {
        'lang': full_dict.get('lang', lang_code),
        'version': full_dict.get('version', '1.0'),
        'word_count': len(words_10k),
        'words': words_10k,
    }


def main():
    parser = argparse.ArgumentParser(description='Build all compressed web dictionary assets')
    parser.add_argument('lang_code', nargs='?', default='fr', help='Language code (default: fr)')
    parser.add_argument('--skip-db', action='store_true',
                        help='Reuse existing data/<lang>-dict.json instead of rebuilding from JSONL')
    args = parser.parse_args()

    lang = args.lang_code
    data_dir = REPO_ROOT / 'data'
    web_data_dir = REPO_ROOT / 'web' / 'data'
    jsonl_path = data_dir / f'{lang}.jsonl'
    dict_json_path = data_dir / f'{lang}-dict.json'
    freq_name = FREQ_FILES.get(lang)
    freq_path = (REPO_ROOT / freq_name) if freq_name else None

    if args.skip_db and dict_json_path.exists():
        print(f"Loading existing {dict_json_path}...")
        with open(dict_json_path, 'r', encoding='utf-8') as f:
            full_dict = json.load(f)
    else:
        if not jsonl_path.exists():
            print(f"Error: {jsonl_path} not found. Run extract_language.py {lang} first.", file=sys.stderr)
            sys.exit(1)
        full_dict = build_database.build_database(jsonl_path, dict_json_path, lang, freq_path)

    # 1. Full compressed dictionary
    dict_gz_path = web_data_dir / f'{lang}-dict.json.gz'
    kb = write_json_gz(dict_gz_path, full_dict)
    print(f"Wrote {dict_gz_path.relative_to(REPO_ROOT)} ({full_dict['word_count']:,} words, {kb / 1024:.2f} MB)")

    # 2. Full forms index
    full_forms = build_forms_index(full_dict['words'])
    forms_gz_path = web_data_dir / f'{lang}-forms.json.gz'
    kb = write_json_gz(forms_gz_path, full_forms)
    print(f"Wrote {forms_gz_path.relative_to(REPO_ROOT)} ({len(full_forms['forms']):,} forms, {kb / 1024:.2f} MB)")

    # 3. Form audio index (gzipped)
    if jsonl_path.exists():
        form_audio = build_form_audio_index(jsonl_path, set(full_forms['forms'].keys()))
        audio_gz_path = web_data_dir / f'{lang}-form-audio.json.gz'
        kb = write_json_gz(audio_gz_path, form_audio)
        print(f"Wrote {audio_gz_path.relative_to(REPO_ROOT)} ({len(form_audio):,} clips, {kb:.1f} KB)")
    else:
        print(f"Warning: {jsonl_path} missing; skipping form-audio rebuild.")

    # 4. 10k fast-startup subset + 10k forms index
    if freq_path and freq_path.exists():
        dict_10k = build_10k_subset(full_dict, freq_path, lang)
        dict_10k_gz = web_data_dir / f'{lang}-10k.json.gz'
        kb = write_json_gz(dict_10k_gz, dict_10k)
        print(f"Wrote {dict_10k_gz.relative_to(REPO_ROOT)} ({dict_10k['word_count']:,} words, {kb / 1024:.2f} MB)")

        forms_10k = build_forms_index(dict_10k['words'])
        forms_10k_gz = web_data_dir / f'{lang}-10k-forms.json.gz'
        kb = write_json_gz(forms_10k_gz, forms_10k)
        print(f"Wrote {forms_10k_gz.relative_to(REPO_ROOT)} ({len(forms_10k['forms']):,} forms, {kb:.1f} KB)")

    # 5. EN -> <lang> reverse index
    if lang in ('fr', 'es'):
        print(f"\nRebuilding EN->{lang.upper()} reverse index...")
        build_en_fr_index.main(lang)


if __name__ == '__main__':
    main()
