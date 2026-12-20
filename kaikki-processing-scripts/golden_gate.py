#!/usr/bin/env python3
"""
Golden quality gate for Instantdict Pipeline Truth Contract v2.

Validates all dictionary, form-audio, reverse-index, verb-irregularity,
and data-manifest invariants across French and Spanish web assets.

Run:
    python3 kaikki-processing-scripts/golden_gate.py
"""

import gzip
import hashlib
import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).parent.parent
WEB_DIR = REPO_ROOT / 'web'
WEB_DATA_DIR = WEB_DIR / 'data'

FAKE_FORM_SUBSTRINGS = (
    '«metts»',
    '«partissons»',
    '«dece»',
    '«juge»',
    '«empeze»',
    '«vence»',
    '«conoco»',
    '«seguo»',
    '«elego»',
)


def load_gz(name: str):
    path = WEB_DATA_DIR / name
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        return json.load(f)


def get_verb_entry(words: dict, lemma: str):
    for e in words.get(lemma, []):
        if e.get('pos') == 'verb':
            return e
    return None


def get_noun_entry(words: dict, lemma: str):
    for e in words.get(lemma, []):
        if e.get('pos') == 'noun':
            return e
    return None


def check_restored_words(fr_words: dict, es_words: dict) -> list:
    failures = []
    fr_required = [
        'obsolète', 'archaïque', 'abréviation', 'lunettes',
        'vacances', 'pomme de terre', "s'il vous plaît",
    ]
    es_required = [
        'obsoleto', 'arcaico', 'abreviatura', 'levantarse',
        'sentarse', 'despertarse', 'pan', 'haber',
    ]
    for w in fr_required:
        entries = fr_words.get(w, [])
        if not entries or not any(e.get('senses') for e in entries):
            failures.append(f"FR restored word missing or empty: '{w}'")
    for w in es_required:
        entries = es_words.get(w, [])
        if not entries or not any(e.get('senses') for e in entries):
            failures.append(f"ES restored word missing or empty: '{w}'")
    return failures


def check_no_numeric_keys(fr_words: dict, es_words: dict) -> list:
    failures = []
    fr_num = [k for k in fr_words if re.fullmatch(r'\d+', k)]
    es_num = [k for k in es_words if re.fullmatch(r'\d+', k)]
    if fr_num:
        failures.append(f"FR has {len(fr_num)} numeric-only keys (e.g. {fr_num[:5]})")
    if es_num:
        failures.append(f"ES has {len(es_num)} numeric-only keys (e.g. {es_num[:5]})")
    return failures


def check_epicene_gender(fr_words: dict, es_words: dict) -> list:
    failures = []
    for w in ('élève', 'enfant', 'camarade', 'artiste'):
        e = get_noun_entry(fr_words, w)
        g = e.get('gender') if e else None
        if g != 'mf':
            failures.append(f"FR noun '{w}' expected gender 'mf', got {g!r}")
    for w in ('estudiante', 'artista'):
        e = get_noun_entry(es_words, w)
        g = e.get('gender') if e else None
        if g != 'mf':
            failures.append(f"ES noun '{w}' expected gender 'mf', got {g!r}")
    return failures


def check_casing_and_rank(fr_words: dict, es_words: dict) -> list:
    failures = []
    coeur = fr_words.get('cœur', [])
    if not coeur:
        failures.append("FR 'cœur' missing")
    else:
        first = coeur[0]
        if first.get('word') != 'cœur' or first.get('pos') != 'noun':
            failures.append(f"FR 'cœur'[0] should be common noun 'cœur', got {(first.get('word'), first.get('pos'))}")
        r = first.get('rank')
        if not isinstance(r, int) or r < 1 or r > 500:
            failures.append(f"FR common noun 'cœur' expected int rank <= 500, got {r!r}")
        names = [e for e in coeur if e.get('pos') == 'name']
        if not names:
            failures.append("FR 'cœur' expected proper noun 'Cœur' entry to check rank isolation")
        else:
            for ne in names:
                if ne.get('rank') is not None:
                    failures.append(f"FR proper noun '{ne.get('word')}' inherited rank {ne.get('rank')!r}, expected None")

    # Verify proper noun PAN in ES does not inherit rank of common noun pan
    pan_entries = es_words.get('pan', [])
    if not pan_entries:
        failures.append("ES 'pan' missing")
    else:
        if pan_entries[0].get('pos') != 'noun' or not isinstance(pan_entries[0].get('rank'), int):
            failures.append(f"ES 'pan'[0] should be ranked noun, got {(pan_entries[0].get('pos'), pan_entries[0].get('rank'))}")
        for ne in [e for e in pan_entries if e.get('pos') == 'name']:
            if ne.get('rank') is not None:
                failures.append(f"ES proper noun '{ne.get('word')}' inherited rank {ne.get('rank')!r}, expected None")
    return failures


