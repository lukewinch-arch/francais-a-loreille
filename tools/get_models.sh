#!/usr/bin/env bash
# Downloads the voice models that tools/render.py needs (about 430 MB) into tools/models.
# The models are not committed to the repo. Run once from the repo root: bash tools/get_models.sh
set -euo pipefail
mkdir -p tools/models && cd tools/models
pip install --break-system-packages -q kokoro-onnx piper-tts soundfile numpy
# English narrator (Kokoro v1.0)
[ -f kokoro.onnx ] || curl -L -o kokoro.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
[ -f voices.bin ]  || curl -L -o voices.bin  https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
# French voices (Piper upmc: speaker 0 = Jessica, speaker 1 = Pierre)
[ -d vits-piper-fr_FR-upmc-medium ] || curl -L https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-fr_FR-upmc-medium.tar.bz2 | tar xj
echo "Models ready in tools/models"
