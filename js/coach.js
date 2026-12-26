// Voice Coach: see the English, say the French, get a score with the words to fix,
// then hear your attempt next to Pierre's model answer.
// Two screens: the ladder (one set per lesson, a checkpoint per unit, Quick mix) and the session itself.

import { T, clipKey, prompts } from "./engine.js";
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
// The current step: a phrase { id, mode: "teach" | "recall" } or a checkpoint situation { sit, mode: "sit" }.
const step = () => S.steps[S.i];
const answer = st => (st.sit ? st.sit.fr : env.ctx.item[st.id].fr);
// What is played before he speaks: the English prompt, Pierre for a new phrase, or a situation with Jessica's line.
function promptKeys(st) {
  if (st.sit) return [...(st.sit.cue ? [keyFor("en", st.sit.setup || T.listen), keyFor("b", st.sit.cue)] : []), keyFor("en", st.sit.prompt)];
  const it = env.ctx.item[st.id];
  return st.mode === "teach" ? [keyFor("a", it.fr), keyFor("a", it.fr)] : [keyFor("en", prompts.recall(it, 2))];
}
const promptUrl = st => audio.clipsUrl(promptKeys(st), st.mode === "teach" ? 0.8 : 0.4);
const modelUrl = st => audio.clipsUrl([keyFor("a", answer(st))]);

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