def check_sense_ordering_and_tags(es_words: dict) -> list:
    failures = []
    entries = es_words.get('levantarse', [])
    if not entries:
        return ["ES 'levantarse' missing"]
    senses = entries[0].get('senses', [])
    if not senses:
        return ["ES 'levantarse' has no senses"]

    first_gloss = (senses[0].get('gloss') or '').lower()
    first_tags = set(senses[0].get('tags', []))
    if 'vulgar' in first_tags or 'have sex' in first_gloss or 'sexual' in first_gloss:
        failures.append(f"ES 'levantarse' first sense is vulgar/sexual: {senses[0]}")

    seen_vulgar = False
    for idx, s in enumerate(senses):
        g = (s.get('gloss') or '').lower()
        t = set(s.get('tags', []))
        if 'reflexive' in t:
            failures.append(f"ES 'levantarse' sense[{idx}] has redundant 'reflexive' tag: {s.get('tags')}")
        is_sex = ('have sex' in g or 'sexual' in g)
        if is_sex and 'vulgar' not in t:
            failures.append(f"ES 'levantarse' sexual sense[{idx}] should be tagged 'vulgar': {s}")
        if 'vulgar' in t or is_sex:
            seen_vulgar = True
        elif seen_vulgar:
            failures.append(f"ES 'levantarse' clean sense[{idx}] appears AFTER a vulgar sense")

    return failures


def check_form_audio_accuracy(fr_fa: dict) -> list:
    failures = []
    if not fr_fa:
        return ["fr-form-audio.json.gz is empty"]

    bad_keys = [k for k in fr_fa if k.count('|') != 2]
    if bad_keys:
        failures.append(f"fr-form-audio has {len(bad_keys)} non-(lemma|pos|form) keys (e.g. {bad_keys[:5]})")

    vais_url = fr_fa.get('aller|verb|vais')
    if not vais_url or not vais_url.endswith('.mp3'):
        failures.append(f"fr-form-audio missing valid 'aller|verb|vais', got {vais_url!r}")

    bad_homographs = [
        ('couver|verb|couvent', 'Fr-couvent.ogg.mp3'),
        ('présider|verb|président', 'Fr-pr%C3%A9sident.ogg.mp3'),
        ('présider|verb|président', 'Fr-président.ogg.mp3'),
        ('fil|noun|fils', 'Fr-fils.ogg.mp3'),
    ]
    for key, forbidden_substr in bad_homographs:
        val = fr_fa.get(key)
        if val and forbidden_substr in val:
            failures.append(f"fr-form-audio '{key}' wrongly points to homograph audio: {val}")

    return failures


def check_reverse_search_quality(en_fr: dict, en_es: dict) -> list:
    failures = []
    fr_top3 = [
        ('potato', 'pomme de terre'),
        ('please', "s'il vous plaît"),
        ('tail', 'queue'),
        ('mussel', 'moule'),
    ]
    for q, expected in fr_top3:
        res = en_fr.get(q, [])
        if expected not in res[:3]:
            failures.append(f"en-fr['{q}'] expected '{expected}' in top 3, got {res[:5]}")

    pipe_res = en_fr.get('pipe', [])
    if not any(w in pipe_res[:3] for w in ('pipe', 'tuyau')):
        failures.append(f"en-fr['pipe'] expected 'pipe' or 'tuyau' in top 3, got {pipe_res[:5]}")

    screw_res = en_fr.get('screw', [])
    if 'baiser' in screw_res[:3]:
        failures.append(f"en-fr['screw'] leaked vulgar 'baiser' into top 3: {screw_res[:5]}")
    if not any(w in screw_res[:3] for w in ('vis', 'visser')):
        failures.append(f"en-fr['screw'] expected 'vis' or 'visser' in top 3, got {screw_res[:5]}")

    if (en_fr.get('thanks') or [None])[0] != 'merci':
        failures.append(f"en-fr['thanks'] expected 'merci' #1, got {en_fr.get('thanks', [])[:5]}")
    if (en_es.get('thanks') or [None])[0] != 'gracias':
        failures.append(f"en-es['thanks'] expected 'gracias' #1, got {en_es.get('thanks', [])[:5]}")

    return failures


