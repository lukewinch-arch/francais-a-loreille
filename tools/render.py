#!/usr/bin/env python3
"""Render every spoken line of the course into audio packs.

What it does, in order:
  1. Asks the lesson engine (tools/lines.mjs) for every line the course can speak.
  2. Synthesises each line that is not already in the local cache:
       narrator (English)   -> Kokoro, voice bf_emma (Emma)
       Luke's answers (a)   -> Piper fr_FR-upmc-medium, speaker 1 (Pierre)
       other person (b)     -> Piper fr_FR-upmc-medium, speaker 0 (Jessica)
  3. Trims silence, sets one loudness gain per voice, encodes each clip as Opus.
  4. Packs the clips into one file per lesson (audio/<lesson>.<hash>.pack) and
     writes audio/manifest.json, which tells the app where each clip sits.

Run it from the repo root:
    bash tools/get_models.sh          # once: downloads the voice models (~430 MB)
    python3 tools/render.py           # renders only lines that changed

Only changed lines are re-rendered: clips are cached in tools/.cache (not committed),
and a fresh checkout refills that cache from the packs already in audio/.
"""
import hashlib, io, json, os, subprocess, sys, time, wave
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
MODELS = Path(os.environ.get("TTS_MODELS", ROOT / "tools" / "models"))
CACHE = ROOT / "tools" / ".cache"
AUDIO = ROOT / "audio"
SR = 24000
TARGET_RMS = 0.10        # about -20 dBFS while speaking
PEAK = 0.89

# Changing a spec re-renders every clip for that voice.
VOICES = {
    "en": "kokoro:bf_emma:speed=1.0:en-gb",
    "a": "piper:fr_FR-upmc-medium:speaker=1:length=1.05",
    "b": "piper:fr_FR-upmc-medium:speaker=0:length=1.05",
}
NAMES = {"en": "Emma", "a": "Pierre", "b": "Jessica"}


def clip_id(voice, say):
    return hashlib.sha1(f"{VOICES[voice]}|{say}".encode()).hexdigest()[:16]


# ---------- synthesis ----------
_kokoro = _piper = None


def synth(voice, say):
    """Returns mono float32 audio at 24 kHz."""
    global _kokoro, _piper
    if voice == "en":
        if _kokoro is None:
            from kokoro_onnx import Kokoro
            _kokoro = Kokoro(str(MODELS / "kokoro.onnx"), str(MODELS / "voices.bin"))
        audio, sr = _kokoro.create(say, voice="bf_emma", speed=1.0, lang="en-gb")
        audio = np.asarray(audio, dtype=np.float32)
    else:
        from piper import PiperVoice, SynthesisConfig
        if _piper is None:
            _piper = PiperVoice.load(str(MODELS / "vits-piper-fr_FR-upmc-medium" / "fr_FR-upmc-medium.onnx"))
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            _piper.synthesize_wav(say, w, syn_config=SynthesisConfig(speaker_id=1 if voice == "a" else 0, length_scale=1.05))
        buf.seek(0)
        audio, sr = sf.read(buf, dtype="float32")
    if sr != SR:
        n = int(round(len(audio) * SR / sr))
        audio = np.interp(np.linspace(0, len(audio) - 1, n), np.arange(len(audio)), audio).astype(np.float32)
    return trim(audio)


def save(path, a):
    """Writes a take in one move, so a second render never reads half a file."""
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    sf.write(tmp, a, SR, subtype="FLOAT", format="WAV")
    os.replace(tmp, path)


def trim(a, lead=0.04, tail=0.09):
    """Cuts silence to a short margin at each end, with brief fades so nothing clicks."""
    peak = float(np.abs(a).max()) or 1.0
    loud = np.flatnonzero(np.abs(a) > 0.012 * peak)
    if len(loud) == 0:
        return a
    start = max(0, loud[0] - int(lead * SR))
    end = min(len(a), loud[-1] + int(tail * SR))
    a = a[start:end].copy()
    fi, fo = int(0.005 * SR), int(0.02 * SR)
    a[:fi] *= np.linspace(0, 1, fi)
    a[-fo:] *= np.linspace(1, 0, fo)
    return a


def active_rms(clips):
    """RMS over the frames where someone is speaking, across a whole voice."""
    frames = []
    n = int(0.05 * SR)
    for a in clips:
        for i in range(0, len(a) - n, n):
            frames.append(float(np.sqrt(np.mean(a[i:i + n] ** 2))))
    f = np.array(frames)
    f = f[f > 0.1 * np.percentile(f, 95)]
    return float(np.sqrt(np.mean(f ** 2)))


def encode(a, path):
    pcm = (np.clip(a, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "pipe:0",
                    "-c:a", "libopus", "-b:a", "32k", "-application", "audio", "-f", "ogg", str(path)],
                   input=pcm, check=True)


