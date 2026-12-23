/* EnDict: word search. No libraries, no server: everything reads static files in data/. */
'use strict';

const $ = id => document.getElementById(id);
const input = $('q'), box = $('suggest'), page = $('page');
const HOME = page.innerHTML;
const POS = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb', p: 'preposition', c: 'conjunction', o: 'pronoun', i: 'interjection', x: 'prefix', y: 'suffix', t: 'article', '': 'other' };

let meta = null;          // data/index.json
let shown = [];           // headwords as displayed
let keys = [];            // the same, in lower case, sorted
let rank = [];            // 0-9, how much there is to say about the word
let ready;                // promise: word list loaded
const shards = new Map();

/* ---------- data ---------- */

async function get(url, type) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r[type]();
}

// Someone who saved the old dictionary for offline use gets the new one saved too.
// This has to run before data/index.json is fetched, because that clears the old copy.
async function rememberSaved() {
  try {
    for (const name of await caches.keys()) {
      if (!name.startsWith('endict-data-')) continue;
      if ((await (await caches.open(name)).keys()).length > 100) localStorage.setItem('endict-saved', '1');
    }
  } catch { /* no cache storage */ }
}

function load() {
  ready = (async () => {
    await rememberSaved();
    meta = await get('data/index.json', 'json');
    const text = await get('data/words.txt?v=' + meta.version, 'text');
    for (const line of text.split('\n')) {
      const w = line.slice(0, -1);
      shown.push(w);
      keys.push(w.toLowerCase());
      rank.push(+line.slice(-1));
    }
  })();
  return ready;
}

// Index of the first item >= x
function lower(arr, x) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < x) lo = mid + 1; else hi = mid;
  }
  return lo;
}

function find(key) {
  const i = lower(keys, key);
  return keys[i] === key ? i : -1;
}

async function entry(key) {
  if (find(key) < 0) return null;
  let n = lower(meta.starts, key);
  if (meta.starts[n] !== key) n--;
  if (!shards.has(n)) {
    const p = get(`data/s/${n}.json?v=${meta.version}`, 'json');
    p.catch(() => shards.delete(n));
    shards.set(n, p);
  }
  return (await shards.get(n))[key] || null;
}

/* ---------- finding words ---------- */

const clean = s => s.normalize('NFC').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/æ/g, 'ae').replace(/[ '.-]/g, '');

// "wi-fi" finds "wifi", "cafe" and "café" find each other
let folded = null;
function findLoose(key) {
  const i = find(key);
  if (i >= 0) return i;
  if (!folded) {
    folded = new Map();
    keys.forEach((k, j) => {
      const f = fold(k), old = folded.get(f);
      if (old === undefined || rank[j] > rank[old]) folded.set(f, j);
    });
  }
  const f = fold(key);
  return f.length > 1 ? folded.get(f) ?? -1 : -1;
}

// Base words for a form that has no entry of its own, such as "cats"
async function bases(key) {
  const out = [];
  for (const c of Forms.candidates(key)) {
    if (find(c.base) < 0 || out.some(o => o[0] === c.base)) continue;
    const e = await entry(c.base);
    const modern = (e.m || []).map(g => g[0]);
    const old = (e.w || []).map(g => g[0]);
    const has = list => list.includes(c.pos) || (c.pos === 'a' && list.includes('r'));
    if (has(modern)) out.push([c.base, c.label, 1]);
    else if (has(old)) out.push([c.base, c.label, 0]);
  }
  const best = out.filter(o => o[2]);
  return (best.length ? best : out).map(o => [o[0], o[1]]);
}

function prefix(key, max) {
  const hits = [];
  for (let i = lower(keys, key); i < keys.length && keys[i].startsWith(key); i++) hits.push(i);
  const value = i => (keys[i] === key ? 100 : 0) + rank[i] - (keys[i].includes(' ') ? 3 : 0) - keys[i].length / 20;
  return hits.sort((a, b) => value(b) - value(a)).slice(0, max);
}

// Edit distance (a swap of neighbours counts as one), or max + 1 when it is larger
function distance(a, b, max) {
  const n = a.length, m = b.length;
  let prev2 = [], prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= m; j++) {
      const same = a[i - 1] === b[j - 1];
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      row[j] = d;
      if (d < low) low = d;
    }
    if (low > max) return max + 1;
    prev2 = prev; prev = row;
  }
  return prev[m];
}

let masks = null;
const letters = s => {
  let m = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i) - 97; if (c >= 0 && c < 26) m |= 1 << c; }
  return m;
};
const bits = x => { let n = 0; while (x) { x &= x - 1; n++; } return n; };