def check_verb_irregularities(fr_words: dict, es_words: dict) -> list:
    failures = []

    def assert_irr(lang: str, words: dict, lemma: str, key: str, expected_tier, must_contain=(), must_not_contain=()):
        e = get_verb_entry(words, lemma)
        if not e:
            failures.append(f"{lang} verb '{lemma}' missing")
            return
        irr = e.get('irr') or {}
        if expected_tier == 0:
            if key in irr:
                failures.append(f"{lang} '{lemma}'[{key}] expected regular (tier 0 / omitted), got {irr[key]!r}")
            return
        val = irr.get(key)
        if not isinstance(val, list) or len(val) != 2:
            failures.append(f"{lang} '{lemma}'[{key}] expected [tier={expected_tier}, reason], got {val!r}")
            return
        tier, reason = val
        if isinstance(expected_tier, tuple):
            if tier not in expected_tier:
                failures.append(f"{lang} '{lemma}'[{key}] expected tier in {expected_tier}, got {val!r}")
        elif tier != expected_tier:
            failures.append(f"{lang} '{lemma}'[{key}] expected tier {expected_tier}, got {val!r}")
        rlow = (reason or '').lower()
        for sub in must_contain:
            if sub.lower() not in rlow:
                failures.append(f"{lang} '{lemma}'[{key}] reason missing {sub!r}: {reason!r}")
        for sub in must_not_contain:
            if sub.lower() in rlow:
                failures.append(f"{lang} '{lemma}'[{key}] reason must not contain {sub!r}: {reason!r}")

    # Global schema + no fake non-existent forms in any verb irr note
    for lang, words in (('FR', fr_words), ('ES', es_words)):
        bad_schema = 0
        fake_hits = []
        for w, entries in words.items():
            for e in entries:
                if e.get('pos') != 'verb':
                    continue
                irr = e.get('irr')
                if irr is not None:
                    if not isinstance(irr, dict):
                        bad_schema += 1
                        continue
                    for k, v in irr.items():
                        if (not isinstance(v, list) or len(v) != 2
                                or v[0] not in (1, 2) or not isinstance(v[1], str) or not v[1].strip()):
                            bad_schema += 1
                        else:
                            for fake in FAKE_FORM_SUBSTRINGS:
                                if fake in v[1]:
                                    fake_hits.append(f"{lang} {w}[{k}]={v[1]!r}")
        if bad_schema:
            failures.append(f"{lang} has {bad_schema} malformed entry.irr items")
        if fake_hits:
            failures.append(f"{lang} emitted fake regular forms in irr reasons: {fake_hits[:5]}")

    # --- FR golden verbs ---
    parler = get_verb_entry(fr_words, 'parler')
    if not parler:
        failures.append("FR 'parler' missing")
    else:
        if parler.get('irr'):
            failures.append(f"FR 'parler' should have 0 irregulars, got {parler.get('irr')}")
        if parler.get('irr_tenses'):
            failures.append(f"FR 'parler' should have empty irr_tenses, got {parler.get('irr_tenses')}")

    assert_irr('FR', fr_words, 'commencer', 'pres:3', 1, ('c→ç',), ('accent',))
    assert_irr('FR', fr_words, 'commencer', 'imp:0', 1, ('c→ç',), ('accent',))
    assert_irr('FR', fr_words, 'manger', 'pres:3', 1, ('g→ge',))
    assert_irr('FR', fr_words, 'manger', 'imp:0', 1, ('g→ge',))
    assert_irr('FR', fr_words, 'engager', 'pres:3', 1, ('g→ge',), ('irregular',))
    assert_irr('FR', fr_words, 'engager', 'imp:0', 1, ('g→ge',), ('irregular',))
    assert_irr('FR', fr_words, 'appeler', 'pres:0', 1, ('l',))
    assert_irr('FR', fr_words, 'acheter', 'pres:0', 1, ('e→è',))
    assert_irr('FR', fr_words, 'payer', 'pres:0', 1, ('y→i',))
    assert_irr('FR', fr_words, 'partir', 'pres:0', 1, ('-ir',), ('partissons',))
    assert_irr('FR', fr_words, 'partir', 'pres:3', 1, ('-ir',), ('partissons',))
    assert_irr('FR', fr_words, 'ouvrir', 'pres:0', 1, ('-er',))
    assert_irr('FR', fr_words, 'ouvrir', 'imper:1', 0)
    assert_irr('FR', fr_words, 'mettre', 'pres:0', (1, 2), (), ('metts',))
    assert_irr('FR', fr_words, 'mettre', 'pp:0', 2, ('participle',))

    arriver = get_verb_entry(fr_words, 'arriver')
    if not arriver:
        failures.append("FR 'arriver' missing")
    else:
        if 'pp:0' in (arriver.get('irr') or {}):
            failures.append(f"FR 'arriver' past participle wrongly marked irregular: {arriver['irr']['pp:0']}")
        if 'pcomp' in (arriver.get('irr_tenses') or []):
            failures.append(f"FR 'arriver' pcomp wrongly in irr_tenses: {arriver.get('irr_tenses')}")

    assert_irr('FR', fr_words, 'aller', 'pres:0', 2, ('suppletive',))
    assert_irr('FR', fr_words, 'aller', 'fut:0', 2)
    assert_irr('FR', fr_words, 'aller', 'subj:0', 2)
    assert_irr('FR', fr_words, 'aller', 'pp:0', 0)
    assert_irr('FR', fr_words, 'aller', 'imper:1', 0)

    clore = get_verb_entry(fr_words, 'clore')
    if not clore:
        failures.append("FR 'clore' missing")
    else:
        if clore.get('impersonal'):
            failures.append("FR 'clore' wrongly marked impersonal (it is defective, not impersonal)")
        pres_1sg = [fm for fm in clore.get('forms', [])
                    if {'indicative', 'present', 'first-person', 'singular'} <= set(fm.get('tags', []))
                    and fm.get('form') != '-']
        if not pres_1sg:
            failures.append("FR 'clore' missing 1sg present indicative 'clos'")
        if not clore.get('irr'):
            failures.append("FR 'clore' missing precomputed irr metadata")

    assert_irr('FR', fr_words, "s'en aller", 'pres:0', 2)
    assert_irr('FR', fr_words, "s'en aller", 'fut:0', 2)
    assert_irr('FR', fr_words, "s'en aller", 'subj:0', 2)
    assert_irr('FR', fr_words, "s'en aller", 'pp:0', 0)
    assert_irr('FR', fr_words, "s'en aller", 'imper:1', 0)

    # --- ES golden verbs ---
    hablar = get_verb_entry(es_words, 'hablar')
    if not hablar:
        failures.append("ES 'hablar' missing")
    else:
        if hablar.get('irr'):
            failures.append(f"ES 'hablar' should have 0 irregulars, got {hablar.get('irr')}")
        if hablar.get('irr_tenses'):
            failures.append(f"ES 'hablar' should have empty irr_tenses, got {hablar.get('irr_tenses')}")

    assert_irr('ES', es_words, 'pensar', 'pres:0', 1, ('e→ie',))
    assert_irr('ES', es_words, 'pedir', 'pres:0', 1, ('e→i',))
    assert_irr('ES', es_words, 'pedir', 'pret:2', 1, ('e→i',))
    assert_irr('ES', es_words, 'jugar', 'subj:0', 1, ('u→ue', 'g→gu'), ('juge',))
    assert_irr('ES', es_words, 'empezar', 'subj:0', 1, ('e→ie', 'z→c'), ('empeze',))
    assert_irr('ES', es_words, 'seguir', 'pres:0', 1, ('e→i', 'gu→g'))
    assert_irr('ES', es_words, 'elegir', 'pres:0', 1, ('e→i', 'g→j'))
    assert_irr('ES', es_words, 'vencer', 'pres:0', 1, ('c→z',))
    assert_irr('ES', es_words, 'conocer', 'pres:0', 1, ('-zc-',))
    assert_irr('ES', es_words, 'construir', 'pres:0', 1, ('-y-',))
    assert_irr('ES', es_words, 'averiguar', 'subj:0', 1, ('gu→gü',), ('hiatus',))

    # criar: monosyllabic pret:0 (crie) / pres:4 (criais) must NOT say hiatus; pres:0 (crío) is hiatus
    criar = get_verb_entry(es_words, 'criar')
    if not criar:
        failures.append("ES 'criar' missing")
    else:
        c_irr = criar.get('irr') or {}
        if 'pret:0' in c_irr and 'hiatus' in c_irr['pret:0'][1].lower():
            failures.append(f"ES 'criar'[pret:0] ('crie') wrongly labeled hiatus: {c_irr['pret:0']}")
        if 'pres:4' in c_irr and 'hiatus' in c_irr['pres:4'][1].lower():
            failures.append(f"ES 'criar'[pres:4] ('criais') wrongly labeled hiatus: {c_irr['pres:4']}")
        assert_irr('ES', es_words, 'criar', 'pres:0', 1, ('hiatus',))

    # dar: pres:4 (dais) must NOT say hiatus
    dar = get_verb_entry(es_words, 'dar')
    if not dar:
        failures.append("ES 'dar' missing")
    else:
        d_irr = dar.get('irr') or {}
        if 'pres:4' in d_irr and 'hiatus' in d_irr['pres:4'][1].lower():
            failures.append(f"ES 'dar'[pres:4] ('dais') wrongly labeled hiatus: {d_irr['pres:4']}")
        assert_irr('ES', es_words, 'dar', 'pres:0', 2)

    assert_irr('ES', es_words, 'decir', 'pres:0', 2, (), ('dece',))
    assert_irr('ES', es_words, 'decir', 'pp:0', 2, ('participle',))

    levantarse = get_verb_entry(es_words, 'levantarse')
    if not levantarse:
        failures.append("ES 'levantarse' missing")
    else:
        if levantarse.get('irr'):
            failures.append(f"ES 'levantarse' should have 0 irregulars, got {levantarse.get('irr')}")

    despertarse = get_verb_entry(es_words, 'despertarse')
    if not despertarse:
        failures.append("ES 'despertarse' missing")
    else:
        d_forms = {fm.get('form') for fm in despertarse.get('forms', [])}
        if 'me despierto' not in d_forms or 'me desperto' in d_forms:
            failures.append(f"ES 'despertarse' still has broken non-stem-change present forms: {sorted(x for x in d_forms if 'desp' in x)[:6]}")
        if 'despiértate' not in d_forms or 'despértate' in d_forms:
            failures.append(f"ES 'despertarse' still has broken imperative form (expected 'despiértate'): {sorted(x for x in d_forms if 'tate' in x)}")
        assert_irr('ES', es_words, 'despertarse', 'pres:0', 1, ('e→ie',))

    haber = get_verb_entry(es_words, 'haber')
    if not haber:
        failures.append("ES 'haber' missing")
    else:
        assert_irr('ES', es_words, 'haber', 'pres:2', 2)
        h_tenses = set(haber.get('irr_tenses') or [])
        if not {'pres', 'pret', 'fut', 'subj'} <= h_tenses:
            failures.append(f"ES 'haber' irr_tenses incomplete: {sorted(h_tenses)}")

    buscar = get_verb_entry(es_words, 'buscar')
    if buscar and 'imp' in (buscar.get('irr_tenses') or []):
        failures.append(f"ES 'buscar' regular imperfect wrongly included in irr_tenses: {buscar.get('irr_tenses')}")

    return failures


