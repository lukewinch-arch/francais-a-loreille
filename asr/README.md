# French listener (Voice Coach)

- `encoder.*.bin`, `decoder.*.bin`, `joiner.*.bin`, `tokens.txt`: Kroko-ASR, French community model by
  Banafo (https://huggingface.co/Banafo/Kroko-ASR), licensed CC BY-SA. Unmodified apart from being split
  into parts, taken from the sherpa-onnx release `sherpa-onnx-streaming-zipformer-fr-kroko-2025-08-06`.
- `ort.wasm.bundle.min.mjs`, `ort-wasm-simd-threaded.mjs`, `wasm.*.bin`: onnxruntime-web 1.23.2 by
  Microsoft, MIT licence.
- `files.json`: the list of parts and the model's starting-state shapes.
