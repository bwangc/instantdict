#!/usr/bin/env python3
"""
Build English -> Target Language reverse index from dictionary (supports fr, es, etc.).

Pipeline Truth Contract v2:
- Symmetrical FR & ES scoring (interjections, per-sense vulgar demotion, regional/slang penalties)
- Clean 3-4 word lexical phrase support (pomme de terre, s'il vous plaît, fin de semana)
- Smooth frequency bonus across the full 1..10,000 range
- Diacritic/apostrophe/hyphen-safe English word extraction
- Unified frequency loading (first occurrence, NFC, oe->œ ONLY for fr)
- Reads data/<lang>-dict.json directly (fallback web/data/<lang>-dict.json.gz)

Usage:
    python build_en_fr_index.py          # defaults to fr
    python build_en_fr_index.py es       # builds web/data/en-es.json.gz
    python build_en_fr_index.py --lang es
"""

import argparse
import gzip
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

FREQ_FILES = {
    'fr': 'french_10k_cleaned.tsv',
    'es': 'spanish_10k_cleaned.tsv',
}

# English queries whose canonical translation is an interjection (do not penalize pos=='intj')
INTERJECTION_QUERIES = {
    'hello', 'hi', 'hey', 'goodbye', 'bye', 'farewell', 'please',
    'thanks', 'thank', 'sorry', 'pardon', 'excuse', 'yes', 'no',
    'welcome', 'cheers', 'bravo', 'ouch', 'wow',
}

# Narrow regional/dialect tags; mildly penalized so standard translations rank #1
NARROW_REGION_TAGS = {
    'Argentina', 'Bolivia', 'Chile', 'Colombia', 'Costa-Rica', 'Cuba',
    'Dominican-Republic', 'Ecuador', 'El-Salvador', 'Guatemala', 'Honduras',
    'Mexico', 'Nicaragua', 'Panama', 'Paraguay', 'Peru', 'Philippines',
    'Puerto-Rico', 'Rioplatense', 'Spain', 'Uruguay', 'Venezuela',
    'Andalusia', 'Canary-Islands', 'Caribbean', 'Central-America',
    'Quebec', 'Québec', 'Canada', 'Belgium', 'Switzerland', 'Africa',
    'Acadia', 'Antilles', 'Reunion', 'Réunion', 'regional', 'dialectal',
}

# Tags that indicate vulgar/offensive content in dictionary entries
# Note: 'derogatory' is too broad (638 words including bled, bœuf, aboyer)
VULGAR_TAGS = {'vulgar', 'offensive', 'slur', 'ethnic'}

# Unambiguously vulgar/explicit English queries that unlock vulgar target-language results.
# Everyday polysemous words (screw, balls, jerk, bum, cock, butt) are intentionally EXCLUDED
# so clean primary translations (vis/visser, balle/pelota, etc.) always rank above vulgar slang.
VULGAR_ENGLISH = {
    'fuck', 'fucking', 'fucked', 'fucker', 'shit', 'shitty', 'bullshit',
    'ass', 'asshole', 'arse', 'arsehole', 'bitch', 'whore', 'slut', 'cunt',
    'dick', 'piss', 'pissed', 'bastard', 'damn', 'damned',
    'crap', 'crappy', 'butthole', 'blowjob',
    # Explicit anatomy / sexual / excretory terms
    'penis', 'vagina', 'testicle', 'testicles', 'anus',
    'prostitute', 'brothel', 'whorehouse', 'pimp',
    'defecate', 'urinate', 'fart', 'cum', 'ejaculate',
    'bugger', 'turd', 'prick',
}

