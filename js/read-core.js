// Silent practice: makes the reading exercises from the course data.
// Pure functions, no browser APIs, so tools/test.mjs can check every exercise the app can show.

/* ---------- words ---------- */
const CHUNKS = ["s'il vous plaît", "Peak District"];       // always moved as one tile
const ELIDED = /^(j|m|t|s|d|l|n|qu)'(?!il$|ils$)(.+)$/i;
const FIXED = /^(c'est|c'était|d'accord|aujourd'hui|qu'est-ce|s'il.*|est-il)$/i;

// Splits French text into words: { w: word without punctuation, end: true if punctuation follows, cap }.
export function tokens(text) {
  let s = text.replace(/[\u00a0\u202f]/g, " ").replace(/’/g, "'");
  for (const c of CHUNKS) s = s.replace(new RegExp(c, "gi"), m => m.replace(/ /g, "_"));
  const out = [];
  let first = true;
  for (const raw of s.split(/\s+/).filter(Boolean)) {
    const w = raw.replace(/^[«"(]+/, "").replace(/[.,!?;:…»")]+$/, "").replace(/_/g, " ");
    if (!w) { if (out.length) { out.at(-1).end = true; if (/[.!?]/.test(raw)) first = true; } continue; }
    const tail = raw.slice(raw.replace(/[.,!?;:…»")]+$/, "").length);
    out.push({ w, end: tail !== "", first, tail });
    first = /[.!?]/.test(tail);
  }
  return out;
}
const isCap = w => /^\p{Lu}/u.test(w);
const lower = w => w.charAt(0).toLowerCase() + w.slice(1);

// Everything the exercises need to know about the course: noun genders, and which capitals are names.
export function readIndex(ctx) {
  const noun = {};
  for (const g of ["m", "f"]) for (const [w, en] of Object.entries((ctx.course.nouns || {})[g] || {})) noun[w] = { w, g, en };
  const names = new Set();
  const see = t => tokens(t).forEach(k => { if (!k.first && isCap(k.w)) names.add(k.w); });
  ctx.lessons.forEach(L => { L.items.forEach(i => see(i.fr)); L.dialogue.forEach(d => see(d[1])); L.combos.forEach(c => { see(c.fr); if (c.cue) see(c.cue); }); });
  const plain = k => (k.first && !names.has(k.w) ? lower(k.w) : k.w);
  return { ctx, noun, names, plain };
}
const nounOf = (ix, w) => {
  const k = w.toLowerCase().replace(/^[ld]'/, "");
  if (ix.noun[k]) return { ...ix.noun[k], plural: false };
  const one = k.replace(/[sx]$/, "");
  return ix.noun[one] ? { ...ix.noun[one], plural: true } : null;
};

/* ---------- why a noun is le or la ---------- */
const VOWEL = /^[aeiouyéèêâîôûœh]/i;
export const withArticle = n => (VOWEL.test(n.w) ? (n.g === "m" ? "un " : "une ") : n.g === "m" ? "le " : "la ") + n.w;
export function genderWhy(n) {
  const it = withArticle(n), fem = n.g === "f", w = n.w;
  const strong = [[/(ion)$/, "f", "-ion"], [/(ette)$/, "f", "-ette"], [/(té)$/, "f", "-té"], [/[^e]ure$/, "f", "-ure"], [/(age)$/, "m", "-age"], [/(ment)$/, "m", "-ment"]];
  for (const [re, g, name] of strong) if (re.test(w)) return g === n.g
    ? `Words ending in ${name} are usually ${fem ? "feminine" : "masculine"}: ${it}.`
    : `An exception. Most ${name} words are ${g === "f" ? "feminine" : "masculine"}, but it's ${it}.`;
  if (/e$/.test(w)) return fem ? `Words ending in -e lean towards feminine: ${it}.` : `Careful: it ends in -e, but it's masculine: ${it}.`;
  return fem ? `No ending to help you here, so learn it whole: ${it}.` : `Most words that don't end in -e are masculine: ${it}.`;
}

/* ---------- wrong words that test something real ---------- */
const NUMBER = /^(deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze)$/;
const PASS = new Set(["très", "bon", "bonne", "petit", "petite", "grand", "grande", "beau", "belle", "même", "premier", "première", "prochain", "prochaine", "dernier", "dernière", "gros", "grosse", "vieux", "vieille", "nouveau", "nouvelle", "autre", "jeune"]);   // may sit between article and noun
const PERSON = { je: 0, tu: 1, il: 2, elle: 2, on: 2, "s'il": 2, ça: 2, nous: 3, vous: 4, ils: 5, elles: 5 };
const VERBS = [
  ["suis", "es", "est", "sommes", "êtes", "sont"], ["ai", "as", "a", "avons", "avez", "ont"], ["vais", "vas", "va", "allons", "allez", "vont"],
  ["peux", "peux", "peut", "pouvons", "pouvez", "peuvent"], ["veux", "veux", "veut", "voulons", "voulez", "veulent"],
  ["fais", "fais", "fait", "faisons", "faites", "font"], ["dois", "dois", "doit", "devons", "devez", "doivent"],
  ["construis", "construis", "construit", "construisons", "construisez", "construisent"], ["comprends", "comprends", "comprend", "comprenons", "comprenez", "comprennent"]];
VERBS.push(...[["prend", "prenons", "prenez", "prennent"], ["comprend", "", "", ""], ["finit", "finissons", "finissez", "finissent"], ["part", "partons", "partez", "partent"], ["sort", "sortons", "sortez", "sortent"],
  ["dort", "dormons", "dormez", "dorment"], ["vient", "venons", "venez", "viennent"], ["revient", "revenons", "revenez", "reviennent"], ["court", "courons", "courez", "courent"], ["sait", "savons", "savez", "savent"],
  ["boit", "buvons", "buvez", "boivent"], ["voit", "voyons", "voyez", "voient"], ["attend", "attendons", "attendez", "attendent"], ["entend", "entendons", "entendez", "entendent"], ["descend", "descendons", "descendez", "descendent"],
  ["met", "mettons", "mettez", "mettent"], ["perd", "perdons", "perdez", "perdent"], ["dit", "disons", "dites", "disent"], ["lit", "lisons", "lisez", "lisent"]]
  .filter(v => v[1]).map(v => { const me = v[0] === "met" ? "mets" : /d$/.test(v[0]) ? v[0] + "s" : v[0].slice(0, -1) + "s"; return [me, me, ...v]; }));
const NEAR = [[2, 4], [2, 0], [0, 1], [4, 5], [2, 3], [2, 4]];            // the forms most easily confused, by person
const OBJ = new Set(["me", "te", "se", "le", "la", "ne", "y", "en"]);
const BEFORE_INF = /^(peux|peut|pouvez|pouvons|vais|vas|va|allons|allez|veux|veut|voulez|dois|doit|devez|faut|voudrais|de|aller|allé)$/;
const INF = { attendre: "attends", entendre: "entends", descendre: "descends", mettre: "mets", dire: "dis", boire: "bois", savoir: "sais", finir: "finis", sortir: "sors", dormir: "dors", conduire: "conduis", apprendre: "apprends", comprendre: "comprends", rendre: "rends", choisir: "choisis", refaire: "refais", revenir: "reviens", faire: "fais", venir: "viens", prendre: "prends", courir: "cours", réduire: "réduis", voir: "vois", partir: "pars" };
const AUX = /^(j'ai|ai|as|a|avons|avez|ont|suis|es|est|êtes)$/;
const OTHER_EZ = /(ven|pren|cour|part|voy|ten|sav|construis|réduis|dev|buv|mett|dorm|sort|fin|choisiss)ez$/;   // vous forms of verbs that don't end in -er
const SHIFTS = /(é[^aeiouy]+|[^aeiou]e[ltvmn])ez$/;           // répétez, appelez: the stem changes elsewhere, so don't guess
const TOWN = /^(Nottingham|Londres|Paris|Toulouse|Lyon|Lille|Nantes|Bordeaux|Dijon|Nice|Rennes|Marseille|Grenoble|Annecy|Montpellier|Arles|Strasbourg|Biarritz|Pau|Troyes|Avignon)$/;
const YOU = { vous: /(ez|êtes|faites)$/, tu: /(peux|veux|es|as|vas|fais|dois)$/ };

// Every wrong word that could stand in for one word of the sentence:
// [{ i: position, w: wrong word, why: one-line reason, fam: kind, span }]. Each is wrong whatever the rest says.
export function swaps(ix, toks) {
  const w = toks.map(ix.plain), out = [], has = x => w.includes(x);
  const add = (i, wrong, why, fam, span) => { if (!has(wrong) && !out.some(o => o.i === i && o.w === wrong)) out.push({ i, w: wrong, why, fam, span: span || 1 }); };
  const nounAfter = i => { for (let k = i + 1; k < w.length && !toks[k - 1].end; k++) { const n = nounOf(ix, w[k]); if (n) return { ...n, shown: w[k] }; if (!PASS.has(w[k])) return null; } return null; };
  const subject = i => {                                    // the person a verb at position i must match
    let k = i - 1;
    while (k >= 0 && !toks[k].end && (OBJ.has(w[k]) || (/^(vous|nous)$/.test(w[k]) && k > 0 && !toks[k - 1].end && w[k - 1] in PERSON && w[k - 1] !== w[k]))) k--;   // je vous entends
    return k >= 0 && !toks[k].end && w[k] in PERSON ? { p: PERSON[w[k]], w: w[k] === "s'il" ? "il" : w[k] } : null;
  };
  w.forEach((x, i) => {
    const next = i + 1 < w.length && !toks[i].end ? w[i + 1] : "", prev = i > 0 && !toks[i - 1].end ? w[i - 1] : "";
    // le / la and friends
    const flip = { le: "la", la: "le", un: "une", une: "un", mon: "ma", ma: "mon", ton: "ta", ta: "ton", quel: "quelle", quelle: "quel", ce: "cette", cette: "ce", son: "sa", sa: "son", bon: "bonne", bonne: "bon" }[x];
    if (flip) { const n = nounAfter(i); if (n && !n.plural) add(i, flip, genderWhy(n), "gender"); }
    if (x === "les" || x === "des") { const n = nounAfter(i); if (n && n.plural && n.shown !== n.w) add(i, x === "les" ? (n.g === "f" ? "la" : "le") : n.g === "f" ? "une" : "un", `${n.shown.charAt(0).toUpperCase() + n.shown.slice(1)} is plural, so ${x} ${n.shown}.`, "gender"); }
    const one = { votre: "vos", notre: "nos" }[x], many = { vos: ["votre"], nos: ["notre"], mes: ["mon", "ma"], tes: ["ton", "ta"], ses: ["son", "sa"] }[x];
    if (one) { const n = nounAfter(i); if (n && !n.plural) add(i, one, `One ${n.en}, so ${x}. ${one.charAt(0).toUpperCase() + one.slice(1)} is for more than one.`, "gender"); }
    if (many) { const n = nounAfter(i); if (n && n.plural && n.shown !== n.w) add(i, many[n.g === "f" ? many.length - 1 : 0], `More than one, so ${x}.`, "gender"); }
    if (x === "au" || x === "du") { const n = nounAfter(i); if (n && n.g === "m" && !n.plural && !VOWEL.test(n.shown)) add(i, x === "au" ? "à la" : "de la", `${n.w.charAt(0).toUpperCase() + n.w.slice(1)} is masculine, so ${x} ${n.shown}.`, "gender"); }
    // verb endings
    const s = subject(i);
    if (s) {
      const row = VERBS.find(v => v[s.p] === x);
      const cap = s.w.charAt(0).toUpperCase() + s.w.slice(1);
      if (row) NEAR[s.p].forEach(p => { if (row[p] !== x) add(i, row[p], `${cap} goes with ${x}.`, "person"); });
      else if (s.p === 4 && /ez$/.test(x) && OTHER_EZ.test(x)) add(i, x.slice(0, -2) + "ons", `Vous goes with ${x}. The -ons ending belongs to nous.`, "person");
      else if (s.p === 4 && /ez$/.test(x)) { add(i, x.slice(0, -2) + "er", `Vous goes with ${x}, ending in -ez. ${x.charAt(0).toUpperCase() + x.slice(1, -2)}er is the whole verb.`, "person"); if (!SHIFTS.test(x)) add(i, x.slice(0, -1), `Vous goes with ${x}, ending in -ez.`, "person"); }
      else if (s.p === 0 && /e$/.test(x) && !OBJ.has(x)) { if (!/ll?e$|è.e$|[oau]ie$/.test(x) || /aille$|eille$/.test(x)) add(i, x + "z", `Je goes with ${x}. The -ez ending belongs to vous.`, "person"); add(i, x + "s", `Je goes with ${x}. The -es ending belongs to tu.`, "person"); }
      else if (s.p === 2 && /e$/.test(x) && !OBJ.has(x) && (!/ll?e$|è.e$|[oau]ie$/.test(x) || /aille$|eille$/.test(x))) add(i, x + "z", `${cap} goes with ${x}. The -ez ending belongs to vous.`, "person");
    } else if (x === "est" && prev && !(prev in PERSON)) add(i, "es", "Es only goes with tu.", "person");
    // tu / vous
    if (x === "vous" && YOU.vous.test(next)) add(i, "tu", `${next.charAt(0).toUpperCase() + next.slice(1)} is the vous form.`, "person");
    if (x === "tu" && YOU.tu.test(next)) add(i, "vous", `${next.charAt(0).toUpperCase() + next.slice(1)} is the tu form.`, "person");
    // j'ai / je suis
    if (x === "j'ai") add(i, "je suis", /^(faim|soif|froid|chaud)$/.test(next) ? `French says I have ${{ faim: "hunger", soif: "thirst", froid: "cold", chaud: "heat" }[next]}: j'ai ${next}.` : /é$|^perdu$/.test(next) ? `Here the past is made with avoir: j'ai ${next}.` : "J'ai is I have. Je suis is I am.", "person");
    if (x === "je" && next === "suis") add(i, "j'ai", /^(allé|resté|venu|parti)$/.test(w[i + 2] || "") ? `${{ allé: "Aller", resté: "Rester", venu: "Venir", parti: "Partir" }[w[i + 2]]} makes its past with être: je suis ${w[i + 2]}.` : "Je suis is I am. J'ai is I have.", "person", 2);
    // the whole verb after can, going to, want to
    let lead = prev && OBJ.has(prev) && i > 1 ? w[i - 2] : prev;
    const el = x.match(/^(m'|t'|l')(.+er)$/), inf = el ? el[2] : x;
    if (BEFORE_INF.test(lead) && !nounOf(ix, x)) {
      const bad = INF[inf] || (/er$/.test(inf) ? inf.slice(0, -2) + "ez" : "");
      if (bad) add(i, (el ? el[1] : "") + bad, `After ${lead}, use the whole verb: ${x}.`, "whole");
    }
    // past participles that sound like the whole verb
    if (/[^t]é$|[^i]té$/.test(x) && x.length > 3 && AUX.test(prev)) add(i, x.slice(0, -1) + "er", `Same sound, different job: after ${prev}, it's ${x}.`, "past");
    if (x === "perdu" && AUX.test(prev)) add(i, "perdre", "After a, it's perdu. Perdre is the whole verb.", "past");
    if (x === "fait" && AUX.test(prev)) add(i, "faire", `After ${prev}, it's fait. Faire is the whole verb.`, "past");
    // little words that join on
    const j = !FIXED.test(x) && x !== "j'ai" && x.match(ELIDED);
    if (j) {
      const n = nounOf(ix, x), full = j[1] === "l" ? (n && n.g === "m" ? "le" : "la") : j[1] + "e";
      add(i, `${full} ${j[2]}`, `${full.charAt(0).toUpperCase() + full.slice(1)} drops its last letter before a vowel: ${x}.`, "join");
    }
    // same sound, different word
    if (x === "à" && next) add(i, "a", "À with the accent is at, to or in. A without it is has.", "sound");
    if (x === "a" && prev === "y") add(i, "à", "Il y a uses a, has, with no accent.", "sound");
    if (x === "où") add(i, "ou", "Où with the accent is where. Ou without it is or.", "sound");
    if (x === "ça") add(i, "sa", "Ça is it or that. Sa is his or her.", "sound");
    if (x === "et") add(i, "est", "Et is and. Est is is.", "sound");
    if (x === "est") add(i, "et", "Est is is. Et is and.", "sound");
    if (x === "c'était") add(i, "c'étais", "It was ends in -ait. The -ais ending goes with je and tu.", "sound");
    if (x === "c'est") add(i, "ces", "C'est is it is. Ces is these.", "sound");
    // words that keep fixed company
    if (x === "heures" && NUMBER.test(prev)) add(i, "heure", `${prev.charAt(0).toUpperCase() + prev.slice(1)} is more than one, so heures.`, "number");
    if (NUMBER.test(prev) && x !== "heures") { const n = nounOf(ix, x); if (n && n.plural) add(i, n.w, `${prev.charAt(0).toUpperCase() + prev.slice(1)} is more than one, so ${x}.`, "number"); }
    if (x === "demie" && has("heures")) add(i, "demi", "Heure is feminine, so demie.", "gender");
    if (x === "très") add(i, "beaucoup", `Très goes with words like bon and gentil. Beaucoup goes with verbs.`, "very");
    if (x === "beaucoup" && !next && prev !== "merci") add(i, "très", "With a verb, a lot is beaucoup. Très goes with words like bon.", "very");
    if (x === "de" && /^(beaucoup|combien|pas|peu|assez|trop)$/.test(prev)) add(i, "des", `After ${prev} it's always de.`, "of");
    if (x === "me" && next) add(i, "moi", "Before the verb, me is me. Moi comes after words like avec.", "me");
    if (x === "à" && TOWN.test(next)) add(i, "en", "À for a town. En is for most countries.", "place");
    if (x === "en" && next === "vacances") add(i, "sur", "On holiday is a set phrase: en vacances.", "place");
  });
  return out;
}

/* ---------- a small repeatable random source ---------- */
export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return ((s >>> 8) % 65536) / 65536; }; }
export function shuffle(list, rnd) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------- build the sentence ---------- */
const key = list => list.join(" ").toLowerCase().replace(/’/g, "'");
const SVP = "s'il vous plaît", MODAL = /^(pouvez|pouvons|peux|peut)$/;

// Every word order that counts as right. The item's own order, any listed in its `orders`, and two that always work:
// moving "s'il vous plaît", and swapping the first two words of a question (Vous avez… / Avez-vous…).
export function accepted(it, tiles) {
  const done = new Map(), todo = [tiles, ...(it.orders || []).map(o => tokens(o).map(t => t.w))];
  while (todo.length) {
    const a = todo.pop(), k = key(a);
    if (done.has(k)) continue;
    done.set(k, a);
    const at = a.findIndex(t => t.toLowerCase() === SVP);
    if (at >= 0 && a.length > 1) {
      const rest = a.filter((_, i) => i !== at);
      todo.push([a[at], ...rest], [...rest, a[at]]);
      const m = rest.findIndex(t => MODAL.test(t)); if (m >= 0) { const k = /^(vous|on)$/i.test(rest[m + 1] || "") ? m + 2 : m + 1; todo.push([...rest.slice(0, k), a[at], ...rest.slice(k)]); }
    }
    if (/\?\s*$/.test(it.fr) && (a[0] === tiles[0] || a.at(-1) === SVP) && !a.slice(2).some(t => /^(d')?(où|quel|quelle|quels|quelles|combien|comment|quand|pourquoi|qui|quoi|qu'est-ce)$/i.test(t))) {   // Vous habitez où ? can't start with its verb
      const p = a[0].toLowerCase(), v = a[1] || "";
      if ((p === "vous" && /(ez|êtes|faites)$/.test(v)) || (p === "tu" && /[sx]$/.test(v)) || (p === "on" && v === "peut")) todo.push([v, a[0], ...a.slice(2)]);
    }
  }
  return done;
}
// One puzzle: { id, fr, en, tiles: the right words, decoys: [{ w, why }], bank: all of them shuffled, ok(list) }.
export function buildPuzzle(ix, it, rnd) {
  const toks = tokens(it.fr), tiles = toks.map(ix.plain);
  const mine = (it.decoys || []).map(([w, why]) => ({ w, why, fam: "own", i: -1 }));
  const all = shuffle(mine.length ? mine : swaps(ix, toks), rnd);
  const want = tiles.length <= 2 ? 1 : 2, decoys = [];
  for (const d of all) {                                    // one of each kind, so two wrong words never fit together
    if (decoys.length >= want) break;
    if (!decoys.some(o => o.fam === d.fam || o.i === d.i || o.w === d.w)) decoys.push(d);
  }
  const good = accepted(it, tiles);
  let bank = shuffle([...tiles, ...decoys.map(d => d.w)], rnd);
  if (bank.length > 2 && good.has(key(bank.filter(w => !decoys.some(d => d.w === w))))) bank = bank.reverse();
  return { id: it.id, fr: it.fr, en: it.readEn || it.en, rule: it.rule, tiles, decoys, bank, good, ok: list => good.has(key(list)), same: list => key(list) === key(tiles) };
}

/* ---------- rule quick-fire ---------- */
const recorded = u => u.lessons.some(L => !L.planned);
export const readUnits = ctx => ctx.course.levels.flatMap(l => l.units).filter(recorded);
const EVERY = ["page", "problème"];                          // exceptions worth meeting anywhere

// All the questions for a unit, or for every recorded unit: { id, rule, q, en, opts, a: the right one, why }.
export function quickQuestions(ix, unitId) {
  const { ctx } = ix, units = readUnits(ctx).filter(u => !unitId || u.id === unitId), ids = new Set(units.map(u => u.id));
  const out = [];
  for (const r of ctx.course.rules || []) if (ids.has(r.unit)) (r.quick || []).forEach((k, n) => out.push({ id: `q:${r.id}:${n}`, rule: r.id, title: r.title, q: k.q, en: k.en || "", opts: k.opts.slice(), a: k.opts[0], why: k.why }));
  const used = new Set(EVERY);
  ctx.lessons.filter(L => ids.has(L.unit)).forEach(L => [...L.items.map(i => i.fr), ...L.dialogue.map(d => d[1])].forEach(t => tokens(t).forEach(k => { const n = nounOf(ix, ix.plain(k)); if (n) used.add(n.w); })));
  for (const n of Object.values(ix.noun)) if (!unitId || used.has(n.w)) {
    const v = VOWEL.test(n.w), opts = v ? ["un", "une"] : ["le", "la"];
    out.push({ id: "n:" + n.w, rule: "gender", title: opts.join(" or "), q: "___ " + n.w, en: n.en, opts, a: opts[n.g === "m" ? 0 : 1], why: genderWhy(n) });
  }
  return out;
}

/* ---------- read the story ---------- */
// Two or three gaps in a lesson's dialogue: [{ line, before, after, a, opts, why }]. The English is always shown beside them.
export function storyGaps(ix, L, rnd, n = 3) {
  const cands = [];
  L.dialogue.forEach(([, fr, en], line) => {
    const toks = tokens(fr), words = toks.map(ix.plain), sw = swaps(ix, toks).filter(s => s.span === 1);
    toks.forEach((t, i) => {
      const wrong = sw.filter(s => s.i === i);
      if (wrong.length) cands.push({ line, i, fr, a: words[i], wrong: [...new Set(wrong.map(s => s.w))].slice(0, 2), why: wrong[0].why, kind: "grammar" });
      const nn = nounOf(ix, words[i]);
      if (nn && !nn.plural && nn.w === words[i] && nn.w.replace(/-/g, "") !== nn.en && en.toLowerCase().includes(nn.en)) {
        const others = Object.values(ix.noun).filter(o => o.g === nn.g && o.w !== nn.w && VOWEL.test(o.w) === VOWEL.test(nn.w) && !en.toLowerCase().includes(o.en) && !words.includes(o.w) && L.dialogue.some(d => tokens(d[1]).some(k => ix.plain(k) === o.w)));
        const more = Object.values(ix.noun).filter(o => o.g === nn.g && o.w !== nn.w && VOWEL.test(o.w) === VOWEL.test(nn.w) && !en.toLowerCase().includes(o.en) && !words.includes(o.w) && !others.includes(o));
        const pick = [...shuffle(others, rnd), ...shuffle(more, rnd)].slice(0, 2);
        if (pick.length === 2) cands.push({ line, i, fr, a: nn.w, wrong: pick.map(o => o.w), why: `${withArticle(nn).replace(/^./, c => c.toUpperCase())} is ${nn.en}.`, kind: "word" });
      }
    });
  });
  const out = [], take = k => { const c = shuffle(cands, rnd).find(x => x.kind === k && !out.some(o => o.line === x.line)); if (c) out.push(c); };
  take("word"); take("grammar"); take("grammar"); if (out.length < n) take("word"); if (out.length < 2) take("grammar");
  return out.slice(0, n).sort((a, b) => a.line - b.line).map(g => {
    // cut the word out of the line as it is printed, punctuation and all
    const parts = g.fr.replace(/[\u00a0\u202f]/g, " "); let pos = 0;
    const toks = tokens(g.fr);
    for (let k = 0; k <= g.i; k++) { pos = parts.indexOf(toks[k].w, pos); if (k < g.i) pos += toks[k].w.length; }
    const shown = toks[g.i].w, cap = shown !== g.a, fit = x => (cap ? x.charAt(0).toUpperCase() + x.slice(1) : x);
    return { line: g.line, before: parts.slice(0, pos), after: parts.slice(pos + shown.length), a: shown, opts: shuffle([shown, ...g.wrong.map(fit)], rnd), why: g.why };
  });
}
