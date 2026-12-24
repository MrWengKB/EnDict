/*
 * Builds the website's data/ from the master data in dict/. Corrections go into dict/, then run:
 *
 *   node tools/publish.mjs
 *
 * dict/ holds one entry per line, in a file named after the word's first letter:
 *   k       the headword as shown (with capitals, if it has them)
 *   n       how much there is to say about it, 0-9, used to order suggestions
 *   enwikt  true if the entry comes from English Wiktionary (CC BY-SA 4.0)
 *   m       modern meanings: [[part of speech, [[definition, [examples], [synonyms], spelling?]]]]
 *   w       older meanings (Webster's 1913): [[part of speech, definition]]
 *   f       base words: [[word, "plural of" and so on]]
 * Parts of speech: n noun, v verb, a adjective, r adverb, p preposition, c conjunction,
 * o pronoun, i interjection, x prefix, y suffix, t article.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const DICT = path.join(ROOT, 'dict'), SHARD_CHARS = 90_000;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const fail = m => { console.error(m); process.exit(1); };

const entries = new Map();
for (const f of fs.readdirSync(DICT).filter(f => f.endsWith('.jsonl')).sort()) {
  fs.readFileSync(path.join(DICT, f), 'utf8').split('\n').forEach((line, i) => {
    if (!line) return;
    const at = `${f}:${i + 1}`;
    let r;
    try { r = JSON.parse(line); } catch (err) { fail(`${at} is not valid JSON: ${err.message}`); }
    const { k, n, enwikt, ...e } = r;
    if (typeof k !== 'string' || !k || !Number.isInteger(n) || n < 0 || n > 9 || !(e.m || e.w || e.f))
      fail(`${at} needs a headword k, a rank n from 0 to 9, and m, w or f`);
    const key = k.toLowerCase();
    if (entries.has(key)) fail(`${at} "${k}" is already at ${entries.get(key).at}`);
    entries.set(key, { k, n, enwikt, e, at });
  });
}
for (const { e, at } of entries.values())
  for (const [base] of e.f || []) if (!entries.has(base)) fail(`${at} points to "${base}", which has no entry`);

const keys = [...entries.keys()].sort(cmp);
const list = keys.map(k => entries.get(k).k + entries.get(k).n).join('\n');

const out = path.join(ROOT, 'data');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 's'), { recursive: true });
const starts = [], hash = crypto.createHash('sha256').update(list);
let buf = [], size = 0, first = null;
const flush = () => {
  if (!buf.length) return;
  const text = '{' + buf.join(',\n') + '}';
  hash.update(text);
  fs.writeFileSync(path.join(out, 's', starts.length + '.json'), text);
  starts.push(first);
  buf = []; size = 0;
};
for (const k of keys) {
  const s = JSON.stringify(k) + ':' + JSON.stringify(entries.get(k).e);
  if (size && size + s.length > SHARD_CHARS) flush();
  if (!buf.length) first = k;
  buf.push(s); size += s.length;
}
flush();
fs.writeFileSync(path.join(out, 'words.txt'), list);
const version = hash.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ version, words: keys.length, starts }));

// the licence of these entries differs, so they are listed
fs.writeFileSync(path.join(ROOT, 'download', 'wiktionary-words.txt'),
  'Headwords in EnDict adapted from English Wiktionary (dump of 2026-12-01), CC BY-SA 4.0.\n' +
  'https://creativecommons.org/licenses/by-sa/4.0/ . Authors: see the history of https://en.wiktionary.org/wiki/<word>\n\n' +
  keys.filter(k => entries.get(k).enwikt).join('\n') + '\n');

console.log({ version, words: keys.length, shards: starts.length });
