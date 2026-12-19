# Kaikki Processing Scripts

Scripts to extract and process language-specific dictionaries from kaikki.org Wiktionary dumps.

## Source Data

Download from https://kaikki.org/dictionary/
- `raw-wiktextract-data.jsonl.gz` - Full English Wiktionary dump (~21 GB uncompressed)
- Place in `kaikki/en-raw-data-gz/`

## Scripts

### `extract_language.py`
Extracts all entries for a specific language from the raw dump. Supports gzipped input.

```bash
python extract_language.py fr          # French -> data/fr.jsonl
python extract_language.py es          # Spanish
python extract_language.py de          # German
```

**Output**: `data/<lang>.jsonl` - One JSON entry per line

### `build_web_assets.py` (Recommended one-command build)
Runs the full pipeline from `data/<lang>.jsonl` and writes all compressed frontend assets to `web/data/`:

```bash
python3 kaikki-processing-scripts/build_web_assets.py fr
python3 kaikki-processing-scripts/build_web_assets.py es
python3 kaikki-processing-scripts/build_web_assets.py es --skip-db  # reuse data/es-dict.json
```

**Outputs in `web/data/` (per language `<lang>` = `fr` | `es`)**:
- `<lang>-10k.json.gz` + `<lang>-10k-forms.json.gz` - Fast-startup 10k subset (~2.5–2.8 MB)
- `<lang>-dict.json.gz` - Full frequency-ordered dictionary (~9.7–11.4 MB)
- `<lang>-forms.json.gz` - Full inflected forms → lemma index (~1.3–2.1 MB)
- `<lang>-form-audio.json.gz` - Audio URLs for inflected forms
- `en-<lang>.json.gz` - English → target reverse index (~900–970 KB)

### `build_database.py`
Builds a clean, compact, frequency-ordered dictionary from extracted JSONL.

Filters applied:
- Removes "form-of" entries (keeps determiners and pronouns like `vos`, `mes`, `ceux`)
- Removes "character" entries (alphabet letters)
- Removes abbreviation-only entries
- Removes Louisiana-specific, obsolete, and archaic senses
- Normalizes gender tags (`m`, `f` first) and patches missing offensive tags

```bash
python3 build_database.py fr            # -> data/fr-dict.json
```

**Output**: `data/<lang>-dict.json` - Single JSON with frequency-ordered word index

### `build_10k.py`
Builds a subset dictionary from the top 10k most common words (based on frequency list).
Also builds a verb forms index for conjugation lookup.

```bash
python build_10k.py                    # -> data/fr-10k.json, data/fr-10k-forms.json
```

**Outputs**:
- `data/fr-10k.json` - Dictionary subset (~16 MB)
- `data/fr-10k-forms.json` - Conjugated form → infinitive mapping (~2 MB)

## Processed Languages

| Lang | Code | Entries | Words | Dict `.json.gz` | 10k `.json.gz` |
|------|------|---------|-------|-----------------|----------------|
| French | fr | 99,539 | 92,283 | 9.7 MB | 2.1 MB |
| Spanish | es | 116,335 | 105,072 | 11.4 MB | 2.35 MB |

## Output Format

```json
{
  "lang": "fr",
  "word_count": 92283,
  "words": {
    "parler": [
      {
        "word": "parler",
        "pos": "verb",
        "ipa": "/paʁ.le/",
        "audio": "https://...",
        "etymology": "...",
        "senses": [
          {
            "gloss": "to speak, talk",
            "tags": ["intransitive"],
            "examples": [{"text": "...", "en": "..."}]
          }
        ],
        "forms": [{"form": "parle", "tags": ["first-person", "present"]}]
      }
    ]
  }
}
```

## Forms Index Format

```json
{
  "forms": {
    "suis": ["être", "suivre"],
    "vis": ["voir", "vivre"],
    "parle": ["parler"]
  }
}
```

## Notes

- Form-of entries are filtered out to avoid duplicate/redundant definitions
- Louisiana French definitions are excluded
- Verb forms include IPA pronunciation where available
- Audio URLs from Wikimedia Commons included for many words
- 10k subset is designed for fast client-side loading in web apps
