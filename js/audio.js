// Audio: downloads clip packs, decodes clips, joins them into one WAV track per lesson,
// and plays that track in a single <audio> element so it keeps going with the screen locked.

import { SR, layout } from "./engine.js";

const PACK_CACHE = "fo-packs-v1";
let manifest = null;
const decoded = new Map();          // clip key -> Int16Array at 24 kHz
const packBytes = new Map();        // pack name -> ArrayBuffer

/* ---------- event log: a short history that the self-check report includes ---------- */
const LOG_KEY = "fo-log";
export function log(ev, extra) {
  try {
    const list = JSON.parse(localStorage.getItem(LOG_KEY) || "[]");
    list.push({ at: new Date().toISOString().slice(5, 19), ev, hidden: document.hidden, ...extra });
    localStorage.setItem(LOG_KEY, JSON.stringify(list.slice(-60)));
  } catch (e) { /* log is best-effort */ }
}
export const readLog = () => { try { return JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); } catch (e) { return []; } };

/* ---------- manifest and packs ---------- */
export async function loadManifest() {
  const res = await fetch("audio/manifest.json");
  if (!res.ok) throw new Error("audio manifest " + res.status);
  manifest = await res.json();
  prunePacks();
  return manifest;
}
export const getManifest = () => manifest;
export const dur = key => (manifest && manifest.clips[key] ? manifest.clips[key][3] : 0);
export const hasClip = key => !!(manifest && manifest.clips[key]);
const packUrl = name => "audio/" + manifest.packs[name].file;
const cacheOpen = async () => ("caches" in window ? caches.open(PACK_CACHE) : null);

async function prunePacks() {
  try {
    const cache = await cacheOpen(); if (!cache) return;
    const keep = new Set(Object.values(manifest.packs).map(p => p.file));
    for (const req of await cache.keys()) if (!keep.has(req.url.split("/").pop())) await cache.delete(req);
  } catch (e) { /* old packs just take up space */ }
}
export async function packStatus() {
  const cache = await cacheOpen().catch(() => null);
  const out = {};
  for (const name of Object.keys(manifest.packs)) out[name] = !!(cache && await cache.match(packUrl(name)));
  return out;
}
async function fetchPack(name) {
  if (packBytes.has(name)) return packBytes.get(name);
  const url = packUrl(name);
  const cache = await cacheOpen().catch(() => null);
  let res = cache && await cache.match(url);
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error(`pack ${name}: HTTP ${res.status}`);
    if (cache) await cache.put(url, res.clone()).catch(() => {});
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength !== manifest.packs[name].bytes) throw new Error(`pack ${name}: wrong size`);
  packBytes.set(name, buf);
  return buf;
}
// Saves every pack for offline use. Returns the number saved.
export async function downloadAll(onProgress) {
  const names = Object.keys(manifest.packs);
  let n = 0;
  for (const name of names) {
    const cache = await cacheOpen().catch(() => null);
    const url = packUrl(name);
    if (cache && !(await cache.match(url))) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`pack ${name}: HTTP ${res.status}`);
      await cache.put(url, res);
    }
    n++; if (onProgress) onProgress(n, names.length);
  }
  return n;
}

/* ---------- decoding ---------- */
let decodeCtx = null;
async function decodeOne(key) {
  if (decoded.has(key)) return;
  const c = manifest.clips[key];
  if (!c) throw new Error("no audio for: " + key);
  const pack = await fetchPack(c[0]);
  if (!decodeCtx) decodeCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, SR);
  const buf = await decodeCtx.decodeAudioData(pack.slice(c[1], c[1] + c[2]));
  const f = buf.getChannelData(0), out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) { const v = f[i] < -1 ? -1 : f[i] > 1 ? 1 : f[i]; out[i] = v * 32767; }
  decoded.set(key, out);
}
export async function decodeClips(keys, onProgress) {
  const todo = [...new Set(keys)].filter(k => !decoded.has(k));
  const packs = [...new Set(todo.map(k => { if (!manifest.clips[k]) throw new Error("no audio for: " + k); return manifest.clips[k][0]; }))];
  for (const p of packs) await fetchPack(p);
  let done = 0;
  for (let i = 0; i < todo.length; i += 12) {
    await Promise.all(todo.slice(i, i + 12).map(decodeOne));
    done = Math.min(todo.length, i + 12);
    if (onProgress) onProgress(done, todo.length);
  }
  return todo.length;
}
export const clearDecoded = () => { decoded.clear(); packBytes.clear(); };
export const decodedLength = key => (decoded.has(key) ? decoded.get(key).length : 0);