function typos(key, max) {
  if (key.length < 3) return [];
  if (!masks) masks = Int32Array.from(keys, letters);
  const limit = key.length < 5 ? 1 : 2, mask = letters(key), spaced = key.includes(' ');
  const hits = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (Math.abs(k.length - key.length) > limit || bits(masks[i] ^ mask) > limit * 2) continue;
    if (k === key || (!spaced && k.includes(' '))) continue;
    const d = distance(key, k, limit);
    if (d > limit) continue;
    hits.push([d * 5 - rank[i] + (k[0] === key[0] ? 0 : 3) + (/[^a-z ]/.test(k) ? 4 : 0) + (shown[i] !== k ? 2 : 0), i]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  return hits.filter(h => h[0] <= hits[0][0] + 6).slice(0, max).map(h => h[1]);
}

/* ---------- suggestions ---------- */

let options = [], active = -1, turn = 0;

async function suggest() {
  const mine = ++turn, key = clean(input.value);
  if (!key) return close();
  await ready;
  const list = [], add = (i, note) => { if (!list.some(o => o.i === i)) list.push({ i, note }); };
  const own = find(key);
  if (own >= 0) add(own);
  const from = own < 0 ? await bases(key) : [];
  if (mine !== turn) return;
  from.slice(0, 3).forEach(([b, label]) => add(find(b), `${key}: ${label} ${b}`));
  if (own < 0 && !from.length) {
    const i = findLoose(key);
    if (i >= 0) add(i);
  }
  prefix(key, 8).forEach(i => add(i));
  if (list.length < 4) typos(key, 5).forEach(i => add(i, 'did you mean?'));
  options = list.slice(0, 8).map(o => ({ word: shown[o.i], note: o.note }));
  active = -1;
  box.replaceChildren(...options.map((o, n) => {
    const li = el('li', { id: 'opt' + n, role: 'option', 'aria-selected': 'false' });
    const at = o.word.toLowerCase().startsWith(key) ? key.length : 0;
    li.append(o.word.slice(0, at), el('b', {}, o.word.slice(at)));
    if (o.note) li.append(el('span', { class: 'note' }, o.note));
    li.addEventListener('mousedown', ev => ev.preventDefault());
    li.addEventListener('click', () => go(o.word));
    return li;
  }));
  const open = options.length > 0 && document.activeElement === input;
  box.hidden = !open;
  input.setAttribute('aria-expanded', String(open));
  input.removeAttribute('aria-activedescendant');
}

function close() {
  turn++;
  box.hidden = true;
  active = -1;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}

function move(step) {
  if (box.hidden || !options.length) return;
  active = (active + step + options.length + (active < 0 && step < 0 ? 1 : 0)) % options.length;
  [...box.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === active)));
  box.children[active].scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', 'opt' + active);
}

input.addEventListener('input', () => suggest().catch(fail));
input.addEventListener('focus', () => { if (input.value && clean(input.value) !== clean(current())) suggest().catch(fail); });
input.addEventListener('blur', close);
input.addEventListener('keydown', ev => {
  if (ev.isComposing) return;
  if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
  else if (ev.key === 'Escape') { if (!box.hidden) { ev.preventDefault(); close(); } }
});
$('search').addEventListener('submit', ev => {
  ev.preventDefault();
  const word = active >= 0 ? options[active].word : input.value.trim();
  if (word) go(word);
});

/* ---------- pages ---------- */

const url = w => '#' + encodeURIComponent(w);
function current() {
  try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; }
}

function go(word) {
  close();
  input.blur();
  if (current() === word) show(); else location.hash = url(word);
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  n.append(...kids);
  return n;
}
const wordLink = w => el('a', { href: url(w) }, w);
function join(nodes, sep) {
  return nodes.flatMap((n, i) => (i ? [sep, n] : [n]));
}

function senses(list) {
  return el('ol', {}, ...list.map(([def, examples, syn, spelling]) => {
    const li = el('li', {}, el('p', { class: 'def' }, spelling ? el('span', { class: 'spelling' }, spelling) : '', def));
    examples.forEach(x => li.append(el('p', { class: 'ex' }, x)));
    if (syn.length) li.append(synonyms(syn));
    return li;
  }));
}

function synonyms(list) {
  const p = el('p', { class: 'syn' }, el('span', { class: 'tag' }, 'Synonyms'), ' ');
  p.append(...join(list.slice(0, 8).map(wordLink), ', '));
  if (list.length > 8) {
    const more = el('button', { type: 'button', class: 'more' }, `${list.length - 8} more`);
    more.addEventListener('click', () => more.replaceWith(...list.slice(8).flatMap(w => [', ', wordLink(w)])));
    p.append(' ', more);
  }
  return p;
}

function modern(e) {
  return e.m.map(([pos, list]) => el('section', { class: 'pos' }, el('h2', {}, POS[pos]), senses(list)));
}