function renderStep() {
  const st = step(), it = st.id ? env.ctx.item[st.id] : null, teach = st.mode === "teach";
  $("#kCount").textContent = `${S.i + 1} / ${S.steps.length}`;
  $("#kFill").style.width = (S.i / S.steps.length * 100) + "%";
  $("#kKind").textContent = teach ? "New phrase · repeat after Pierre" : st.sit ? "Checkpoint · your turn" : st.again ? "Once more · say it in French" : "Say it in French";
  $("#kEn").textContent = it ? it.en : st.sit.prompt;
  $("#kTeach").hidden = !teach; $("#kTeach").textContent = teach ? it.fr : "";
  $("#kAsk").textContent = teach ? "This one isn't counted. It comes back in a moment from the English." : it ? it.ask || "" : st.sit.cue ? `${st.sit.setup || T.listen} Tap Hear it again to replay her.` : "";
  $("#kResult").hidden = true;
  $("#kAgain").hidden = true; $("#kMine").hidden = true; $("#kModel").hidden = true;
  $("#kReplay").hidden = true;
  nextLabel("Skip");
  note("");
  S.scored = false; S.mine = null;
  ask();
}
const nextLabel = t => { $("#kNext").textContent = S.i + 1 < S.steps.length ? t : "Finish"; };
function ask() {
  const st = step();
  setMic("prompt");
  promptUrl(st).then(url => playUrls([url])).then(finished => {
    if (!S || step() !== st || S.mic !== "prompt") return;
    $("#kReplay").hidden = S.scored;
    if (finished && S.auto) startListening();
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
  const st = step(), rule = r.band !== "right" && st.id && env.ctx.rule[env.ctx.item[st.id].rule];
  $("#kReplay").hidden = true;
  $("#kModelFr").hidden = !r.other; $("#kModelFr").textContent = r.other ? `In the lesson: ${answer(st)}` : "";
  $("#kRule").hidden = !rule; $("#kRule").textContent = rule ? `Rule: ${rule.title}. ${rule.text}` : "";
  $("#kHeard").textContent = r.heard ? `“${r.heard}”` : "nothing";
  $("#kAgain").hidden = false; $("#kModel").hidden = false; $("#kMine").hidden = !S.mine;
  nextLabel("Next");
}

/* ---------- listening ---------- */
async function startListening() {
  if (!S || S.listening) return;
  if (!voice.micAvailable()) { note("This browser can't record. Open the app in Chrome."); setMic("ready"); return; }
  stopPlayback();
  const st = step(), mic = $("#kMic");
  $("#kReplay").hidden = true;
  S.listening = voice.listen({
    ...(st.sit ? { maxMs: 18000, quietMs: 2000 } : {}),        // longer answers, with a pause to think in the middle
    onStart: () => setMic("listening"),
    onLevel: v => { mic.style.boxShadow = `0 0 0 ${Math.round(v * 34)}px rgba(46,139,98,.35)`; },
    onThinking: () => { mic.style.boxShadow = ""; if (S) setMic("thinking"); }
  });
  setMic("listening", "Starting the microphone…");
  note("");
  const res = await S.listening.done;
  mic.style.boxShadow = "";
  if (!S) return;
  S.listening = null;
  if (step() !== st) return;
  if (S.mine) URL.revokeObjectURL(S.mine);
  S.mine = res.recording ? URL.createObjectURL(res.recording) : null;
  if (res.error) {
    if (res.error === "not-allowed" || res.error === "no-mic") S.auto = false;
    setMic("ready"); note(voice.errorText(res.error));
    $("#kModel").hidden = st.mode === "sit" && !S.scored; $("#kMine").hidden = !S.mine; $("#kReplay").hidden = S.scored;
    return;
  }
  S.auto = true;
  setMic("ready", "Tap to try again");
  const r = bestScore(st, res.alts);
  if (!S.scored) { S.scored = true; record(st, r); }          // only the first answer counts: after it, the French has been shown
  renderResult(r);
  const mine = S.mine, model = await modelUrl(st);
  if (S && step() === st) playUrls([mine, model]);
}
// A situation can have more than one good answer: score against each and keep the best.
function bestScore(st, alts) {
  const all = [answer(st), ...((st.sit && st.sit.also) || [])].map((fr, i) => ({ ...scoreAttempt(fr, alts), other: i > 0 }));
  return all.reduce((a, b) => (b.score > a.score ? b : a));
}
function record(st, r) {
  if (st.mode === "teach") return;
  if (st.sit) { S.results.push({ st, ...r }); return; }
  store.coachResult(st.id, r.score, r.band);
  const old = S.results.findIndex(x => x.st.id === st.id);
  if (old >= 0) S.results.splice(old, 1);
  S.results.push({ st, ...r });
  // a miss comes back once at the end, as long as something else comes in between
  if (r.band !== "right" && !st.again && S.steps.length - S.i > 2) S.steps.push({ id: st.id, mode: "recall", again: true });
}

/* ---------- the one-off download ---------- */
// Resolves true once the French listener is on the phone.
async function ensureModel() {
  const gate = $("#kGate"), btn = $("#kGet"), msg = $("#kGetS"), body = $("#kBody");
  let st;
  try { st = await voice.modelStatus(); } catch (e) { st = { ready: false, mb: 83, have: 0 }; }
  if (st.ready) { gate.hidden = true; body.hidden = false; return true; }
  gate.hidden = false; body.hidden = true; btn.hidden = false; btn.disabled = false;
  btn.textContent = `Download (${st.mb} MB)`;
  msg.textContent = navigator.onLine ? (st.have ? "Part of it is already saved, so this will pick up where it stopped." : "") : "You're offline. Connect once to download it.";
  return new Promise(resolve => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await voice.downloadModel(p => { msg.textContent = `Downloading… ${Math.round(p * 100)}%`; });
        gate.hidden = true; body.hidden = false; resolve(true);
      } catch (e) { msg.textContent = "The download stopped: " + (e.message || e) + ". Tap to carry on."; btn.disabled = false; }
    };
  });
}

