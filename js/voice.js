// Listening for Voice Coach. The phone records the answer, then a French speech model running on the
// phone itself turns it into text. Nothing is sent anywhere, and it works with no signal once downloaded.
// (Versions 2.1–2.2 used Chrome's recogniser, which gave no usable results on Luke's S24.)

import { log } from "./audio.js";

const CACHE = "fo-asr-v1";
let man = null, worker = null, ready = null, seq = 0;
const waiting = new Map();

export const micAvailable = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder && window.Worker && window.WebAssembly);
export async function micPermission() {
  try { return (await navigator.permissions.query({ name: "microphone" })).state; } catch (e) { return "unknown"; }
}

/* ---------- the model: a one-off download, kept on the phone ---------- */
async function manifest() {
  if (!man) { const r = await fetch("asr/files.json"); if (!r.ok) throw new Error("asr/files.json: HTTP " + r.status); man = await r.json(); }
  return man;
}
const allFiles = m => ["wasm", "encoder", "decoder", "joiner", "tokens"].flatMap(k => m[k]);
export async function modelStatus() {
  const m = await manifest(), c = await caches.open(CACHE);
  let have = 0; const names = allFiles(m);
  for (const n of names) if (await c.match("asr/" + n)) have++;
  return { ready: have === names.length, have, total: names.length, mb: Math.round(m.bytes / 1e6) };
}
export async function downloadModel(onProgress) {
  const m = await manifest(), c = await caches.open(CACHE), names = allFiles(m);
  const keep = new Set(names);
  for (const q of await c.keys()) if (!keep.has(q.url.split("/").pop())) await c.delete(q);
  let got = 0;
  for (const n of names) {
    const hit = await c.match("asr/" + n);
    if (hit) { got += (await hit.blob()).size; if (onProgress) onProgress(Math.min(1, got / m.bytes)); continue; }
    const r = await fetch("asr/" + n);
    if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`);
    const parts = [], rd = r.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; if (onProgress) onProgress(Math.min(1, got / m.bytes)); }
    await c.put("asr/" + n, new Response(new Blob(parts)));
  }
  log("model saved", { mb: Math.round(m.bytes / 1e6) });
}
function ask(msg, transfer) {
  const id = ++seq;
  return new Promise((res, rej) => { waiting.set(id, { res, rej }); worker.postMessage({ ...msg, id }, transfer || []); });
}
// Starts the recogniser (a second or two). Safe to call more than once.
export function prepare() {
  if (!ready) ready = (async () => {
    const m = await manifest(), c = await caches.open(CACHE);
    const bytes = async names => {
      const bufs = []; for (const n of names) { const r = await c.match("asr/" + n); if (!r) throw new Error("model not downloaded"); bufs.push(new Uint8Array(await r.arrayBuffer())); }
      const out = new Uint8Array(bufs.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of bufs) { out.set(b, o); o += b.length; } return out;
    };
    const files = { wasm: await bytes(m.wasm), encoder: await bytes(m.encoder), decoder: await bytes(m.decoder), joiner: await bytes(m.joiner) };
    const tokens = new TextDecoder().decode(await bytes(m.tokens));
    worker = new Worker(new URL("./asr-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (w) data.error ? w.rej(new Error(data.error)) : w.res(data); };
    worker.onerror = e => { for (const w of waiting.values()) w.rej(new Error(e.message || "the recogniser couldn't start")); waiting.clear(); };
    const r = await ask({ type: "load", files, tokens, states: m.states }, Object.values(files).map(f => f.buffer));
    log("recogniser ready", { ms: r.ms });
    return r.ms;
  })().catch(e => { ready = null; if (worker) worker.terminate(); worker = null; log("recogniser failed", { msg: String(e.message || e).slice(0, 120) }); throw e; });
  return ready;
}

/* ---------- recording ---------- */
const MESSAGES = {
  "not-allowed": "The microphone is blocked for this app. In Chrome, tap the icon left of the address › Permissions › Microphone › Allow, then try again.",
  "no-mic": "The microphone couldn't be opened. Close other apps that might be using it and try again.",
  "silent": "The recording was silent. Check that nothing is covering the microphone, and that your earbuds aren't muted.",
  "no-speech": "Couldn't make out any French in that. Try again, a little closer to the phone.",
  "no-model": "The French listener isn't on this phone yet. Download it first.",
  "engine": "The recogniser hit a problem. Try again, or run the voice test in Settings › Self-check."
};
export const errorText = code => MESSAGES[code] || `Something went wrong (${code}). Try again.`;

async function toSamples(blob) {
  const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 16000);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels; }
  return out;
}

// Records until the speaker stops for quietMs, handle.stop() is called, or maxMs passes, then transcribes.
// handle.done resolves with { alts, recording, error, detail }. onStart: recording. onLevel(0–1): loudness. onThinking: checking.
export function listen({ onStart, onLevel, onThinking, maxMs = 9000, quietMs = 1300 } = {}) {
  let stopped = false, finish = () => { stopped = true; };
  const done = (async () => {
    const info = {}, out = { alts: [], recording: null, error: null, detail: info };
    const end = error => { out.error = error; log("listen", { err: error, heard: out.alts[0] ? out.alts[0].transcript : "", ...info }); return out; };
    let stream, ac = null;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
    catch (e) { info.msg = e.name; return end(/NotAllowed|Security/.test(e.name) ? "not-allowed" : "no-mic"); }
    prepare().catch(() => {});                                   // warm up while the learner speaks
    const track = stream.getAudioTracks()[0]; if (track) info.mic = track.label;
    try {
      const mr = new MediaRecorder(stream), chunks = [];
      mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      const recorded = new Promise(res => { mr.onstop = res; });
      let poll = null; const t0 = performance.now();
      finish = () => { stopped = true; if (mr.state !== "inactive") mr.stop(); };
      mr.start(); if (onStart) onStart();
      const cap = setTimeout(() => { info.cap = true; finish(); }, maxMs);
      if (stopped) finish();
      try {                                                      // loudness, for the meter and the automatic stop
        ac = new AudioContext(); await ac.resume();
        const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
        const buf = new Float32Array(an.fftSize); let floor = null, spoke = 0, last = 0;
        poll = setInterval(() => {
          an.getFloatTimeDomainData(buf); let e = 0; for (const v of buf) e += v * v; const rms = Math.sqrt(e / buf.length), now = performance.now();
          if (onLevel) onLevel(Math.min(1, Math.sqrt(rms) * 1.8));
          if (now - t0 < 250) return;                            // skip the click of the mic opening
          floor = floor == null ? rms : Math.min(floor * 1.02 + 1e-6, rms, 0.02);
          if (rms > Math.max(0.012, floor * 3.5)) { spoke++; last = now; }
          if (spoke >= 4 && now - last > quietMs) finish();
        }, 50);
      } catch (e) { info.meter = e.name; }                       // no meter: tap to finish still works
      await recorded; clearTimeout(cap); clearInterval(poll);
      info.secs = +((performance.now() - t0) / 1000).toFixed(1);
      if (onThinking) onThinking();
      const type = mr.mimeType || "audio/webm";
      out.recording = new Blob(chunks, { type }); info.kb = Math.round(out.recording.size / 1024);
    } catch (e) { info.msg = String(e.message || e).slice(0, 100); return end("no-mic"); }
    finally { stream.getTracks().forEach(t => t.stop()); if (ac) ac.close().catch(() => {}); }
    let x;
    try { x = await toSamples(out.recording); } catch (e) { info.msg = "decode: " + String(e.message || e).slice(0, 80); return end("engine"); }
    let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v)); info.peak = +peak.toFixed(3);
    if (peak < 0.003) return end("silent");
    try {
      await prepare();
      const r = await ask({ type: "transcribe", samples: x }, [x.buffer]);
      info.ms = r.ms;
      if (r.text) out.alts = [{ transcript: r.text, confidence: r.confidence }];
      return end(r.text ? null : "no-speech");
    } catch (e) { info.msg = String(e.message || e).slice(0, 120); return end(/not downloaded/.test(info.msg) ? "no-model" : "engine"); }
  })();
  return { done, stop: () => finish() };
}