function webster(e, open) {
  const d = el('details', { class: 'webster' }, el('summary', {}, "Webster's 1913", el('span', { class: 'count' }, String(e.w.length))));
  if (open) d.open = true;
  let last = null, ol;
  for (const [pos, def] of e.w) {
    if (pos !== last) { d.append(el('h3', {}, POS[pos]), ol = el('ol')); last = pos; }
    ol.append(el('li', {}, el('p', { class: 'def' }, def)));
  }
  return d;
}

function article(word, e) {
  const a = el('article', {}, el('h1', {}, word));
  if (e.m) a.append(...modern(e));
  if (e.w) a.append(webster(e, !e.m));
  return a;
}

function formNote(word, links) {
  // "better": comparative of good and well
  const parts = links.map(([b, label], i) =>
    el('span', {}, i && links[i - 1][1] === label ? '' : label + ' ', wordLink(shown[find(b)])));
  return el('p', { class: 'form' }, el('b', {}, word), ' is the ', ...join(parts, ' and '), '.');
}

let seen = 0;
async function show() {
  const mine = ++seen, typed = current(), key = clean(typed);
  close();
  if (!key) {
    page.innerHTML = HOME;
    input.value = '';
    document.title = 'EnDict: English dictionary';
    return;
  }
  input.value = typed;
  document.title = typed + ' · EnDict';
  await ready;
  let i = find(key), links = i < 0 ? await bases(key) : null;
  if (i < 0 && !links.length) i = findLoose(key);
  const out = [];
  if (i >= 0) {
    const e = await entry(keys[i]);
    if (e.f) out.push(formNote(shown[i], e.f));
    if (e.f && !e.m) {
      const [b] = e.f[0];
      out.push(article(shown[find(b)], await entry(b)));
    }
    if (e.m || e.w) out.push(article(shown[i], e));
  } else if (links.length) {
    out.push(formNote(typed, links), article(shown[find(links[0][0])], await entry(links[0][0])));
  } else {
    const near = typos(key, 8);
    out.push(el('article', {}, el('h1', {}, typed), el('p', { class: 'def' }, 'This word is not in the dictionary.')));
    if (near.length) {
      out[0].append(el('h2', {}, 'Did you mean'), el('ul', { class: 'near' }, ...near.map(n => el('li', {}, wordLink(shown[n])))));
    } else out[0].append(el('p', {}, 'Check the spelling, or try a shorter word.'));
  }
  if (mine !== seen) return;
  page.replaceChildren(...out);
  scrollTo(0, 0);
}

function fail(err) {
  console.error(err);
  const again = el('button', { type: 'button' }, 'Try again');
  again.addEventListener('click', () => (keys.length ? show() : load().then(show)).catch(fail));
  page.replaceChildren(el('article', {}, el('p', { class: 'def' }, 'The dictionary could not be loaded. Check your connection.'), again));
}

addEventListener('hashchange', () => show().catch(fail));
document.addEventListener('keydown', ev => {
  if (ev.key === '/' && document.activeElement !== input) { ev.preventDefault(); input.focus(); input.select(); }
});

load().catch(() => {});
show().catch(fail);

/* ---------- offline ---------- */

if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn(err));
  offline();
}

async function offline() {
  const btn = $('offline');
  await ready.catch(() => {});
  if (!meta || !window.caches) return;
  const name = 'endict-data-' + meta.version;
  const all = meta.starts.map((_, n) => new URL(`data/s/${n}.json?v=${meta.version}`, location.href).href);
  const have = async () => new Set((await (await caches.open(name)).keys()).map(r => r.url));
  const done = () => { try { localStorage.setItem('endict-saved', '1'); } catch {} btn.textContent = 'Saved for offline use'; btn.disabled = true; };
  btn.hidden = false;
  let got = await have();
  if (all.every(u => got.has(u))) return done();
  const save = async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const cache = await caches.open(name);
      got = await have();
      const todo = all.filter(u => !got.has(u));
      let left = todo.length;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (todo.length) {
          await cache.add(todo.pop());
          left--;
          btn.textContent = `Saving ${Math.round(100 * (1 - left / all.length))}%`;
        }
      }));
      navigator.storage?.persist?.();
      done();
    } catch (err) {
      console.warn(err);
      btn.disabled = false;
      btn.textContent = 'Saving stopped. Continue';
    }
  };
  btn.addEventListener('click', save);
  // Once installed as an app, it should work offline without being asked
  addEventListener('appinstalled', save);
  let saved = false;
  try { saved = localStorage.getItem('endict-saved') === '1'; } catch {}
  if (saved || matchMedia('(display-mode: standalone)').matches || navigator.standalone) save();
}

/* ---------- install ---------- */

let prompt = null;
addEventListener('beforeinstallprompt', ev => {
  ev.preventDefault();
  prompt = ev;
  $('install').hidden = false;
});
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').addEventListener('click', () => {
  $('install').hidden = true; // the browser allows one prompt per event
  prompt?.prompt();
  prompt = null;
});
