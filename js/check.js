// Self-check: a set of small tests that show which part is at fault when something doesn't work.

import { SR, allLines, buildLesson, buildReview } from "./engine.js";
import * as audio from "./audio.js";
import * as store from "./store.js";
import * as voice from "./voice.js";
import { scoreAttempt } from "./score.js";

const $ = s => document.querySelector(s);
let env = null, results = [], lock = { hiddenAt: null, played: 0, events: 0 };

const CHECKS = [
  ["App", async () => {
    const standalone = matchMedia("(display-mode: standalone)").matches;
    return ["pass", `Version ${env.version}, ${standalone ? "installed app" : "browser tab"}, ${navigator.onLine ? "online" : "offline"}`];
  }],
  ["Course data", async () => {
    const n = env.ctx.lessons.reduce((a, L) => a + L.items.length, 0);
    return [env.ctx.lessons.length ? "pass" : "fail", `${env.ctx.lessons.length} lessons, ${n} phrases`];
  }],
  ["Audio for every line", async () => {
    const lines = allLines(env.ctx), missing = lines.filter(l => !audio.hasClip(l.key));
    let extra = 0;       // also build each lesson the way the app does, with review phrases from the others
    for (const L of env.ctx.lessons) {
      const others = Object.keys(env.ctx.item).filter(id => env.ctx.item[id].lesson !== L.id).slice(0, 10);
      for (const s of buildLesson(env.ctx, L.id, others, { dur: audio.dur })) for (const a of s.atoms) if (a.key && !audio.hasClip(a.key)) extra++;
    }
    const bad = missing.length + extra;
    return [bad ? "fail" : "pass", bad ? `${bad} lines have no audio, e.g. ${missing[0] ? missing[0].key : "in a built lesson"}` : `${lines.length} lines, all recorded`];
  }],
  ["Offline storage", async () => {
    if (!("caches" in window)) return ["fail", "This browser has no cache storage, so lessons need a connection"];
    const st = await audio.packStatus(), total = Object.keys(st).length, saved = Object.values(st).filter(Boolean).length;
    const sw = navigator.serviceWorker && navigator.serviceWorker.controller ? "app works offline" : "app shell not cached yet (reload once)";
    const persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    const used = est ? `, ${(est.usage / 1e6).toFixed(0)} MB used` : "";
    const ok = saved === total && navigator.serviceWorker && navigator.serviceWorker.controller;
    return [ok ? "pass" : "warn", `${saved} of ${total} audio files saved, ${sw}${persisted ? ", storage protected" : ""}${used}`];
  }],
  ["Audio decoding", async () => {
    const m = audio.getManifest(), out = [];
    for (const v of ["en", "a", "b"]) {
      const key = Object.keys(m.clips).find(k => k.startsWith(v + "|") && m.clips[k][3] > SR);
      await audio.decodeClips([key]);
      const got = audio.decodedLength(key), want = m.clips[key][3];
      if (Math.abs(got - want) > 0.05 * want + 2000) return ["fail", `${m.names[v]}: decoded ${got} samples, expected ${want}`];
      out.push(m.names[v]);
    }
    return ["pass", `${out.join(", ")} decode correctly (${m.codec})`];
  }],
  ["Lesson build time", async () => {
    if (env.busy()) return ["warn", "Exit the lesson first, then run this again"];
    const L = env.ctx.lessons[0], steps = buildLesson(env.ctx, L.id, [], { dur: audio.dur });
    env.player.unload(); audio.clearDecoded();                    // time it from cold, as on first use
    const t0 = performance.now();
    await audio.decodeClips(steps.flatMap(s => s.atoms.filter(a => a.key).map(a => a.key)));
    const t1 = performance.now();
    const { blob, lay } = audio.assemble(steps, { pause: store.state.settings.pause });
    const ms = Math.round(performance.now() - t0);
    return [ms < 5000 ? "pass" : "warn", `${(lay.total / SR / 60).toFixed(1)} min lesson built in ${(ms / 1000).toFixed(1)} s (decode ${Math.round(t1 - t0)} ms), ${(blob.size / 1e6).toFixed(0)} MB`];
  }],
  ["Lock-screen controls", async () => {
    if (!("mediaSession" in navigator)) return ["fail", "This browser has no lock-screen media controls"];
    const acts = ["play", "pause", "previoustrack", "nexttrack", "seekbackward", "seekforward", "seekto"], ok = [];
    for (const a of acts) { try { navigator.mediaSession.setActionHandler(a, null); ok.push(a); } catch (e) { /* unsupported */ } }
    env.player.bindSession();
    return [ok.includes("previoustrack") && ok.includes("nexttrack") ? "pass" : "warn", "Supported: " + ok.join(", ")];
  }],
  ["Speech recogniser", async () => {
    if (!voice.recogniserAvailable()) return ["fail", "No speech recogniser in this browser, so Voice Coach can't work. Use Chrome."];
    return [navigator.onLine ? "pass" : "warn", `Chrome's recogniser is available${navigator.onLine ? "" : ", but you're offline: it needs a connection"}. Replay of answers is ${voice.recordingWanted() ? "on" : "off"}.`];
  }],
  ["Microphone permission", async () => {
    const p = await voice.micPermission();
    return [p === "granted" ? "pass" : p === "denied" ? "fail" : "warn", p === "granted" ? "Allowed" : p === "denied" ? "Blocked. In Chrome: icon left of the address › Permissions › Microphone › Allow" : "Not asked yet: run the voice test below"];
  }],
  ["Progress storage", async () => {
    try { localStorage.setItem("fo-test", "1"); localStorage.removeItem("fo-test"); } catch (e) { return ["fail", "This browser won't store progress (private mode?)"]; }
    const s = store.state;
    return ["pass", `${Object.keys(s.done).length} lessons done, ${Object.keys(s.srs).length} phrases in review`];
  }]
];

