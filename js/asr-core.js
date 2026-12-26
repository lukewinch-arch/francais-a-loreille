// French speech recognition that runs on the phone. No browser APIs: the worker and tools/asr_test.mjs share it.
// Model: Kroko French streaming zipformer transducer (see asr/README.md), run with onnxruntime-web.

const N_FFT = 512, WIN = 400, HOP = 160, BANDS = 80, CHUNK = 141, STEP = 128;

/* ---------- Kaldi-style log-mel features: 16 kHz, 25 ms windows every 10 ms, 80 bands, 20–7600 Hz ---------- */
const mel = f => 1127 * Math.log(1 + f / 700);
const window_ = Float64Array.from({ length: WIN }, (_, i) => Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1)), 0.85));
const bank = (() => {
  const lo = mel(20), d = (mel(7600) - lo) / (BANDS + 1), out = [];
  for (let b = 0; b < BANDS; b++) {
    const l = lo + b * d, c = l + d, r = c + d, w = [];
    for (let k = 0; k < N_FFT / 2; k++) { const m = mel(k * 16000 / N_FFT); if (m > l && m < r) w.push([k, m <= c ? (m - l) / d : (r - m) / d]); }
    out.push(w);
  }
  return out;
})();
const cosT = Float64Array.from({ length: N_FFT / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / N_FFT));
const sinT = Float64Array.from({ length: N_FFT / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / N_FFT));
const rev = Uint16Array.from({ length: N_FFT }, (_, i) => { let r = 0; for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b); return r; });
function fft(re, im) {
  for (let i = 0; i < N_FFT; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N_FFT; size *= 2) {
    const half = size / 2, inc = N_FFT / size;
    for (let s = 0; s < N_FFT; s += size) for (let k = 0; k < half; k++) {
      const a = s + k, b = a + half, wr = cosT[k * inc], wi = sinT[k * inc];
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}
export function features(x) {
  const n = Math.floor((x.length + HOP / 2) / HOP), out = new Float32Array(n * BANDS), fr = new Float64Array(WIN);
  const at = i => { while (i < 0 || i >= x.length) i = i < 0 ? -i - 1 : 2 * x.length - 1 - i; return x[i]; };
  for (let f = 0; f < n; f++) {
    const start = f * HOP + HOP / 2 - WIN / 2;
    let mean = 0;
    for (let i = 0; i < WIN; i++) { fr[i] = at(start + i); mean += fr[i]; }
    mean /= WIN;
    for (let i = 0; i < WIN; i++) fr[i] -= mean;
    for (let i = WIN - 1; i > 0; i--) fr[i] -= 0.97 * fr[i - 1];
    fr[0] -= 0.97 * fr[0];
    const re = new Float64Array(N_FFT), im = new Float64Array(N_FFT);
    for (let i = 0; i < WIN; i++) re[i] = fr[i] * window_[i];
    fft(re, im);
    for (let b = 0; b < BANDS; b++) { let e = 0; for (const [k, w] of bank[b]) e += w * (re[k] * re[k] + im[k] * im[k]); out[f * BANDS + b] = Math.log(Math.max(e, 1.1920929e-7)); }
  }
  return { data: out, frames: n };
}

/* ---------- model ---------- */
export class Recogniser {
  // ort: onnxruntime module. files: { encoder, decoder, joiner } as Uint8Array, tokens: text of tokens.txt.
  static async create(ort, files, tokens) {
    const r = new Recogniser(), o = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
    r.ort = ort;
    r.tokens = []; tokens.split("\n").forEach(l => { const i = l.lastIndexOf(" "); if (i > 0) r.tokens[+l.slice(i + 1)] = l.slice(0, i); });
    r.encoder = await ort.InferenceSession.create(files.encoder, o);
    r.decoder = await ort.InferenceSession.create(files.decoder, o);
    r.joiner = await ort.InferenceSession.create(files.joiner, o);
    return r;
  }
  initialState(shapes) {
    const st = {};
    for (const [name, dims] of Object.entries(shapes)) {
      const size = dims.reduce((a, b) => a * b, 1);
      st[name] = name === "processed_lens" ? new this.ort.Tensor("int64", new BigInt64Array(size), dims) : new this.ort.Tensor("float32", new Float32Array(size), dims);
    }
    return st;
  }
  // samples: mono Float32Array at 16 kHz. shapes: starting-state shapes (asr/states.json).
  // Returns { text, confidence } where confidence is the mean probability of the chosen pieces.
  async transcribe(samples, shapes) {
    const { Tensor } = this.ort;
    let peak = 0; for (const v of samples) peak = Math.max(peak, Math.abs(v));
    const gain = peak > 0 ? 0.6 / peak : 1, lead = 4800, tail = 24000, x = new Float32Array(samples.length + lead + tail);
    for (let i = 0; i < samples.length; i++) x[lead + i] = samples[i] * gain;
    // Fill the padding with quiet noise at the room's own level: going to dead silence makes the model invent words.
    const levels = []; for (let i = 0; i + 400 <= samples.length; i += 400) { let e = 0; for (let k = i; k < i + 400; k++) e += samples[k] * samples[k]; levels.push(Math.sqrt(e / 400)); }
    levels.sort((p, q) => p - q);
    const floor = Math.max(1e-4, (levels[Math.floor(levels.length * 0.1)] || 0) * gain) * 1.7;
    let seed = 1; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2147483648 - 1; };
    for (let i = 0; i < lead; i++) x[i] = rnd() * floor;
    for (let i = lead + samples.length; i < x.length; i++) x[i] = rnd() * floor;
    const { data, frames } = features(x);
    let state = this.initialState(shapes);
    const hyp = [-1, 0], ids = []; let logp = 0;
    const decode = async () => (await this.decoder.run({ y: new Tensor("int64", BigInt64Array.from(hyp.slice(-2).map(BigInt)), [1, 2]) })).decoder_out;
    let dec = await decode();
    for (let f = 0; f + CHUNK <= frames; f += STEP) {
      const res = await this.encoder.run({ x: new Tensor("float32", data.slice(f * BANDS, (f + CHUNK) * BANDS), [1, CHUNK, BANDS]), ...state });
      state = {}; for (const name of Object.keys(shapes)) state[name] = res["new_" + name];
      const enc = res.encoder_out, [, T, D] = enc.dims;
      for (let t = 0; t < T; t++) {
        const { logit } = await this.joiner.run({ encoder_out: new Tensor("float32", enc.data.slice(t * D, (t + 1) * D), [1, D]), decoder_out: dec });
        const l = logit.data; let best = 0; for (let i = 1; i < l.length; i++) if (l[i] > l[best]) best = i;
        if (best === 0 || this.tokens[best] === "<unk>") continue;
        let z = 0; for (const v of l) z += Math.exp(v - l[best]);
        logp += 1 / z; ids.push(best); hyp.push(best); dec = await decode();
      }
    }
    return { text: ids.map(i => this.tokens[i]).join("").replace(/▁/g, " ").trim(), confidence: ids.length ? logp / ids.length : 0 };
  }
}
