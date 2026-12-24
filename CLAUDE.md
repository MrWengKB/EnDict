# EnDict

- **The master data is `dict/`** (one entry per line). Correct it there, then run `node tools/publish.mjs`. Never edit `data/` by hand or regenerate it with `tools/import/`.
- An import of a new source only adds words that `dict/` lacks and never overwrites entries.
- Source files live in `../EnDict-raw/`, never here: rsync publishes everything in this folder.
- Keep the credits and licence notices (`LICENSE-DATA.md`, `about.html`); mark Wiktionary entries with `"enwikt":true`.
