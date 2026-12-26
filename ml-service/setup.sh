#!/usr/bin/env bash
# Installs the Python packages and downloads SenseVoiceSmall (about 1 GB; only
# the 240 MB int8 model is kept).
set -euo pipefail
cd "$(dirname "$0")"
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt
if [ ! -f models/sense-voice/model.int8.onnx ]; then
  name=sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17
  rm -rf models/sense-voice.part
  mkdir -p models/sense-voice.part
  curl -fL "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$name.tar.bz2" |
    tar xj --strip-components=1 -C models/sense-voice.part \
      "$name/model.int8.onnx" "$name/tokens.txt" "$name/LICENSE" "$name/README.md"
  mv models/sense-voice.part models/sense-voice
fi
echo "Ready. Start it with ml-service/start.sh"
