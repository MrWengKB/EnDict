"""english.jsonl.gz -> EnDict's existing entry shape {m:[[pos,[[def,examples,synonyms,(Spelling)]]]], f:[[base,label]]}.
usage: python3 -I convert.py OUTDIR ENDICT_DIR      (ENDICT_DIR is only read)
"""
import gzip, json, re, sys, random
from collections import Counter

out, endict = sys.argv[1], sys.argv[2]
POS = {"Noun":"n","Proper noun":"n","Verb":"v","Adjective":"a","Participle":"a","Adverb":"r","Preposition":"p",
 "Conjunction":"c","Pronoun":"o","Interjection":"i","Prefix":"x","Suffix":"y","Article":"t"}
SPELL = {"alternative form","alternative spelling","alternative letter-case form"}
OK_KEY = re.compile(r"^(?:[^\W_]|['.\-])")   # same headword filter as tools/build.mjs

def form_label(rel):
    r = rel.lower()
    if r in SPELL: return "another spelling of"
    if re.search(r"\b(obsolete|archaic|misspelling|dated|rare|nonstandard|dialectal|eye dialect|pronunciation)\b", r): return None
    if "present participle" in r or r.endswith("ing form") or r == "gerund": return "-ing form of"
    if "third-person" in r or "third person" in r: return "present tense of"
    if "plural" in r and not re.search(r"past|present|indicative", r): return "plural of"
    if "past" in r: return "past tense of"
    if "comparative" in r: return "comparative of"
    if "superlative" in r: return "superlative of"
    return None

entries, names, st = {}, {}, Counter()
with gzip.open(out + "/english.jsonl.gz", "rt", encoding="utf-8") as f:
    for line in f:
        rec = json.loads(line)
        word = rec["word"]; key = word.lower()
        if not OK_KEY.match(key): st["skipped_symbol_headwords"] += 1; continue
        e = entries.setdefault(key, {"m": {}, "f": []})
        for x in rec["entries"]:
            proper = x["pos"] == "Proper noun"
            p = POS.get(x["pos"], "")
            for s in x["senses"]:
                fo = s.get("form_of")
                if fo:
                    lab = form_label(fo[0]["relation"])
                    if lab:
                        base = fo[0]["word"].split("#")[0].strip("[] ").lower()
                        if base and base != key and [base, lab] not in e["f"]: e["f"].append([base, lab])
                        continue
                st["senses_in"] += 1
                if s.get("partial"): st["senses_with_unrendered_markup_dropped"] += 1; continue
                g = s["gloss"]
                if s.get("labels"): g = "(" + ", ".join(s["labels"]) + ") " + g
                sense = [g, s.get("examples", [])[:2],
                         list(dict.fromkeys(v for v in s.get("synonyms", []) if v.lower() != key and "{" not in v and "[" not in v))]
                if word != key: sense.append(word)
                # name senses (proper nouns) are kept apart from the site's data
                lst = (names.setdefault(key, []) if proper else e["m"].setdefault(p, []))
                if not any(o[0] == g and o[3:] == sense[3:] for o in lst): lst.append(sense)

res = {}
for k, e in entries.items():
    o = {}
    for l in e["m"].values(): l.sort(key=lambda s: len(s) > 3)
    if e["m"]:
        low = lambda g: sum(1 for s in g if len(s) < 4)
        o["m"] = sorted(([p, l] for p, l in e["m"].items()), key=lambda g: (-low(g[1]), -len(g[1])))
    if e["f"]: o["f"] = e["f"]
    if o:
        res[k] = o

have = set()
with open(endict + "/data/words.txt", encoding="utf-8") as f:
    for l in f.read().split("\n"):
        if l: have.add(l[:-1].lower())
known = set(res) | have
with gzip.open(out + "/names.jsonl.gz", "wt", encoding="utf-8") as f:
    for k in sorted(names):
        f.write(json.dumps({k: {"m": [["n", names[k]]]}}, ensure_ascii=False, separators=(",", ":")) + "\n")
for k in list(res):
    o = res[k]
    if "f" in o:
        o["f"] = [l for l in o["f"] if l[0] in known]
        if not o["f"]: del o["f"]
    if not o: del res[k]

with gzip.open(out + "/endict-format.jsonl.gz", "wt", encoding="utf-8") as f:
    for k in sorted(res):
        f.write(json.dumps({k: res[k]}, ensure_ascii=False, separators=(",", ":")) + "\n")

mean = {k for k, o in res.items() if "m" in o}
new = mean - have
single = {k for k in new if " " not in k}
st.update(entries=len(res), with_meaning=len(mean), form_only=len(res) - len(mean),
    meanings=sum(len(l) for o in res.values() for _, l in o.get("m", [])),
    with_examples=sum(any(s[1] for _, l in o.get("m", []) for s in l) for o in res.values()),
    with_synonyms=sum(any(s[2] for _, l in o.get("m", []) for s in l) for o in res.values()),
    endict_headwords=len(have), endict_covered=len(have & set(res)), new_with_meaning=len(new),
    name_entries_kept_aside=len(names), names_not_in_endict=len(set(names) - have),
    new_phrases=len(new) - len(single), new_single_words=len(single))
json.dump(st, open(out + "/convert_stats.json", "w"), indent=1)
print(json.dumps(st, indent=1))
for w in ["selfie","app","blockchain","wi-fi","rizz","podcast","emoji","ghosting","children","ran","google","polish","abandon","cat","set"]:
    print(w, "| in EnDict" if w in have else "| NEW", "|", json.dumps(res.get(w), ensure_ascii=False)[:420])
random.seed(1)
print("--- random new single words")
for w in random.sample(sorted(single), 25): print(w, json.dumps(res[w], ensure_ascii=False)[:220])
