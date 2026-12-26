// Runs the recogniser away from the page, so the screen stays responsive while it works.
import * as ort from "../asr/ort.wasm.bundle.min.mjs";
import { Recogniser } from "./asr-core.js";
let rec = null, shapes = null;
self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === "load") {
      const t = performance.now();
      ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = m.files.wasm; ort.env.logLevel = "error";
      rec = await Recogniser.create(ort, m.files, m.tokens); shapes = m.states;
      self.postMessage({ id: m.id, ms: Math.round(performance.now() - t) });
    } else if (m.type === "transcribe") {
      const t = performance.now(), r = await rec.transcribe(m.samples, shapes);
      self.postMessage({ id: m.id, ...r, ms: Math.round(performance.now() - t) });
    }
  } catch (e) { self.postMessage({ id: m.id, error: String(e && e.message || e).slice(0, 200) }); }
};
