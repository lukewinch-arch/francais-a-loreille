// Progress and settings. Everything lives in one JSON document in this browser's localStorage,
// so it can be read, exported and restored as a single file.

import { BANDS } from "./score.js";

const KEY = "fo-progress-v2";
export const DAY = 864e5;
export const BOX_DAYS = [1, 2, 4, 8, 16];   // days until a phrase is due again, by box
const RIGHT = BANDS.right;
const LISTEN_CAP = 4;                       // listening can't tell whether you were right, so it stops at every 8 days

const DEFAULTS = { v: 2, updatedAt: 0, done: {}, srs: {}, current: null, coach: { items: {}, checks: {} }, read: { items: {} }, settings: { pause: 1, showFr: true } };
const fresh = () => JSON.parse(JSON.stringify(DEFAULTS));
export let state = fresh();

const obj = x => (x && typeof x === "object" && !Array.isArray(x) ? x : null);
const nums = a => (Array.isArray(a) ? a.filter(n => typeof n === "number" && isFinite(n)) : []);
// { id: { box, due, ... } }, dropping anything damaged.
function records(from, keep) {
  const out = {};
  for (const [id, r] of Object.entries(obj(from) || {})) if (obj(r)) out[id] = { box: Math.max(0, Math.min(BOX_DAYS.length, +r.box || 0)), due: +r.due || 0, ...(keep ? keep(r) : {}) };
  return out;
}
// Speaking has its own record from version 2.4. Older progress kept Voice Coach scores inside srs: copy them across once.
function coachRecord(c, srs) {
  c = obj(c) || {};
  const out = { items: {}, checks: {}, sessions: +c.sessions || 0, last: +c.last || 0, lastSet: typeof c.lastSet === "string" ? c.lastSet : null };
  if (obj(c.items)) {
    out.items = records(c.items, r => ({ scores: nums(r.scores).slice(-5), ...(+r.right ? { right: +r.right } : {}) }));
    for (const [id, r] of Object.entries(obj(c.checks) || {})) if (obj(r)) out.checks[id] = { best: +r.best || 0, passed: +r.passed || 0, last: +r.last || 0 };
    return out;
  }
  for (const [id, r] of Object.entries(srs)) {
    const scores = nums(obj(r) && r.scores).slice(-5);
    if (!scores.length) continue;
    let run = 0; while (run < scores.length && scores[scores.length - 1 - run] >= RIGHT) run++;
    out.items[id] = { box: run, due: run ? +r.due || 0 : 0, scores, ...(scores.some(n => n >= RIGHT) ? { right: out.last || Date.now() } : {}) };
  }
  return out;
}

