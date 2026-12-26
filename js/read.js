// Silent practice: reading exercises for when he can read but not listen. No sound, works offline, always optional.
// The exercises themselves come from read-core.js; this file is the screens.

import * as store from "./store.js";
import { readIndex, readUnits, buildPuzzle, quickQuestions, storyGaps, shuffle } from "./read-core.js";

const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const tie = t => t.replace(/ ([?!:;»])/g, "\u00a0$1");      // keeps French punctuation on the same line as its word
const fr = (tag, cls, text) => { const e = el(tag, cls, text == null ? text : tie(text)); e.lang = "fr"; return e; };
const btn = (cls, text, go) => { const b = el("button", cls, text); b.type = "button"; b.onclick = go; return b; };

let env = null, ix = null, S = null;            // { ctx, show, done, ruleCard, label }, reading index, current session
const MODES = [["mix", "Mix", "A bit of each"], ["build", "Build the sentence", "Tap French words into order"], ["quick", "Rule quick-fire", "Le or la, tu or vous, and friends"], ["story", "Read the story", "A lesson's conversation, then fill the gaps"]];
const PLAN = { mix: { build: 6, quick: 8, story: 1 }, build: { build: 12 }, quick: { quick: 24 }, story: { story: 2 } };   // each about 5 minutes

/* ---------- choosing ---------- */
export function openRead() {
  S = null;
  const body = $("#rBody"), r = store.state.read, units = readUnits(env.ctx);
  if (!units.some(u => u.id === r.unit)) r.unit = "";
  if (!PLAN[r.mode]) r.mode = "mix";
  $("#rTitle").textContent = "Silent practice"; $("#rCount").textContent = ""; $("#rFill").style.width = "0";
  body.innerHTML = "";
  body.append(el("p", "note", "About 5 minutes, no sound and no signal needed. It never affects your lessons or Voice Coach."));
  const list = el("div", "modes"); list.setAttribute("role", "radiogroup"); list.setAttribute("aria-label", "Activity");
  MODES.forEach(([id, name, sub]) => {
    const b = btn("mode", null, () => { r.mode = id; store.save(); [...list.children].forEach(c => c.setAttribute("aria-checked", String(c === b))); });
    b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(r.mode === id));
    b.append(el("b", null, name), el("span", null, sub)); list.append(b);
  });
  const field = el("div", "field"), lab = el("label", null, "Phrases from"), sel = el("select"); sel.id = "rUnit"; lab.htmlFor = "rUnit";
  [["", "Every unit"], ...units.map(u => [u.id, `${u.id} ${u.en}`])].forEach(([v, t]) => { const o = el("option", null, t); o.value = v; sel.append(o); });
  sel.value = r.unit; sel.onchange = () => { r.unit = sel.value; store.save(); };
  field.append(lab, sel);
  body.append(list, field, btn("btn solid wide", "Start", start));
  env.show("read");
}

