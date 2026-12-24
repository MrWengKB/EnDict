# EnDict

A free English dictionary website: https://endict.mrwengkb.com

- Suggestions as you type
- Plurals, tenses and comparisons find the base word ("children" finds "child")
- Spelling mistakes get suggestions ("recieve" suggests "receive")
- Synonyms for each meaning
- Installable web app (PWA). It works offline once installed, or after "Save for offline use"

## How it works

There is no server code. The page loads a list of all 613,000 headwords (`data/words.txt`) for suggestions and spelling fixes, then fetches one small file from `data/s/` for the word you open.

| Path | What it is |
| --- | --- |
| `js/app.js` | Search and pages |
| `js/forms.js` | Rules and irregular forms, shared by the site and the build |
| `sw.js` | Offline support |
| `dict/` | **The master data. Make all corrections here** |
| `data/`, `download/wiktionary-words.txt` | Built from `dict/`, do not edit by hand |
| `tools/publish.mjs` | Builds them |
| `tools/import/` | Archive: the scripts that first built the data from its sources |

## Corrections

Find the word in `dict/` (one entry per line, in a file named after its first letter), edit that line, and rebuild. The line format is described at the top of `tools/publish.mjs`.

```bash
grep -n '"k":"blunderbuss"' dict/b.jsonl
```

```bash
node tools/publish.mjs
```

## New sources

No source data is needed to build the site. When importing a new source, keep the source files in `../EnDict-raw/` (never in this folder or the repository: everything here is published) and the import's output outside this folder, and **only add words that `dict/` lacks**: later corrections exist only in `dict/`. The scripts in `tools/import/` write the format of `data/`, not of `dict/`.

## Sources and licence

Words the first two sources lack come from [English Wiktionary](https://en.wiktionary.org/) (CC BY-SA 4.0).

Data from the [Open-Source English Dictionary](https://github.com/CloudBytes-Academy/English-Dictionary-Open-Source) v2: [Open English WordNet](https://github.com/globalwordnet/english-wordnet) (CC BY 4.0) and Webster's 1913, through OPTED and Project Gutenberg. See [LICENSE-DATA.md](LICENSE-DATA.md).
