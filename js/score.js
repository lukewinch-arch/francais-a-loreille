// Voice Coach scoring: compares what the recogniser heard with the expected French.
// Pure functions, no browser APIs, so tools/test.mjs can check them.

export const BANDS = { right: 85, close: 65 };       // score out of 100: 85+ right, 65–84 close, under 65 wrong

const UNITS = ["zero", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
const TENS = { 2: "vingt", 3: "trente", 4: "quarante", 5: "cinquante", 6: "soixante" };

// French number words, without accents or hyphens (the same form norm() gives), 0 to 9999.
export function numberWords(n) {
  if (n < 17) return UNITS[n];
  if (n < 20) return "dix " + UNITS[n - 10];
  if (n < 70) {
    const t = Math.floor(n / 10), u = n % 10;
    return TENS[t] + (u === 0 ? "" : u === 1 ? " et un" : " " + UNITS[u]);
  }
  if (n < 80) return "soixante " + (n === 71 ? "et onze" : numberWords(n - 60));
  if (n < 100) return n === 80 ? "quatre vingts" : "quatre vingt " + numberWords(n - 80);
  if (n < 1000) {
    const h = Math.floor(n / 100), r = n % 100;
    return (h === 1 ? "cent" : UNITS[h] + " cent" + (r ? "" : "s")) + (r ? " " + numberWords(r) : "");
  }
  if (n < 10000) {
    const k = Math.floor(n / 1000), r = n % 1000;
    return (k === 1 ? "mille" : UNITS[k] + " mille") + (r ? " " + numberWords(r) : "");
  }
  return String(n);
}

// Spellings a French recogniser gives for names in the course, counted as the name itself.
const SAME = { luc: "luke", luk: "luke", louk: "luke", look: "luke", louke: "luke", nottingam: "nottingham", ouifi: "wifi", weekend: "week end", sava: "ca va" };

// Lower case, no accents or punctuation, digits as words, so "J'ai 3,50 €" and "j ai trois euros cinquante" compare equal.
export function norm(s) {
  let t = (s || "").toLowerCase().replace(/œ/g, "oe").replace(/₂/g, " 2");
  t = t.replace(/(\d+)\s*h\s*(\d{2})\b/g, (m, h, min) => `${h} heures ${min === "30" ? "et demie" : min === "15" ? "et quart" : min}`)
       .replace(/(\d+)\s*h\b/g, (m, h) => `${h} heures`)
       .replace(/(\d+)[,.](\d{1,2})\s*(€|euros?\b)/g, "$1 euros $2")
       .replace(/(\d+)\s*€/g, "$1 euros")
       .replace(/([a-z])(\d)/g, "$1 $2");
  t = t.normalize("NFD").replace(/[̀-ͯ]/g, "");
  t = t.replace(/\d+/g, d => numberWords(+d)).replace(/\bun heures\b/g, "une heure");
  t = t.replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(euh|heu|hum) /, "");
  return t.split(" ").map(w => SAME[w] || w).join(" ");
}

export function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
// English names a French recogniser can't be expected to spell: they count for little in the score.
const FOREIGN = new Set(["luke", "peak", "district", "nottingham", "wifi", "week", "sylvie"]);
const weight = w => w.length * (FOREIGN.has(w) ? 0.25 : 1);

// Rough key for how a French word sounds, so homophones count as the same word:
// peux / peut / peu, répéter / répétez / répété, et / est, bien / biens.
export function sound(w) {
  return w.replace(/^h/, "").replace(/(er|ez|ee|ees|es|ait|ais|aient|et|est|ai)$/, "e").replace(/(eau|aux|au)/g, "o").replace(/(ai|ei)/g, "e")
    .replace(/ph/g, "f").replace(/qu?/g, "k").replace(/c(?=[eiy])/g, "s").replace(/c(?!h)/g, "k").replace(/y/g, "i").replace(/em|en|am/g, "an").replace(/oeu/g, "eu")
    .replace(/(.)\1/g, "$1").replace(/[stdxzp]+$/, "").replace(/e$/, "");
}
const sim = (a, b) => (a === b || (a.length > 1 && b.length > 1 && sound(a) && sound(a) === sound(b)) ? 1 : 1 - lev(a, b) / Math.max(a.length, b.length, 1));

