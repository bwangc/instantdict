#!/usr/bin/env python3
"""
Test suite for EN→ES reverse index quality and Spanish dictionary integrity.

Mirrors test_en_fr.py and validates Spanish-specific quality invariants:
noise filtering, core base verbs (including ser/estar, tener/haber, saber/conocer),
common vocabulary, categories, polysemous words, vulgar filtering, and zero junk.

Run: python3 kaikki-processing-scripts/test_en_es.py
"""

import json
import gzip
import re
import unicodedata
from pathlib import Path


def load_data():
    """Load EN→ES index, Spanish frequency list, and dictionary assets."""
    base_dir = Path(__file__).parent.parent

    with gzip.open(base_dir / 'web/data/en-es.json.gz', 'rt', encoding='utf-8') as f:
        index = json.load(f)

    freq = set()
    with open(base_dir / 'spanish_10k_cleaned.tsv', 'r', encoding='utf-8') as f:
        next(f)
        for line in f:
            parts = line.strip().split('\t')
            if len(parts) >= 2:
                freq.add(parts[1].lower())

    return index, freq, base_dir


def test_noise_words_removed(index):
    """Verify that common English function/explanatory words are not indexed."""
    noise_words = [
        'did', 'does', 'has', 'is', 'are', 'was', 'were',
        'whether', 'usually', 'often', 'especially', 'particularly',
    ]

    failures = []
    for word in noise_words:
        if word in index:
            failures.append(f"{word}: should be filtered, got {index[word][:3]}")

    return "noise_words_removed", len(noise_words) - len(failures), len(noise_words), failures


def test_base_verbs_work(index):
    """Verify that base English verb forms return core Spanish translations in top 3."""
    expected = {
        'be': ['ser', 'estar'],
        'have': ['tener', 'haber'],
        'go': ['ir'],
        'do': ['hacer'],
        'make': ['hacer'],
        'speak': ['hablar'],
        'eat': ['comer'],
        'know': ['saber', 'conocer'],
        'want': ['querer'],
        'come': ['venir'],
        'see': ['ver'],
        'give': ['dar'],
        'take': ['tomar'],
        'say': ['decir'],
        'live': ['vivir'],
        'think': ['pensar'],
    }

    failures = []
    passed = 0
    total = sum(len(v) for v in expected.values())
    for en, es_list in expected.items():
        results = index.get(en, [])
        for es in es_list:
            if not results:
                failures.append(f"{en}: no results (expected '{es}')")
            elif es not in results[:3]:
                failures.append(f"{en}: expected '{es}' in top 3, got {results[:3]}")
            else:
                passed += 1

    return "base_verbs_work", passed, total, failures


def test_common_words_have_results(index):
    """Verify that 100+ common English words return results."""
    common = '''
    hello goodbye yes no please thank sorry good bad big small new old
    beautiful ugly hot cold fast slow easy hard happy sad man woman child
    mother father brother sister family friend house room door window table
    chair bed book water food bread milk coffee tea car bus train plane boat
    road street city country school hospital money work time day night week
    month year sun moon star rain fire speak eat drink sleep run walk talk
    see hear think know want love help give take make go find lose win buy
    sell open close start stop read write learn teach ask answer
    '''.split()

    failures = []
    for word in common:
        if word not in index or not index[word]:
            failures.append(f"{word}: no results")

    return "common_words_have_results", len(common) - len(failures), len(common), failures


def test_top_result_quality(index, freq):
    """Check that top results are common Spanish words (in freq list or common in top 3)."""
    common = '''
    hello goodbye good bad big small new old beautiful hot cold fast slow
    easy hard happy sad man woman child mother father house room door window
    table chair water food bread milk cat dog black white car train city
    country school money work time day night sun moon fire speak eat drink
    sleep run walk see hear think know want love help give take make go
    find buy open close start stop read write music
    '''.split()

    failures = []
    for word in common:
        results = index.get(word, [])
        if not results:
            failures.append(f"{word}: no results")
            continue

        top1 = results[0]
        is_ok = (
            top1 in freq or
            any(part in freq for part in top1.split()) or
            top1.lower() == word.lower()
        )
        has_common_in_top3 = any(r in freq for r in results[:3])

        if not is_ok and not has_common_in_top3:
            failures.append(f"{word}: top result '{top1}' is rare, no common in top 3: {results[:3]}")

    return "top_result_quality", len(common) - len(failures), len(common), failures


