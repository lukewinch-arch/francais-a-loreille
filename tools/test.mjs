// Checks the lesson engine against the rendered audio, then Voice Coach progress and every Silent practice exercise. Usage: node tools/test.mjs
import { readFileSync } from "node:fs";
import { SR, INTERVALS, indexCourse, allLines, buildLesson, buildReview, layout, clipKey, prompts } from "../js/engine.js";
import { scoreAttempt } from "../js/score.js";
import * as store from "../js/store.js";
import { readIndex, readUnits, tokens, swaps, buildPuzzle, accepted, quickQuestions, storyGaps, rng } from "../js/read-core.js";
const read = p => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const ctx = indexCourse(read("../course.json")), man = read("../audio/manifest.json");
const dur = k => (man.clips[k] ? man.clips[k][3] : 0);
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log("FAIL", msg); } };

const lines = allLines(ctx);
ok(lines.every(l => man.clips[l.key]), "every line has a clip");
ok(Object.keys(man.clips).length === lines.length, `no orphan clips (${Object.keys(man.clips).length} clips, ${lines.length} lines)`);

const allIds = Object.keys(ctx.item);
for (const L of ctx.lessons) {
  const others = allIds.filter(id => ctx.item[id].lesson !== L.id);
  for (const [name, review, o] of [["no review", [], {}], ["10 reviews", others.slice(3, 13), { variant: 1 }], ["long pauses", others.slice(-10), { pause: 1.7, more: true }], ["short pauses", others.slice(20, 26), { pause: 0.8 }]]) {
    const opts = { ...o, dur }, steps = buildLesson(ctx, L.id, review, opts), lay = layout(steps, opts);
    const missing = steps.flatMap(s => s.atoms).filter(a => a.key && !man.clips[a.key]);
    ok(missing.length === 0, `${L.id} ${name}: ${missing.length} atoms without audio ${missing[0] ? missing[0].key : ""}`);
    // every new phrase is introduced once and recalled at each interval
    const gaps = [];
    for (const it of L.items) {
      const at = steps.map((s, i) => (s.item === it.id && (s.kind === "new" || s.kind === "recall") ? i : -1)).filter(i => i >= 0);
      ok(at.length === 1 + INTERVALS.length, `${L.id} ${name}: ${it.id} heard ${at.length} times`);
      for (let k = 1; k < at.length; k++) gaps.push(((lay.cues[at[k]] - (lay.cues[at[k - 1] + 1] ?? lay.total)) / SR) / INTERVALS[k - 1]);
    }
    ok(layout(steps, opts).total === lay.total, "layout is deterministic");
    ok(JSON.stringify(buildLesson(ctx, L.id, review, opts)) === JSON.stringify(steps), "lesson build is deterministic");
    gaps.sort((a, b) => a - b);
    if (name === "no review" || name === "10 reviews") console.log(`${L.unit}.${L.no} ${L.fr.padEnd(20)} ${name.padEnd(11)} ${steps.length} steps, ${(lay.total / SR / 60).toFixed(1)} min, recall gap vs target: median ×${gaps[gaps.length >> 1].toFixed(2)}, range ×${gaps[0].toFixed(2)}–×${gaps.at(-1).toFixed(2)}`);
  }
}
const rev = buildReview(ctx, allIds.slice(0, 14), ctx.lessons.map(L => L.id), { dur, variant: 3 });
ok(rev.flatMap(s => s.atoms).every(a => !a.key || man.clips[a.key]), "quick review has audio for every line");
console.log(`quick review: ${rev.length} steps, ${(layout(rev, { dur }).total / SR / 60).toFixed(1)} min`);
// Voice Coach: every phrase has its prompt and model clip, and the scorer bands typical answers correctly
for (const id of allIds) {
  const it = ctx.item[id];
  ok(man.clips[clipKey("en", ctx.say("en", prompts.recall(it, 2)))], `coach prompt clip for ${id}`);
  ok(man.clips[clipKey("a", ctx.say("a", it.fr))], `coach model clip for ${id}`);
  ok(scoreAttempt(it.fr, [{ transcript: it.fr.toLowerCase(), confidence: 0 }]).band === "right", `own text scores right: ${id}`);
}
const band = (e, h) => scoreAttempt(e, [{ transcript: h, confidence: 0 }]).band;
for (const [e, h, want] of [
  ["Je suis ingénieur.", "je suis anglais", "wrong"],
  ["Vous habitez où ?", "where do you live", "wrong"],
  ["Vous habitez où ?", "vous habite ou", "right"],
  ["Trois euros cinquante.", "3,50 €", "right"],
  ["Il est six heures et demie.", "il est 6h30", "right"],
  ["Le béton produit beaucoup de CO₂.", "le béton produit beaucoup de CO2", "right"],
  ["Il y a le wifi ?", "il y a le wi-fi", "right"],
  ["Je m'appelle Luke.", "je m'appelle Luc", "right"],
  ["Qu'est-ce que vous faites dans la vie ?", "qu'est-ce que vous faites", "close"],
  ["J'ai faim.", "j'ai froid", "wrong"]]) ok(band(e, h) === want, `score band for "${h}" should be ${want}, got ${band(e, h)}`);
