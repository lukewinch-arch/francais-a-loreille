// The app: home screen (CEFR lines, units, lessons), player screen, settings.

import { SR, indexCourse, buildLesson, buildReview, layout } from "./engine.js";
import * as store from "./store.js";
import * as audio from "./audio.js";
import { initCheck } from "./check.js";
import { initCoach, openLadder, startSet } from "./coach.js";
import { initRead, openRead } from "./read.js";
import * as voice from "./voice.js";

export const APP_VERSION = "2.12.3";
const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let ctx = null;                     // indexed course
let view = "home";
const player = new audio.Player($("#audio"));
let session = null;                 // { cfg, steps, more }
let offline = { saved: 0, total: 0, busy: false, error: "" };

/* ---------- views ---------- */
function show(v) {
  view = v;
  ["home", "player", "done", "check", "ladder", "coach", "read"].forEach(id => { $("#" + id).hidden = id !== v; });
  window.scrollTo(0, 0);
  if (v === "home") renderHome();
}
const banner = msg => { const b = $("#banner"); b.hidden = !msg; b.textContent = msg || ""; };

/* ---------- home ---------- */
const fmtDate = ts => new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const mins = {};
function lessonMins(id) {
  const k = id + "@" + store.state.settings.pause;
  if (!mins[k]) mins[k] = Math.round(layout(buildLesson(ctx, id, [], timing()), timing()).total / SR / 60);
  return mins[k];
}
const timing = () => ({ pause: store.state.settings.pause, dur: audio.dur });
const label = L => `${L.unit} · ${L.no}`;
// The next lesson after the one finished most recently; if that line is done, the first lesson not yet done.
function nextLesson() {
  const done = store.state.done, L = ctx.lessons;
  let last = -1;
  L.forEach((x, i) => { if (done[x.id] && (last < 0 || done[x.id] >= done[L[last].id])) last = i; });
  return L.slice(last + 1).find(x => !done[x.id]) || L.find(x => !done[x.id]) || null;
}