def check_data_manifest() -> list:
    failures = []
    manifest_path = WEB_DATA_DIR / 'manifest.json'
    if not manifest_path.exists():
        return [f"Missing {manifest_path}"]

    try:
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    except Exception as exc:
        return [f"Failed to parse manifest.json: {exc}"]

    if manifest.get('schema_version') != 2:
        failures.append(f"manifest.json schema_version expected 2, got {manifest.get('schema_version')!r}")

    for lang in ('fr', 'es'):
        lang_meta = manifest.get(lang)
        if not isinstance(lang_meta, dict):
            failures.append(f"manifest.json missing '{lang}' section")
            continue
        ver = lang_meta.get('version')
        if not isinstance(ver, str) or not re.fullmatch(r'[0-9a-f]{8}', ver):
            failures.append(f"manifest.json['{lang}'].version expected 8-char hex, got {ver!r}")
        files = lang_meta.get('files')
        if not isinstance(files, dict) or not files:
            failures.append(f"manifest.json['{lang}'].files missing or empty")
            continue
        for key, info in files.items():
            rel_path = info.get('path')
            expected_hash = info.get('hash')
            expected_bytes = info.get('bytes')
            if not rel_path:
                failures.append(f"manifest[{lang}].files[{key}] missing path")
                continue
            full_path = WEB_DIR / rel_path
            if not full_path.exists():
                failures.append(f"manifest[{lang}].files[{key}] file missing: {full_path}")
                continue
            raw = full_path.read_bytes()
            actual_hash = hashlib.sha256(raw).hexdigest()[:8]
            if actual_hash != expected_hash:
                failures.append(f"manifest[{lang}].files[{key}] hash mismatch: manifest={expected_hash}, actual={actual_hash}")
            if expected_bytes is not None and len(raw) != expected_bytes:
                failures.append(f"manifest[{lang}].files[{key}] bytes mismatch: manifest={expected_bytes}, actual={len(raw)}")

    # Verify schema_version == 2 and data_version inside dictionary payloads
    for fname in ('fr-dict.json.gz', 'fr-10k.json.gz', 'es-dict.json.gz', 'es-10k.json.gz'):
        payload = load_gz(fname)
        if payload.get('schema_version') != 2:
            failures.append(f"{fname} expected schema_version==2, got {payload.get('schema_version')!r}")
        dv = payload.get('data_version')
        if not isinstance(dv, str) or not re.fullmatch(r'[0-9a-f]{8}', dv):
            failures.append(f"{fname} expected 8-char hex data_version, got {dv!r}")

    return failures


