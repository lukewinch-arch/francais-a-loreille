// Voice Coach: see the English, say the French, get a score with the words to fix,
// then hear your attempt next to Pierre's model answer.

import { clipKey, prompts } from "./engine.js";
import * as audio from "./audio.js";
import * as store from "./store.js";
import * as voice from "./voice.js";
import { scoreAttempt } from "./score.js";

const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let env = null;          // { ctx, show }
let S = null;            // current session
const player = new Audio();
let playToken = 0;

/* ---------- playback ---------- */
const keyFor = (voiceId, text) => clipKey(voiceId, env.ctx.say(voiceId, text));
function stopPlayback() { playToken++; player.pause(); }
async function playUrls(urls) {
  const token = ++playToken;
  for (const url of urls) {
    if (token !== playToken || !url) continue;
    player.src = url;
    try {
      await player.play();
      await new Promise(res => { player.onended = res; player.onpause = res; player.onerror = res; });
    } catch (e) { return false; }
  }
  return token === playToken;
}
async function promptUrl(it) { return audio.clipsUrl([keyFor("en", prompts.recall(it, 2))]); }
async function modelUrl(it) { return audio.clipsUrl([keyFor("a", it.fr)]); }

/* ---------- screen ---------- */
function setMic(state, en) {
  const m = $("#kMic");
  const L = { ready: ["Parlez", "Tap and say it in French"], listening: ["J'écoute", "Tap when you've finished"], thinking: ["…", "Checking"], prompt: ["Écoutez", "Tap to answer now"] }[state];
  m.className = "signal mic " + state;
  $("#kMicFr").textContent = L[0]; $("#kMicEn").textContent = en || L[1];
  m.setAttribute("aria-label", `${L[0]}. ${en || L[1]}.`);
  S.mic = state;
}
const note = t => { $("#kNote").textContent = t || ""; };

function renderPhrase() {
  const it = env.ctx.item[S.ids[S.i]];
  $("#kCount").textContent = `${S.i + 1} / ${S.ids.length}`;
  $("#kFill").style.width = (S.i / S.ids.length * 100) + "%";
  $("#kEn").textContent = it.en;
  $("#kAsk").textContent = it.ask || "";
  $("#kLive").textContent = "";
  $("#kResult").hidden = true;
  $("#kAgain").hidden = true; $("#kMine").hidden = true; $("#kModel").hidden = true;
  $("#kNext").textContent = S.i + 1 < S.ids.length ? "Skip" : "Finish";
  note("");
  S.best = null; S.mine = null;
  setMic("prompt");
  promptUrl(it).then(url => playUrls([url])).then(finished => {
    if (!S || S.mic !== "prompt") return;
    if (finished && S.auto) startListening(true);
    else setMic("ready");
  }).catch(() => { if (S && S.mic === "prompt") setMic("ready"); });
}

function renderResult(r) {
  $("#kResult").hidden = false;
  $("#kNum").textContent = r.score;
  $("#kResult").className = "plaque k-result " + r.band;
  $("#kBand").textContent = { right: "Bien joué", close: "Presque", wrong: "Pas encore" }[r.band];
  $("#kBandEn").textContent = { right: "Right", close: "Close: check the marked words", wrong: "Not yet: listen to Pierre and try again" }[r.band];
  const fr = $("#kFr"); fr.innerHTML = "";
  r.words.forEach((w, i) => { if (i) fr.append(" "); fr.append(el("span", "w-" + w.state, w.text)); });
  const rule = r.band !== "right" && env.ctx.rule[env.ctx.item[S.ids[S.i]].rule];
  $("#kRule").hidden = !rule; $("#kRule").textContent = rule ? `Rule: ${rule.title}. ${rule.text}` : "";
  $("#kHeard").textContent = r.heard ? `“${r.heard}”` : "nothing";
  $("#kAgain").hidden = false; $("#kModel").hidden = false; $("#kMine").hidden = !S.mine;
  $("#kNext").textContent = S.i + 1 < S.ids.length ? "Next" : "Finish";
}

