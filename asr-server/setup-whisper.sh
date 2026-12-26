#!/usr/bin/env bash
# Downloads Whisper large-v3-turbo (about 1 GB) for ASR_ENGINE=whisper.
set -euo pipefail
cd "$(dirname "$0")"
if [ -f models/whisper/turbo-encoder.int8.onnx ]; then
  echo "Whisper is already downloaded."
  exit 0
fi
rm -rf models/whisper.part
mkdir -p models/whisper.part
curl -fL https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-turbo.tar.bz2 |
  tar xj --strip-components=1 -C models/whisper.part
mv models/whisper.part models/whisper
echo "Ready. Set ASR_ENGINE=whisper."
