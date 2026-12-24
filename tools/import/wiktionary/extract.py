"""Extract English entries from an enwiktionary XML dump into JSONL.gz.
usage: python3 -I extract.py DUMP.xml.bz2 OUTDIR [--limit N]
"""
import gzip, html, json, multiprocessing as mp, re, subprocess, sys
import xml.etree.ElementTree as ET
from collections import Counter

POS = {"Noun","Verb","Adjective","Adverb","Pronoun","Preposition","Conjunction","Interjection",
 "Determiner","Article","Numeral","Number","Proper noun","Phrase","Proverb","Prepositional phrase",
 "Prefix","Suffix","Infix","Interfix","Circumfix","Affix","Combining form","Letter","Symbol",
 "Punctuation mark","Contraction","Particle","Participle","Diacritical mark"}

HEAD = re.compile(r"^(={2,6})\s*([^=].*?)\s*\1\s*$")
LINK = re.compile(r"\[\[([^\[\]]*)\]\]")
TMPL = re.compile(r"\{\{((?:[^{}]|\{(?!\{)|\}(?!\}))*)\}\}")
NAMED = re.compile(r"^\s*([A-Za-z0-9_\- ]+?)\s*=(.*)$", re.S)
INLINE = re.compile(r"<[a-z]+[0-9]?:(?:[^<>]|<[^<>]*>)*>")

def link(m):
    body = m.group(1)
    target, _, shown = body.partition("|")
    if re.match(r"(?i)\s*(file|image|category)\s*:", target): return ""
    if shown: return shown.split("|")[-1]
    return re.sub(r"^:?(w|s|wikipedia|wikisource|mw):", "", target).split("#")[0] or target.lstrip("#")

ALIAS = {"cens sp":"censored spelling of","alt case form":"alternative letter-case form of","rare form":"rare form of","dated form":"dated form of","dated sp":"dated spelling of","rare sp":"rare spelling of","pron sp":"pronunciation spelling of","uncom form":"uncommon form of","altspell":"alternative spelling of","alt form":"alternative form of","altform":"alternative form of","alt form of":"alternative form of",
 "alt sp":"alternative spelling of","altsp":"alternative spelling of","alt spell":"alternative spelling of",
 "alt case":"alternative letter-case form of","altcase":"alternative letter-case form of",
 "init of":"initialism of","abbr of":"abbreviation of","syn of":"synonym of","synof":"synonym of",
 "obs sp":"obsolete spelling of","obs form":"obsolete form of","arch form":"archaic form of",
 "arch sp":"archaic spelling of","missp":"misspelling of","stand sp":"standard spelling of",
 "standsp":"standard spelling of","dim of":"diminutive of","former name":"former name of"}
TAGS = {"s":"singular","p":"plural","past":"past","spast":"simple past","part":"participle",
 "pres":"present","ptcp":"participle","past|part":"past participle","ger":"gerund","3":"third-person",
 "s-verb-form":"third-person singular present","comd":"comparative","supd":"superlative",
 "comparative":"comparative","superlative":"superlative","ed-form":"simple past and past participle",
 "ing-form":"present participle","and":"and",";":";","indc":"indicative","subj":"subjunctive","poss":"possessive"}
DROP = {"senseid","sid","attention","attn","rfv-sense","rfd-sense","rfd-redundant","defdate","c","top","topics","cat",
 "categorize","cln","rfclarify","anchor","rfex","rfquote","rfquote-sense","rfdef","rfv-etym","tbot entry",
 "multiple images","wikipedia","wp","swp","pedia","see","seecites","seemorecites","seeMoreCites","refn","ref",
 "+preo","+obj","+posttext","+prep","construed with","sense-lite","tea room sense","rfc-sense","rfc","rfinfl"}
TEXT1 = {"italic","non-gloss definition","non-gloss","ngd","n-g","ng","taxlink","taxfmt","vern","pedlink","nowrap",
 "smallcaps","sc","sup","sub","ko-inline","lang-lite","upright","pedialite","unsupported","1","ux-lite",
 "specieslink","nobr","smc","small","mono","IPAchar","ipachar","overline","angbr","keypress","nw"}