/* ---------- listening ---------- */
async function startListening(auto) {
  if (!S || S.listening) return;
  if (!voice.recogniserAvailable()) { note("This browser has no speech recogniser. Open the app in Chrome."); setMic("ready"); return; }
  stopPlayback();
  const it = env.ctx.item[S.ids[S.i]], wasRecording = voice.recordingWanted();
  S.listening = voice.listen({ onPartial: t => { $("#kLive").textContent = t; }, onStart: () => setMic("listening") });
  setMic("listening", "Starting the microphone…");
  note("");
  const res = await S.listening.done;
  S.listening = null;
  if (!S || env.ctx.item[S.ids[S.i]] !== it) return;
  if (res.error) {
    setMic("ready");
    if (auto && res.error === "not-allowed") { S.auto = false; return; }        // the browser wanted a tap first
    if (res.clash) {
      voice.setRecording(false); $("#sRecord").checked = false;
      note("This phone can't record and check at the same time, so replay of your answers is now off. Tap the mic and try again.");
      return;
    }
    if (res.error === "not-allowed") S.auto = false;
    note(voice.errorText(res.error));
    return;
  }
  S.auto = true;
  setMic("ready", "Tap to try again");
  if (S.mine) URL.revokeObjectURL(S.mine);
  S.mine = res.recording ? URL.createObjectURL(res.recording) : null;
  if (wasRecording && !res.recording && res.recordingError) note("Your answer couldn't be recorded for replay (" + res.recordingError + "), but it was still checked.");
  $("#kLive").textContent = "";
  const r = scoreAttempt(it.fr, res.alts);
  S.tries++;
  if (!S.best || r.score > S.best.score) S.best = r;
  renderResult(r);
  playUrls([S.mine, await modelUrl(it)]);
}

/* ---------- session ---------- */
function commit() {
  if (!S || !S.best) return;
  const id = S.ids[S.i];
  store.coachResult(id, S.best.score, S.best.band);
  S.results.push({ id, ...S.best });
}
function next() {
  if (S.listening) S.listening.stop();
  stopPlayback();
  commit();
  if (S.i + 1 < S.ids.length) { S.i++; renderPhrase(); }
  else finish();
}
function finish() {
  const res = S.results;
  if (res.length) store.coachDone();
  $("#dEyebrow").textContent = "Voice Coach" + (S.title ? " · " + S.title : "");
  const n = b => res.filter(r => r.band === b).length;
  const mean = res.length ? Math.round(res.reduce((a, r) => a + r.score, 0) / res.length) : 0;
  $("#dText").textContent = res.length
    ? `Average ${mean} out of 100: ${n("right")} right, ${n("close")} close, ${n("wrong")} not yet. Phrases you missed come back in your next lesson's review.`
    : "No phrases answered this time.";
  $("#dListH").textContent = "Your scores";
  const ul = $("#dList"); ul.innerHTML = "";
  res.forEach(r => {
    const it = env.ctx.item[r.id], li = el("li", "scored");
    const top = el("div", "row-between"); top.append(el("b", null, it.fr), el("span", "pill " + r.band, String(r.score)));
    li.append(top, el("span", null, it.en)); ul.append(li);
  });
  $("#dCoach").hidden = true;
  cleanup();
  env.show("done");
}
function cleanup() {
  if (S && S.listening) S.listening.stop();
  stopPlayback();
  if (S && S.mine) URL.revokeObjectURL(S.mine);
  S = null;
}
export function exitCoach() { commit(); if (S && S.results.length) store.coachDone(); cleanup(); env.show("home"); }

export async function startCoach(ids, title) {
  if (!ids.length) return;
  cleanup();
  S = { ids, i: 0, title, results: [], auto: false, tries: 0, best: null, mine: null, listening: null, mic: "" };
  env.show("coach");
  $("#kTitle").textContent = title ? "Voice Coach · " + title : "Voice Coach";
  if (!navigator.onLine) note("You're offline. Voice Coach needs a connection to check your answers.");
  try { await audio.decodeClips(ids.flatMap(id => { const it = env.ctx.item[id]; return [keyFor("en", prompts.recall(it, 2)), keyFor("a", it.fr)]; })); }
  catch (e) { note("The audio couldn't be loaded. Check the connection and try again."); }
  if (S) renderPhrase();
}

export function initCoach(e) {
  env = e;
  $("#kMic").onclick = () => {
    if (!S) return;
    if (S.listening) { S.listening.stop(); setMic("thinking"); return; }
    startListening(false);
  };
  $("#kAgain").onclick = () => startListening(false);
  $("#kModel").onclick = async () => { if (S) playUrls([await modelUrl(env.ctx.item[S.ids[S.i]])]); };
  $("#kMine").onclick = () => { if (S && S.mine) playUrls([S.mine]); };
  $("#kNext").onclick = () => S && next();
  $("#kExit").onclick = exitCoach;
}