/* ---------- session ---------- */
function next() {
  if (S.listening) S.listening.stop();
  stopPlayback();
  if (step().mode === "teach") store.coachMet(step().id);
  if (S.mine) { URL.revokeObjectURL(S.mine); S.mine = null; }
  if (S.i + 1 < S.steps.length) { S.i++; renderStep(); }
  else finish();
}
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function finish() {
  const { results: res, kind, lesson, unit, title } = S, n = b => res.filter(r => r.band === b).length;
  const tally = `${n("right")} right, ${n("close")} close, ${n("wrong")} not yet.`;
  const out = { eyebrow: "Voice Coach · " + title, listH: "Your scores", back: { k: "Back to Voice Coach", s: "See your sets", go: openLadder }, action: null };
  if (kind === "check") {
    const total = S.steps.length, need = Math.ceil(total * store.PASS), ok = store.checkpointResult(unit.id, n("right"), total);
    store.coachDone();
    out.title = ok ? "Réussi" : "Presque";
    out.text = ok ? `Checkpoint passed: ${n("right")} of ${total} right. ${unit.id} ${unit.en} is ticked off.` : `${n("right")} of ${total} right. ${need} passes it. You can take it again whenever you like, with different situations.`;
  } else {
    if (res.length) store.coachDone(lesson);
    out.text = res.length ? tally : "No phrases answered this time.";
    if (lesson) {
      const p = store.setProgress(env.ctx, lesson), u = env.unitOf(lesson), up = store.unitProgress(env.ctx, u);
      out.text += p.passed ? ` Set passed: ${p.right} of ${p.total} phrases said right from the English.` : ` ${p.right} of ${p.total} phrases said right so far. ${p.need} passes the set.`;
      const nxt = store.suggestSet(env.ctx);
      if (up.ready && !(up.check && up.check.passed)) out.action = { label: `Take the ${u.id} checkpoint`, go: () => startCheckpoint(u) };
      else if (p.passed && nxt) out.action = { label: `Next set: ${env.ctx.byId[nxt.id].fr}`, go: () => startSet(nxt.id) };
    } else if (n("right") < res.length) out.text += " The ones you missed will come up again in the next Quick mix.";
  }
  out.items = res.map(r => ({ fr: answer(r.st), en: r.st.sit ? r.st.sit.prompt : env.ctx.item[r.st.id].en, score: r.score, band: r.band }));
  cleanup();
  env.done(out);
}
function cleanup() {
  if (S && S.listening) S.listening.stop();
  stopPlayback();
  if (S && S.mine) URL.revokeObjectURL(S.mine);
  S = null;
}
function exitCoach() {
  if (S && S.kind !== "check" && S.results.length) store.coachDone(S.lesson);
  cleanup(); openLadder();
}

async function start(cfg) {
  if (!cfg.steps.length) return;
  cleanup();
  S = { ...cfg, i: 0, results: [], auto: false, scored: false, mine: null, listening: null, mic: "" };
  env.show("coach");
  $("#kTitle").textContent = cfg.title;
  $("#kCount").textContent = ""; $("#kFill").style.width = "0";
  const mine = S;
  if (!(await ensureModel()) || S !== mine) return;
  voice.prepare().catch(() => {});
  try { await audio.decodeClips(S.steps.flatMap(st => [...promptKeys(st), keyFor("a", answer(st))])); }
  catch (e) { note("The audio couldn't be loaded. Check the connection and try again."); }
  if (S === mine) renderStep();
}
export const startSet = id => start({ kind: "set", lesson: id, title: env.ctx.byId[id].fr, steps: store.coachSteps(store.pickSet(env.ctx, id)) });
const startMix = () => start({ kind: "mix", title: "Quick mix", steps: store.coachSteps(store.pickMix(env.ctx)) });
const startCheckpoint = unit => start({ kind: "check", unit, title: `${unit.id} checkpoint`, steps: store.pickCheckpoint(env.ctx, unit).map(sit => ({ sit, mode: "sit" })) });