function render() {
  const ul = $("#cList"); ul.innerHTML = "";
  CHECKS.forEach(([name], i) => {
    const r = results[i] || ["wait", "Not run yet"];
    const li = document.createElement("li");
    const st = document.createElement("span"); st.className = "st " + r[0]; st.textContent = r[0] === "wait" ? "…" : r[0];
    const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = name;
    const dt = document.createElement("span"); dt.className = "dt"; dt.textContent = r[1];
    li.append(st, nm, dt); ul.append(li);
  });
  $("#cReport").value = report();
}
function report() {
  const lines = [`Français à l'oreille self-check, ${new Date().toISOString().slice(0, 16)}`, navigator.userAgent, ""];
  CHECKS.forEach(([name], i) => { const r = results[i]; lines.push(`${r ? r[0].toUpperCase() : "NOT RUN"}  ${name}: ${r ? r[1] : ""}`); });
  lines.push(`LOCK TEST: ${$("#cLockS").textContent || "not run"}`, `VOICE TEST: ${$("#cVoiceS").textContent || "not run"}`, "", "Recent events:");
  audio.readLog().slice(-25).forEach(e => { const { at, ev, hidden, ...rest } = e; lines.push(`${at} ${ev}${hidden ? " (screen off)" : ""} ${Object.keys(rest).length ? JSON.stringify(rest) : ""}`); });
  return lines.join("\n");
}
async function run() {
  $("#cRun").disabled = true; results = []; render();
  for (let i = 0; i < CHECKS.length; i++) {
    try { results[i] = await CHECKS[i][1](); } catch (e) { results[i] = ["fail", String(e.message || e)]; }
    render();
  }
  $("#cRun").disabled = false;
}