class R:
    def __init__(self): self.unknown = Counter(); self.bad = False; self.form_of = []; self.labels = []
    def tmpl(self, m):
        parts = m.group(1).split("|")
        name = parts[0].strip()
        pos, kw = [], {}
        for p in parts[1:]:
            n = NAMED.match(p)
            if n: kw[n.group(1)] = n.group(2).strip()
            else: pos.append(INLINE.sub("", p).strip())
        a = lambda i: pos[i] if i < len(pos) else ""
        low = name.lower()
        if low in ("lb","label","lbl","tlb","term-label"):
            out, sep = [], False
            for x in pos[1:]:
                if x == "_": sep = False
                elif x in ("or","and"): out.append(" " + x); sep = False
                elif x == ",": out.append(","); sep = True
                else:
                    if out: out.append(", " if sep else " ")
                    out.append(x); sep = True
            s = "".join(out).strip()
            if s: self.labels.append(s)
            return ""
        if low in ("l","m","link","mention","l-self","m-self","ll","l-lite","m-lite","m+","l+","cog","noncog","der","inh","bor","l/en"):
            return a(2) or a(1) or a(0)
        if name == "w": return a(1) or a(0)
        if low == "cap": t = a(0); return t[:1].upper() + t[1:]
        if low == "glossary": return a(1) or a(0)
        if low == "short for": return "short for " + (a(2) or a(1))
        if low in ("bc","bce","ce","ad","b.c.e.","c.e."): return low.upper()
        if low == "nbsp": return " "
        if low == "ndash": return "–"
        if low in ("gloss","gl"): return "(" + a(0) + ")"
        if low in ("q","qualifier","qual","i","qf","sense","s","a","accent"): return "(" + ", ".join(pos) + ")"
        if name in DROP or low in DROP: return ""
        if name in TEXT1 or low in TEXT1: return a(0)
        if low in (",",): return ","
        if low == "...": return "…"
        if low in ("frac","fraction"): return "/".join(pos)
        if low in ("sup2",): return a(0)
        if low in ("inflection of","infl of"):
            term = a(2) or a(1)
            tags = [TAGS.get(t, t) for t in pos[3:] if t]
            self.form_of.append((term, " ".join(tags)))
            return (" ".join(tags) + " of " if tags else "inflection of ") + term
        canon = ALIAS.get(low, low)
        if canon.endswith(" of"):
            if low.startswith("en-"):
                term = a(1) if a(0) == "en" else a(0); canon = canon[3:]
            else: term = a(2) or a(1)
            if not term: self.bad = True; self.unknown[low] += 1; return ""
            self.form_of.append((term, canon[:-3]))
            gl = kw.get("t") or a(3)
            return canon + " " + term + (" (" + gl + ")" if gl else "")
        if low == "given name":
            g = a(1) or kw.get("gender","")
            src = kw.get("from","")
            return ("a " + (g + " " if g else "") + "given name" + (" from " + src if src and len(src) > 3 else "")).strip()
        if low == "surname":
            q = a(1); src = kw.get("from","")
            return "a " + (q + " " if q else "") + "surname" + (" from " + src if src and len(src) > 3 else "")
        if low == "place":
            words, places = [], []
            for x in pos[1:]:
                if "/" in x and not places and not words: words.append(x.replace("/", " and "))
                elif "/" in x:
                    v = x.split("/")[-1]
                    if v: places.append(v)
                elif not words: words.append(x)
                else:
                    if places: words.append(", ".join(places)); places = []
                    words.append(x)
            head = words[0] if words else "place"
            head = re.sub(r"<<[a-z]+/([^<>]*)>>", r"\1", head)
            rest = " ".join(words[1:])
            tail = ", ".join(places)
            s = head if "<<" in m.group(0) else "a " + head
            if rest: s += " " + rest
            if tail: s += " in " + tail
            extra = kw.get("t") or kw.get("t1")
            if extra: s = extra + ", " + s
            return re.sub(r"<<(?:[^<>/]*/)?([^<>]*)>>", r"\1", s)
        if low in ("&lit",):
            return "Used other than figuratively or idiomatically: see " + ", ".join(pos[1:])
        self.unknown[low] += 1; self.bad = True
        return ""

    def render(self, s):
        s = INLINE.sub("", s) if "<t:" in s or "<q:" in s else s
        for _ in range(4): s = LINK.sub(link, s)
        for _ in range(8):
            s, n = TMPL.subn(self.tmpl, s)
            if not n: break
        if "{{" in s or "}}" in s: self.bad = True; s = re.sub(r"\{\{|\}\}", "", s)
        s = re.sub(r"<[^<>]*>", "", s)
        s = re.sub(r"'{2,}", "", s)
        s = re.sub(r"\[https?://\S+ ?([^\]]*)\]", r"\1", s)
        s = re.sub(r"(?<![A-Za-z])(?:w|wikipedia):(?=\S)", "", s)
        s = html.unescape(s).replace("\xa0", " ")
        s = re.sub(r"\(\s*\)", "", s)
        s = re.sub(r"\s+([,.;:])", r"\1", s)
        return re.sub(r"\s{2,}", " ", s).strip(" \t,;:")

