// Adds Wiktionary single words that EnDict lacks, without names, to a COPY of EnDict's data.
// ARCHIVE. usage: node tools/import/merge-wiktionary.mjs ENDICT_DIR EXTRACT_DIR OUTDIR/data   (EXTRACT_DIR holds convert.py's output)
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import crypto from 'node:crypto'; import readline from 'node:readline';
const [endict, ex, out] = process.argv.slice(2);
const REPO = path.resolve(import.meta.dirname, '../..') + path.sep;
if (!out || (path.resolve(out) + path.sep).startsWith(REPO)) throw new Error('give an output folder outside EnDict');
const lines = p => readline.createInterface({ input: fs.createReadStream(p).pipe(zlib.createGunzip()), crlfDelay: Infinity });

const entries = new Map(), spell = new Map();
for (const f of fs.readdirSync(path.join(endict, 'data/s')))
  for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(endict, 'data/s', f))))) entries.set(k, v);
for (const l of fs.readFileSync(path.join(endict, 'data/words.txt'), 'utf8').split('\n'))
  if (l) spell.set(l.slice(0, -1).toLowerCase(), l);
const before = entries.size;
if (before !== spell.size) throw new Error('EnDict data and word list disagree');

const skipped = { phrase: 0, formOnly: 0, misspellingOnly: 0 };
const added = [];
for await (const l of lines(path.join(ex, 'endict-format.jsonl.gz'))) {
  const [k, e] = Object.entries(JSON.parse(l))[0];
  if (entries.has(k)) continue;
  if (!e.m) { skipped.formOnly++; continue; }
  if (/\s/.test(k)) { skipped.phrase++; continue; }
  const senses = e.m.flatMap(g => g[1]);
  // a misspelling as a headword would stop the site suggesting the right spelling
  const wrong = /^(\([^)]*\) )?([a-z]+ )?misspelling of /i, old = /^(\([^)]*\) )?obsolete (form|spelling) of /i;
  if (senses.some(s => wrong.test(s[0])) && senses.every(s => wrong.test(s[0]) || old.test(s[0]))) { skipped.misspellingOnly++; continue; }
  entries.set(k, e);
  const cap = senses.every(s => s[3]) ? senses[0][3] : k;
  const score = Math.min(9, Math.round(1.7 * Math.log2(1 + senses.length * 0.25)));
  spell.set(k, (cap.toLowerCase() === k ? cap : k) + score);
  added.push(k);
}
// form links of added words must point at words that are on the site
for (const k of added) {
  const e = entries.get(k);
  if (e.f) { e.f = e.f.filter(x => entries.has(x[0])); if (!e.f.length) delete e.f; }
}

// which words came from Wiktionary, so their licence is clear
fs.mkdirSync(path.join(out, '../download'), { recursive: true });
fs.writeFileSync(path.join(out, '../download/wiktionary-words.txt'),
  'Headwords in EnDict adapted from English Wiktionary (dump of 2026-12-01), CC BY-SA 4.0.\n' +
  'https://creativecommons.org/licenses/by-sa/4.0/ . Authors: see the history of https://en.wiktionary.org/wiki/<word>\n\n' +
  added.sort().join('\n') + '\n');

const keys = [...entries.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const list = keys.map(k => spell.get(k)).join('\n');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 's'), { recursive: true });
const starts = [], hash = crypto.createHash('sha256').update(list);
let buf = [], size = 0, first = null, gz = zlib.gzipSync(list).length, raw = list.length;
const flush = () => {
  if (!buf.length) return;
  const text = '{' + buf.join(',\n') + '}';
  hash.update(text); gz += zlib.gzipSync(text).length; raw += Buffer.byteLength(text);
  fs.writeFileSync(path.join(out, 's', starts.length + '.json'), text);
  starts.push(first); buf = []; size = 0;
};
for (const k of keys) {
  const s = JSON.stringify(k) + ':' + JSON.stringify(entries.get(k));
  if (size && size + s.length > 90_000) flush();
  if (!buf.length) first = k;
  buf.push(s); size += s.length;
}
flush();
fs.writeFileSync(path.join(out, 'words.txt'), list);
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ version: hash.digest('hex').slice(0, 10), words: keys.length, starts }));
const stats = { before, added: added.length, after: keys.length, shards: starts.length, rawMB: +(raw / 1e6).toFixed(1), gzipMB: +(gz / 1e6).toFixed(1), wordListGzipMB: +(zlib.gzipSync(list).length / 1e6).toFixed(2), skipped };
fs.writeFileSync(path.join(ex, 'merge_stats.json'), JSON.stringify(stats, null, 1));
console.log(stats);