console.log(`voice coach: ${allIds.length} phrases checked`);
/* ---------- Voice Coach by level ---------- */
const DAY = store.DAY, now = Date.now(), wrap = o => JSON.stringify({ app: "francais-a-loreille", ...o });
const units = ctx.course.levels.flatMap(l => l.units), firstL = ctx.lessons[0], ids0 = firstL.items.map(i => i.id);
for (const L of ctx.lessons) for (const c of L.combos) {
  for (const k of [clipKey("en", ctx.say("en", c.prompt)), clipKey("a", ctx.say("a", c.fr)), ...(c.cue ? [clipKey("b", ctx.say("b", c.cue)), clipKey("en", ctx.say("en", c.setup || "Listen."))] : [])]) ok(man.clips[k], `checkpoint clip in ${L.id}: ${k}`);
  for (const f of [c.fr, ...(c.also || [])]) ok(scoreAttempt(f, [{ transcript: f.toLowerCase(), confidence: 0 }]).band === "right", `situation answer scores right: ${f}`);
}
// old progress: scores move across, listening boxes stay as they were
const [a, b, c3, d4] = ids0;
const oldSrs = { [a]: { box: 3, due: now + DAY, scores: [40, 90, 95] }, [b]: { box: 1, due: now, scores: [90, 50] }, [c3]: { box: 2, due: now }, gone: { box: 2, due: 5, scores: [99] }, bad: null };
store.importJSON(wrap({ v: 2, done: { [firstL.id]: now }, srs: oldSrs, coach: { sessions: 3, last: now - DAY }, settings: { pause: 1.35, showFr: false } }));
let S = store.state;
ok(S.srs[a].box === 3 && S.srs[b].box === 1 && S.srs[c3].box === 2, "listening boxes unchanged by the move");
ok(S.coach.items[a].box === 2 && S.coach.items[a].right && S.coach.items[a].scores.length === 3 && S.coach.items[a].due === now + DAY, "right scores carried over");
ok(S.coach.items[b].box === 0 && S.coach.items[b].right && S.coach.items[b].due <= now, "a phrase last missed is due for speaking");
ok(!S.coach.items[c3] && S.coach.sessions === 3 && S.settings.pause === 1.35, "phrases never spoken get no speaking record");
ok(!S.srs.bad, "damaged records are dropped");
const before = JSON.stringify(S.coach); store.importJSON(store.exportJSON());
ok(JSON.stringify(store.state.coach) === before, "export and import carry the speaking record");
for (const junk of [{}, { coach: null, read: null, srs: [] }, { coach: { items: { [a]: 5, [b]: { box: "x", scores: "no" } }, checks: { "A1.1": null } }, read: { items: 7 } }, { coach: [], srs: { [a]: { box: 1, due: 1, scores: [null, "9"] } } }]) {
  let safe = true; try { store.importJSON(wrap(junk)); ctx.lessons.forEach(L => store.setProgress(ctx, L.id)); units.forEach(u => store.unitProgress(ctx, u)); store.pickMix(ctx); store.suggestSet(ctx); store.dueCount(ctx); store.exportJSON(); } catch (e) { safe = false; }
  ok(safe, "odd saved progress loads safely: " + JSON.stringify(junk));
}
// a new learner
store.reset(); S = store.state;
let steps = store.coachSteps(store.pickSet(ctx, firstL.id));
for (const id of ids0) {
  const t = steps.findIndex(s => s.id === id && s.mode === "teach"), r = steps.findIndex(s => s.id === id && s.mode === "recall");
  ok(t >= 0 && r > t && (r - t >= 2 || id === ids0.at(-1)), `${id} is taught, then asked later`);
}
ok(steps.length === ids0.length * 2, "each new phrase appears twice");
ok(store.pickMix(ctx).length === 0 && store.suggestSet(ctx).id === firstL.id, "a new learner is offered the first set and no Quick mix");
S.srs[a] = { box: 1, due: now };
ok(store.coachSteps([a])[0].mode === "recall", "a phrase met in a lesson isn't taught again");
const srsBefore = JSON.stringify(S.srs);
ids0.slice(0, 7).forEach(id => store.coachResult(id, 95, "right"));
ok(!store.setProgress(ctx, firstL.id).passed, "7 of 10 doesn't pass a set");
store.coachResult(ids0[7], 70, "close"); store.coachResult(ids0[8], 20, "wrong");
ok(store.setProgress(ctx, firstL.id).right === 7, "close and wrong don't count");
const box = S.coach.items[a].box; store.coachResult(a, 95, "right");
ok(S.coach.items[a].box === box, "repeating a phrase that isn't due doesn't push it further away");
const mix = store.pickMix(ctx);
ok(mix[0] === ids0[8] && mix.every(id => ctx.item[id].lesson === firstL.id), "Quick mix starts with the weakest due phrase, from started sets only");
store.coachResult(ids0[8], 90, "right"); store.coachDone(firstL.id);
ok(store.setProgress(ctx, firstL.id).passed, "8 of 10 passes, across sessions");
store.coachResult(ids0[8], 10, "wrong");
ok(store.setProgress(ctx, firstL.id).passed, "a passed set stays passed");
ok(store.suggestSet(ctx).id === ctx.lessons[1].id, "the next unpassed set is suggested");
store.coachDone(ctx.lessons.at(-1).id);
ok(store.suggestSet(ctx).id === ctx.lessons[1].id, "after the last set, suggestions go round to the first unpassed one");
ok(JSON.stringify(S.srs) === srsBefore, "speaking never changes the listening record");
const coachBefore = JSON.stringify(S.coach);
store.completeSession(ctx, { mode: "lesson", lesson: ctx.lessons[2].id, reviewIds: [a] });
ok(JSON.stringify(S.coach) === coachBefore, "listening never changes the speaking record");
for (const u of units.filter(u => u.lessons.some(L => !L.planned))) {
  u.lessons.filter(L => !L.planned).forEach(L => L.items.forEach(i => store.coachResult(i.id, 95, "right")));
  const up = store.unitProgress(ctx, u);
  ok(up.ready === !u.lessons.some(L => L.planned), `${u.id}: checkpoint offered only when the whole unit is recorded and passed`);
  if (up.ready) for (let k = 0; k < 50; k++) { const pick = store.pickCheckpoint(ctx, u); ok(pick.length === 10 && new Set(pick).size === 10, `${u.id} checkpoint has 10 different situations`); }
}
ok(!store.checkpointResult("A1.1", 7, 10) && !store.state.coach.checks["A1.1"].passed, "7 of 10 doesn't pass a checkpoint");
ok(store.checkpointResult("A1.1", 8, 10) && !store.checkpointResult("A1.1", 3, 10) && store.state.coach.checks["A1.1"].passed && store.state.coach.checks["A1.1"].best === 8, "8 of 10 does, and it stays passed");