def test_conjugated_forms_filtered(index):
    """Check that problematic English conjugated auxiliary forms are filtered."""
    must_be_filtered = ['does', 'has', 'did', 'was', 'were']

    failures = []
    for conj in must_be_filtered:
        results = index.get(conj, [])
        if results:
            failures.append(f"{conj}: should be filtered, got {results[:3]}")

    passed = len(must_be_filtered) - len(failures)
    return "conjugated_forms_filtered", passed, len(must_be_filtered), failures


def test_word_categories(index):
    """Check that common word categories return accurate core translations."""
    categories = {
        'numbers': ['one', 'two', 'three', 'four', 'five', 'eight', 'ten', 'hundred'],
        'days': ['monday', 'tuesday', 'wednesday', 'friday', 'sunday'],
        'months': ['january', 'march', 'may', 'july', 'december'],
        'colors': ['red', 'blue', 'green', 'yellow', 'black', 'white', 'gray', 'grey'],
        'body': ['head', 'eye', 'ear', 'nose', 'mouth', 'hand', 'foot'],
        'family': ['mother', 'father', 'brother', 'sister', 'son', 'daughter'],
        'food': ['bread', 'milk', 'water', 'egg', 'cheese', 'apple', 'coffee', 'tea'],
        'time_adverbs': ['today', 'tomorrow', 'yesterday', 'always', 'never', 'now', 'soon'],
        'questions': ['who', 'what', 'which', 'where', 'when', 'why', 'how'],
    }
    spot_checks = {
        'eight': 'ocho',
        'black': 'negro',
        'gray': 'gris',
        'grey': 'gris',
        'mother': 'madre',
        'bread': 'pan',
        'milk': 'leche',
        'egg': 'huevo',
        'cat': 'gato',
    }

    failures = []
    total = 0
    passed = 0

    for category, words in categories.items():
        for word in words:
            total += 1
            results = index.get(word, [])
            if not results:
                failures.append(f"{word} ({category}): no results")
            else:
                passed += 1

    for en, es in spot_checks.items():
        total += 1
        results = index.get(en, [])
        if es not in results[:3]:
            failures.append(f"{en}: expected '{es}' in top 3, got {results[:3]}")
        else:
            passed += 1

    return "word_categories", passed, total, failures


def test_polysemous_words(index):
    """Check words with multiple meanings return the key translation in top 5."""
    polysemous = [
        ('bear', 'oso', 'animal meaning'),
        ('field', 'campo', 'general meaning'),
        ('watch', 'reloj', 'noun meaning'),
        ('light', 'luz', 'noun meaning'),
        ('bark', 'ladrar', 'dog sound'),
        ('spring', 'primavera', 'season'),
        ('bat', 'murciélago', 'animal'),
        ('rock', 'roca', 'stone'),
        ('match', 'cerilla', 'fire starter'),
        ('ring', 'anillo', 'jewelry'),
    ]

    failures = []
    for en_word, expected, desc in polysemous:
        results = index.get(en_word, [])
        if not results:
            failures.append(f"{en_word}: no results (expected '{expected}' for {desc})")
        elif expected not in results[:5]:
            failures.append(f"{en_word}: '{expected}' not in top 5 for {desc}, got {results[:5]}")

    return "polysemous_words", len(polysemous) - len(failures), len(polysemous), failures


def test_vulgar_filtering(index):
    """Verify vulgar words stay out of normal queries while vulgar queries still work."""
    strictly_vulgar = {'puta', 'mierda', 'joder', 'cagar', 'culo', 'coño'}
    clean_checks = [
        ('cow', 'vaca'),
        ('mother', 'madre'),
        ('black', 'negro'),
        ('cat', 'gato'),
        ('milk', 'leche'),
        ('egg', 'huevo'),
        ('go', 'ir'),
        ('give', 'dar'),
    ]
    vulgar_checks = [
        ('fuck', 'joder'),
        ('shit', 'mierda'),
        ('whore', 'puta'),
        ('ass', 'culo'),
    ]

    failures = []
    total = len(clean_checks) + len(vulgar_checks)
    passed = 0

    for en, expected in clean_checks:
        res = index.get(en, [])
        bad = [w for w in res[:5] if w in strictly_vulgar]
        if bad:
            failures.append(f"{en}: vulgar word(s) {bad} leaked into top 5: {res[:5]}")
        elif not res or res[0] != expected:
            failures.append(f"{en}: expected '{expected}' at #1, got {res[:3]}")
        else:
            passed += 1

    for en, expected in vulgar_checks:
        res = index.get(en, [])
        if expected not in res[:3]:
            failures.append(f"{en}: expected vulgar translation '{expected}' in top 3, got {res[:3]}")
        else:
            passed += 1

    return "vulgar_filtering", passed, total, failures


