#!/usr/bin/env python3
"""
Test suite for EN->FR reverse index quality and French dictionary integrity.

Validates noise filtering, core base verbs, common vocabulary, categories,
polysemous words, vulgar filtering, zero junk, and FR asset integrity across
both fr-10k.json.gz and full fr-dict.json.gz.

Run: python3 kaikki-processing-scripts/test_en_fr.py
"""

import gzip
import json
import re
import unicodedata
from pathlib import Path


def load_data():
    """Load index, French frequency list, and repo base path."""
    base_dir = Path(__file__).parent.parent

    with gzip.open(base_dir / 'web/data/en-fr.json.gz', 'rt', encoding='utf-8') as f:
        index = json.load(f)

    freq = set()
    with open(base_dir / 'french_10k_cleaned.tsv', 'r', encoding='utf-8') as f:
        next(f)
        for line in f:
            parts = line.strip().split('\t')
            if len(parts) >= 2:
                word = unicodedata.normalize('NFC', parts[1]).lower()
                freq.add(word)
                if 'oe' in word:
                    freq.add(word.replace('oe', 'œ'))

    return index, freq, base_dir


def test_noise_words_removed(index):
    """Verify that common English function words are not indexed."""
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
    """Verify that base verb forms return good translations."""
    expected = {
        'do': 'faire',
        'be': 'être',
        'have': 'avoir',
        'go': 'aller',
        'come': 'venir',
        'see': 'voir',
        'know': 'savoir',
        'make': 'faire',
        'say': 'dire',
        'take': 'prendre',
        'give': 'donner',
        'get': 'obtenir',
    }

    failures = []
    passed = 0
    for en, fr in expected.items():
        results = index.get(en, [])
        if not results:
            failures.append(f"{en}: no results")
        elif fr not in results[:3]:
            failures.append(f"{en}: expected '{fr}' in top 3, got {results[:3]}")
        else:
            passed += 1

    return "base_verbs_work", passed, len(expected), failures