function renderHome() {
  if (!ctx) return;
  const st = store.state, cur = st.current, next = nextLesson();
  // resume
  if (cur && (cur.mode === "review" || ctx.byId[cur.lesson])) {
    $("#resumeS").textContent = (cur.mode === "lesson" ? `${label(ctx.byId[cur.lesson])} ${ctx.byId[cur.lesson].fr}` : "Révision rapide") + ", part-way through";
    $("#resumeCard").hidden = false;
  } else $("#resumeCard").hidden = true;
  // primary action
  if (next) {
    $("#primaryK").textContent = `${label(next)} · ${next.fr}`;
    $("#primaryS").textContent = `${next.order === 0 ? "Start" : "Next"} · ${next.en} · about ${lessonMins(next.id)} min`;
  } else {
    $("#primaryK").textContent = "Révision rapide";
    $("#primaryS").textContent = "Every available lesson is done · review what's due";
  }
  $("#primary").onclick = () => (next ? startLesson(next.id) : startReview());
  // quick review
  const learned = store.learnedCount(ctx), due = store.dueCount(ctx);
  $("#reviewBtn").disabled = !learned;
  if (!learned) $("#reviewS").textContent = "Finish a lesson to unlock quick review";
  else {
    const n = Math.min(14, Math.max(due, Math.min(8, learned)));
    $("#reviewS").textContent = due ? `${due} phrase${due === 1 ? "" : "s"} due · about ${Math.max(2, Math.round(n * 13 / 60))} min` : "Nothing due today · practise anyway";
  }
  // voice coach
  const sets = ctx.lessons.length, passed = ctx.lessons.filter(L => store.setProgress(ctx, L.id).passed).length, toSay = store.coachDue(ctx);
  $("#coachBtn").disabled = $("#readBtn").disabled = false;
  $("#coachS").textContent = !voice.micAvailable() ? "This browser can't record: open the app in Chrome"
    : `Say it in French and get a score · ${passed} of ${sets} sets passed${toSay ? ` · ${toSay} due` : ""}`;
  // lines
  const root = $("#lines"); root.innerHTML = "";
  ctx.course.levels.forEach((level, li) => {
    if (!level.units.some(u => u.lessons.some(L => !L.planned))) {      // nothing recorded yet: show it folded
      const d = el("details", "later"), ol = el("ol");
      d.append(el("summary", null, `${level.line} · ${level.title}`), el("div", null, `Opens after ${ctx.course.levels[li - 1] ? ctx.course.levels[li - 1].id : "the level before"}. ${level.descriptor}`));
      level.units.forEach(u => ol.append(el("li", null, `${u.en}: ${u.grammar}`)));
      d.append(ol); root.append(d);
      return;
    }
    const head = el("div", "level-head");
    head.append(el("h2", null, level.line), el("span", "sub", level.title));
    root.append(head);
    const ol = el("ol", "line");
    level.units.forEach(unit => {
      const real = unit.lessons.filter(L => !L.planned), planned = unit.lessons.filter(L => L.planned);
      const doneAll = real.length > 0 && real.every(L => st.done[L.id]);
      const hasNext = next && real.some(L => L.id === next.id);
      const li = el("li", "unit" + (doneAll ? " done" : hasNext ? " next" : real.length ? "" : " empty"));
      li.append(el("span", "roundel", unit.id.split(".")[1]));
      li.append(el("div", "u-fr", unit.fr || unit.en), el("div", "u-en", `${unit.id} · ${unit.en}`));
      if (unit.canDo) {
        const d = el("details", "u-can"); d.append(el("summary", null, "By the end you can…"));
        const ul = el("ul"); const said = store.unitProgress(ctx, unit).check, ok = said && said.passed;   // ticked by the Voice Coach checkpoint
        unit.canDo.forEach(c => ul.append(el("li", ok ? "ok" : null, c)));
        d.append(ul, el("div", null, "Grammar: " + unit.grammar)); li.append(d);
      } else if (unit.grammar) li.append(el("div", "soon", unit.grammar));
      if (real.length) {
        const list = el("ul", "lessons");
        real.forEach(raw => {
          const L = ctx.byId[raw.id], done = st.done[L.id];
          const b = el("button", "lesson" + (done ? " done" : "") + (next && next.id === L.id ? " next" : "")); b.type = "button";
          const g = el("span", "grow"); g.append(el("span", "l-fr", L.fr), el("span", "l-en", `${L.en} · ${L.place}`));
          b.append(g, el("span", "l-state", done ? `✓ ${fmtDate(done)}` : next && next.id === L.id ? "Next" : `${lessonMins(L.id)} min`));
          b.onclick = () => startLesson(L.id);
          const row = el("li"); row.append(b); list.append(row);
        });
        li.append(list);
      }
      const rules = (ctx.course.rules || []).filter(r => r.unit === unit.id);
      if (rules.length) {
        const d = el("details", "u-can rules"); d.append(el("summary", null, `Rules (${rules.length})`));
        rules.forEach(r => d.append(ruleCard(r))); li.append(d);
      }
      if (planned.length) li.append(el("p", "soon", "À venir : " + planned.map(L => L.en).join(" · ")));
      ol.append(li);
    });
    root.append(ol);
  });
  renderOffline();
}

function ruleCard(r) {
  const c = el("div", "rule"); c.append(el("b", null, r.title), el("p", null, r.text));
  const ul = el("ul"); r.ex.forEach(([fr, en]) => { const li = el("li"); li.append(el("span", "r-fr", fr)); if (en) li.append(" " + en); ul.append(li); });
  c.append(ul); if (r.watch) c.append(el("p", "r-watch", "Watch out: " + r.watch));
  return c;
}

function renderOffline() {
  const s = $("#offlineS"), b = $("#offlineBtn");
  if (!offline.total) { s.textContent = "Checking…"; b.hidden = true; return; }
  if (offline.busy) { s.textContent = `Downloading audio ${offline.saved} of ${offline.total}…`; b.hidden = true; return; }
  if (offline.saved === offline.total) { s.textContent = `All lesson audio is saved on this phone (${offline.total} files).`; b.hidden = true; return; }
  s.textContent = offline.error || `${offline.saved} of ${offline.total} audio files saved.${offline.waiting ? " The rest will download on Wi-Fi, or you can save them now." : ""}`; b.hidden = false;
}
async function refreshOffline() {
  try { const st = await audio.packStatus(); offline.total = Object.keys(st).length; offline.saved = Object.values(st).filter(Boolean).length; } catch (e) { /* no cache storage */ }
  renderOffline();
}
async function saveOffline() {
  if (offline.busy) return;
  offline.busy = true; offline.waiting = false; offline.error = ""; renderOffline();
  try { await audio.downloadAll((n, total) => { offline.saved = n; offline.total = total; renderOffline(); }); }
  catch (e) { offline.error = "Couldn't download the audio. Check your connection and try again."; }
  offline.busy = false; await refreshOffline();
}