def test_no_junk_entries(index, freq):
    """Check for obviously bad entries (single-char junk, numeric results)."""
    failures = []
    checked = 0

    # Valid single-char Spanish words (a=to, y=and, o=or, e=and, u=or)
    valid_single_chars = {'a', 'y', 'o', 'e', 'u'}

    for en_word in list(index.keys())[:1000]:
        results = index.get(en_word, [])
        if not results:
            continue
        checked += 1

        top1 = results[0]
        if len(top1) == 1 and top1 not in valid_single_chars and top1 not in freq:
            failures.append(f"{en_word}: single char result '{top1}'")
        elif top1.isdigit():
            failures.append(f"{en_word}: numeric result '{top1}'")

    return "no_junk_entries", checked - len(failures), checked, failures


def test_spanish_assets_integrity(base_dir):
    """Verify full es-dict, es-10k, and es-forms cover core verbs, reflexives, function words, and clean tags."""
    with gzip.open(base_dir / 'web/data/es-dict.json.gz', 'rt', encoding='utf-8') as f:
        full_payload = json.load(f)
    with gzip.open(base_dir / 'web/data/es-10k.json.gz', 'rt', encoding='utf-8') as f:
        w10k_payload = json.load(f)
    with gzip.open(base_dir / 'web/data/es-10k-forms.json.gz', 'rt', encoding='utf-8') as f:
        f10k = json.load(f)['forms']

    wfull = full_payload['words']
    w10k = w10k_payload['words']

    failures = []
    checks = 0

    # Schema version & zero numeric-only keys in full es-dict
    checks += 1
    if full_payload.get('schema_version') != 2 or w10k_payload.get('schema_version') != 2:
        failures.append("Expected schema_version==2 in es-dict & es-10k")

    checks += 1
    num_keys = [k for k in wfull if re.fullmatch(r'\d+', k)]
    if num_keys:
        failures.append(f"es-dict has {len(num_keys)} numeric-only keys: {num_keys[:5]}")

    # Restored real words in full es-dict
    for w in ('obsoleto', 'arcaico', 'abreviatura', 'levantarse', 'sentarse', 'despertarse', 'pan', 'haber'):
        checks += 1
        if w not in wfull or not any(e.get('senses') for e in wfull[w]):
            failures.append(f"restored word '{w}' missing from es-dict")

    # Core verbs & reflexive -se verbs in 10k
    required_verbs = [
        'hablar', 'comer', 'vivir', 'ser', 'estar', 'ir', 'tener', 'hacer',
        'poder', 'pensar', 'pedir', 'haber', 'llover',
        'llamarse', 'irse', 'levantarse', 'acordarse', 'sentarse',
        'quedarse', 'ponerse', 'hacerse', 'darse', 'sentirse', 'despertarse', 'reírse',
    ]
    for v in required_verbs:
        checks += 1
        entries = [e for e in w10k.get(v, []) if e.get('pos') == 'verb']
        if not entries or not entries[0].get('forms'):
            failures.append(f"verb '{v}' missing or lacks conjugation forms in es-10k")
        else:
            bad_tags = [
                fm for fm in entries[0]['forms']
                if any(t in fm.get('tags', []) for t in ('combined-form', 'class', 'error-unrecognized-form'))
            ]
            if bad_tags:
                failures.append(f"verb '{v}' contains unfiltered metadata/clitic forms: {bad_tags[:2]}")

    # Check levantarse sense curation (clean senses first, no redundant 'reflexive' tag, sexual sense tagged vulgar)
    checks += 1
    lev_entries = [e for e in wfull.get('levantarse', []) if e.get('pos') == 'verb']
    if not lev_entries or not lev_entries[0].get('senses'):
        failures.append("levantarse missing verb senses in es-dict")
    else:
        lev_senses = lev_entries[0]['senses']
        if 'have sex' in (lev_senses[0].get('gloss') or '').lower() or 'vulgar' in lev_senses[0].get('tags', []):
            failures.append(f"levantarse first sense is vulgar/sexual: {lev_senses[0]}")
        elif any('reflexive' in s.get('tags', []) for s in lev_senses):
            failures.append(f"levantarse still carries redundant 'reflexive' tag: {lev_senses}")

    # Check despertarse upstream typo fixed (me despierto / despiértate, NOT me desperto / despértate)
    checks += 1
    desp_forms = {fm.get('form') for e in wfull.get('despertarse', []) if e.get('pos') == 'verb' for fm in e.get('forms', [])}
    if 'me despierto' not in desp_forms or 'despiértate' not in desp_forms or 'me desperto' in desp_forms:
        failures.append(f"despertarse has broken conjugation forms")

    # Essential function words, contractions, apocopic words & single letters in 10k
    required_func = [
        'a', 'y', 'o', 'e', 'u', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas',
        'mi', 'tu', 'mis', 'tus', 'sus', 'del', 'al', 'buen', 'gran',
        'ella', 'ellos', 'ellas', 'nosotros', 'vosotros', 'ustedes', 'esta', 'estos', 'esos',
    ]
    for w in required_func:
        checks += 1
        if w not in w10k:
            failures.append(f"essential function word '{w}' missing from es-10k")

    # Noun genders including epicene 'mf'
    gender_checks = {
        'casa': 'f', 'perro': 'm', 'agua': 'f', 'problema': 'm', 'mano': 'f', 'profesor': 'm',
        'estudiante': 'mf', 'artista': 'mf',
    }
    for n, expected_g in gender_checks.items():
        checks += 1
        noun_entries = [e for e in wfull.get(n, []) if e.get('pos') == 'noun']
        if not noun_entries or noun_entries[0].get('gender') != expected_g:
            failures.append(f"noun '{n}' expected gender '{expected_g}', got {noun_entries[0].get('gender') if noun_entries else None}")

    # Key inflected forms resolve cleanly
    form_checks = [
        ('soy', 'ser'), ('es', 'ser'), ('fue', 'ser'), ('estoy', 'estar'),
        ('tengo', 'tener'), ('voy', 'ir'), ('hablás', 'hablar'), ('hablara', 'hablar'),
        ('hablase', 'hablar'), ('hablando', 'hablar'), ('hablado', 'hablar'),
        ('vete', 'irse'), ('siéntate', 'sentarse'), ('levántate', 'levantarse'),
        ('despiértate', 'despertarse'), ('felices', 'feliz'), ('profesora', 'profesor'),
    ]
    for form, lemma in form_checks:
        checks += 1
        if lemma not in f10k.get(form, []):
            failures.append(f"form '{form}' did not resolve to '{lemma}', got {f10k.get(form)}")

    return "spanish_assets_integrity", checks - len(failures), checks, failures


def main():
    print("Loading Spanish data...")
    index, freq, base_dir = load_data()
    print(f"  Index has {len(index)} English words")
    print(f"  Frequency list has {len(freq)} Spanish words\n")

    tests = [
        test_noise_words_removed,
        test_base_verbs_work,
        test_common_words_have_results,
        lambda i: test_top_result_quality(i, freq),
        test_conjugated_forms_filtered,
        test_word_categories,
        test_polysemous_words,
        test_vulgar_filtering,
        lambda i: test_no_junk_entries(i, freq),
        lambda _: test_spanish_assets_integrity(base_dir),
    ]

    all_passed = True
    for test_fn in tests:
        name, passed, total, failures = test_fn(index)
        status = "PASS" if passed == total else "FAIL"
        print(f"{status}: {name} ({passed}/{total})")

        if failures:
            all_passed = False
            for f in failures[:5]:
                print(f"  - {f}")
            if len(failures) > 5:
                print(f"  ... and {len(failures) - 5} more")
        print()

    print("=" * 50)
    if all_passed:
        print("All Spanish tests passed!")
    else:
        print("Some Spanish tests failed - see above for details")

    return 0 if all_passed else 1


if __name__ == '__main__':
    exit(main())
