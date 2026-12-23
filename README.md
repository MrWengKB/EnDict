# EnDict

A free English dictionary website: https://endict.mrwengkb.com

- Suggestions as you type
- Plurals, tenses and comparisons find the base word ("children" finds "child")
- Spelling mistakes get suggestions ("recieve" suggests "receive")
- Synonyms for each meaning
- Installable web app (PWA). It works offline once installed, or after "Save for offline use"

## How it works

There is no server code. The page loads a list of all 221,000 headwords (`data/words.txt`) for suggestions and spelling fixes, then fetches one small file from `data/s/` for the word you open.

| Path | What it is |
| --- | --- |
| `js/app.js` | Search and pages |
| `js/forms.js` | Rules and irregular forms, shared by the site and the build |
| `sw.js` | Offline support |
| `data/`, `download/` | Built files, do not edit by hand |
| `tools/build.mjs` | Builds them from the source dictionary |

To rebuild, download [`v2/dictionary.jsonl.gz`](https://github.com/CloudBytes-Academy/English-Dictionary-Open-Source/tree/main/v2) to somewhere outside this folder (everything here is published), then run:

```bash
node tools/build.mjs ~/Downloads/dictionary.jsonl.gz
```

The build moves 460 of Webster's meanings that start with "To ..." from adjective to verb, because the source labels them wrongly.

## Sources and licence

Data from the [Open-Source English Dictionary](https://github.com/CloudBytes-Academy/English-Dictionary-Open-Source) v2: [Open English WordNet](https://github.com/globalwordnet/english-wordnet) (CC BY 4.0) and Webster's 1913, through OPTED and Project Gutenberg. See [LICENSE-DATA.md](LICENSE-DATA.md).