/* ---------- sessions ---------- */
function startLesson(id) {
  const cur = store.state.current;
  if (cur && cur.mode === "lesson" && cur.lesson === id) return startSession(cur);
  startSession({ mode: "lesson", lesson: id, reviewIds: store.pickLessonReview(ctx, id), variant: Math.floor(Date.now() / store.DAY) % 2, step: 0 });
}
function startReview() {
  const cur = store.state.current;
  if (cur && cur.mode === "review") return startSession(cur);
  const ids = store.pickQuickReview(ctx); if (!ids.length) return;
  startSession({ mode: "review", reviewIds: ids, doneIds: Object.keys(store.state.done), variant: Math.floor(Date.now() / 3600e3) % 1000, step: 0 });
}
const opts = () => ({ pause: store.state.settings.pause, more: session ? session.more : false });

let loading = false;
async function startSession(cfg) {
  if (loading) return;
  const o = { ...timing(), variant: cfg.variant };
  const steps = cfg.mode === "lesson" ? buildLesson(ctx, cfg.lesson, cfg.reviewIds, o) : buildReview(ctx, cfg.reviewIds, cfg.doneIds || [], o);
  session = { cfg, steps, more: false, lastStep: -1 };
  store.state.current = { ...cfg, step: Math.min(cfg.step || 0, steps.length - 1) }; store.save();
  const L = cfg.mode === "lesson" ? ctx.byId[cfg.lesson] : null;
  $("#pNum").textContent = L ? label(L) : "R";
  $("#pName").textContent = L ? L.fr : "Révision rapide";
  $("#bMore").setAttribute("aria-pressed", "false");
  $("#tx").innerHTML = ""; $("#pKind").textContent = ""; $("#pTime").textContent = ""; $("#pFill").style.width = "0";
  show("player"); setSignal("loading", "Un instant", "Building your lesson…");
  loading = true;
  try {
    await player.load(steps, opts(), { title: L ? `${label(L)} · ${L.fr}` : "Révision rapide", album: L ? L.en : "Quick review" },
      store.state.current.step, (n, total) => { if (total) $("#sigEn").textContent = `Building your lesson… ${Math.round(n / total * 100)}%`; });
    loading = false;
  } catch (e) {
    loading = false;
    if (!session || session.cfg !== cfg) return;
    audio.log("load failed", { msg: String(e.message || e).slice(0, 80) });
    const offlineNow = !navigator.onLine;
    setSignal("paused", "Oups", "Can't play yet");
    const p = el("p", "err", offlineNow
      ? "This lesson's audio isn't saved on the phone yet. Connect to the internet once and it will download."
      : "The lesson audio couldn't be loaded. Check the connection and try again, or run the self-check from Settings.");
    $("#tx").append(p, el("p", "en", String(e.message || e)));
    return;
  }
  if (!session || session.cfg !== cfg) { if (!session) player.unload(); return; }   // the learner left while it was loading
  renderPlayer(true);
  player.play().catch(() => renderPlayer(true));  // if the browser wants a tap first, the signal shows "Tap to play"
}

function finishSession() {
  if (!session) return;
  const cfg = session.cfg; session = null;
  player.unload();
  store.completeSession(ctx, cfg);
  if (cfg.mode === "lesson") {
    const L = ctx.byId[cfg.lesson], next = nextLesson();
    done({ eyebrow: `${label(L)} · ${L.en}`, listH: "Today's phrases", items: L.items, text: next
      ? `${L.items.length} new phrases. ${label(next)} ${next.fr} is ready for tomorrow; a quick review in between keeps them fresh.`
      : `${L.items.length} new phrases, and that's every lesson available so far. Use quick review to keep them fresh.`,
      action: voice.micAvailable() ? { label: "Practise these phrases in Voice Coach", go: () => startSet(L.id) } : null });
  } else done({ eyebrow: "Révision rapide", listH: "Phrases reviewed", text: `${cfg.reviewIds.length} phrases reviewed.`, items: cfg.reviewIds.map(id => ctx.item[id]).filter(Boolean) });
}
// The end screen, shared by lessons, Voice Coach and Silent practice.
// { eyebrow, title, text, listH, items: [{ fr, en, score, band }], back: { k, s, go }, action: { label, go } }
function done({ eyebrow, title = "Terminée", text, listH, items, back, action }) {
  $("#dEyebrow").textContent = eyebrow; $("#dTitle").textContent = title; $("#dText").textContent = text;
  const b = back || { k: "Back to the line", s: "See your lessons", go: () => show("home") };
  $("#dBackK").textContent = b.k; $("#dBackS").textContent = b.s; $("#dHome").onclick = b.go;
  $("#dCoach").hidden = !action;
  if (action) { $("#dCoach").textContent = action.label; $("#dCoach").onclick = action.go; }
  $("#dListH").textContent = listH || ""; $("#dListH").hidden = $("#dList").hidden = !items.length;
  const ul = $("#dList"); ul.innerHTML = "";
  items.forEach(it => {
    const li = el("li"), name = el("b", null, it.fr);
    if (it.band) { const top = el("div", "row-between"); top.append(name, el("span", "pill " + it.band, String(it.score))); li.className = "scored"; li.append(top); } else li.append(name);
    li.append(el("span", null, it.en)); ul.append(li);
  });
  show("done");
}
function exitSession() {
  if (session && player.ready) { store.state.current.step = player.step; store.save(); }
  session = null; player.unload(); show("home");
}