/* ---------- track assembly ---------- */
function wavHeader(samples) {
  const b = new DataView(new ArrayBuffer(44)), bytes = samples * 2;
  const str = (o, s) => [...s].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF"); b.setUint32(4, 36 + bytes, true); str(8, "WAVE"); str(12, "fmt ");
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, SR, true); b.setUint32(28, SR * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
  str(36, "data"); b.setUint32(40, bytes, true);
  return b.buffer;
}
const SILENCE = new Blob([new Int16Array(SR * 4)]);     // 4 s of silence, sliced as needed
function silence(parts, samples) {
  for (let left = samples * 2; left > 0; left -= SILENCE.size) parts.push(SILENCE.slice(0, Math.min(left, SILENCE.size)));
}
// Clips must already be decoded. Returns the WAV blob and the layout it was built from.
export function assemble(steps, opts) {
  const lay = layout(steps, { ...opts, dur });
  const parts = [wavHeader(lay.total)];
  for (const seg of lay.segs) {
    let used = 0;
    if (seg.key) {
      const clip = decoded.get(seg.key);
      used = Math.min(clip.length, dur(seg.key), seg.len);
      parts.push(clip.subarray(0, used));
    }
    silence(parts, seg.len - used);
  }
  return { blob: new Blob(parts, { type: "audio/wav" }), lay };
}

// A short WAV of a few clips with gaps between them, for Voice Coach prompts and model answers.
export async function clipsUrl(keys, gapSecs = 0.4) {
  await decodeClips(keys);
  const parts = [], gap = Math.round(gapSecs * SR);
  let total = 0;
  keys.forEach((k, i) => { const c = decoded.get(k); parts.push(c); total += c.length; if (i < keys.length - 1) { silence(parts, gap); total += gap; } });
  return URL.createObjectURL(new Blob([wavHeader(total), ...parts], { type: "audio/wav" }));
}

/* ---------- player ---------- */
export class Player {
  constructor(el) {
    this.el = el; this.steps = []; this.lay = null; this.url = null; this.meta = {}; this.opts = {};
    this.onstate = () => {}; this.onend = () => {};
    el.addEventListener("ended", () => { log("ended"); this.onend(); });
    el.addEventListener("play", () => { log("play", { pos: Math.round(el.currentTime) }); this.syncSession(); this.onstate(); });
    el.addEventListener("pause", () => { if (!el.ended) log("pause", { pos: Math.round(el.currentTime) }); this.syncSession(); this.onstate(); });
    el.addEventListener("error", () => { log("error", { code: el.error && el.error.code }); this.onstate(); });
    el.addEventListener("stalled", () => log("stalled", { pos: Math.round(el.currentTime) }));
    el.addEventListener("timeupdate", () => this.onstate());
    document.addEventListener("visibilitychange", () => { if (this.lay && !el.paused) log(document.hidden ? "screen off" : "screen on", { pos: Math.round(el.currentTime) }); });
    this.bindSession();
  }
  get ready() { return !!this.lay; }
  get playing() { return this.ready && !this.el.paused && !this.el.ended; }
  get total() { return this.lay ? this.lay.total / SR : 0; }
  get pos() { return this.el.currentTime || 0; }
  cue(i) { return this.lay.cues[Math.max(0, Math.min(i, this.lay.cues.length - 1))] / SR; }

