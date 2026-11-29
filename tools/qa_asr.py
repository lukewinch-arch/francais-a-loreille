#!/usr/bin/env python3
"""Listens to every rendered clip with a speech recogniser and flags the ones it mishears.

This is the automatic stand-in for a listen-through: a clip the recogniser cannot match to
its text may be mispronounced or garbled. Very short fragments are often misheard even when
they sound fine, so treat the list as "worth a listen", not as a list of faults.

    pip install sherpa-onnx          # once
    # download and unpack sherpa-onnx-whisper-small from
    # https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models
    WHISPER=/path/to/sherpa-onnx-whisper-small python3 tools/qa_asr.py
"""
import json, os, re, subprocess, sys, unicodedata
from pathlib import Path
import numpy as np, soundfile as sf, sherpa_onnx
sys.path.insert(0, str(Path(__file__).parent))
from render import ROOT, CACHE, clip_id, SR

W = Path(os.environ.get("WHISPER", ROOT / "tools" / "models" / "sherpa-onnx-whisper-small"))
NUM = {"0": "zero", "1": "un", "2": "deux", "3": "trois", "6": "six", "10": "dix"}
NUM_EN = {"1": "one", "2": "two", "3": "three", "5": "five", "6": "six"}

def norm(s, lang):
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = re.sub(r"\d+", lambda m: (NUM if lang == "fr" else NUM_EN).get(m.group(), m.group()), s)
    return re.sub(r"[^a-z0-9]+", " ", s.replace("œ", "oe")).strip()

def lev(a, b):
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[-1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]

def recogniser(lang):
    return sherpa_onnx.OfflineRecognizer.from_whisper(
        encoder=str(W / "small-encoder.int8.onnx"), decoder=str(W / "small-decoder.int8.onnx"),
        tokens=str(W / "small-tokens.txt"), language=lang, task="transcribe", num_threads=2)

def main():
    lines = json.loads(subprocess.run(["node", str(ROOT / "tools" / "lines.mjs")], capture_output=True, check=True).stdout)
    only = sys.argv[1] if len(sys.argv) > 1 else None
    out = []
    for lang, voices in (("fr", ("a", "b")), ("en", ("en",))):
        if only and only != lang:
            continue
        rec = recogniser(lang)
        todo = [l for l in lines if l["voice"] in voices]
        for i, l in enumerate(todo):
            raw = CACHE / "raw" / f"{clip_id(l['voice'], l['say'])}.wav"
            if not raw.exists():
                continue
            a, _ = sf.read(raw, dtype="float32")
            n = int(len(a) * 16000 / SR)
            a16 = np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a).astype(np.float32)
            a16 = np.concatenate([np.zeros(4000, np.float32), a16 / max(1e-6, float(np.abs(a16).max())) * 0.8, np.zeros(4000, np.float32)])
            st = rec.create_stream(); st.set_option("max_tokens_per_second", "30"); st.accept_waveform(16000, a16); rec.decode_stream(st)
            heard, want = norm(st.result.text, lang), norm(l["say"], lang)
            score = 1 - lev(heard, want) / max(len(heard), len(want), 1)
            out.append({"voice": l["voice"], "say": l["say"], "heard": st.result.text.strip(), "score": round(score, 2), "secs": round(len(a) / SR, 2)})
            if i % 50 == 0:
                print(f"  {lang} {i + 1}/{len(todo)}", flush=True)
    out.sort(key=lambda r: r["score"])
    (CACHE / "qa.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    flagged = [r for r in out if r["score"] < 0.8]
    print(f"{len(out)} clips checked, {len(flagged)} below 0.80")
    for r in flagged:
        print(f"  {r['score']:.2f} [{r['voice']}] {r['say']!r} -> heard {r['heard']!r} ({r['secs']} s)")

if __name__ == "__main__":
    main()
