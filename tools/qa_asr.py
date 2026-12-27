#!/usr/bin/env python3
"""Listens to every rendered clip with a speech recogniser and flags the ones it mishears.

This is the automatic stand-in for a listen-through: a clip the recogniser cannot match to
its text may be mispronounced or garbled. Very short fragments are often misheard even when
they sound fine, so treat the list as "worth a listen", not as a list of faults.

    pip install sherpa-onnx          # once
    # download and unpack sherpa-onnx-whisper-small from
    # https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models
    WHISPER=/path/to/sherpa-onnx-whisper-small python3 tools/qa_asr.py            # check every clip
    WHISPER=/path/to/sherpa-onnx-whisper-small python3 tools/qa_asr.py --improve  # re-record the misheard French clips
    python3 tools/render.py                                                       # repack after --improve
"""
import json, os, re, subprocess, sys, unicodedata
from pathlib import Path
import numpy as np, soundfile as sf, sherpa_onnx
sys.path.insert(0, str(Path(__file__).parent))
from render import ROOT, CACHE, clip_id, SR

W = Path(os.environ.get("WHISPER", ROOT / "tools" / "models" / "sherpa-onnx-whisper-small"))
UNITS = "zero un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize".split()
TENS = {2: "vingt", 3: "trente", 4: "quarante", 5: "cinquante", 6: "soixante"}
def words(n):                                          # French number words, 0 to 9999
    if n < 17: return UNITS[n]
    if n < 20: return "dix " + UNITS[n - 10]
    if n < 70: return TENS[n // 10] + ("" if n % 10 == 0 else " et un" if n % 10 == 1 else " " + UNITS[n % 10])
    if n < 80: return "soixante " + ("et onze" if n == 71 else words(n - 60))
    if n < 100: return "quatre vingts" if n == 80 else "quatre vingt " + words(n - 80)
    if n < 1000: h, r = divmod(n, 100); return ("" if h == 1 else UNITS[h] + " ") + "cent" + ("s" if h > 1 and not r else "") + (" " + words(r) if r else "")
    k, r = divmod(n, 1000); return ("" if k == 1 else words(k) + " ") + "mille" + (" " + words(r) if r else "")
NUM_EN = {"1": "one", "2": "two", "3": "three", "5": "five", "6": "six"}

def norm(s, lang):
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = s.replace("₂", "2")
    s = re.sub(r"(\d+),(\d+)\s*(€|euros?)", r"\1 euros \2", s)
    s = re.sub(r"(\d+)\s*h\s*30\b", r"\1 heures et demie", s)
    s = re.sub(r"(\d+)\s*h\b", r"\1 heures", s)
    s = re.sub(r"\d+", lambda m: (words(int(m.group())) if int(m.group()) < 10000 else m.group()) if lang == "fr" else NUM_EN.get(m.group(), m.group()), s)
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

def hear(rec, a):
    n = int(len(a) * 16000 / SR)
    a16 = np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a).astype(np.float32)
    a16 = np.concatenate([np.zeros(4000, np.float32), a16 / max(1e-6, float(np.abs(a16).max())) * 0.8, np.zeros(4000, np.float32)])
    st = rec.create_stream(); st.set_option("max_tokens_per_second", "30"); st.accept_waveform(16000, a16); rec.decode_stream(st)
    return st.result.text.strip()

def score(heard, want, lang):
    h, w = norm(heard, lang), norm(want, lang)
    return 1 - lev(h, w) / max(len(h), len(w), 1)

def improve(tries=8, below=0.9):
    """The French voices vary a little on every synthesis. For each French clip the recogniser
    misheard, record it again up to `tries` times and keep the take it understands best."""
    import render
    qa = json.loads((CACHE / "qa.json").read_text())
    rec = recogniser("fr")
    todo = [r for r in qa if r["voice"] != "en" and r["score"] < below]
    print(f"{len(todo)} French clips below {below}", flush=True)
    better = 0
    for r in todo:
        cid = clip_id(r["voice"], r["say"])
        best, best_a, heard = r["score"], None, r["heard"]
        for _ in range(tries):
            if best >= 0.95:
                break
            a = render.synth(r["voice"], r["say"])
            h = hear(rec, a)
            s = score(h, r["say"], "fr")
            if s > best + 0.01:
                best, best_a, heard = s, a, h
        if best_a is not None:
            sf.write(CACHE / "raw" / f"{cid}.wav", best_a, SR, subtype="FLOAT")
            (CACHE / "enc" / f"{cid}.ogg").unlink(missing_ok=True)
            better += 1
        print(f"  {r['score']:.2f} -> {best:.2f} [{r['voice']}] {r['say']!r} heard {heard!r}", flush=True)
        r["score"], r["heard"] = round(best, 2), heard
    qa.sort(key=lambda r: r["score"])
    (CACHE / "qa.json").write_text(json.dumps(qa, ensure_ascii=False, indent=1))
    print(f"{better} clips replaced with a clearer take. Now run: python3 tools/render.py")

def main():
    if "--improve" in sys.argv:
        return improve(tries=int(os.environ.get("TRIES", "8")))
    lines = json.loads(subprocess.run(["node", str(ROOT / "tools" / "lines.mjs")], capture_output=True, check=True).stdout)
    if os.environ.get("PACK"):                                      # check one lesson's clips only, e.g. PACK=f5
        lines = [l for l in lines if l["pack"] == os.environ["PACK"]]
    only = sys.argv[1] if len(sys.argv) > 1 else None      # "fr" or "en" to check one language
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
            heard = hear(rec, a)
            out.append({"voice": l["voice"], "say": l["say"], "heard": heard, "score": round(score(heard, l["say"], lang), 2), "secs": round(len(a) / SR, 2)})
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