/* ---------- a session ---------- */
function start() {
  const { mode, unit } = store.state.read, plan = PLAN[mode], ctx = env.ctx, rnd = Math.random;
  const lessons = ctx.lessons.filter(L => !unit || L.unit === unit), steps = [];
  if (plan.build) store.pickRead(lessons.flatMap(L => L.items.map(it => it.id)), plan.build).forEach(id => steps.push({ kind: "build", id }));
  if (plan.quick) {
    const mine = quickQuestions(ix, unit), all = Object.fromEntries([...(unit ? quickQuestions(ix, "") : []), ...mine].map(q => [q.id, q]));
    const ids = balanced(mine, plan.quick, rnd);
    if (ids.length < plan.quick) store.pickRead(Object.keys(all).filter(id => !ids.includes(id)), plan.quick - ids.length).forEach(id => ids.push(id));   // a small unit is topped up
    shuffle(ids, rnd).forEach(id => steps.push({ kind: "quick", id, q: all[id] }));
  }
  if (plan.story) {
    const heard = lessons.filter(L => store.state.done[L.id]), pool = heard.length >= plan.story ? heard : lessons;
    store.pickRead(pool.map(L => "s:" + L.id), plan.story).forEach(id => steps.push({ kind: "story", id, lesson: ctx.byId[id.slice(2)] }));
  }
  S = { steps, i: 0, right: 0, asked: 0, missed: [], mode };
  $("#rTitle").textContent = MODES.find(m => m[0] === mode)[1];
  render();
}
// Rules and noun genders in turn, so one large pile of nouns doesn't crowd out the rest.
function balanced(qs, n, rnd) {
  const nouns = store.pickRead(qs.filter(q => q.rule === "gender").map(q => q.id), n, rnd), rules = store.pickRead(qs.filter(q => q.rule !== "gender").map(q => q.id), n, rnd), out = [];
  while (out.length < n && (nouns.length || rules.length)) { if (rules.length) out.push(rules.shift()); if (nouns.length && out.length < n) out.push(nouns.shift()); }
  return out;
}
function render() {
  const st = S.steps[S.i], body = $("#rBody");
  $("#rCount").textContent = `${S.i + 1} / ${S.steps.length}`;
  $("#rFill").style.width = (S.i / S.steps.length * 100) + "%";
  body.innerHTML = ""; window.scrollTo(0, 0);
  ({ build: renderBuild, quick: renderQuick, story: renderStory })[st.kind](body, st);
}
const isLast = () => S.i + 1 >= S.steps.length;
function next() { if (!isLast()) { S.i++; render(); } else finish(); }
const nextBtn = () => btn("btn solid wide", isLast() ? "Finish" : "Next", next);
function mark(st, ok, miss) {
  store.readResult(st.id, ok);
  S.asked++; if (ok) S.right++; else S.missed.push(miss);
}
function verdict(ok, titleFr, titleEn) {
  const p = el("div", "plaque k-result " + (ok ? "right" : "wrong")), h = el("p", "r-verdict"); p.setAttribute("role", "status");
  h.append(fr("b", null, titleFr), el("span", null, titleEn)); p.append(h);
  return p;
}
function finish() {
  store.readDone();
  const { right, asked, missed } = S; S = null;
  env.done({
    eyebrow: "Silent practice", title: "Terminé", text: `${right} of ${asked} right first time.` + (missed.length ? " The others will come round again." : ""),
    listH: missed.length ? "Worth another look" : "", items: missed,
    back: { k: "Back to the line", s: "See your lessons", go: () => env.show("home") }, action: { label: "Another round", go: openRead }
  });
}

/* ---------- build the sentence ---------- */
function renderBuild(body, st) {
  const it = env.ctx.item[st.id], p = buildPuzzle(ix, it, () => Math.random()), placed = [];
  const card = el("div", "plaque k-prompt"); card.append(el("div", "eyebrow", "Build it in French"), el("p", "k-en", p.en));
  const slots = el("div", "slots"), bank = el("div", "tiles"), foot = el("div", "r-foot");
  slots.setAttribute("aria-label", "Your sentence"); bank.setAttribute("aria-label", "Words to choose from");
  const check = btn("btn solid wide", "Check", () => settle()); check.disabled = true;
  const tiles = p.bank.map((w, i) => { const b = fr("button", "tile", w); b.type = "button"; b.onclick = () => { placed.push(i); draw(); }; bank.append(b); return b; });
  function draw() {
    slots.innerHTML = "";
    placed.forEach((i, k) => { const b = fr("button", "tile", p.bank[i]); b.type = "button"; b.setAttribute("aria-label", `${p.bank[i]}, take it back out`); b.onclick = () => { placed.splice(k, 1); draw(); }; slots.append(b); });
    if (!placed.length) slots.append(el("span", "note", "Tap the words in order. Some don't belong."));
    tiles.forEach((b, i) => { b.classList.toggle("used", placed.includes(i)); b.disabled = placed.includes(i); });
    check.disabled = !placed.length;
  }
  function settle(gaveUp) {
    const mine = placed.map(i => p.bank[i]), ok = !gaveUp && p.ok(mine), rule = !ok && it.rule && env.ctx.rule[it.rule];
    mark(st, ok, { fr: p.fr, en: p.en });
    const v = ok ? verdict(true, "Bien joué", p.same(mine) ? "Right" : "Right, and a different order from the lesson") : verdict(false, "Pas encore", gaveUp ? "Here it is" : "Not quite");
    v.append(fr("p", "k-fr", p.fr));
    const fell = ok ? [] : p.decoys.filter(d => mine.includes(d.w));
    fell.forEach(d => v.append(el("p", "note", d.why)));
    if (!ok && !gaveUp && !fell.length) v.append(el("p", "note", mine.length < p.tiles.length ? "There's a word missing." : "The right words, in the wrong order."));
    if (rule) v.append(env.ruleCard(rule));
    slots.querySelectorAll("button").forEach(b => { b.disabled = true; });
    slots.classList.add(ok ? "ok" : "no"); bank.remove(); foot.replaceWith(v, nextBtn());
    v.scrollIntoView({ block: "nearest" });
  }
  foot.append(check, btn("linkbtn", "Show me", () => settle(true)));
  body.append(card, slots, bank, foot); draw();
}

