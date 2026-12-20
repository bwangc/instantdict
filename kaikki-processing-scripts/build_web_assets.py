#!/usr/bin/env python3
"""
Unified build script that generates all compressed web assets in web/data/
from extracted language JSONL (Pipeline Truth Contract v2).

Outputs (for lang=fr):
  - web/data/fr-dict.json.gz       Full dictionary, frequency-ordered (schema_version=2, data_version)
  - web/data/fr-forms.json.gz      Full inflected forms -> lemmas (verb/adj/noun)
  - web/data/fr-form-audio.json.gz Homograph-safe audio URLs keyed by "lemma|pos|form"
  - web/data/fr-10k.json.gz        Top 10k frequency subset for instant startup (schema_version=2)
  - web/data/fr-10k-forms.json.gz  Inflected forms for the 10k subset
  - web/data/en-fr.json.gz         English -> French reverse index
  - web/data/manifest.json         Versioned asset manifest with sha256 hashes & byte sizes

Usage:
    python3 kaikki-processing-scripts/build_web_assets.py fr
    python3 kaikki-processing-scripts/build_web_assets.py es
    python3 kaikki-processing-scripts/build_web_assets.py fr --skip-db
"""

import argparse
import gzip
import hashlib
import json
import re
import sys
import unicodedata
from pathlib import Path

SCRIPT_DIR = Path(__file__).parent
REPO_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

import build_database
import build_en_fr_index

SCHEMA_VERSION = 2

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


def sha256_short(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()[:8]


def file_hash_and_size(path: Path) -> tuple:
    raw = path.read_bytes()
    return sha256_short(raw), len(raw)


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


_ARTICLE_AUDIO_RE = re.compile(r'(?:^|[/-])(?:Fr-)?(?:un|une|le|la|les|el|los|las)_', re.IGNORECASE)


def _pick_primary_audio(sounds: list, lang_code: str, pos: str = ''):
    """Select the preferred regional primary MP3 URL from a Wiktionary sounds array."""
    regional_urls = {}
    fallback = None
    for sound in sounds or []:
        url = sound.get('mp3_url')
        if not url:
            continue
        # Never attach noun-article recordings (e.g. Fr-un_livre.ogg) to verb forms
        if pos == 'verb' and _ARTICLE_AUDIO_RE.search(url.rsplit('/', 1)[-1]):
            continue
        if fallback is None:
            fallback = url
        reg = build_database.detect_audio_region(sound, lang_code)
        if reg and reg not in regional_urls:
            regional_urls[reg] = url
    if lang_code == 'es':
        return regional_urls.get('ES') or regional_urls.get('MX') or fallback
    return regional_urls.get('FR') or fallback


def build_form_audio_index(jsonl_path: Path, full_dict_words: dict, lang_code: str = 'fr') -> dict:
    """Build homograph-safe inflected-form audio map keyed by 'lemma|pos|form'.

    ONLY attaches audio from:
      1. Wiktionary `form-of` entries whose `form_of` target lemma & POS match an actual
         inflected form in `full_dict_words` (e.g., `vais` [verb, form_of=aller] -> `aller|verb|vais`).
      2. A lemma entry's own `forms[]` item carrying an explicit `mp3_url`.

    NEVER borrows audio from unrelated homographs (e.g. noun `couvent`, `président`, `fils`).
    """
    valid_triples = set()
    for lemma, entries in full_dict_words.items():
        for entry in entries:
            pos = entry.get('pos')
            if pos in ('verb', 'adj', 'noun') and 'forms' in entry:
                for fm in entry['forms']:
                    fstr = (fm.get('form') or '').lower().strip()
                    if fstr and fstr != '-':
                        valid_triples.add((lemma, pos, fstr))

    form_audio = {}
    with open(jsonl_path, 'r', encoding='utf-8') as f:
        for line in f:
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue

            word = unicodedata.normalize('NFC', entry.get('word') or '').lower().strip()
            pos = entry.get('pos')
            if not word or pos not in ('verb', 'adj', 'noun'):
                continue

            # Case 1: Explicit mp3_url directly on a lemma's own form item
            for fm in entry.get('forms', []):
                mp3 = fm.get('mp3_url')
                if not mp3:
                    continue
                fstr = unicodedata.normalize('NFC', fm.get('form') or '').lower().strip()
                if (word, pos, fstr) in valid_triples:
                    key = f'{word}|{pos}|{fstr}'
                    if key not in form_audio:
                        form_audio[key] = mp3

            # Case 2: Explicit Wiktionary form-of entry carrying its own verified audio
            sounds = entry.get('sounds', [])
            if not sounds:
                continue
            primary_url = _pick_primary_audio(sounds, lang_code, pos=pos)
            if not primary_url:
                continue

            for sense in entry.get('senses', []):
                if 'form-of' not in sense.get('tags', []):
                    continue
                for fo in sense.get('form_of') or []:
                    target = unicodedata.normalize('NFC', (fo.get('word') or '')).lower().strip()
                    if not target:
                        continue
                    if (target, pos, word) in valid_triples:
                        key = f'{target}|{pos}|{word}'
                        if key not in form_audio:
                            form_audio[key] = primary_url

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
                w = unicodedata.normalize('NFC', parts[1]).lower()
                if w not in seen:
                    seen.add(w)
                    freq_words.append(w)
                if lang_code == 'fr' and 'oe' in w:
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
        'schema_version': SCHEMA_VERSION,
        'version': full_dict.get('version', '2.0'),
        'data_version': full_dict.get('data_version'),
        'word_count': len(words_10k),
        'words': words_10k,
    }