def main() -> int:
    print("Running Pipeline Truth Contract v2 golden gate...\n")
    fr_dict = load_gz('fr-dict.json.gz')
    es_dict = load_gz('es-dict.json.gz')
    fr_fa = load_gz('fr-form-audio.json.gz')
    en_fr = load_gz('en-fr.json.gz')
    en_es = load_gz('en-es.json.gz')

    fr_words = fr_dict['words']
    es_words = es_dict['words']

    suites = [
        ('restored_words', check_restored_words(fr_words, es_words)),
        ('no_numeric_keys', check_no_numeric_keys(fr_words, es_words)),
        ('epicene_gender', check_epicene_gender(fr_words, es_words)),
        ('casing_and_rank', check_casing_and_rank(fr_words, es_words)),
        ('sense_ordering_and_tags', check_sense_ordering_and_tags(es_words)),
        ('form_audio_accuracy', check_form_audio_accuracy(fr_fa)),
        ('reverse_search_quality', check_reverse_search_quality(en_fr, en_es)),
        ('verb_irregularities', check_verb_irregularities(fr_words, es_words)),
        ('data_manifest', check_data_manifest()),
    ]

    total_failures = 0
    for name, failures in suites:
        status = 'PASS' if not failures else f'FAIL ({len(failures)})'
        print(f"{status}: {name}")
        for f in failures[:10]:
            print(f"  - {f}")
        if len(failures) > 10:
            print(f"  ... and {len(failures) - 10} more")
        total_failures += len(failures)

    print("\n" + "=" * 55)
    if total_failures == 0:
        print("GOLDEN GATE PASSED (0 failures)")
        return 0
    print(f"GOLDEN GATE FAILED ({total_failures} total failures)")
    return 1


if __name__ == '__main__':
    sys.exit(main())