async function lockTest() {
  const s = $("#cLockS");
  if (env.busy()) { s.textContent = "Exit the lesson first."; return; }
  s.textContent = "Building the test track…";
  try {
    const ids = env.ctx.lessons[0].items.slice(0, 4).map(it => it.id);
    const steps = buildReview(env.ctx, ids, [], { dur: audio.dur });
    await env.player.load(steps, { pause: 1 }, { title: "Lock test", album: "Self-check" }, 0);
    lock = { hiddenAt: null, played: 0, events: audio.readLog().length };
    await env.player.play();
    s.textContent = "Playing. Lock the phone now, wait about 20 seconds, then unlock.";
  } catch (e) { s.textContent = "Couldn't start: " + (e.message || e); }
}
function lockResult(ended) {
  const s = $("#cLockS"); if (!s.textContent.startsWith("Playing") && !s.textContent.includes("screen was off")) return;
  const used = audio.readLog().slice(-12).filter(e => e.ev.startsWith("lock:")).map(e => e.ev.slice(6));
  const ctl = used.length ? ` Lock-screen buttons used: ${[...new Set(used)].join(", ")}.` : "";
  if (lock.played >= 5) s.textContent = `PASS: audio played for ${Math.round(lock.played)} s while the screen was off.${ctl}`;
  else if (ended) s.textContent = lock.played > 0 ? `Only ${Math.round(lock.played)} s played with the screen off. Run it again and keep the phone locked longer.` : "The test finished without the screen being locked. Run it again and lock the phone.";
  else if (lock.played > 0) s.textContent = `Playing. So far ${Math.round(lock.played)} s with the screen off; lock it a little longer.`;
  $("#cReport").value = report();
}

// Two stages: the recogniser alone, then (if that passes) the recogniser with recording running beside it.
let voiceStage = 1, stageOne = "";
async function voiceTest() {
  const s = $("#cVoiceS"), b = $("#cVoice");
  if (b.dataset.on) { if (voiceHandle) voiceHandle.stop(); return; }
  const stage = voiceStage, record = stage === 2;
  b.dataset.on = "1"; b.textContent = "Tap when you've finished";
  s.textContent = "Starting the microphone…";
  voiceHandle = voice.listen({ record, onStart: () => { s.textContent = "Listening: say « Bonjour, ça va ? »"; }, onPartial: t => { s.textContent = "Hearing: " + t; } });
  const r = await voiceHandle.done;
  delete b.dataset.on;
  const sc = r.error ? null : scoreAttempt("Bonjour, ça va ?", r.alts);
  const line = sc ? `${sc.score >= 85 ? "PASS" : "CHECK"}: heard “${sc.heard}”, score ${sc.score}` : `FAIL: ${voice.errorText(r.error)} (${r.error})`;
  if (stage === 1) {
    stageOne = `Speech check ${line} [${r.trace}].`;
    voiceStage = sc ? 2 : 1;
    b.textContent = sc ? "Now test with replay on" : "Start voice test";
    s.textContent = stageOne + (sc ? " Voice Coach will work. The next test is optional: it shows whether this phone can also record you for replay." : " Copy the report and send it to Claude.");
  } else {
    const both = sc && r.recording;
    if (!both) { voice.setRecording(false); $("#sRecord").checked = false; }
    s.textContent = `${stageOne} With replay ${line} [${r.trace}], ${r.recording ? `recorded ${Math.round(r.recording.size / 1024)} KB` : "no recording" + (r.recordingError ? ` (${r.recordingError})` : "")}. ` +
      (both ? "This phone can do both: you can switch replay on in Settings." : "This phone can't do both at once, so replay stays off. Voice Coach still works.");
    voiceStage = 1; b.textContent = "Start voice test";
    if (r.recording) new Audio(URL.createObjectURL(r.recording)).play().catch(() => {});
  }
  $("#cReport").value = report();
}
let voiceHandle = null;

export function initCheck(e) {
  env = e;
  render();
  $("#cVoice").onclick = voiceTest;
  $("#cRun").onclick = run;
  $("#cLock").onclick = lockTest;
  $("#cCopy").onclick = async () => {
    const text = report(), b = $("#cCopy");
    try { await navigator.clipboard.writeText(text); b.textContent = "Copied"; }
    catch (err) { $("#cReport").select(); b.textContent = "Select and copy below"; }
    setTimeout(() => { b.textContent = "Copy report"; }, 2500);
  };
  const el = env.player.el;
  document.addEventListener("visibilitychange", () => {
    if (env.busy() || !env.player.ready) return;
    if (document.hidden) lock.hiddenAt = el.currentTime;
    else if (lock.hiddenAt != null) { lock.played += Math.max(0, el.currentTime - lock.hiddenAt); lock.hiddenAt = null; lockResult(el.ended); }
  });
  el.addEventListener("ended", () => { if (!env.busy()) { lockResult(true); env.player.unload(); } });
}