/* ---------- the ladder ---------- */
export function openLadder() { renderLadder(); env.show("ladder"); }
function renderLadder() {
  const { ctx } = env, nxt = store.suggestSet(ctx), due = store.coachDue(ctx), any = store.pickMix(ctx).length;
  const p = nxt && store.setProgress(ctx, nxt.id);
  $("#vNote").hidden = voice.micAvailable();
  $("#vNext").hidden = !nxt;
  if (nxt) {
    $("#vNextK").textContent = `${env.label(nxt)} · ${nxt.fr}`;
    $("#vNextS").textContent = `${p.started ? "Carry on" : "Next set"} · ${nxt.en} · ${p.started ? `${p.right} of ${p.total} right` : plural(p.total, "phrase")}`;
    $("#vNext").onclick = () => startSet(nxt.id);
  }
  $("#vMix").disabled = !any;
  $("#vMixS").textContent = !any ? "Start a set and its phrases come back here" : due ? `${plural(due, "phrase")} due · weakest first` : "Nothing due today · practise anyway";
  const root = $("#vLines"); root.innerHTML = "";
  ctx.course.levels.forEach(level => {
    const units = level.units.filter(u => u.lessons.some(L => !L.planned));
    if (!units.length) return;
    const head = el("div", "level-head"); head.append(el("h2", null, level.line), el("span", "sub", level.title));
    const ol = el("ol", "line"); root.append(head, ol);
    units.forEach(unit => {
      const up = store.unitProgress(ctx, unit), passed = up.check && up.check.passed;
      const li = el("li", "unit" + (passed ? " done" : nxt && nxt.unit === unit.id ? " next" : ""));
      li.append(el("span", "roundel", unit.id.split(".")[1]), el("div", "u-fr", unit.fr || unit.en), el("div", "u-en", `${unit.id} · ${up.passed} of ${plural(up.sets, "set")} passed`));
      const list = el("ul", "lessons");
      unit.lessons.filter(L => !L.planned).forEach(L => {
        const q = store.setProgress(ctx, L.id), isNext = nxt && nxt.id === L.id;
        const b = el("button", "lesson" + (q.passed ? " done" : "") + (isNext ? " next" : "")); b.type = "button";
        const g = el("span", "grow"); g.append(el("span", "l-fr", L.fr), el("span", "l-en", L.en));
        b.append(g, el("span", "l-state", (q.passed ? "✓ " : "") + (q.started ? `${q.right}/${q.total}` : "New")));
        b.onclick = () => startSet(L.id);
        const row = el("li"); row.append(b); list.append(row);
      });
      if (up.ready) {
        const b = el("button", "lesson check-row" + (passed ? " done" : "")), g = el("span", "grow"); b.type = "button";
        g.append(el("span", "l-fr", "Checkpoint"), el("span", "l-en", "10 situations, no French shown"));
        b.append(g, el("span", "l-state", passed ? `✓ best ${up.check.best}/10` : up.check ? `Best ${up.check.best}/10` : "Ready")); b.onclick = () => startCheckpoint(unit);
        const row = el("li"); row.append(b); list.append(row);
      }
      li.append(list);
      if (!up.ready) li.append(el("p", "soon", up.complete ? `Pass all ${up.sets} sets for the unit's checkpoint.` : "The checkpoint comes when the rest of this unit is recorded."));
      if (passed && unit.canDo) { const ul = el("ul", "can-ticks"); unit.canDo.forEach(c => ul.append(el("li", null, c))); li.append(ul); }
      ol.append(li);
    });
  });
}

export function initCoach(e) {
  env = e;                                                    // { ctx, show, done, label, unitOf }
  $("#kMic").onclick = () => {
    if (!S) return;
    if (S.listening) { S.listening.stop(); setMic("thinking"); return; }
    startListening();
  };
  $("#kAgain").onclick = () => startListening();
  $("#kReplay").onclick = () => { if (S && !S.listening) ask(); };
  $("#kModel").onclick = async () => { if (S) playUrls([await modelUrl(step())]); };
  $("#kMine").onclick = () => { if (S && S.mine) playUrls([S.mine]); };
  $("#kNext").onclick = () => S && next();
  $("#kExit").onclick = exitCoach;
  $("#vExit").onclick = () => env.show("home");
  $("#vMix").onclick = startMix;
}