# English words that commonly appear in explanatory gloss text but aren't translations
ENGLISH_STOPWORDS = {
    # Articles and determiners
    'a', 'an', 'the', 'this', 'that', 'these', 'those',
    # Prepositions
    'of', 'in', 'on', 'at', 'by', 'for', 'to', 'from', 'with', 'into', 'onto',
    'about', 'after', 'before', 'between', 'through', 'during', 'without',
    'under', 'over', 'above', 'below', 'against', 'among', 'within',
    # Conjunctions
    'and', 'or', 'but', 'if', 'than', 'as', 'so', 'yet', 'nor',
    'whether', 'either', 'neither', 'both',
    # Pronouns (keep who->qui, what->quoi, which->lequel)
    'it', 'its', 'he', 'she', 'they', 'we',
    # Auxiliary/modal verbs (keep base forms: be, have, do)
    'is', 'are', 'was', 'were', 'been', 'being',
    'has', 'had', 'having',
    'does', 'did', 'doing', 'done',
    'will', 'would', 'shall', 'should', 'may', 'might', 'must', 'can', 'could',
    # Common explanatory adverbs (keep always, never)
    'not', 'also', 'often', 'usually', 'especially', 'particularly',
    'generally', 'typically', 'sometimes',
    # Other noise words
    'such', 'some', 'any', 'each', 'every', 'other', 'another',
    'up', 'out', 'off',
}

FR_ELISION_PREFIX_RE = re.compile(r"^(?:l|d|j|qu|n|s|m|t|c)['’](.+)$", re.IGNORECASE)


def fold_english_text(text: str) -> str:
    """Fold Unicode diacritics cleanly (café -> cafe, naïve -> naive) and normalize quotes/dashes."""
    decomposed = unicodedata.normalize('NFD', text)
    ascii_folded = ''.join(ch for ch in decomposed if unicodedata.category(ch) != 'Mn')
    ascii_folded = ascii_folded.replace('’', "'").replace('‘', "'").replace('–', '-').replace('—', '-')
    return ascii_folded


def extract_english_words(gloss: str) -> list:
    """Extract meaningful English words from a gloss without mangling accents, apostrophes, or hyphens."""
    # Remove parenthetical content like "(something)"
    gloss_clean = re.sub(r'\([^)]*\)', '', gloss)
    gloss_clean = fold_english_text(gloss_clean)
    # Remove double quotes (keep internal single apostrophes like o'clock)
    gloss_clean = re.sub(r'["“”]', ' ', gloss_clean)
    # Split on common delimiters (always split slash for both FR and ES: grey/gray, mould/mold)
    gloss_clean = re.sub(r'[,;:/]', ' ', gloss_clean)

    gloss_words = gloss_clean.split()

    words = []
    for raw_tok in gloss_words:
        original_tok = raw_tok.strip("'")
        # Strip outer non-letters while preserving internal apostrophes/hyphens (o'clock, ice-cream)
        tok = re.sub(r'^[^a-zA-Z]+|[^a-zA-Z]+$', '', original_tok)
        if not tok:
            continue
        is_proper_noun = (
            tok[0].isupper()
            and len(gloss_words) == 1  # Single-word gloss like "May"
        )
        word = tok.lower()
        # Strip trailing possessive 's (e.g. "someone's" -> "someone")
        if word.endswith("'s") and len(word) > 3:
            word = word[:-2]
        # Skip invalid punctuation sequences or very short words
        if len(word) < 2 or not re.fullmatch(r"[a-z]+(?:['-][a-z]+)*", word):
            continue
        if word in ENGLISH_STOPWORDS and not is_proper_noun:
            continue
        words.append(word)
    return words


