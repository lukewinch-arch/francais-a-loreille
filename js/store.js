// Progress and settings. Everything lives in one JSON document in this browser's localStorage,
// so it can be read, exported and restored as a single file.

const KEY = "fo-progress-v2";
export const DAY = 864e5;
export const BOX_DAYS = [1, 2, 4, 8, 16];   // days until a phrase is due again, by box
const LISTEN_CAP = 2;                       // listening alone moves a phrase no higher than box 2

const DEFAULTS = { v: 2, updatedAt: 0, done: {}, srs: {}, current: null, coach: {}, settings: { pause: 1, showFr: true } };
const fresh = () => JSON.parse(JSON.stringify(DEFAULTS));
export let state = fresh();

function normalise(s) {
  const out = fresh();
  if (!s || typeof s !== "object") return out;
  out.updatedAt = +s.updatedAt || 0;
  if (s.done && typeof s.done === "object") out.done = s.done;
  if (s.srs && typeof s.srs === "object") out.srs = s.srs;
  if (s.current && s.current.mode) out.current = s.current;
  if (s.coach && typeof s.coach === "object") out.coach = s.coach;
  if (s.settings && typeof s.settings === "object") Object.assign(out.settings, s.settings);
  return out;
}
export function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) state = normalise(JSON.parse(raw)); } catch (e) { /* start fresh */ }
  return state;
}
export function save() {
  state.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
}
export function reset() { const keep = state.settings; state = fresh(); state.settings = keep; save(); }
export const exportJSON = () => JSON.stringify({ app: "francais-a-loreille", exportedAt: new Date().toISOString(), ...state }, null, 1);
export function importJSON(text) {
  const data = JSON.parse(text);
  if (data.app !== "francais-a-loreille") throw new Error("That file isn't a backup from this app.");
  state = normalise(data); save();
}

/* ---------- spaced review ---------- */
const learned = ctx => Object.entries(state.srs).filter(([id]) => ctx.item[id]);
export const learnedCount = ctx => learned(ctx).length;
export const dueCount = ctx => { const now = Date.now(); return learned(ctx).filter(e => e[1].due <= now).length; };
const setBox = (id, box, due) => { state.srs[id] = { ...state.srs[id], box, due: due != null ? due : Date.now() + BOX_DAYS[box - 1] * DAY - 3 * 3600e3 }; };

// Heard in a lesson or an audio review: new phrases enter box 1, others move up one box, capped.
function heard(id) {
  const s = state.srs[id];
  if (!s) return setBox(id, 1);
  setBox(id, Math.max(s.box || 1, Math.min((s.box || 0) + 1, LISTEN_CAP)));
}

export function pickLessonReview(ctx, lessonId) {
  const now = Date.now();
  const mine = learned(ctx).filter(([id]) => ctx.item[id].lesson !== lessonId).sort((a, b) => a[1].due - b[1].due);
  const due = mine.filter(e => e[1].due <= now).slice(0, 10).map(e => e[0]);
  if (due.length < 6) for (const [id] of mine) { if (due.length >= 6) break; if (!due.includes(id)) due.push(id); }
  return due;
}
export function pickQuickReview(ctx) {
  const now = Date.now(), all = learned(ctx).sort((a, b) => a[1].due - b[1].due);
  let ids = all.filter(e => e[1].due <= now).slice(0, 14).map(e => e[0]);
  if (ids.length < 8) ids = ids.concat(all.map(e => e[0]).filter(id => !ids.includes(id)).slice(0, 8 - ids.length));
  return ids;
}
export function completeSession(ctx, cfg) {
  if (cfg.mode === "lesson") {
    state.done[cfg.lesson] = Date.now();
    ctx.byId[cfg.lesson].items.forEach(it => heard(it.id));
  }
  (cfg.reviewIds || []).forEach(id => { if (ctx.item[id]) heard(id); });
  state.current = null;
  save();
}

/* ---------- Voice Coach ---------- */
// A spoken answer is proof: right moves a phrase up a box (past the listening cap), close keeps it
// and brings it back tomorrow, wrong sends it back to box 1, due now.
export function coachResult(id, score, band) {
  const s = state.srs[id] || { box: 0 };
  if (band === "right") setBox(id, Math.min(Math.max(s.box || 0, 0) + 1, BOX_DAYS.length));
  else if (band === "close") setBox(id, Math.max(s.box || 1, 1), Date.now() + DAY - 3 * 3600e3);
  else setBox(id, 1, Date.now());
  const r = state.srs[id];
  r.scores = (r.scores || []).concat(score).slice(-5);
  save();
}
const avg = a => (a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : 101);
// 12 phrases: due ones, weakest first, then the most recent lesson's phrases. Or one lesson's phrases.
export function pickCoach(ctx, lessonId, n = 12) {
  if (lessonId) return ctx.byId[lessonId].items.map(it => it.id);
  const now = Date.now(), all = learned(ctx);
  const due = all.filter(e => e[1].due <= now).sort((a, b) => avg(a[1].scores) - avg(b[1].scores) || a[1].box - b[1].box).map(e => e[0]);
  const lastDone = Object.entries(state.done).sort((a, b) => b[1] - a[1]).map(e => e[0]).filter(id => ctx.byId[id]);
  const recent = lastDone.length ? ctx.byId[lastDone[0]].items.map(it => it.id) : [];
  const weak = all.filter(e => e[1].scores && avg(e[1].scores) < 85).map(e => e[0]);
  const out = [];
  for (const id of [...due, ...recent, ...weak, ...all.map(e => e[0])]) { if (out.length >= n) break; if (!out.includes(id)) out.push(id); }
  return out;
}
export function coachDone() { state.coach.sessions = (state.coach.sessions || 0) + 1; state.coach.last = Date.now(); save(); }
