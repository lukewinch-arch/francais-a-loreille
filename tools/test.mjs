// Checks the lesson engine against the rendered audio. Usage: node tools/test.mjs
import { readFileSync } from "node:fs";
import { SR, INTERVALS, indexCourse, allLines, buildLesson, buildReview, layout, clipKey, prompts } from "../js/engine.js";
import { scoreAttempt } from "../js/score.js";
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
console.log(fails ? `${fails} FAILED` : "ALL PASSED");
process.exit(fails ? 1 : 0);