# Common English synonyms - bidirectional mapping
SYNONYM_GROUPS = [
    ('start', 'begin', 'commence'),
    ('end', 'finish', 'terminate', 'conclude'),
    ('stop', 'halt', 'cease'),
    ('big', 'large', 'great'),
    ('small', 'little', 'tiny'),
    ('fast', 'quick', 'rapid'),
    ('slow', 'sluggish'),
    ('happy', 'glad', 'joyful'),
    ('sad', 'unhappy', 'sorrowful'),
    ('beautiful', 'pretty', 'lovely', 'gorgeous', 'handsome', 'attractive'),
    ('ugly', 'hideous'),
    ('good', 'fine', 'nice'),
    ('bad', 'poor', 'terrible'),
    ('speak', 'talk', 'converse'),
    ('walk', 'stroll'),
    ('run', 'sprint', 'dash'),
    ('buy', 'purchase'),
    ('sell', 'vend'),
    ('see', 'view', 'observe'),
    ('hear', 'listen'),
    ('smell', 'sniff'),
    ('eat', 'consume', 'devour'),
    ('drink', 'sip', 'gulp'),
    ('give', 'donate', 'grant'),
    ('take', 'grab', 'seize'),
    ('make', 'create', 'produce'),
    ('break', 'shatter', 'smash'),
    ('fix', 'repair', 'mend'),
    ('help', 'assist', 'aid'),
    ('hurt', 'injure', 'harm'),
    ('love', 'adore'),
    ('hate', 'detest', 'loathe'),
    ('want', 'desire', 'wish'),
    ('need', 'require'),
    ('know', 'understand', 'comprehend'),
    ('think', 'believe', 'consider'),
    ('remember', 'recall', 'recollect'),
    ('forget', 'overlook'),
    ('find', 'discover', 'locate'),
    ('lose', 'misplace'),
    ('search', 'seek', 'look for'),
    ('show', 'display', 'exhibit'),
    ('hide', 'conceal'),
    ('open', 'unlock'),
    ('close', 'shut'),
    ('answer', 'reply', 'respond'),
    ('ask', 'inquire', 'question'),
    ('tell', 'inform', 'notify'),
    ('cry', 'weep', 'sob'),
    ('laugh', 'chuckle', 'giggle'),
    ('sleep', 'slumber', 'rest'),
    ('wake', 'awaken', 'rouse'),
    ('live', 'exist', 'dwell'),
    ('die', 'perish', 'expire'),
    ('clean', 'wash', 'cleanse'),
    ('dirty', 'soil', 'stain'),
    ('bike', 'bicycle', 'cycle'),
    ('car', 'automobile', 'vehicle'),
    ('plane', 'airplane', 'aircraft'),
    ('home', 'house', 'dwelling'),
    ('room', 'chamber'),
]


def build_synonym_map():
    """Build bidirectional synonym lookup."""
    syn_map = {}
    for group in SYNONYM_GROUPS:
        for word in group:
            syn_map[word] = set(group) - {word}
    return syn_map


SYNONYMS = build_synonym_map()


def load_frequency_ranks(base_dir: Path, lang_code: str = 'fr') -> dict:
    """Load 1-based word frequency ranks (first occurrence wins, NFC, oe->œ ONLY for fr)."""
    freq_name = FREQ_FILES.get(lang_code, f'{lang_code}_10k_cleaned.tsv')
    freq_path = base_dir / freq_name
    if not freq_path.exists():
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