/* ---------- player screen ---------- */
const KIND = { dialogue: "Dialogue", talk: "", new: "Nouveau · new phrase", recall: "Rappel · recall", review: "Révision · review", situation: "Situation", rule: "La règle · rule", check: "La règle · rule check", roleplay: "À vous de jouer · your part" };
const ICON_PLAY = '<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.5l12 7.5-12 7.5z" fill="currentColor"/></svg>';
const ICON_PAUSE = '<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor"/></svg>';
const CIRC = 590.6;
const SIGNALS = { listen: ["Écoutez", "Listen"], answer: ["À vous", "Say it now · tap when done"], repeat: ["Répétez", "Repeat after the speaker"], paused: ["Pause", "Tap to play"] };
let shown = { mode: "", key: "" };

function setSignal(mode, fr, en) {
  const s = $("#signal");
  if (shown.mode !== mode + fr) {
    s.className = "signal " + mode;
    const L = SIGNALS[mode] || [fr, en];
    $("#sigFr").textContent = fr || L[0]; $("#sigEn").textContent = en || L[1];
    s.setAttribute("aria-label", `${fr || L[0]}. ${en || L[1]}.`);
    shown.mode = mode + fr;
  }
}
function renderTranscript(step, upTo) {
  const tx = $("#tx"); tx.innerHTML = "";
  const showFr = store.state.settings.showFr;
  step.atoms.slice(0, upTo + 1).forEach(a => {
    if (a.t !== "en" && a.t !== "fr") return;
    if (a.inline) {
      let line = !a.first && tx.lastElementChild && tx.lastElementChild.classList.contains("mix") ? tx.lastElementChild : null;
      if (!line) { line = el("p", "mix"); tx.append(line); } else line.append(a.t === "en" && /^[A-Z]/.test(a.text) && !/[.?!:,]\s*$/.test(line.textContent) ? ". " : " ");
      line.append(el("span", a.t === "fr" ? "f" : null, a.text));
    } else if (a.t === "en") tx.append(el("p", "en", a.text));
    else if (showFr) { const p = el("p", "fr", a.text); if (a.tr) p.append(el("small", null, a.tr)); tx.append(p); }
    else if (a.tr) tx.append(el("p", "en", a.tr));
  });
  while (tx.children.length > 5) tx.removeChild(tx.firstElementChild);
}
function renderPlayer(force) {
  if (view !== "player" || !session || !player.ready) return;
  const seg = player.seg(), step = session.steps[seg.si], atom = step.atoms[seg.ai];
  const key = seg.si + ":" + seg.ai;
  if (force || shown.key !== key) {
    shown.key = key;
    $("#pKind").textContent = KIND[step.kind] || "";
    renderTranscript(step, seg.ai);
  }
  if (seg.si !== session.lastStep) {                  // remember where we are, for resume
    session.lastStep = seg.si; store.state.current.step = seg.si; store.save();
  }
  const playing = player.playing;
  $("#bPlayIcon").innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
  $("#bPlayLbl").textContent = playing ? "Pause" : "Play";
  $("#bPlay").setAttribute("aria-label", playing ? "Pause" : "Play");
  const ring = $("#ring");
  if (!playing) { setSignal("paused"); ring.style.strokeDashoffset = String(CIRC); }
  else if (atom.t === "wait") {
    setSignal(atom.kind);
    ring.style.strokeDashoffset = String(CIRC * Math.min(1, (player.pos * SR - seg.start) / seg.len));
  } else { setSignal("listen"); ring.style.strokeDashoffset = String(CIRC); }
  $("#pFill").style.width = (player.pos / player.total * 100).toFixed(1) + "%";
  $("#pTime").textContent = `≈ ${Math.max(1, Math.ceil((player.total - player.pos) / 60))} min left`;
}
player.onstate = () => renderPlayer(false);
player.onend = () => finishSession();
(function frame() { if (view === "player" && player.playing && !document.hidden) renderPlayer(false); requestAnimationFrame(frame); })();