  // The segment (one atom of one step) playing at the current position.
  seg() {
    const s = Math.min(this.lay.total - 1, Math.floor(this.pos * SR)), a = this.lay.segs;
    let lo = 0, hi = a.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a[mid].start <= s) lo = mid; else hi = mid - 1; }
    return a[lo];
  }
  get step() { return this.ready ? this.seg().si : 0; }

  async load(steps, opts, meta, startStep, onProgress) {
    this.unload();
    const keys = steps.flatMap(s => s.atoms.filter(a => a.key).map(a => a.key));
    const t0 = performance.now();
    await decodeClips(keys, onProgress);
    this.steps = steps; this.meta = meta;
    await this.build(opts, startStep || 0);
    this.buildMs = Math.round(performance.now() - t0);
    log("built", { ms: this.buildMs, min: Math.round(this.total / 60) });
  }
  // (Re)builds the track with new timing options and returns to the start of the given step.
  async build(opts, atStep) {
    this.opts = opts;
    const { blob, lay } = assemble(this.steps, opts);
    const old = this.url;
    this.lay = lay; this.url = URL.createObjectURL(blob);
    const at = atStep > 0 ? this.cue(atStep) : 0;
    await new Promise((res, rej) => {
      const ok = () => { if (at) this.el.currentTime = at; done(res); }, bad = () => done(() => rej(new Error("The audio track could not be loaded.")));
      const done = fn => { clearTimeout(timer); this.el.removeEventListener("error", bad); fn(); };
      const timer = setTimeout(() => done(res), 6000);          // some browsers wait for play() before reading the file
      this.el.addEventListener("loadedmetadata", ok, { once: true }); this.el.addEventListener("error", bad);
      this.el.src = this.url; this.el.load();
    });
    if (old) URL.revokeObjectURL(old);
    this.syncSession(true);
  }
  async rebuild(opts) {
    const was = this.playing, at = this.step;
    this.el.pause();
    await this.build(opts, at);
    if (was) await this.play();
  }
  unload() {
    this.el.pause();
    if (this.url) { this.el.removeAttribute("src"); this.el.load(); URL.revokeObjectURL(this.url); }
    this.url = null; this.lay = null; this.steps = [];
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "none";
  }
  play() { return this.el.play(); }
  pause() { this.el.pause(); }
  seek(t) { this.el.currentTime = Math.max(0, Math.min(t, this.total - 0.05)); this.syncSession(); this.onstate(); }
  // Back: to the start of this prompt, or the one before if this one has only just begun. Skip: next prompt.
  jump(delta) {
    const i = this.step;
    if (delta < 0) return this.seek(this.cue(this.pos - this.cue(i) < 2.5 && i > 0 ? i - 1 : i));
    if (i + 1 >= this.lay.cues.length) { this.el.pause(); log("skipped to end"); return this.onend(); }
    this.seek(this.cue(i + 1));
  }
  // During an answer pause: jump to its end, for when the learner has already answered.
  skipWait() { const s = this.seg(); if (!s.key && this.steps[s.si].atoms[s.ai].t === "wait") this.seek((s.start + s.len) / SR + 0.01); }

  /* lock screen, notification and earbud controls */
  bindSession() {
    if (!("mediaSession" in navigator)) return;
    const set = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch (e) { /* unsupported action */ } };
    const guard = fn => () => { if (this.ready) { fn(); } };
    set("play", guard(() => this.play()));
    set("pause", guard(() => this.pause()));
    set("previoustrack", guard(() => { log("lock: back"); this.jump(-1); }));
    set("nexttrack", guard(() => { log("lock: skip"); this.jump(1); }));
    set("seekbackward", guard(() => this.seek(this.pos - 10)));
    set("seekforward", guard(() => this.seek(this.pos + 10)));
    set("seekto", e => { if (this.ready && e.seekTime != null) this.seek(e.seekTime); });
  }
  syncSession(meta) {
    if (!("mediaSession" in navigator) || !this.ready) return;
    try {
      if (meta && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({
        title: this.meta.title, artist: "Français à l'oreille", album: this.meta.album || "",
        artwork: [{ src: "icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }]
      });
      navigator.mediaSession.playbackState = this.el.paused ? "paused" : "playing";
      navigator.mediaSession.setPositionState({ duration: this.total, playbackRate: 1, position: Math.min(this.pos, this.total) });
    } catch (e) { /* cosmetic only */ }
  }
}