def strip_nested(line):
    start = line.find("{{")
    if start < 0: return line
    inner = line[start+2:]
    while True:
        inner, n = TMPL.subn("", inner)
        if not n: break
    return INLINE.sub("", line[:start+2] + inner)

def thesaurus_terms(line):
    line = strip_nested(line)
    out = []
    for m in re.finditer(r"\{\{(?:l|m|link|l-lite)\|en\|([^|{}]*)(?:\|([^|{}=]*))?[^{}]*\}\}", line):
        out.append(m.group(2) or m.group(1))
    for m in re.finditer(r"\{\{(?:col|col[1-6]|col-auto)\|en\|([^{}]*)\}\}", line):
        out += [INLINE.sub("", x) for x in m.group(1).split("|") if "=" not in INLINE.sub("", x)]
    if not out:
        out = [m.group(1).split("|")[-1] for m in LINK.finditer(line) if ":" not in m.group(1)]
    return [x.strip() for x in out if x.strip() and not x.startswith("Thesaurus:") and not set("{}<>") & set(x)]

def parse(page):
    title, text = page
    m = re.search(r"^==\s*English\s*==\s*$", text, re.M)
    if not m: return None
    body = text[m.end():]
    n = re.search(r"^==[^=\n].*?==\s*$", body, re.M)
    if n: body = body[:n.start()]
    body = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    body = re.sub(r"<ref[^<>]*/>|<ref[^<>]*>.*?</ref>", "", body, flags=re.S)
    st = Counter(); unknown = Counter()
    entries, ipa, ety, cur, sect = [], [], 0, None, None
    for line in body.split("\n"):
        h = HEAD.match(line)
        if h:
            name = h.group(2).strip()
            e = re.match(r"Etymology\s+(\d+)", name)
            if e: ety = int(e.group(1)); cur = None
            sect = name
            if name in POS:
                cur = {"pos": name, "etymology": ety or 1, "senses": []}; entries.append(cur)
            continue
        if sect == "Pronunciation" or "{{IPA|en|" in line:
            for p in re.finditer(r"\{\{IPA\|en\|([^{}]*)\}\}", line):
                for x in p.group(1).split("|"):
                    x = INLINE.sub("", x).strip()
                    if x[:1] in "/[" and x not in ipa: ipa.append(x)
        if cur is None: continue
        if sect in POS and line.startswith("#"):
            mm = re.match(r"^(#+)([:*]*)\s*(.*)$", line)
            depth, extra, rest = len(mm.group(1)), mm.group(2), mm.group(3)
            if not extra:
                r = R(); g = r.render(rest); unknown.update(r.unknown)
                if not g or not re.search(r"\w", g):
                    st["empty_defs"] += 1; continue
                s = {"gloss": g}
                if depth > 1: s["sub"] = True
                if r.labels: s["labels"] = r.labels
                if r.form_of: s["form_of"] = [{"word": w, "relation": rel} for w, rel in r.form_of]
                if r.bad: s["partial"] = True
                cur["senses"].append(s)
            elif extra.startswith(":") and "*" not in extra and cur["senses"]:
                s = cur["senses"][-1]
                t = re.match(r"\{\{(syn|synonyms|ant|antonyms)\|en\|([^{}]*)\}\}", strip_nested(rest))
                if t:
                    key = "synonyms" if t.group(1).startswith("syn") else "antonyms"
                    vals = [INLINE.sub("", x).strip() for x in t.group(2).split("|")]
                    s.setdefault(key, []).extend(v.strip("[]") for v in vals if v and "=" not in v and not v.startswith("Thesaurus:") and v != ";")
                else:
                    u = re.match(r"\{\{(?:ux|uxi|usex|uxa)\|en\|([^{}|]*)", rest)
                    ex = u.group(1) if u else (rest if rest.startswith("''") and "{{" not in rest else None)
                    if ex:
                        ex = R().render(ex)
                        if ex and len(s.get("examples", [])) < 3: s.setdefault("examples", []).append(ex)
        elif sect in ("Synonyms","Antonyms") and line.startswith(("*","{{col")):
            vals = thesaurus_terms(line)
            if vals: cur.setdefault(sect.lower(), []).extend(v for v in vals if v not in cur.get(sect.lower(), []))
    entries = [e for e in entries if e["senses"]]
    if not entries: return ("", st, unknown)
    rec = {"word": title, "entries": entries}
    if ipa: rec["ipa"] = ipa
    return (json.dumps(rec, ensure_ascii=False), st, unknown)