/* ---------- Silent practice ---------- */
const ix = readIndex(ctx), nouns = ctx.course.nouns, norm = l => l.join(" ").toLowerCase();
for (const w of Object.keys(nouns.m)) ok(!nouns.f[w], `${w} has one gender`);
// the noun list agrees with every le, la, un, une, mon, ma... in the course
const ART = { le: "m", un: "m", mon: "m", ton: "m", du: "m", ce: "m", la: "f", une: "f", ma: "f", ta: "f", cette: "f", quel: "m", quelle: "f" };
const missingNouns = new Set();
ctx.lessons.forEach(L => [...L.items.map(i => i.fr), ...L.dialogue.map(d => d[1]), ...L.combos.flatMap(c => [c.fr, c.cue || ""])].forEach(t => tokens(t).forEach((k, i, all) => {
  const g = ART[(all[i - 1] || { w: "" }).w.toLowerCase()], n = ix.noun[k.w];
  const monEcharpe = /^[mts]on$/i.test((all[i - 1] || { w: "" }).w) && /^[aeiouhéèêàâîôœ]/i.test(k.w);   // mon before a vowel, even for feminine
  if (g && n && !monEcharpe && !all[i - 1].end) ok(g === n.g, `gender of ${k.w} in "${t}"`);
  const next = all[i + 1]; if (ART[k.w.toLowerCase()] && next && !k.end && /^(le|la|un|une)$/i.test(k.w) && !ix.noun[next.w] && !/^(petit|petite|bon|bonne|grand|grande|très|plus)$/.test(next.w) && !/^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|deux|trois)$/.test(next.w)) if (!ix.noun[next.w.replace(/s$/, "")] && !ix.names.has(next.w)) missingNouns.add(next.w);
})));
if (missingNouns.size) console.log("not in nouns, add any that are nouns:", [...missingNouns].join(", "));
let puzzles = 0;
for (const id of allIds) {
  const it = ctx.item[id], tiles = tokens(it.fr).map(ix.plain), good = accepted(it, tiles), bag = l => l.map(w => w.toLowerCase()).sort().join("|");
  for (const [k, list] of good) ok(bag(list) === bag(tiles), `${id}: order "${k}" uses exactly the phrase's words`);
  (it.orders || []).forEach(o => ok(o === o.normalize("NFC") && good.has(o.toLowerCase()), `${id}: listed order is accepted: ${o}`));
  ok((it.decoys || []).length || swaps(ix, tokens(it.fr)).length, `${id}: needs a wrong tile, add "decoys" to the item`);
  // a sentence with parts that can move needs its other orders listed (or "orders": [] once checked)
  if (/,/.test(it.fr.replace(/,? s'il vous plaît/i, "")) && tiles.length > 2 && !/^(un|six|lundi),/.test(it.fr)) ok(it.orders, `${id}: has a comma, so list any other correct "orders" (or [])`);
  for (let seed = 1; seed <= 40; seed++) {
    const p = buildPuzzle(ix, it, rng(seed * 7919)), extra = p.decoys.map(d => d.w);
    puzzles++;
    ok(extra.length >= 1 && extra.length <= 2 && p.bank.length === tiles.length + extra.length, `${id}: 1 or 2 wrong tiles`);
    ok(p.ok(p.tiles) && bag(p.bank) === bag([...tiles, ...extra]), `${id}: solvable from its tiles`);
    ok(p.decoys.every(d => d.why && !tiles.some(t => t.toLowerCase() === d.w.toLowerCase())), `${id}: wrong tiles have a reason and don't repeat a right one`);
    ok(new Set(p.decoys.map(d => d.fam)).size === p.decoys.length, `${id}: two wrong tiles never test the same thing`);
    // no wrong tile gives a second right answer: put in, or swapped for any word
    for (const w of extra) for (let i = 0; i <= tiles.length; i++) ok(!p.ok([...tiles.slice(0, i), w, ...tiles.slice(i)]) && (i === tiles.length || !p.ok([...tiles.slice(0, i), w, ...tiles.slice(i + 1)])), `${id}: "${w}" makes a second answer`);
  }
}
for (const [id, list, want] of [["f2i", ["c'est", "lundi", "aujourd'hui"], true], ["f3f", ["avez", "vous", "une", "voiture"], true], ["f1i", ["vous", "acceptez", "le", "carte"], false], ["l5e", ["je", "vais", "courir", "s'il", "fait", "beau"], true], ["f3h", ["je suis", "faim"], false], ["f5e", ["vous", "pouvez", "s'il vous plaît", "répéter"], true], ["f4d", ["la", "salle", "de", "bain", "est", "où"], true]])
  if (ctx.item[id]) ok(buildPuzzle(ix, ctx.item[id], rng(1)).ok(list) === want, `tiles "${norm(list)}" should be ${want ? "right" : "wrong"}`);
const allQ = quickQuestions(ix, "");
for (const r of ctx.course.rules) (r.quick || []).forEach(k => ok(k.why && k.q && k.opts.length >= 2 && new Set(k.opts).size === k.opts.length, `quick question for ${r.id}: ${k.q}`));
ok(new Set(allQ.map(q => q.id)).size === allQ.length && new Set(allQ.map(q => q.q + q.en)).size === allQ.length, "no repeated quick-fire questions");
for (const q of allQ) ok(q.opts.filter(o => o === q.a).length === 1 && q.why, `one right answer: ${q.id}`);
for (const u of readUnits(ctx)) ok(quickQuestions(ix, u.id).length > 0, `${u.id} has quick-fire questions`);
let gapCount = 0;
for (const L of ctx.lessons) for (let seed = 1; seed <= 40; seed++) {
  const gaps = storyGaps(ix, L, rng(seed * 104729)); gapCount += gaps.length;
  ok(gaps.length >= 2 && gaps.length <= 3 && new Set(gaps.map(g => g.line)).size === gaps.length, `${L.id}: 2 or 3 gaps on different lines`);
  for (const g of gaps) {
    ok(g.before + g.a + g.after === L.dialogue[g.line][1].replace(/[\u00a0\u202f]/g, " "), `${L.id}: the gap puts the line back together`);
    ok(g.opts.length >= 2 && new Set(g.opts).size === g.opts.length && g.opts.includes(g.a) && g.why, `${L.id}: one right word for "${g.before}___${g.after}"`);
  }
}
store.reset();
const speak = JSON.stringify([store.state.srs, store.state.coach]);
store.readResult("f1a", true); store.readResult("f1b", false); store.readDone();
ok(JSON.stringify([store.state.srs, store.state.coach]) === speak, "Silent practice never changes listening or speaking");
ok(store.pickRead(["f1a", "f1b", "f1c"], 3)[0] === "f1b" && store.pickRead(["f1a", "f1b", "f1c"], 3)[2] === "f1a", "a missed phrase comes back first, a right one last");
console.log(`silent practice: ${puzzles} puzzles, ${allQ.length} quick-fire questions, ${gapCount} story gaps checked`);
console.log(fails ? `${fails} FAILED` : "ALL PASSED");
process.exit(fails ? 1 : 0);
