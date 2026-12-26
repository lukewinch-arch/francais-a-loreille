// Lesson engine: turns course data into a timed list of spoken steps.
// Pure functions, no browser APIs: the app and the audio renderer both use this file.

export const SR = 24000;                       // samples per second of every clip and track
export const INTERVALS = [25, 100, 300, 600];  // seconds between recalls of a new phrase
const sec = s => Math.round(s * SR);

export const T = {
  introNew: ["Here's how to say “{en}”.", "Here's how you say “{en}”.", "Listen to how to say “{en}”.", "Now, “{en}”. Listen."],
  listenRepeat: ["Listen and repeat.", "Repeat after the speaker.", "Say it after the speaker."],
  build: ["Now in pieces, from the end. Repeat each part.", "Let's build it up from the end. Repeat each part.", "Repeat each piece after the speaker, starting from the end."],
  again: ["Now say “{en}” on your own.", "Say “{en}” again.", "Once more: “{en}”."],
  recallEarly: ["How do you say “{en}”?", "Say “{en}” again.", "Do you remember how to say “{en}”?"],
  recall: ["How do you say “{en}”?", "Say “{en}”.", "What's the French for “{en}”?", "Now: “{en}”.", "Try “{en}”.", "And how would you say “{en}”?"],
  reviewIntro: ["Let's start with a quick review.", "First, some phrases from before."],
  conversation: "Listen to the conversation. You don't need to understand all of it yet.",
  newPhrases: "Now for today's new phrases.",
  listen: "Listen.",
  roleplay: "Now take part in the conversation yourself. You're Luke. Before each of your lines you'll hear a hint in English.",
  endNext: "That's the end of this lesson. Well done. If you missed more than about one answer in five, repeat this lesson. Otherwise, do the next lesson tomorrow. The overnight gap helps the phrases stick.",
  endLast: "That's the end of this lesson, and of the lessons available so far. Well done. Keep using quick review for a few minutes a day.",
  reviewStart: "Quick review. You'll hear the English. Say the French out loud before the speaker does.",
  reviewEnd: "That's the end of the review. See you next time."
};

const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const pickBy = (arr, key) => arr[hash(key) % arr.length];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const bare = s => s.replace(/[.?!]+$/, "").trim();
const fill = (tpl, item) => tpl.replace("{en}", bare(item.en));