def test_common_words_have_results(index):
    """Verify that common English words return results."""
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
    """Check that top results are reasonable (no silent skips on missing words)."""
    common = '''
    hello goodbye good bad big small new old beautiful hot cold fast slow
    easy hard happy sad man woman child house room door window table chair
    water food bread car train city country school money work time day night
    sun moon fire speak eat drink sleep run walk see hear think know want
    love help give take make go find buy open close start stop read write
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
    """Check that problematic English conjugated forms are filtered."""
    must_be_filtered = ['does', 'has', 'did', 'was', 'were']

    failures = []
    for conj in must_be_filtered:
        results = index.get(conj, [])
        if results:
            failures.append(f"{conj}: should be filtered, got {results[:3]}")

    passed = len(must_be_filtered) - len(failures)
    return "conjugated_forms_filtered", passed, len(must_be_filtered), failures


def test_word_categories(index):
    """Check that common word categories return good results."""
    categories = {
        'numbers': ['one', 'two', 'three', 'four', 'five', 'ten', 'hundred'],
        'days': ['monday', 'tuesday', 'wednesday', 'friday', 'sunday'],
        'months': ['january', 'march', 'may', 'july', 'december'],
        'colors': ['red', 'blue', 'green', 'yellow', 'black', 'white'],
        'body': ['head', 'eye', 'ear', 'nose', 'mouth', 'hand', 'foot'],
        'family': ['mother', 'father', 'brother', 'sister', 'son', 'daughter'],
        'time_adverbs': ['today', 'tomorrow', 'yesterday', 'always', 'never', 'now', 'soon'],
        'questions': ['who', 'what', 'which', 'where', 'when', 'why', 'how'],
    }
    spot_checks = {
        'potato': 'pomme de terre',
        'please': "s'il vous plaît",
        'thanks': 'merci',
        'tail': 'queue',
        'mussel': 'moule',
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

    for en, fr in spot_checks.items():
        total += 1
        results = index.get(en, [])
        if fr not in results[:3]:
            failures.append(f"{en}: expected '{fr}' in top 3, got {results[:5]}")
        else:
            passed += 1

    return "word_categories", passed, total, failures


def test_polysemous_words(index, freq):
    """Check words with multiple meanings have reasonable results in top 5."""
    polysemous = [
        ('bear', 'ours', 'animal meaning'),
        ('field', 'champ', 'general meaning'),
        ('watch', 'montre', 'noun meaning'),
        ('light', 'lumière', 'noun meaning'),
        ('bark', 'aboyer', 'dog sound'),
        ('spring', 'printemps', 'season'),
        ('bat', 'chauve-souris', 'animal'),
        ('rock', 'rocher', 'stone'),
        ('match', 'allumette', 'fire starter'),
        ('ring', 'anneau', 'jewelry'),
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
    """Verify vulgar words stay out of clean queries while polysemous clean senses & vulgar queries work."""
    strictly_vulgar = {'putain', 'merde', 'foutre', 'pute', 'enculer', 'connard', 'salope'}
    clean_checks = [
        ('cow', ['vache']),
        ('tail', ['queue']),
        ('mussel', ['moule']),
        ('pipe', ['pipe', 'tuyau']),
        ('screw', ['vis', 'visser']),
        ('thanks', ['merci']),
    ]
    vulgar_checks = [
        ('fuck', ['baiser', 'foutre', 'niquer', 'putain']),
        ('shit', ['merde', 'chier']),
        ('whore', ['pute', 'putain', 'catin', 'salope']),
    ]

    failures = []
    total = len(clean_checks) + len(vulgar_checks) + 1  # +1 for baiser not in screw top 3
    passed = 0

    for en, allowed in clean_checks:
        res = index.get(en, [])
        bad = [w for w in res[:5] if w in strictly_vulgar]
        if bad:
            failures.append(f"{en}: vulgar word(s) {bad} leaked into top 5: {res[:5]}")
        elif not any(a in res[:3] for a in allowed):
            failures.append(f"{en}: expected one of {allowed} in top 3, got {res[:5]}")
        else:
            passed += 1

    screw_res = index.get('screw', [])
    if 'baiser' in screw_res[:3]:
        failures.append(f"screw: vulgar slang 'baiser' leaked into top 3: {screw_res[:5]}")
    else:
        passed += 1

    for en, expected_any in vulgar_checks:
        res = index.get(en, [])
        if not any(w in res[:5] for w in expected_any):
            failures.append(f"{en}: expected one of {expected_any} in top 5, got {res[:5]}")
        else:
            passed += 1

    return "vulgar_filtering", passed, total, failures


def test_no_junk_entries(index, freq):
    """Check for obviously bad entries (too short, has digits, etc)."""
    failures = []
    checked = 0

    valid_single_chars = {'y', 'à', 'a', 'ô', 'ù'}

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


def test_french_assets_integrity(base_dir):
    """Verify fr-dict, fr-10k, fr-forms, and fr-form-audio integrity."""
    with gzip.open(base_dir / 'web/data/fr-dict.json.gz', 'rt', encoding='utf-8') as f:
        full_payload = json.load(f)
    with gzip.open(base_dir / 'web/data/fr-10k.json.gz', 'rt', encoding='utf-8') as f:
        w10k_payload = json.load(f)
    with gzip.open(base_dir / 'web/data/fr-10k-forms.json.gz', 'rt', encoding='utf-8') as f:
        f10k = json.load(f)['forms']
    with gzip.open(base_dir / 'web/data/fr-form-audio.json.gz', 'rt', encoding='utf-8') as f:
        form_audio = json.load(f)

    wfull = full_payload['words']
    w10k = w10k_payload['words']

    failures = []
    checks = 0

    # Schema version check
    checks += 1
    if full_payload.get('schema_version') != 2 or w10k_payload.get('schema_version') != 2:
        failures.append(f"Expected schema_version==2 in fr-dict & fr-10k")

    # Zero numeric-only keys in full fr-dict
    checks += 1
    num_keys = [k for k in wfull if re.fullmatch(r'\d+', k)]
    if num_keys:
        failures.append(f"fr-dict has {len(num_keys)} numeric-only keys: {num_keys[:5]}")

    # Restored real words in full fr-dict
    for w in ('obsolète', 'archaïque', 'abréviation', 'lunettes', 'vacances', 'pomme de terre', "s'il vous plaît"):
        checks += 1
        if w not in wfull or not any(e.get('senses') for e in wfull[w]):
            failures.append(f"restored word '{w}' missing from fr-dict")

    # Core verbs in 10k (plus clore in full dict)
    required_verbs_10k = [
        'être', 'avoir', 'aller', 'faire', 'pouvoir', 'vouloir', 'devoir', 'savoir',
        'venir', 'prendre', 'voir', 'dire', 'parler', 'finir', 'mettre', 'partir',
        'ouvrir', 'arriver', 'commencer', 'manger', 'engager', 'appeler', 'acheter',
        'payer', "s'en aller",
    ]
    for v in required_verbs_10k:
        checks += 1
        entries = [e for e in w10k.get(v, []) if e.get('pos') == 'verb']
        if not entries or not entries[0].get('forms'):
            failures.append(f"verb '{v}' missing or lacks conjugation forms in fr-10k")

    # Essential function words & contractions in 10k
    required_func = [
        'à', 'y', 'de', 'le', 'la', 'les', 'un', 'une', 'du', 'au', 'aux', 'des',
        'je', 'tu', 'il', 'elle', 'nous', 'vous', 'ils', 'elles', 'ce', 'cette', 'ces',
    ]
    for w in required_func:
        checks += 1
        if w not in w10k:
            failures.append(f"essential function word '{w}' missing from fr-10k")

    # Noun genders including epicene 'mf'
    gender_checks = {
        'cœur': 'm', 'maison': 'f', 'eau': 'f', 'problème': 'm', 'main': 'f',
        'élève': 'mf', 'enfant': 'mf', 'camarade': 'mf', 'artiste': 'mf',
    }
    for n, expected_g in gender_checks.items():
        checks += 1
        noun_entries = [e for e in wfull.get(n, []) if e.get('pos') == 'noun']
        if not noun_entries or noun_entries[0].get('gender') != expected_g:
            failures.append(f"noun '{n}' expected gender '{expected_g}', got {noun_entries[0].get('gender') if noun_entries else None}")

    # Key inflected forms resolve cleanly
    form_checks = [
        ('suis', 'être'), ('est', 'être'), ('vais', 'aller'), ('allé', 'aller'),
        ('fait', 'faire'), ('pris', 'prendre'), ('ouvert', 'ouvrir'),
        ('commençons', 'commencer'), ('mangeons', 'manger'), ('paie', 'payer'),
        ('paye', 'payer'), ('chevaux', 'cheval'),
    ]
    for form, lemma in form_checks:
        checks += 1
        if lemma not in f10k.get(form, []):
            failures.append(f"form '{form}' did not resolve to '{lemma}', got {f10k.get(form)}")

    # Form audio homograph safety
    checks += 1
    if 'aller|verb|vais' not in form_audio:
        failures.append("fr-form-audio missing 'aller|verb|vais'")
    checks += 1
    if form_audio.get('couver|verb|couvent', '').endswith('Fr-couvent.ogg.mp3'):
        failures.append("fr-form-audio couver|verb|couvent wrongly points to Fr-couvent.ogg.mp3")

    return "french_assets_integrity", checks - len(failures), checks, failures


def main():
    print("Loading data...")
    index, freq, base_dir = load_data()
    print(f"  Index has {len(index)} English words")
    print(f"  Frequency list has {len(freq)} French words\n")

    tests = [
        test_noise_words_removed,
        test_base_verbs_work,
        test_common_words_have_results,
        lambda i: test_top_result_quality(i, freq),
        test_conjugated_forms_filtered,
        test_word_categories,
        lambda i: test_polysemous_words(i, freq),
        test_vulgar_filtering,
        lambda i: test_no_junk_entries(i, freq),
        lambda _: test_french_assets_integrity(base_dir),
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
        print("All tests passed!")
    else:
        print("Some tests failed - see above for details")

    return 0 if all_passed else 1


if __name__ == '__main__':
    exit(main())