def update_manifest(web_data_dir: Path, lang: str, data_version: str, asset_paths: dict):
    """Write/update web/data/manifest.json with schema_version=2 and per-file sha256 hashes."""
    manifest_path = web_data_dir / 'manifest.json'
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
        except Exception:
            manifest = {}
    else:
        manifest = {}

    manifest['schema_version'] = SCHEMA_VERSION

    files_meta = {}
    for key, abs_path in asset_paths.items():
        if not abs_path or not abs_path.exists():
            continue
        h, size = file_hash_and_size(abs_path)
        files_meta[key] = {
            'path': f'data/{abs_path.name}',
            'hash': h,
            'bytes': size,
        }

    combined_seed = '|'.join(f"{k}:{v['hash']}" for k, v in sorted(files_meta.items())).encode('utf-8')
    lang_version = sha256_short(combined_seed)

    manifest[lang] = {
        'version': lang_version,
        'data_version': data_version,
        'files': files_meta,
    }

    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + '\n',
        encoding='utf-8',
    )
    print(f"Updated {manifest_path.relative_to(REPO_ROOT)} ({lang} version={lang_version}, {len(files_meta)} files)")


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

    # Stamp schema_version=2 and deterministic 8-char content hash data_version
    words_bytes = json.dumps(full_dict['words'], ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    data_version = sha256_short(words_bytes)
    full_dict['schema_version'] = SCHEMA_VERSION
    full_dict['version'] = '2.0'
    full_dict['data_version'] = data_version

    asset_paths = {}

    # 1. Full compressed dictionary
    dict_gz_path = web_data_dir / f'{lang}-dict.json.gz'
    kb = write_json_gz(dict_gz_path, full_dict)
    asset_paths['dict'] = dict_gz_path
    print(f"Wrote {dict_gz_path.relative_to(REPO_ROOT)} ({full_dict['word_count']:,} words, {kb / 1024:.2f} MB, v={data_version})")

    # 2. Full forms index
    full_forms = build_forms_index(full_dict['words'])
    forms_gz_path = web_data_dir / f'{lang}-forms.json.gz'
    kb = write_json_gz(forms_gz_path, full_forms)
    asset_paths['forms'] = forms_gz_path
    print(f"Wrote {forms_gz_path.relative_to(REPO_ROOT)} ({len(full_forms['forms']):,} forms, {kb / 1024:.2f} MB)")

    # 3. Homograph-safe form audio index (keyed by lemma|pos|form)
    audio_gz_path = web_data_dir / f'{lang}-form-audio.json.gz'
    if jsonl_path.exists():
        form_audio = build_form_audio_index(jsonl_path, full_dict['words'], lang)
        kb = write_json_gz(audio_gz_path, form_audio)
        asset_paths['formAudio'] = audio_gz_path
        print(f"Wrote {audio_gz_path.relative_to(REPO_ROOT)} ({len(form_audio):,} clips, {kb:.1f} KB)")
    else:
        print(f"Warning: {jsonl_path} missing; skipping form-audio rebuild.")

    # 4. 10k fast-startup subset + 10k forms index
    if freq_path and freq_path.exists():
        dict_10k = build_10k_subset(full_dict, freq_path, lang)
        dict_10k_gz = web_data_dir / f'{lang}-10k.json.gz'
        kb = write_json_gz(dict_10k_gz, dict_10k)
        asset_paths['dict10k'] = dict_10k_gz
        print(f"Wrote {dict_10k_gz.relative_to(REPO_ROOT)} ({dict_10k['word_count']:,} words, {kb / 1024:.2f} MB)")

        forms_10k = build_forms_index(dict_10k['words'])
        forms_10k_gz = web_data_dir / f'{lang}-10k-forms.json.gz'
        kb = write_json_gz(forms_10k_gz, forms_10k)
        asset_paths['forms10k'] = forms_10k_gz
        print(f"Wrote {forms_10k_gz.relative_to(REPO_ROOT)} ({len(forms_10k['forms']):,} forms, {kb:.1f} KB)")

    # 5. EN -> <lang> reverse index
    if lang in ('fr', 'es'):
        print(f"\nRebuilding EN->{lang.upper()} reverse index...")
        rev_path = build_en_fr_index.main(lang)
        asset_paths['reverse'] = rev_path

    # 6. Update web/data/manifest.json
    update_manifest(web_data_dir, lang, data_version, asset_paths)


if __name__ == '__main__':
    main()
