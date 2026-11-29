// Checks the lesson engine against the rendered audio. Usage: node tools/test.mjs
import { readFileSync } from "node:fs";
import { SR, INTERVALS, indexCourse, allLines, buildLesson, buildReview, layout } from "../js/engine.js";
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
console.log(fails ? `${fails} FAILED` : "ALL PASSED");
process.exit(fails ? 1 : 0);