def pages(path, st):
    p = subprocess.Popen(["/usr/bin/bzip2", "-dc", path], stdout=subprocess.PIPE, bufsize=1 << 20)
    it = ET.iterparse(p.stdout, events=("start","end"))
    _, root = next(it)
    ns_uri = root.tag[:root.tag.index("}")+1]
    for ev, el in it:
        if ev == "end" and el.tag == ns_uri + "page":
            st["pages"] += 1
            if el.findtext(ns_uri + "ns") == "0":
                st["main_ns_pages"] += 1
                if el.find(ns_uri + "redirect") is not None: st["redirects"] += 1
                else:
                    text = el.findtext(f"{ns_uri}revision/{ns_uri}text") or ""
                    if "English" in text:
                        yield (el.findtext(ns_uri + "title"), text)
            root.clear()
    if p.wait() != 0: raise SystemExit("bzip2 failed: dump is damaged or truncated")

def main():
    src, out = sys.argv[1], sys.argv[2]
    limit = int(sys.argv[4]) if len(sys.argv) > 4 else 0
    st, unknown = Counter(), Counter()
    with mp.Pool(8) as pool, gzip.open(out + "/english.jsonl.gz", "wt", encoding="utf-8", compresslevel=6) as f:
        src_it = pages(src, st)
        from itertools import islice
        while True:
            batch = list(islice(src_it, 20000))
            if not batch: break
            for res in pool.imap(parse, batch, chunksize=200):
                if res is None: continue
                line, s, u = res
                st.update(s); unknown.update(u)
                st["pages_with_english"] += 1
                if line: f.write(line + "\n"); st["headwords"] += 1
                else: st["english_pages_no_definition"] += 1
            print(st["pages"], st["headwords"], flush=True)
            if limit and st["headwords"] >= limit: break
    json.dump({"counts": st, "unknown_templates": unknown.most_common(60), "unknown_total": sum(unknown.values())},
              open(out + "/extract_stats.json", "w"), indent=1)
    print("DONE", dict(st))

if __name__ == "__main__":
    main()
