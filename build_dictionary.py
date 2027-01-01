"""Build the compact Lectora lookup index from the CC BY-SA OpenRussian CSVs.
Usage: python build_dictionary.py /path/to/openrussian-csvs
Outputs dictionary-00.json through dictionary-15.json.
Source: https://github.com/Badestrand/russian-dictionary/tree/50e210c4803237779cb562bc1abcea529066031c
"""
import csv
import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent
VALID = re.compile(r"^[а-яё]+(?:-[а-яё]+)*$", re.I)

def normalize(text):
    return unicodedata.normalize("NFC", text.strip().lower().replace("’", "").replace("'", "").replace("\u0301", "").replace("‑", "-")).strip("*")

def is_form_field(k):
    return isinstance(k, str) and (
        re.fullmatch(r"(?:sg|pl)_(?:nom|gen|dat|acc|inst|prep)", k)
        or k.startswith(("decl_", "past_", "presfut_", "short_", "imperative_"))
        or k in ("comparative", "superlative")
    )

entries = []
forms = defaultdict(list)
lemma_ids = defaultdict(list)
seen_entries = {}
for filename, pos in [("nouns.csv", "noun"), ("verbs.csv", "verb"), ("adjectives.csv", "adjective"), ("others.csv", "other")]:
    with (SRC / filename).open(encoding="utf-8-sig", newline="") as file:
        for record in csv.DictReader(file, delimiter="\t"):
            lemma = normalize(record["bare"] or "")
            gloss = (record["translations_en"] or "").strip()
            if not VALID.fullmatch(lemma) or not gloss or gloss in ("-", "—", "?"):
                continue
            entry = (lemma, pos, gloss)
            idx = seen_entries.get(entry)
            if idx is None:
                idx = len(entries)
                entries.append(entry)
                seen_entries[entry] = idx
                lemma_ids[lemma].append(idx)
            words = {lemma}
            for key, value in record.items():
                if is_form_field(key) and value:
                    for part in re.split(r"[,;/]+", value):
                        word = normalize(part)
                        if VALID.fullmatch(word):
                            words.add(word)
            for word in sorted(words):
                if idx not in forms[word]:
                    forms[word].append(idx)

# A small set of regular grammatical aliases missing from the older CSV columns.
# These add no English definitions: they point to the source entry / lemma.
aliases = {
    "быть": "буду будешь будет будем будете будут",
    "я": "меня мне мной мною",
    "ты": "тебя тебе тобой тобою",
    "он": "его него ему нему им ним нём нем",
    "оно": "его него ему нему им ним нём нем",
    "она": "её ее неё нее ей ней ею нею",
    "мы": "нас нам нами",
    "вы": "вас вам вами",
    "они": "их них им ним ими ними",
    "себя": "себе собой собою",
    "один": "одна одно одни одного одной одних одному одним одними одну одном",
    "в": "во",
    "с": "со",
    "через": "чрез",
}
for lemma, variants in aliases.items():
    for variant in variants.split():
        for idx in lemma_ids.get(lemma, ()):
            if idx not in forms[variant]:
                forms[variant].append(idx)

# Books often omit the dots over ё. Keep exact matches first and add recognized
# ё spellings as alternatives for their е spellings. Do not invent definitions.
for word, idxs in list(forms.items()):
    if "ё" in word:
        dst = forms[word.replace("ё", "е")]
        for idx in idxs:
            if idx not in dst:
                dst.append(idx)

# Group by first Cyrillic character into 16 buckets. Each lemma is stored only
# once in a bucket; inflections refer to its numeric index. No English definition
# is copied for every grammatical word form.
buckets = [dict() for _ in range(16)]
for word, idxs in sorted(forms.items()):
    buckets[ord(word[0]) % 16][word] = idxs

sizes = []
for number, group in enumerate(buckets):
    used = sorted({idx for idxs in group.values() for idx in idxs})
    local = {idx: i for i, idx in enumerate(used)}
    compact = {"e": [entries[idx] for idx in used],
               "f": {word: (local[idxs[0]] if len(idxs) == 1 else [local[idx] for idx in idxs])
                     for word, idxs in group.items()}}
    path = OUT / f"dictionary-{number:02d}.json"
    path.write_text(json.dumps(compact, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sizes.append(path.stat().st_size)
print(f"{len(entries):,} entries · {len(forms):,} lookup forms · {sum(sizes)/1e6:.2f} MB across 16 shards · largest {max(sizes)/1e6:.2f} MB")