function normalise(s) {
  const out = fresh();
  if (!s || typeof s !== "object") return out;
  out.updatedAt = +s.updatedAt || 0;
  if (s.done && typeof s.done === "object") out.done = s.done;
  if (obj(s.srs)) out.srs = Object.fromEntries(Object.entries(s.srs).filter(e => obj(e[1])));
  if (s.current && s.current.mode) out.current = s.current;
  out.coach = coachRecord(s.coach, out.srs);
  out.read = { items: records(s.read && s.read.items), sessions: +(s.read && s.read.sessions) || 0, last: +(s.read && s.read.last) || 0, mode: (s.read && s.read.mode) || "mix", unit: (s.read && s.read.unit) || "" };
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
// Its own track: speaking results never touch srs, and listening never touches these.
// items[id] = { box, due, scores, right }. right is when it was first said correctly from the English alone.
const met = id => !!(state.srs[id] || state.coach.items[id]);
const spaced = box => Date.now() + BOX_DAYS[box - 1] * DAY - 3 * 3600e3;
const avg = a => (a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
export const PASS = 0.8;                    // 8 out of 10

// A phrase just taught in Voice Coach: it has been met, but not yet said from memory.
export function coachMet(id) { if (!state.coach.items[id]) { state.coach.items[id] = { box: 0, due: Date.now(), scores: [] }; save(); } }

// One answer from the English alone. Right moves a phrase up a box if it was due; close brings it back tomorrow; wrong, now.
export function coachResult(id, score, band) {
  const now = Date.now(), r = state.coach.items[id] || { box: 0, due: 0, scores: [] };
  if (band === "right") {
    if (r.due <= now) { r.box = Math.min(r.box + 1, BOX_DAYS.length); r.due = spaced(r.box); }
    if (!r.right) r.right = now;
  } else if (band === "close") { r.box = Math.max(1, r.box); r.due = spaced(1); }
  else { r.box = 0; r.due = now; }
  r.scores = r.scores.concat(score).slice(-5);
  state.coach.items[id] = r;
  save();
}
export function coachDone(lessonId) {
  state.coach.sessions = (state.coach.sessions || 0) + 1; state.coach.last = Date.now();
  if (lessonId) state.coach.lastSet = lessonId;
  save();
}

// A set is one lesson's phrases. It is passed when 8 in 10 have been right, over any number of sessions.
export function setProgress(ctx, lessonId) {
  const ids = ctx.byId[lessonId].items.map(it => it.id), rec = state.coach.items;
  const right = ids.filter(id => rec[id] && rec[id].right).length, need = Math.ceil(ids.length * PASS);
  return { total: ids.length, right, need, passed: right >= need, started: ids.some(id => rec[id]) };
}
export function unitProgress(ctx, unit) {
  const sets = unit.lessons.filter(L => !L.planned), passed = sets.filter(L => setProgress(ctx, L.id).passed).length;
  const complete = sets.length > 0 && sets.length === unit.lessons.length;      // a checkpoint needs the whole unit to be recorded
  return { sets: sets.length, passed, complete, ready: complete && passed === sets.length, check: state.coach.checks[unit.id] || null };
}
// The next unpassed set after the last one practised, going round to the start if there's none after it.
export function suggestSet(ctx) {
  const at = ctx.lessons.findIndex(L => L.id === state.coach.lastSet);
  return [...ctx.lessons.slice(at + 1), ...ctx.lessons.slice(0, at + 1)].find(L => !setProgress(ctx, L.id).passed) || null;
}
// The steps of a session: { id, mode }. New phrases are taught, then asked from the English a few steps later.
export function coachSteps(ids) {
  const out = [], wait = [];
  const flush = () => { while (wait.length && wait[0].at <= out.length) out.push({ id: wait.shift().id, mode: "recall" }); };
  for (const id of ids) {
    if (met(id)) out.push({ id, mode: "recall" });
    else { out.push({ id, mode: "teach" }); wait.push({ id, at: out.length + 2 }); }
    flush();
  }
  wait.forEach(w => out.push({ id: w.id, mode: "recall" }));
  return out;
}
// One lesson's set, phrases not yet right first.
export function pickSet(ctx, lessonId) {
  const ids = ctx.byId[lessonId].items.map(it => it.id), right = id => !!(state.coach.items[id] && state.coach.items[id].right);
  return [...ids.filter(id => !right(id)), ...ids.filter(right)];
}
const started = ctx => ctx.lessons.filter(L => setProgress(ctx, L.id).started).flatMap(L => L.items.map(it => it.id));
export const coachDue = ctx => { const now = Date.now(); return started(ctx).filter(id => state.coach.items[id] && state.coach.items[id].due <= now).length; };
// Quick mix: phrases due, weakest first, then the rest of the sets he has started.
export function pickMix(ctx, n = 12) {
  const now = Date.now(), rec = state.coach.items, all = started(ctx), known = all.filter(id => rec[id]);
  const due = known.filter(id => rec[id].due <= now).sort((a, b) => avg(rec[a].scores) - avg(rec[b].scores) || rec[a].box - rec[b].box || rec[a].due - rec[b].due);
  const later = known.filter(id => rec[id].due > now).sort((a, b) => rec[a].due - rec[b].due);
  return [...due, ...all.filter(id => !rec[id]), ...later].slice(0, n);
}
// A unit's checkpoint: up to 10 situations, spread evenly over its lessons, different ones each time.
export function pickCheckpoint(ctx, unit, n = 10, rnd = Math.random) {
  const piles = unit.lessons.filter(L => !L.planned).map(L => { const a = L.combos.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; });
  const out = [];
  while (out.length < n && piles.some(p => p.length)) piles.forEach(p => { if (p.length && out.length < n) out.push(p.shift()); });
  return out;
}
export function checkpointResult(unitId, right, total) {
  const r = state.coach.checks[unitId] || { best: 0, passed: 0, last: 0 }, ok = right >= Math.ceil(total * PASS);
  r.best = Math.max(r.best, right); r.last = Date.now(); if (ok && !r.passed) r.passed = Date.now();
  state.coach.checks[unitId] = r; save();
  return ok;
}

/* ---------- Silent practice ---------- */
// A light record of its own, used only to choose what to show next. Never changes srs or coach.
export function readResult(id, right) {
  const r = state.read.items[id] || { box: 0, due: 0 };
  r.box = right ? Math.min(r.box + 1, BOX_DAYS.length) : 0;
  r.due = right ? spaced(r.box) : Date.now();
  state.read.items[id] = r; save();
}
export function readDone() { state.read.sessions = (state.read.sessions || 0) + 1; state.read.last = Date.now(); save(); }
// Chooses n of the ids: due ones first, then new ones (phrases already met before unmet), then the soonest due.
export function pickRead(ids, n, rnd = Math.random) {
  const now = Date.now(), rec = state.read.items, mix = a => a.map(id => [rnd(), id]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const due = ids.filter(id => rec[id] && rec[id].due <= now).sort((a, b) => rec[a].box - rec[b].box || rec[a].due - rec[b].due);
  const fresh = ids.filter(id => !rec[id]), known = fresh.filter(met), later = ids.filter(id => rec[id] && rec[id].due > now).sort((a, b) => rec[a].due - rec[b].due);
  return [...due, ...mix(known), ...fresh.filter(id => !met(id)), ...later].slice(0, n);
}