/* ---------- rule quick-fire ---------- */
function choices(opts, a, pick, french) {
  const box = el("div", "opts" + (opts.some(o => o.length > 14) ? " long" : ""));
  opts.forEach(o => {
    const b = el("button", "opt", o); b.type = "button"; if (french) b.lang = "fr";
    b.onclick = () => { [...box.children].forEach(c => { c.disabled = true; if (c.textContent === a) c.classList.add("ok"); }); if (o !== a) b.classList.add("no"); pick(o === a); };
    box.append(b);
  });
  return box;
}
function renderQuick(body, st) {
  const q = st.q, french = q.rule !== "false-friends", fixed = q.opts.length === 2 && /^(le|un|la|une|tu|vous)$/.test(q.opts[0]);
  const card = el("div", "plaque k-prompt"); card.append(el("div", "eyebrow", q.title), el("p", "k-en", q.q));
  if (q.en) card.append(el("p", "note", q.en));
  const opts = fixed ? q.opts.slice().sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)) : shuffle(q.opts, Math.random);   // le / la and tu / vous always sit on the same side
  body.append(card, choices(opts, q.a, ok => {
    const full = q.q.includes("___") ? q.q.replace("___", q.a) : `${q.q}: ${q.a}`;
    mark(st, ok, { fr: full, en: q.why });
    const v = verdict(ok, ok ? "Bien joué" : "Pas encore", ok ? "Right" : `It's “${q.a}”`); v.append(el("p", "note", q.why));
    body.append(v, nextBtn());
    v.scrollIntoView({ block: "nearest" });
  }, french));
}
const ORDER = ["tu", "vous", "le", "la", "un", "une"];

/* ---------- read the story ---------- */
function renderStory(body, st) {
  const L = st.lesson, card = el("div", "plaque k-prompt");
  card.append(el("div", "eyebrow", `${env.label(L)} · ${L.place}`), fr("p", "k-en", L.fr), el("p", "note", `${L.scene} Tap a line for the English.`));
  const list = el("ol", "talk");
  L.dialogue.forEach(([who, text, en]) => {
    const b = btn("line-btn", null, () => { const open = b.getAttribute("aria-expanded") === "true"; b.setAttribute("aria-expanded", String(!open)); tr.hidden = open; });
    const tr = el("span", "tr", en); tr.hidden = true; b.setAttribute("aria-expanded", "false");
    b.append(el("span", "who", who === "you" ? "You" : "Her"), fr("span", "t-fr", text), tr);
    const li = el("li", who === "you" ? "me" : ""); li.append(b); list.append(li);
  });
  const gaps = storyGaps(ix, L, Math.random);
  body.append(card, list, btn("btn solid wide", `Now fill ${gaps.length} gaps`, () => renderGaps(body, st, gaps)));
}
function renderGaps(body, st, gaps) {
  let k = 0, right = 0;
  const one = () => {
    const g = gaps[k], [, , en] = st.lesson.dialogue[g.line];
    body.innerHTML = ""; window.scrollTo(0, 0);
    const card = el("div", "plaque k-prompt"), line = fr("p", "k-fr"), hole = el("span", "hole", "\u2003\u2003\u2003");
    line.append(tie(g.before), hole, tie(g.after));
    card.append(el("div", "eyebrow", `${st.lesson.fr} · gap ${k + 1} of ${gaps.length}`), line, el("p", "note", en));
    body.append(card, choices(g.opts, g.a, ok => {
      hole.textContent = g.a; hole.classList.add(ok ? "ok" : "no");
      S.asked++; if (ok) { right++; S.right++; } else S.missed.push({ fr: g.before + g.a + g.after, en: g.why });
      const v = verdict(ok, ok ? "Bien joué" : "Pas encore", ok ? "Right" : `It's “${g.a}”`); v.append(el("p", "note", g.why));
      const more = k + 1 < gaps.length;
      body.append(v, more ? btn("btn solid wide", "Next", () => { k++; one(); }) : nextBtn());
      if (!more) store.readResult(st.id, right === gaps.length);
      v.scrollIntoView({ block: "nearest" });
    }, true));
  };
  one();
}

export function initRead(e) {
  env = e; ix = readIndex(e.ctx);
  $("#rExit").onclick = () => { if (S) openRead(); else env.show("home"); };
}