/* ---------- course index ---------- */
export function indexCourse(course) {
  const lessons = [], item = {}, byId = {};
  for (const level of course.levels) level.units.forEach((unit, ui) => {
    unit.lessons.forEach((L, li) => {
      if (L.planned) return;
      const rec = { ...L, level: level.id, unit: unit.id, unitNo: ui + 1, no: li + 1, order: lessons.length };
      lessons.push(rec); byId[L.id] = rec;
      L.items.forEach(it => { item[it.id] = { ...it, lesson: L.id }; });
    });
  });
  const rules = lang => Object.entries((course.pronounce || {})[lang] || {}).map(([k, v]) =>
    [new RegExp(`(?<![\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu"), v]);
  const fr = rules("fr"), en = rules("en");
  const say = (voice, text) => (voice === "en" ? en : fr).reduce((s, [re, v]) => s.replace(re, v), text);
  const rule = Object.fromEntries((course.rules || []).map(r => [r.id, r]));
  return { course, lessons, byId, item, rule, say };
}
export const clipKey = (voice, say) => `${voice}|${say}`;

/* ---------- atoms ---------- */
// An atom is one thing on the track: a spoken clip, a pause for the learner, or a gap.
function atoms(ctx) {
  const speech = (voice, text, extra) => ({ t: voice === "en" ? "en" : "fr", voice, text, key: clipKey(voice, ctx.say(voice, text)), ...extra });
  return {
    en: (text, extra) => speech("en", text, extra),
    fr: (text, who, tr, extra) => speech(who === "b" ? "b" : "a", text, { tr, ...extra }),
    ans: (fr, k) => ({ t: "wait", kind: "answer", secs: clamp(1.6 + fr.length * 0.07, 2.6, 8) * (k || 1) }),
    rep: fr => ({ t: "wait", kind: "repeat", secs: clamp(1.0 + fr.length * 0.055, 1.8, 6) })
  };
}
function noteAtoms(A, note) {
  if (!note) return [];
  return (Array.isArray(note) ? note : [note]).map((p, k) => typeof p === "string"
    ? A.en(p, { inline: true, first: k === 0, tail: 0.2 })
    : A.fr(p.fr, "a", null, { inline: true, first: k === 0, tail: 0.3 }));
}

/* ---------- prompts: fixed per phrase and slot, so the set of clips is finite ---------- */
export const prompts = {
  intro: it => it.intro || fill(pickBy(T.introNew, it.id + ":intro"), it),
  listenRepeat: it => pickBy(T.listenRepeat, it.id + ":lr"),
  build: it => pickBy(T.build, it.id + ":build"),
  again: it => fill(pickBy(T.again, it.id + ":again"), it),
  recall: (it, stage) => {
    if (it.prompts && it.prompts[stage]) return it.prompts[stage];
    if (stage === 0) return fill(pickBy(T.recallEarly, it.id + ":early"), it);
    if (it.ask && stage !== 2) return it.ask;
    return fill(T.recall[(hash(it.id) + stage) % T.recall.length], it);
  }
};

/* ---------- steps ---------- */
function stepNew(A, it) {
  const a = [A.en(prompts.intro(it)), A.fr(it.fr, "a", null, { tail: 0.7 })];
  a.push(...noteAtoms(A, it.note));
  a.push(A.en(prompts.listenRepeat(it)), A.fr(it.fr), A.rep(it.fr));
  if (it.build && it.build.length) {
    a.push(A.en(prompts.build(it)));
    it.build.concat([it.fr]).forEach(f => a.push(A.fr(f), A.rep(f)));
  } else a.push(A.fr(it.fr), A.rep(it.fr));
  a.push(A.en(prompts.again(it)), A.ans(it.fr), A.fr(it.fr));
  return { kind: "new", item: it.id, atoms: a };
}
function stepRecall(A, it, stage, kind) {
  const a = [A.en(prompts.recall(it, stage)), A.ans(it.fr), A.fr(it.fr)];
  if (stage <= 1) a.push(A.rep(it.fr));
  return { kind: kind || "recall", item: it.id, atoms: a };
}
function stepSituation(A, c, first) {
  const a = [];
  if (c.cue) a.push(A.en(c.setup || T.listen), A.fr(c.cue, "b"));
  a.push(A.en(c.prompt), A.ans(c.fr, 1.3), A.fr(c.fr), A.rep(c.fr));
  if (first && c.cheer) a.push(A.en(c.cheer));
  return { kind: "situation", atoms: a };
}
// Rules: explained once in full with new sentences to work out, then checked again later.
function stepRule(A, r) {
  const a = noteAtoms(A, r.say);
  (r.tries || []).forEach(q => a.push(...noteAtoms(A, q.en), A.ans(q.fr, 1.5), A.fr(q.fr), A.rep(q.fr)));
  return { kind: "rule", rule: r.id, atoms: a };
}
const stepCheck = (A, r) => ({ kind: "check", rule: r.id, atoms: [...noteAtoms(A, r.check.en), A.ans(r.check.fr, 1.5), A.fr(r.check.fr), A.rep(r.check.fr)] });
const stepTalk = (A, parts) => ({ kind: "talk", atoms: noteAtoms(A, parts) });
export const lessonIntro = L => `Level ${L.level}, unit ${L.unitNo}, lesson ${L.no}: ${L.en}. ${L.scene}`;
function stepDialogue(A, L) {
  const a = [A.en(lessonIntro(L)), ...(L.story ? noteAtoms(A, L.story) : [A.en(T.conversation, { tail: 0.7 })])];
  L.dialogue.forEach(([who, fr, en]) => a.push(A.fr(fr, who === "you" ? "a" : "b", en, { tail: 0.6 })));
  return { kind: "dialogue", atoms: a };
}
function roleplaySteps(A, L) {
  const out = [L.roleplay ? stepTalk(A, L.roleplay) : { kind: "talk", atoms: [A.en(T.roleplay)] }];
  let buf = [];
  L.dialogue.forEach(([who, fr, en]) => {
    if (who === "them") { buf.push(A.fr(fr, "b", en)); return; }
    out.push({ kind: "roleplay", atoms: buf.concat([A.en(en), A.ans(fr, 1.4), A.fr(fr, "a")]) });
    buf = [];
  });
  return out;
}

/* ---------- timing ---------- */
// o.dur(key) gives a clip's length in samples (from the audio manifest); without it, an estimate.
function atomSamples(a, next, o) {
  if (a.t === "wait") return sec(a.secs * (o.pause || 1) * (o.more ? 1.5 : 1));
  if (a.t === "gap") return sec(a.secs);
  const clip = (o.dur && o.dur(a.key)) || sec(a.text.length / 14 + 0.2);
  const tail = a.tail != null ? a.tail : !next ? 0.5 : next.t === "wait" ? 0.08 : 0.4;
  return clip + sec(tail);
}
const stepSamples = (s, o) => s.atoms.reduce((n, a, i) => n + atomSamples(a, s.atoms[i + 1], o), 0);

// Lays every atom on the track. All positions are whole samples, so audio and cues agree exactly.
export function layout(steps, o = {}) {
  const segs = [], cues = [];
  let n = 0;
  steps.forEach((s, si) => {
    cues.push(n);
    s.atoms.forEach((a, ai) => {
      const len = atomSamples(a, s.atoms[ai + 1], o);
      segs.push({ si, ai, start: n, len, key: a.key || null });
      n += len;
    });
  });
  return { segs, cues, total: n };
}

/* ---------- lesson and review builders ---------- */
export function buildLesson(ctx, lessonId, reviewIds = [], o = {}) {
  const L = ctx.byId[lessonId], A = atoms(ctx), steps = [];
  let t = 0;                                             // seconds so far, for interval scheduling
  const push = s => { steps.push(s); t += stepSamples(s, o) / SR; };
  push(stepDialogue(A, L));
  const ids = reviewIds.filter(id => ctx.item[id] && ctx.item[id].lesson !== lessonId);
  const early = ids.slice(0, 6), later = ids.slice(6);
  const variant = id => 2 + ((hash(id) + (o.variant || 0)) % 2);
  if (early.length) {
    push({ kind: "talk", atoms: [A.en(T.reviewIntro[(o.variant || 0) % 2])] });
    early.forEach(id => push(stepRecall(A, ctx.item[id], variant(id), "review")));
  }
  push(L.opening ? stepTalk(A, L.opening) : { kind: "talk", atoms: [A.en(T.newPhrases)] });
  const pending = later.map((id, k) => ({ id, due: t + 200 + k * 170, review: true }));
  const news = L.items.slice();
  const combos = L.combos.map(c => ({ ...c, used: false }));
  const recalls = {};
  let introduced = 0, sinceCombo = 0, guard = 0;
  const emitPending = p => {
    if (p.check) { push(stepCheck(A, p.check)); sinceCombo++; return; }
    if (p.combo) { push(stepSituation(A, p.combo)); sinceCombo = 0; return; }
    const it = ctx.item[p.id];
    if (p.review) { push(stepRecall(A, it, variant(it.id), "review")); sinceCombo++; return; }
    push(stepRecall(A, it, p.stage));
    recalls[it.id] = (recalls[it.id] || 0) + 1; sinceCombo++;
    if (p.stage + 1 < INTERVALS.length) pending.push({ id: it.id, due: t + INTERVALS[p.stage + 1], stage: p.stage + 1 });
  };
  const emitCombo = c => { c.used = true; push(stepSituation(A, c, true)); sinceCombo = 0; if (!L.story) pending.push({ combo: c, due: t + 240 }); };   // story lessons play each situation once, to keep their length down
  while (guard++ < 500) {
    pending.sort((a, b) => a.due - b.due);
    if (pending.length && pending[0].due <= t + 6) { emitPending(pending.shift()); continue; }
    const ready = combos.find(c => !c.used && introduced >= c.after && (recalls[L.items[c.after - 1].id] || 0) >= 1);
    if (ready && sinceCombo >= 3) { emitCombo(ready); continue; }
    if (news.length) {
      const it = ctx.item[news.shift().id];
      const rule = (L.rules || []).find(r => r.before === it.id);
      if (rule) { push(stepRule(A, rule)); if (rule.check) pending.push({ check: rule, due: t + 210 }); }
      if (L.bridges && L.bridges[it.id]) push(stepTalk(A, L.bridges[it.id]));
      push(stepNew(A, it)); introduced++; sinceCombo++;
      pending.push({ id: it.id, due: t + INTERVALS[0], stage: 0 });
      continue;
    }
    if (ready) { emitCombo(ready); continue; }
    if (pending.length) { emitPending(pending.shift()); continue; }
    const left = combos.find(c => !c.used);
    if (left) { emitCombo(left); continue; }
    break;
  }
  roleplaySteps(A, L).forEach(push);
  if (L.outro) push(stepTalk(A, L.outro));
  const last = L.order === ctx.lessons.length - 1;
  push({ kind: "talk", atoms: [A.en(last ? T.endLast : T.endNext)] });
  return steps;
}

export function buildReview(ctx, ids, doneLessonIds = [], o = {}) {
  const A = atoms(ctx), steps = [{ kind: "talk", atoms: [A.en(T.reviewStart)] }];
  const pool = [];
  doneLessonIds.forEach(id => ctx.byId[id] && ctx.byId[id].combos.forEach(c => pool.push(c)));
  let seed = (o.variant || 0) + 1;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
  const sits = [];
  for (let k = 0; k < 3 && pool.length; k++) sits.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  ids.filter(id => ctx.item[id]).forEach((id, k) => {
    steps.push(stepRecall(A, ctx.item[id], 2 + ((hash(id) + (o.variant || 0)) % 2), "review"));
    if (k % 4 === 3 && sits.length) steps.push(stepSituation(A, sits.shift()));
  });
  sits.forEach(c => steps.push(stepSituation(A, c)));
  // two rule checks from finished lessons
  const checks = doneLessonIds.flatMap(id => (ctx.byId[id] && ctx.byId[id].rules || []).filter(r => r.check));
  for (let k = 0; k < 2 && checks.length; k++) steps.push(stepCheck(A, checks.splice(Math.floor(rnd() * checks.length), 1)[0]));
  steps.push({ kind: "talk", atoms: [A.en(T.reviewEnd)] });
  return steps;
}

/* ---------- every line the course can ever speak (for the renderer and the self-check) ---------- */
export function allLines(ctx) {
  const A = atoms(ctx), out = new Map();
  const add = (pack, list) => list.forEach(a => { if (a.key && !out.has(a.key)) out.set(a.key, { key: a.key, voice: a.voice, say: a.key.slice(a.key.indexOf("|") + 1), pack }); });
  add("shared", [...T.listenRepeat, ...T.build, ...T.reviewIntro, T.conversation, T.newPhrases, T.listen, T.roleplay, T.endNext, T.endLast, T.reviewStart, T.reviewEnd].map(s => A.en(s)));
  for (const L of ctx.lessons) {
    add(L.id, stepDialogue(A, L).atoms);
    roleplaySteps(A, L).forEach(s => add(L.id, s.atoms));
    L.items.forEach(raw => {
      const it = ctx.item[raw.id];
      add(L.id, stepNew(A, it).atoms);
      [0, 1, 2, 3].forEach(st => add(L.id, stepRecall(A, it, st).atoms));
    });
    L.combos.forEach(c => add(L.id, stepSituation(A, c, true).atoms));
    (L.rules || []).forEach(r => { add(L.id, stepRule(A, r).atoms); if (r.check) add(L.id, stepCheck(A, r).atoms); });
    [L.opening, L.outro, ...Object.values(L.bridges || {})].forEach(p => add(L.id, noteAtoms(A, p)));
  }
  return [...out.values()];
}