# ---------- main ----------
def main():
    regain = "--regain" in sys.argv
    lines = json.loads(subprocess.run(["node", str(ROOT / "tools" / "lines.mjs")], capture_output=True, check=True).stdout)
    (CACHE / "raw").mkdir(parents=True, exist_ok=True)
    (CACHE / "enc").mkdir(parents=True, exist_ok=True)
    old = json.loads((AUDIO / "manifest.json").read_text()) if (AUDIO / "manifest.json").exists() else None
    same_voices = bool(old) and old.get("voices") == VOICES

    # A fresh checkout has packs but no cache: refill the encoded cache from the packs.
    samples = {}
    if same_voices:
        blobs = {}
        for key, (pack, off, length, n) in old["clips"].items():
            voice, say = key.split("|", 1)
            cid = clip_id(voice, say)
            samples[cid] = n
            enc = CACHE / "enc" / f"{cid}.ogg"
            if not enc.exists() and not (CACHE / "raw" / f"{cid}.wav").exists():   # a raw take with no encoding is waiting to be encoded
                if pack not in blobs:
                    blobs[pack] = (AUDIO / old["packs"][pack]["file"]).read_bytes()
                enc.write_bytes(blobs[pack][off:off + length])

    todo = [l for l in lines if not (CACHE / "enc" / f"{clip_id(l['voice'], l['say'])}.ogg").exists()
            and not (CACHE / "raw" / f"{clip_id(l['voice'], l['say'])}.wav").exists()]
    print(f"{len(lines)} lines, {len(todo)} to synthesise", flush=True)
    t0 = time.time()
    for i, l in enumerate(sorted(todo, key=lambda l: l["voice"])):
        raw = CACHE / "raw" / f"{clip_id(l['voice'], l['say'])}.wav"
        if raw.exists():                                   # another render is sharing the work
            continue
        save(raw, synth(l["voice"], l["say"]))
        if i % 20 == 0:
            print(f"  synth {i + 1}/{len(todo)}  {time.time() - t0:.0f}s  [{l['voice']}] {l['say'][:50]}", flush=True)

    # One gain per voice keeps short fragments from coming out louder than full sentences.
    gains = dict(old["gains"]) if same_voices and not regain else {}
    for v in VOICES:
        if v in gains:
            continue
        raws = [sf.read(CACHE / "raw" / f"{clip_id(l['voice'], l['say'])}.wav", dtype="float32")[0]
                for l in lines if l["voice"] == v and (CACHE / "raw" / f"{clip_id(l['voice'], l['say'])}.wav").exists()]
        if raws:
            gains[v] = round(TARGET_RMS / active_rms(raws), 4)
    print("gains", gains, flush=True)

    for l in lines:
        cid = clip_id(l["voice"], l["say"])
        enc, raw = CACHE / "enc" / f"{cid}.ogg", CACHE / "raw" / f"{cid}.wav"
        if raw.exists() and (regain or not enc.exists()):
            a, _ = sf.read(raw, dtype="float32")
            a = a * gains[l["voice"]]
            peak = float(np.abs(a).max())
            if peak > PEAK:
                a *= PEAK / peak
            encode(a, enc)
            samples[cid] = len(a)
        elif enc.exists() and cid not in samples:             # cached from a line that was dropped and has come back
            pcm = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(enc), "-f", "s16le", "-ar", str(SR), "-ac", "1", "pipe:1"],
                                 capture_output=True, check=True).stdout
            samples[cid] = len(pcm) // 2

    # Packs: one file per lesson, plus the shared narrator lines.
    AUDIO.mkdir(exist_ok=True)
    packs, clips, keep = {}, {}, set()
    for name in sorted({l["pack"] for l in lines}):
        blob, pos = bytearray(), 0
        for l in sorted((l for l in lines if l["pack"] == name), key=lambda l: l["key"]):
            cid = clip_id(l["voice"], l["say"])
            data = (CACHE / "enc" / f"{cid}.ogg").read_bytes()
            clips[l["key"]] = [name, pos, len(data), samples[cid]]
            blob += data
            pos += len(data)
        fname = f"{name}.{hashlib.sha1(blob).hexdigest()[:10]}.pack"
        (AUDIO / fname).write_bytes(blob)
        packs[name] = {"file": fname, "bytes": len(blob)}
        keep.add(fname)
    for f in AUDIO.glob("*.pack"):
        if f.name not in keep:
            f.unlink()
    manifest = {"sr": SR, "codec": "opus", "voices": VOICES, "names": NAMES, "gains": gains, "packs": packs, "clips": clips}
    (AUDIO / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")))
    secs = sum(c[3] for c in clips.values()) / SR
    size = sum(p["bytes"] for p in packs.values())
    print(f"done: {len(clips)} clips, {secs / 60:.1f} min of speech, {size / 1e6:.1f} MB in {len(packs)} packs", flush=True)


if __name__ == "__main__":
    main()