def compute_phrase_freq_bonus(phrase: str, freq_ranks: dict, lang_code: str) -> int:
    """Modest familiarity bonus for lexical multi-word phrases composed of common words (e.g. pomme de terre, s'il vous plaît)."""
    tokens = phrase.split()
    matched_ranks = []
    for tok in tokens:
        t = tok.lower()
        if t in freq_ranks:
            matched_ranks.append(freq_ranks[t])
        elif lang_code == 'fr':
            m = FR_ELISION_PREFIX_RE.match(t)
            if m and m.group(1) in freq_ranks:
                matched_ranks.append(freq_ranks[m.group(1)])
    if len(matched_ranks) < max(2, (len(tokens) + 1) // 2):
        return 0
    avg_rank = sum(matched_ranks) / len(matched_ranks)
    return max(0, round(130 * (1 - avg_rank / 10000)))


def load_dictionary(base_dir: Path, lang_code: str) -> dict:
    """Read dictionary directly from data/<lang>-dict.json, falling back to web/data/<lang>-dict.json.gz."""
    raw_json_path = base_dir / f'data/{lang_code}-dict.json'
    if raw_json_path.exists():
        print(f"Loading dictionary from {raw_json_path.relative_to(base_dir)}...")
        with open(raw_json_path, 'r', encoding='utf-8') as f:
            return json.load(f)
    gz_path = base_dir / f'web/data/{lang_code}-dict.json.gz'
    print(f"Loading dictionary from {gz_path.relative_to(base_dir)}...")
    with gzip.open(gz_path, 'rt', encoding='utf-8') as f:
        return json.load(f)


def main(lang_code='fr'):
    base_dir = Path(__file__).parent.parent

    print(f"Loading frequency list for '{lang_code}'...")
    freq_ranks = load_frequency_ranks(base_dir, lang_code)
    print(f"  Loaded {len(freq_ranks)} frequency ranks")

    full_dict = load_dictionary(base_dir, lang_code)

    # Identify strictly vulgar words symmetrically for BOTH FR and ES:
    # everyday words with clean primary senses (queue, moule, pipe, baiser, ir, dar, madre, gato, leche)
    # stay clean for their non-vulgar senses while their vulgar senses are filtered per-sense below.
    print("Identifying strictly vulgar words from tags...")
    vulgar_words = set()
    for target_word, entries in full_dict['words'].items():
        all_senses = [s for e in entries for s in e.get('senses', [])]
        has_clean_entry = any(
            e.get('senses') and not (set(e['senses'][0].get('tags', [])) & VULGAR_TAGS)
            for e in entries
        )
        if all_senses and (
            all(set(s.get('tags', [])) & VULGAR_TAGS for s in all_senses)
            or not has_clean_entry
        ):
            vulgar_words.add(target_word)
    print(f"  Found {len(vulgar_words)} strictly vulgar/offensive words")

    # Pre-compute dominant POS for each word
    print("Computing dominant POS...")
    dominant_pos = {}
    for target_word, entries in full_dict['words'].items():
        pos_counts = {}
        for entry in entries:
            pos = entry.get('pos', '')
            pos_counts[pos] = pos_counts.get(pos, 0) + 1
        if pos_counts:
            max_pos = max(pos_counts, key=pos_counts.get)
            max_count = pos_counts[max_pos]
            if max_count > 1 or len(pos_counts) == 1:
                dominant_pos[target_word] = max_pos

    print("Building reverse index...")
    en_to_target = defaultdict(list)
    en_direct_salience = defaultdict(float)
    en_occ_count = defaultdict(int)
    salience_skip_tags = VULGAR_TAGS | {'slang', 'colloquial', 'informal', 'archaic', 'dated', 'obsolete'}
    single_en_word_re = re.compile(r"^[a-z][a-z'\-]{0,24}$")

    phrasal_particles_set = {
        'oneself', 'yourself', 'himself', 'herself', 'itself', 'ourselves', 'themselves',
        'out', 'up', 'down', 'in', 'off', 'on', 'away', 'back', 'over', 'around', 'about', 'through',
    }
    parens_re = re.compile(r'\([^)]*\)')
    parens_space_re = re.compile(r'\s*\([^)]*\)')
    seg_split_re = re.compile(r'[,;/]')
    special_paren_re = re.compile(
        r'\([^)]*\b(?:when|especially|specifically|formal|informal|phone|slang|again|back)\b[^)]*\)'
    )
    alt_delim_re = re.compile(r'(?:;|/|,\s+(?=to\s))')
    term_delims = frozenset(',;: (/')

    def matches_segment_head(seg: str, word: str) -> bool:
        """True if segment starts with exact complete word `word` or `to word`."""
        s = seg.lstrip()
        if s.startswith('to '):
            s = s[3:]
        if not s.startswith(word):
            return False
        end = len(word)
        return end == len(s) or s[end] in term_delims

    compound_suffixes = {
        'sign', 'mark', 'board', 'line', 'light', 'engine', 'bottle',
        'machine', 'box', 'man', 'woman', 'house', 'room', 'car', 'boat',
        'plane', 'train', 'station', 'shop', 'store', 'office', 'school',
        'chocolate', 'coffee', 'tea', 'water', 'juice', 'wine', 'beer',
        'milk', 'cake', 'pie', 'cream', 'sauce', 'soup', 'salad', 'bread',
        'wave', 'storm', 'day', 'night', 'time', 'year', 'week', 'month',
        'war', 'game', 'show', 'film', 'movie', 'book', 'story', 'song',
    }
    elaboration_words = ('to', 'of', 'and', 'or', 'in', 'for', 'as', 'that', 'which', 'with')

    for target_word, entries in full_dict['words'].items():
        # Allow up to 4 words so core lexical phrases (pomme de terre, s'il vous plaît, fin de semana) are indexed
        word_count = len(target_word.split())
        if word_count > 4:
            continue
        if any(c in target_word for c in ('/', '(', ')')):
            continue

        for entry in entries:
            pos = entry.get('pos', '')
            senses = entry.get('senses', [])
            for sense_idx, sense in enumerate(senses):
                gloss = sense.get('gloss', '')
                if not gloss:
                    continue

                # Skip verbose descriptive glosses for 3-4 word phrases
                if word_count >= 3 and len(gloss) > 50 and ';' not in gloss and ',' not in gloss[:30]:
                    continue

                sense_tags_set = set(sense.get('tags', []))
                is_vulgar_sense = bool(sense_tags_set & VULGAR_TAGS)
                en_words = extract_english_words(gloss)
                if not en_words:
                    continue
                gloss_folded_lower = fold_english_text(gloss).lower()
                gloss_no_parens = parens_re.sub('', gloss)
                paren_match = bool(special_paren_re.search(gloss_folded_lower))
                first_segment = seg_split_re.split(parens_space_re.sub('', gloss_folded_lower), 1)[0].strip()

                # Accumulate English headword salience from clean direct 1-word glosses
                if pos != 'name' and word_count <= 3 and not (sense_tags_set & salience_skip_tags):
                    tw_rank = freq_ranks.get(target_word, 50000)
                    pos_w = 0.25 if (target_word in dominant_pos and pos != dominant_pos[target_word]) else 1.0
                    clean_for_sal = parens_space_re.sub('', gloss_folded_lower).strip()
                    seen_sal = set()
                    for seg in seg_split_re.split(clean_for_sal):
                        seg = seg.strip()
                        if seg.startswith('to '):
                            seg = seg[3:].strip()
                        if seg not in seen_sal and single_en_word_re.match(seg):
                            seen_sal.add(seg)
                            en_direct_salience[seg] += pos_w / (tw_rank + 40.0 + sense_idx * 300.0)
                for ew_occ in en_words:
                    en_occ_count[ew_occ] += 1
                segment_words = first_segment.split()
                if len(segment_words) >= 3 and segment_words[0] == 'to':
                    segment_words = segment_words[1:]
                is_abbr_gloss = gloss_folded_lower.startswith('short for ')
                gloss_tokens_raw = gloss_folded_lower.split()
                alt_segments = alt_delim_re.split(gloss_folded_lower)[1:]
                first_orig_word = gloss.split()[0] if gloss else ''
                is_multiword_desc_cap = (
                    word_count > 1 and bool(first_orig_word)
                    and first_orig_word[0].isupper() and first_orig_word.lower() != 'i'
                )
                is_multiword_long = word_count > 1 and len(gloss) > 50 and ';' not in gloss and ',' not in gloss[:30]

                for i, en_word in enumerate(en_words):
                    words_to_index = [(en_word, 0)]
                    if en_word in SYNONYMS:
                        for syn in SYNONYMS[en_word]:
                            words_to_index.append((syn, 80))

                    # Check phrasal verb / phrasal adj / gerund exclusions in O(1)
                    is_excluded = is_abbr_gloss
                    if not is_excluded and len(gloss_tokens_raw) >= 2:
                        if gloss_tokens_raw[0] == 'to' and len(gloss_tokens_raw) >= 3 and gloss_tokens_raw[1] == en_word:
                            raw_nxt = gloss_tokens_raw[2]
                            if not raw_nxt.startswith('('):
                                nxt = raw_nxt.rstrip(',;:.)')
                                nxt2 = (nxt + ' ' + gloss_tokens_raw[3].rstrip(',;:.)')) if len(gloss_tokens_raw) >= 4 else ''
                                if (nxt in phrasal_particles_set
                                        or nxt2 in ('each other', 'one another')
                                        or (nxt.isalpha() and len(nxt) > 4 and nxt.endswith('ing')
                                            and nxt not in ('something', 'anything', 'nothing', 'everything', 'thing'))):
                                    is_excluded = True
                        elif gloss_tokens_raw[0] == en_word:
                            raw_nxt = gloss_tokens_raw[1]
                            if not raw_nxt.startswith('('):
                                nxt = raw_nxt.rstrip(',;:.)')
                                nxt2 = (nxt + ' ' + gloss_tokens_raw[2].rstrip(',;:.)')) if len(gloss_tokens_raw) >= 3 else ''
                                if nxt in phrasal_particles_set or nxt2 in ('each other', 'one another'):
                                    is_excluded = True

                    is_start_match = not is_excluded and matches_segment_head(gloss_folded_lower, en_word)
                    is_alt_match = any(matches_segment_head(seg, en_word) for seg in alt_segments)

                    if is_start_match and (is_multiword_desc_cap or is_multiword_long):
                        is_start_match = False

                    # For 3-4 word phrases, ONLY index clean direct start/alt translations (no stray words)
                    if word_count >= 3 and not (is_start_match or is_alt_match):
                        continue

                    # Compound phrase check in first segment (e.g. "salty dog", "potato peeler")
                    is_compound_modifier = (
                        len(segment_words) >= 2
                        and segment_words[0] == en_word
                        and segment_words[1] not in elaboration_words
                    )
                    # Multi-word "X of Y" idioms (e.g. "house of cards" -> château de cartes) are not direct headwords for X
                    is_multiword_of_idiom = (
                        word_count >= 2
                        and len(segment_words) >= 3
                        and segment_words[0] == en_word
                        and segment_words[1] == 'of'
                    )
                    if is_compound_modifier or is_multiword_of_idiom:
                        is_start_match = False
                        if word_count >= 3 and not is_alt_match:
                            continue

                    for index_word, syn_penalty in words_to_index:
                        # Per-sense vulgar filtering symmetrically for BOTH FR and ES:
                        # never let vulgar senses pollute non-vulgar English queries!
                        if is_vulgar_sense and index_word not in VULGAR_ENGLISH:
                            continue

                        score = -syn_penalty

                        # Symmetrical interjection handling for FR & ES:
                        # only penalize noise interjections, NOT lexical interjections (merci, bonjour, gracias, hola)
                        if pos == 'intj' and index_word not in INTERJECTION_QUERIES:
                            score -= 150

                        # Symmetrical slang/colloquial and narrow-regional penalties for FR & ES
                        if sense_tags_set & {'slang', 'colloquial', 'informal'}:
                            score -= 80
                        if sense_tags_set & NARROW_REGION_TAGS:
                            score -= 40

                        # Proper nouns penalty
                        if pos == 'name':
                            score -= 200

                        # Minor POS penalty
                        if target_word in dominant_pos and pos != dominant_pos[target_word]:
                            score -= 100

                        # Uncommon loanword penalty
                        if target_word.lower() == index_word.lower() and target_word not in freq_ranks:
                            score -= 100

                        # Smooth frequency bonus across the full 1..10,000 range
                        if target_word in freq_ranks:
                            rank = freq_ranks[target_word]
                            score += max(0, round(300 * (1 - rank / 10000)))
                        elif word_count >= 2 and (is_start_match or is_alt_match) and syn_penalty == 0:
                            score += compute_phrase_freq_bonus(target_word, freq_ranks, lang_code)

                        # First extracted word bonus
                        if i == 0:
                            score += 50

                        if is_compound_modifier:
                            score -= 100

                        if is_start_match or is_alt_match:
                            if is_start_match:
                                base_bonus = 200 if ';' not in gloss_no_parens else 100
                            else:
                                base_bonus = 150 if ';' not in gloss_no_parens else 75

                            if sense_idx >= 2:
                                base_bonus = base_bonus // 2
                            elif sense_idx == 1:
                                base_bonus = base_bonus * 3 // 4

                            score += (base_bonus // 4) if paren_match else base_bonus
                        elif i < 3:
                            score += 50

                        # Primary sense bonus
                        if sense_idx == 0:
                            score += 100
                        elif sense_idx == 1:
                            score += 50
                        elif sense_idx >= 5:
                            score -= 50

                        # Single-word preference
                        if word_count == 1:
                            score += 30
                        elif word_count >= 3 and pos not in ('noun', 'phrase', 'verb', 'intj'):
                            score -= 30

                        # POS-context bonuses
                        if pos == 'verb' and gloss_folded_lower.startswith('to '):
                            score += 30
                        elif pos in ('noun', 'adj'):
                            score += 20
                            gwords = gloss_folded_lower.split()
                            if len(gwords) == 2 and gwords[1] in compound_suffixes:
                                score -= 150

                        en_to_target[index_word].append((target_word, score))

    print("Sorting and deduplicating...")
    unsorted_entries = {}
    en_top_score = {}
    for en_word, target_list in en_to_target.items():
        if len(en_word) > 30:
            continue
        if 'www' in en_word or 'pdf' in en_word or 'http' in en_word:
            continue

        best_scores = {}
        for tw, score in target_list:
            if tw not in best_scores or score > best_scores[tw]:
                best_scores[tw] = score

        # Word-level vulgar filter (strictly vulgar words only) for non-vulgar queries
        if en_word not in VULGAR_ENGLISH:
            best_scores = {tw: sc for tw, sc in best_scores.items() if tw not in vulgar_words}

        sorted_targets = sorted(best_scores.items(), key=lambda x: (-x[1], x[0]))[:10]
        if sorted_targets:
            unsorted_entries[en_word] = [tw for tw, _ in sorted_targets]
            en_top_score[en_word] = sorted_targets[0][1]

    # Order JSON keys by English headword salience/frequency so client autocomplete ranks common words first (0 extra bytes!)
    sorted_en_keys = sorted(
        unsorted_entries.keys(),
        key=lambda w: (-round(en_direct_salience.get(w, 0.0), 8), -en_occ_count.get(w, 0), -en_top_score.get(w, 0), w),
    )
    final_index = {w: unsorted_entries[w] for w in sorted_en_keys}

    print(f"Index has {len(final_index)} English words")

    print("\nSample entries:")
    for word in ['speak', 'eat', 'house', 'beautiful', 'love', 'potato', 'please', 'thanks', 'screw']:
        if word in final_index:
            print(f"  {word}: {final_index[word][:5]}")

    output_path = base_dir / f'web/data/en-{lang_code}.json.gz'
    print(f"\nWriting to {output_path}...")
    raw = json.dumps(final_index, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    with open(output_path, 'wb') as raw_f:
        with gzip.GzipFile(filename='', mode='wb', fileobj=raw_f, compresslevel=9, mtime=0) as f:
            f.write(raw)

    size_kb = output_path.stat().st_size / 1024
    print(f"Done! Output size: {size_kb:.1f} KB")
    return output_path


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Build English -> target language reverse index')
    parser.add_argument('lang_pos', nargs='?', default=None, help='Language code (default: fr)')
    parser.add_argument('--lang', '-l', dest='lang_opt', default=None, help='Language code (default: fr)')
    cli_args = parser.parse_args()
    main(cli_args.lang_opt or cli_args.lang_pos or 'fr')
