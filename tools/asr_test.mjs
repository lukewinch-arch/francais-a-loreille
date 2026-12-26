// Runs the phone's recogniser on WAV files here, with the same code and WebAssembly engine the app uses.
// Usage: node tools/asr_test.mjs clips.json   (a list of [wav path (16 kHz mono), label, expected French])
import { readFileSync } from "node:fs";
import * as ort from "../asr/ort.wasm.bundle.min.mjs";
import { Recogniser } from "../js/asr-core.js";
import { scoreAttempt } from "../js/score.js";
const dir = new URL("../asr/", import.meta.url), man = JSON.parse(readFileSync(new URL("files.json", dir)));
const join = names => { const b = names.map(n => readFileSync(new URL(n, dir))); return new Uint8Array(Buffer.concat(b)); };
ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = join(man.wasm);
let t = Date.now();
const rec = await Recogniser.create(ort, { encoder: join(man.encoder), decoder: join(man.decoder), joiner: join(man.joiner) }, readFileSync(new URL(man.tokens[0], dir), "utf8"));
console.log("model ready in", Date.now() - t, "ms");
const by = {}, bad = [], list = JSON.parse(readFileSync(process.argv[2])); t = Date.now();
for (const [path, label, want] of list) {
  const b = readFileSync(path), n = (b.length - 44) >> 1, x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + i * 2) / 32768;
  const r = await rec.transcribe(x, man.states), s = scoreAttempt(want, [{ transcript: r.text, confidence: r.confidence }]);
  (by[label] = by[label] || { right: 0, close: 0, wrong: 0 })[s.band]++;
  if (s.band !== "right") bad.push([s.score, label, want, r.text]);
}
console.log(((Date.now() - t) / list.length).toFixed(0), "ms per clip", JSON.stringify(by));
bad.forEach(b => console.log("  ", ...b.map(String)));