// Aligns expected words with heard words by word-level edit distance, where a substitution costs
// by spelling, and one word may match two joined words ("wifi" / "wi fi", "steakfrites" / "steak frites").
// Returns the similarity credited to each expected word (0 if unmatched) and the heard words left over.
function alignWords(exp, heard) {
  const m = exp.length, n = heard.length, INF = 1e9;
  const D = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(INF)), P = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(null));
  D[0][0] = 0;
  const cost = s => (1 - s) * 1.2;
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) {
    const d = D[i][j]; if (d >= INF) continue;
    const go = (ii, jj, c, step) => { if (ii <= m && jj <= n && d + c < D[ii][jj]) { D[ii][jj] = d + c; P[ii][jj] = step; } };
    go(i + 1, j, 1, { di: 1, dj: 0 });                                     // expected word missing
    go(i, j + 1, 1, { di: 0, dj: 1 });                                     // extra heard word
    if (i < m && j < n) { const s = sim(exp[i], heard[j]); go(i + 1, j + 1, cost(s), { di: 1, dj: 1, s }); }
    // joined words count only when they spell (almost) the same thing
    if (i < m && j + 1 < n) { const s = sim(exp[i], heard[j] + heard[j + 1]); if (s >= 0.9) go(i + 1, j + 2, cost(s), { di: 1, dj: 2, s }); }
    if (i + 1 < m && j < n) { const s = sim(exp[i] + exp[i + 1], heard[j]); if (s >= 0.9) go(i + 2, j + 1, cost(s), { di: 2, dj: 1, s }); }
  }
  const credit = new Array(m).fill(0);
  let extra = 0, i = m, j = n;
  while (i > 0 || j > 0) {
    const st = P[i][j];
    if (st.di === 0) extra += heard[j - 1].length;
    for (let k = 1; k <= st.di; k++) credit[i - k] = st.dj ? st.s : 0;
    i -= st.di; j -= st.dj;
  }
  return { credit, extra };
}

// expected: the French phrase. alts: what the recogniser heard, [{transcript, confidence}], best guess first.
// Returns the score out of 100, its band, the alternative it used, and a state per displayed word.
export function scoreAttempt(expected, alts) {
  const want = norm(expected);
  const wantWords = want.split(" ").filter(Boolean);
  let best = null;
  for (const a of alts || []) {
    const n = norm(a.transcript);
    if (!n) continue;
    // Right words: each expected word earns its letters times how well it was matched; long (content) words count most.
    const { credit, extra } = alignWords(wantWords, n.split(" "));
    let got = 0, total = 0;
    wantWords.forEach((w, i) => { const k = weight(w); total += k; got += k * (credit[i] >= 0.6 ? credit[i] : 0); });
    const s = got / (total + 0.5 * extra);
    if (!best || s > best.words) best = { transcript: a.transcript.trim(), confidence: +a.confidence || 0, words: s, credit };
  }
  const tokens = expected.split(/\s+/).filter(Boolean);
  if (!best) return { score: 0, band: "wrong", heard: "", words: tokens.map(t => ({ text: t, state: "miss" })), clarity: null };
  const clarity = best.confidence > 0 && best.confidence <= 1 ? best.confidence : null;
  const raw = clarity == null ? best.words : 0.8 * best.words + 0.2 * clarity;
  const score = Math.max(0, Math.min(100, Math.round(raw * 100)));
  // colour each displayed word by how well its normalised parts were matched
  const parts = tokens.map(t => norm(t).split(" ").filter(Boolean)), matched = best.credit;
  let k = 0;
  const words = tokens.map((text, i) => {
    if (!parts[i].length) return { text, state: "ok" };
    const foreign = parts[i].some(p => FOREIGN.has(p));
    const s = Math.min(...parts[i].map(() => matched[k++]));
    return { text, state: s >= 0.999 ? "ok" : s >= 0.6 || foreign ? "near" : "miss" };
  });
  const band = score >= BANDS.right ? "right" : score >= BANDS.close ? "close" : "wrong";
  return { score, band, heard: best.transcript, words, clarity };
}
