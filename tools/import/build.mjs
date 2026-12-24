/*
 * ARCHIVE: the import that first built EnDict. The master data is now dict/; corrections go there.
 * Writes data/ and download/ under an output folder outside this one.
 *
 *   node tools/import/build.mjs path/to/dictionary.jsonl.gz ../EnDict-import
 *
 * Source: v2/dictionary.jsonl.gz in
 * https://github.com/CloudBytes-Academy/English-Dictionary-Open-Source
 * Keep the source file outside this folder: everything here is published.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Forms = require('../../js/forms.js');
const REPO = path.resolve(import.meta.dirname, '../..');
const [src, dest] = process.argv.slice(2);
if (!src || !dest) { console.error('usage: node tools/import/build.mjs dictionary.jsonl.gz outdir'); process.exit(1); }
const ROOT = path.resolve(dest);
if ((ROOT + path.sep).startsWith(REPO + path.sep)) { console.error('the output folder must be outside EnDict'); process.exit(1); }

const SHARD_BYTES = 90_000;
const POS = { noun: 'n', verb: 'v', adjective: 'a', adverb: 'r', preposition: 'p', conjunction: 'c', pronoun: 'o', interjection: 'i', prefix: 'x', suffix: 'y', article: 't' };

const rows = zlib.gunzipSync(fs.readFileSync(src)).toString('utf8').trim().split('\n').map(l => JSON.parse(l));
const words = new Map();
const synsets = new Map();
for (const r of rows) {
  const key = r.word.toLowerCase();
  if (!/^[\p{L}\p{N}'.-]/u.test(key)) continue; // a few broken headwords
  if (!words.has(key)) words.set(key, { oewn: [], web: [] });
  words.get(key)[r.source === 'oewn' ? 'oewn' : 'web'].push(r);
  if (r.synset_id) {
    if (!synsets.has(r.synset_id)) synsets.set(r.synset_id, []);
    synsets.get(r.synset_id).push(r.word);
  }
}

const score = e => Math.min(9, Math.round(1.7 * Math.log2(1 + e.oewn.length * 1.5 + e.web.length * 0.25)));
for (const e of words.values()) e.score = score(e);
const scoreOf = w => words.get(w.toLowerCase())?.score ?? 0;

const hasPos = (key, pos) => (words.get(key)?.oewn || []).some(r => {
  if (r.word !== key) return false; // names have no forms: Adams is not the plural of Adam
  const p = POS[r.pos];
  return p === pos || (pos === 'a' && p === 'r');
});

// True by the rules, misleading in practice
const NOT_FORMS = new Set(['evening', 'species', 'number', 'does>doe']);

// Webster's rows that only say "I am a form of X"
const GRAMMAR = /^((?:(?:strong|obs|archaic|rare|imp|pret|p|pr|a|vb|n|pl|sing|pres|3d|pers|compar|superl|alt|var|variant|the|a|of|preterit|past|participle|plural|and|or|&|1st|2d)\b\.?|&|,|\s)*?)\s*\bof ([A-Z][\p{L}'-]*)\.?$/iu;
function formRow(r) {
  if (r.base_word) return { base: r.base_word, note: r.wordtype || '' };
  const m = r.definition.match(GRAMMAR);
  if (!m || !/^[A-Z]/.test(m[2])) return null;
  return { base: m[2].toLowerCase(), note: m[1].trim() || r.wordtype || '' };
}
function label(note) {
  const n = note.toLowerCase();
  if (/alt|var/.test(n)) return 'another spelling of';
  if (/p\.? ?pr/.test(n)) return '-ing form of';
  if (/pres/.test(n)) return 'present tense of';
  if (/pl/.test(n)) return 'plural of';
  if (/imp|pret|p\. ?p/.test(n)) return 'past tense of';
  if (/compar/.test(n)) return 'comparative of';
  if (/superl/.test(n)) return 'superlative of';
  return 'form of';
}

// True when an example sentence really uses this word, not one of its synonyms.
function uses(example, key) {
  const text = example.toLowerCase().replace(/’/g, "'");
  if (key.includes(' ') || key.includes('-')) {
    const [first, ...rest] = key.split(/[ -]/);
    return uses(text, first) && rest.every(w => text.includes(w));
  }
  return (text.match(/[\p{L}\p{N}']+/gu) || []).some(t => t === key || Forms.candidates(t).some(c => c.base === key));
}

const entries = new Map();
let fixedPos = 0;
for (const [key, e] of words) {
  const out = {};
  // Modern meanings, grouped by part of speech, biggest group first
  const groups = new Map();
  const ordered = [...e.oewn].sort((a, b) => (a.word !== key) - (b.word !== key)); // stable
  for (const r of ordered) {
    const p = POS[r.pos];
    if (!groups.has(p)) groups.set(p, []);
    const syn = [...new Set(synsets.get(r.synset_id))]
      .filter(w => w.toLowerCase() !== key)
      .sort((a, b) => scoreOf(b) - scoreOf(a));
    const sense = [r.definition, r.examples.filter(x => uses(x, key)), syn];
    if (r.word !== key) sense.push(r.word); // capitalised spelling, such as Polish
    groups.get(p).push(sense);
  }
  if (groups.size) {
    const lower = g => g.filter(s => !s[3]).length;
    out.m = [...groups].sort((a, b) => lower(b[1]) - lower(a[1]) || b[1].length - a[1].length);
  }

  const links = [];
  const link = (base, lab) => {
    if (base !== key && words.has(base) && !links.some(l => l[0] === base)) links.push([base, lab]);
  };
  for (const c of Forms.candidates(key)) {
    const own = e.oewn.length > 0;
    if (NOT_FORMS.has(key) || NOT_FORMS.has(key + '>' + c.base)) continue;
    if (!hasPos(c.base, c.pos)) continue;
    // Do not call "corner" the comparative of "corn", or "gas" the plural of "ga"
    if (!c.irregular && own && (c.pos === 'a' || c.base.length < 3)) continue;
    link(c.base, c.label);
  }
  const web = [];
  for (const r of e.web) {
    const f = formRow(r);
    if (f && (f.base === key || words.has(f.base))) {
      if (!e.oewn.length && !/strong|obs/.test(f.note)) link(f.base, label(f.note));
      continue;
    }
    if (/^(?:of|pl\.? of|imp\.? of) \S+$/.test(r.definition)) continue; // broken form row
    let p = POS[r.pos] || '';
    if (p === 'a' && /^To [a-z]/.test(r.definition)) { p = 'v'; fixedPos++; } // mislabelled in the source
    web.push([p, r.definition]);
  }
  // Bare cross-references go last
  const bare = w => /^See \S+( \S+)?$/.test(w[1]);
  web.sort((a, b) => bare(a) - bare(b));
  if (web.length) out.w = web;
  if (links.length) out.f = links;
  if (!out.m && !out.w && !out.f) continue;
  entries.set(key, out);
}

// Links must point at words that survived
for (const e of entries.values()) {
  if (e.f) { e.f = e.f.filter(l => entries.has(l[0])); if (!e.f.length) delete e.f; }
}
for (const [k, e] of entries) if (!e.m && !e.w && !e.f) entries.delete(k);

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const keys = [...entries.keys()].sort(cmp);

// Suggestion list: one headword a line, the last character is its rank (0-9)
const list = keys.map(k => {
  const e = words.get(k);
  const spell = e.oewn.length && !e.oewn.some(r => r.word === k) ? e.oewn[0].word : k;
  if (spell.toLowerCase() !== k) throw new Error(k);
  return spell + e.score;
}).join('\n');

const out = path.join(ROOT, 'data');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 's'), { recursive: true });
const starts = [];
const hash = crypto.createHash('sha256').update(list);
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
  const s = JSON.stringify(k) + ':' + JSON.stringify(entries.get(k));
  if (size && size + s.length > SHARD_BYTES) flush();
  if (!buf.length) first = k;
  buf.push(s); size += s.length;
}
flush();
fs.writeFileSync(path.join(out, 'words.txt'), list);
const version = hash.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ version, words: keys.length, starts }));

// OPTED asks that the 1913 content stay available as plain text
fs.mkdirSync(path.join(ROOT, 'download'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'download', 'webster-1913.txt'),
  `Webster's Revised Unabridged Dictionary (1913)
From OPTED (The Online Plain Text English Dictionary) and Project Gutenberg,
as cleaned by https://github.com/CloudBytes-Academy/English-Dictionary-Open-Source (v2).
Public domain in the USA. OPTED asks that this content stay free and in plain text,
and that Project Gutenberg be contacted before commercial use.

` + rows.filter(r => r.source !== 'oewn').map(r => `${r.word} (${r.wordtype || r.pos || '-'}) ${r.definition}`).join('\n') + '\n');

console.log({ version, words: keys.length, dropped: words.size - keys.length, shards: starts.length, fixedPos });