/* ---------- controls ---------- */
$("#resumeBtn").onclick = () => { if (store.state.current) startSession(store.state.current); };
$("#reviewBtn").onclick = startReview;
$("#coachBtn").onclick = () => openLadder();
$("#readBtn").onclick = () => openRead();
$("#bPlay").onclick = () => { if (!player.ready) return; if (player.playing) player.pause(); else player.play().catch(() => {}); };
$("#bBack").onclick = () => player.ready && player.jump(-1);
$("#bSkip").onclick = () => player.ready && player.jump(1);
$("#signal").onclick = () => { if (!player.ready) return; if (!player.playing) player.play().catch(() => {}); else player.skipWait(); };
$("#bMore").onclick = async () => {
  if (!session || !player.ready) return;
  session.more = !session.more; $("#bMore").setAttribute("aria-pressed", String(session.more));
  await player.rebuild(opts()); renderPlayer(true);
};
$("#pExit").onclick = exitSession;
document.addEventListener("keydown", e => {
  if (view !== "player" || !player.ready || e.target.closest("select,input,textarea")) return;
  if (e.code === "Space") { e.preventDefault(); $("#bPlay").click(); }
  else if (e.key === "ArrowLeft") player.jump(-1);
  else if (e.key === "ArrowRight") player.jump(1);
  else if (e.key === "Enter") player.skipWait();
});
window.addEventListener("pagehide", () => { if (session && player.ready) { store.state.current.step = player.step; store.save(); } });

/* ---------- settings ---------- */
function applySettings() {
  $("#sPause").value = String(store.state.settings.pause); if (!$("#sPause").value) $("#sPause").value = "1";
  $("#sShow").checked = !!store.state.settings.showFr;
}
$("#sPause").onchange = e => { store.state.settings.pause = +e.target.value; store.save(); renderHome(); };
$("#sShow").onchange = e => { store.state.settings.showFr = e.target.checked; store.save(); };
$("#offlineBtn").onclick = saveOffline;
$("#exportBtn").onclick = () => {
  const a = el("a"); a.href = URL.createObjectURL(new Blob([store.exportJSON()], { type: "application/json" }));
  a.download = `francais-a-loreille-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $("#backupS").textContent = "Backup saved to your Downloads.";
};
$("#importFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { store.importJSON(await f.text()); applySettings(); renderHome(); $("#backupS").textContent = "Backup restored."; }
  catch (err) { $("#backupS").textContent = "Couldn't restore: " + err.message; }
  e.target.value = "";
};
let resetArmed = null;
$("#resetBtn").onclick = () => {
  const b = $("#resetBtn");
  if (!resetArmed) { b.textContent = "Tap again to erase all progress"; resetArmed = setTimeout(() => { resetArmed = null; b.textContent = "Reset progress"; }, 4000); return; }
  clearTimeout(resetArmed); resetArmed = null; b.textContent = "Reset progress";
  store.reset(); renderHome();
};
$("#checkBtn").onclick = () => show("check");
$("#cExit").onclick = () => { if (!session) player.unload(); show("home"); };

/* ---------- boot ---------- */
async function boot() {
  store.load(); applySettings();
  $("#versionS").textContent = `Version ${APP_VERSION}`;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  let course;
  try {
    [course] = await Promise.all([fetch("course.json").then(r => { if (!r.ok) throw new Error("course " + r.status); return r.json(); }), audio.loadManifest()]);
    ctx = indexCourse(course);
  } catch (e) {
    banner("The course couldn't be loaded. Check your connection and reload the page.");
    $("#primaryK").textContent = "Can't load"; $("#primaryS").textContent = String(e.message || e);
    return;
  }
  initCheck({ ctx, player, version: APP_VERSION, busy: () => !!session });
  const unitOf = id => course.levels.flatMap(l => l.units).find(u => u.id === ctx.byId[id].unit);
  initCoach({ ctx, show, done, label, unitOf });
  initRead({ ctx, show, done, label, ruleCard });
  renderHome();
  await refreshOffline();
  // About 2 MB a lesson. On mobile data a big batch waits for Wi-Fi or the button; a lesson you start still downloads itself.
  const mobileData = navigator.connection && navigator.connection.type === "cellular";
  if (navigator.onLine && offline.saved < offline.total) {
    if (mobileData && offline.total - offline.saved > 3) { offline.waiting = true; renderOffline(); } else saveOffline();
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if (location.hash === "#check") show("check");
}
boot();
