/*
 * Word forms: finds the base word behind plurals, tenses and comparisons.
 * Used by the website (browser) and by tools/build.mjs (Node), so both agree.
 */
(function (root) {
  'use strict';

  // base: past tense / past participle (space-separated alternatives with "/")
  const VERBS = `be was/were been|have had had|do did done|go went gone|say said said|make made made|get got got/gotten
take took taken|come came come|see saw seen|know knew known|give gave given|find found found|think thought thought
tell told told|become became become|show showed shown|leave left left|feel felt felt|put put put|bring brought brought
begin began begun|keep kept kept|hold held held|write wrote written|stand stood stood|hear heard heard|let let let
mean meant meant|set set set|meet met met|run ran run|pay paid paid|sit sat sat|speak spoke spoken|lie lay lain
lead led led|read read read|grow grew grown|lose lost lost|fall fell fallen|send sent sent|build built built
understand understood understood|draw drew drawn|break broke broken|spend spent spent|cut cut cut|rise rose risen
drive drove driven|buy bought bought|wear wore worn|choose chose chosen|seek sought sought|throw threw thrown
catch caught caught|deal dealt dealt|win won won|forget forgot forgotten|lay laid laid|sell sold sold|fight fought fought
teach taught taught|eat ate eaten|sing sang sung|strike struck struck/stricken|hang hung hung|shake shook shaken
ride rode ridden|feed fed fed|shoot shot shot|drink drank drunk|hit hit hit|arise arose arisen|fly flew flown
spread spread spread|sleep slept slept|cost cost cost|beat beat beaten|light lit lit|bind bound bound|cast cast cast
hide hid hidden|swing swung swung|swim swam swum|sweep swept swept|blow blew blown|bend bent bent|wake woke woken
awake awoke awoken|stick stuck stuck|sink sank sunk|steal stole stolen|tear tore torn|swear swore sworn|shut shut shut
hurt hurt hurt|freeze froze frozen|bear bore borne/born|bite bit bitten|burst burst burst|dig dug dug|ring rang rung
shrink shrank shrunk|spring sprang sprung|spin spun spun|split split split|weave wove woven|wind wound wound
bleed bled bled|breed bred bred|creep crept crept|cling clung clung|flee fled fled|fling flung flung|forbid forbade forbidden
forgive forgave forgiven|grind ground ground|kneel knelt knelt|quit quit quit|shed shed shed|shine shone shone
sling slung slung|slide slid slid|slit slit slit|speed sped sped|spit spat spat|sting stung stung|stink stank stunk
stride strode stridden|string strung strung|strive strove striven|tread trod trodden|weep wept wept|wring wrung wrung
withdraw withdrew withdrawn|withstand withstood withstood|withhold withheld withheld|undergo underwent undergone
undertake undertook undertaken|undo undid undone|uphold upheld upheld|upset upset upset|overcome overcame overcome
overtake overtook overtaken|overthrow overthrew overthrown|oversee oversaw overseen|overhear overheard overheard
overdo overdid overdone|overeat overate overeaten|oversleep overslept overslept|misunderstand misunderstood misunderstood
mistake mistook mistaken|mislead misled misled|foresee foresaw foreseen|foretell foretold foretold|rebuild rebuilt rebuilt
rewrite rewrote rewritten|redo redid redone|repay repaid repaid|retell retold retold|outgrow outgrew outgrown
partake partook partaken|slay slew slain|smite smote smitten|forsake forsook forsaken|beget begot begotten
burn burnt burnt|learn learnt learnt|dream dreamt dreamt|leap leapt leapt|lean leant leant|spell spelt spelt|spill spilt spilt
spoil spoilt spoilt|smell smelt smelt|dwell dwelt dwelt|sew sewed sewn|sow sowed sown|mow mowed mown|saw sawed sawn
swell swelled swollen|shear sheared shorn|prove proved proven|shave shaved shaven|thrust thrust thrust|rid rid rid
wet wet wet|bet bet bet|bid bade/bid bidden/bid|broadcast broadcast broadcast|forecast forecast forecast|knit knit knit
lend lent lent|slink slunk slunk|babysit babysat babysat|behold beheld beheld|befall befell befallen|input input input`;

  const PLURALS = `man men|woman women|child children|foot feet|tooth teeth|goose geese|mouse mice|louse lice|ox oxen|person people
die dice|penny pence|leaf leaves|life lives|wife wives|knife knives|wolf wolves|half halves|shelf shelves|self selves
elf elves|calf calves|loaf loaves|thief thieves|sheaf sheaves|scarf scarves|hoof hooves|dwarf dwarves|wharf wharves
analysis analyses|axis axes|basis bases|crisis crises|diagnosis diagnoses|hypothesis hypotheses|oasis oases
parenthesis parentheses|synthesis syntheses|thesis theses|ellipsis ellipses|emphasis emphases|neurosis neuroses
phenomenon phenomena|criterion criteria|automaton automata|bacterium bacteria|medium media|datum data
curriculum curricula|stratum strata|memorandum memoranda|erratum errata|ovum ova|aquarium aquaria|stadium stadia
cactus cacti|focus foci|fungus fungi|nucleus nuclei|radius radii|stimulus stimuli|alumnus alumni|syllabus syllabi
locus loci|bacillus bacilli|terminus termini|larva larvae|alga algae|vertebra vertebrae|formula formulae|antenna antennae
alumna alumnae|nebula nebulae|appendix appendices|index indices|matrix matrices|vertex vertices|vortex vortices
genus genera|corpus corpora|opus opera|bureau bureaux|chateau chateaux|plateau plateaux|gateau gateaux|beau beaux
passerby passersby|quiz quizzes`;

  const COMPARE = `good better best|well better best|bad worse worst|badly worse worst|ill worse worst|little less least
many more most|much more most|far farther farthest|far further furthest`;

  const PRESENT = `be am is are being|have has having|do does doing|go goes going|lie lies lying|die dies dying
tie ties tying|vie vies vying|dye dyes dyeing|singe singes singeing`;

  const irregular = new Map();
  function add(form, base, label, pos) {
    if (form === base) return;
    if (!irregular.has(form)) irregular.set(form, []);
    const list = irregular.get(form);
    const same = list.find(x => x.base === base && x.pos === pos);
    if (same) { if (same.label !== label) same.label = 'past tense and past participle of'; }
    else list.push({ base, label, pos, irregular: true });
  }
  const rows = s => s.split(/[|\n]/).map(x => x.trim().split(/\s+/));
  const regularPast = new Set();
  for (const [b, past, pp] of rows(VERBS)) {
    regularPast.add(b);
    past.split('/').forEach(f => add(f, b, 'past tense of', 'v'));
    pp.split('/').forEach(f => add(f, b, 'past participle of', 'v'));
  }
  for (const [b, f] of rows(PLURALS)) add(f, b, 'plural of', 'n');
  for (const [b, c, s] of rows(COMPARE)) {
    add(c, b, 'comparative of', 'a');
    add(s, b, 'superlative of', 'a');
  }
  for (const [b, ...fs] of rows(PRESENT)) {
    fs.forEach(f => add(f, b, f.endsWith('ing') ? '-ing form of' : 'present tense of', 'v'));
  }

  const V = /[aeiouy]/;

  /*
   * Every base word that `word` could be a regular or irregular form of.
   * pos is the part of speech the base must have: n, v or a (adjective/adverb).
   * Callers must check that the base exists with that part of speech.
   */
  function candidates(word) {
    const out = (irregular.get(word) || []).slice();
    const push = (base, label, pos) => {
      if (base.length < 2 || !V.test(base) || base === word) return;
      if (label === 'past tense of' && regularPast.has(base) && irregular.has(word)) return;
      if (!out.some(x => x.base === base && x.pos === pos)) out.push({ base, label, pos });
    };
    const undouble = s => (/([bdfgklmnprstvz])\1$/.test(s) ? s.slice(0, -1) : null);

    let m;
    if ((m = word.match(/^(.+)n't$/))) {
      push({ wo: 'will', ca: 'can', sha: 'shall' }[m[1]] || m[1], 'negative form of', 'v');
    }
    if ((m = word.match(/^(.+)['’]s?$/))) push(m[1], 'possessive of', 'n');
    if (/[^s]s$/.test(word) && word.length > 3) {
      const both = b => { push(b, 'plural of', 'n'); push(b, 'present tense of', 'v'); };
      if (/ies$/.test(word)) both(word.slice(0, -3) + 'y');
      if (/(s|x|z|ch|sh|o)es$/.test(word)) both(word.slice(0, -2));
      if (/zzes$|sses$/.test(word)) both(word.slice(0, -3));
      both(word.slice(0, -1));
      if (/ves$/.test(word)) { push(word.slice(0, -3) + 'f', 'plural of', 'n'); push(word.slice(0, -3) + 'fe', 'plural of', 'n'); }
      if (/men$/.test(word)) push(word.slice(0, -2) + 'an', 'plural of', 'n');
    }
    if (/.men$/.test(word)) push(word.slice(0, -2) + 'an', 'plural of', 'n');
    const suffix = (end, label, pos) => {
      if (!word.endsWith(end)) return;
      const stem = word.slice(0, -end.length);
      if (stem.length < 2) return;
      if (end !== 'ing' && stem.endsWith('i')) push(stem.slice(0, -1) + 'y', label, pos);
      const u = undouble(stem);
      // "hoping" is hope, "hopping" is hop, "walking" is walk
      if (u) { push(u, label, pos); push(stem, label, pos); }
      else { push(stem + 'e', label, pos); push(stem, label, pos); }
      if (/[aeiou]ck$/.test(stem)) push(stem.slice(0, -1), label, pos);
    };
    suffix('ed', 'past tense of', 'v');
    suffix('ing', '-ing form of', 'v');
    suffix('er', 'comparative of', 'a');
    suffix('est', 'superlative of', 'a');
    return out;
  }

  const api = { candidates, irregular };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Forms = api;
})(typeof self !== 'undefined' ? self : this);
