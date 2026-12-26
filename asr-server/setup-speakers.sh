#!/usr/bin/env bash
# Downloads the two models that tell speakers apart (about 35 MB).
set -euo pipefail
cd "$(dirname "$0")"
releases=https://github.com/k2-fsa/sherpa-onnx/releases/download
target=${SPEAKER_MODEL_DIR:-models/speakers}
mkdir -p "$target"

# pyannote segmentation 3.0, MIT
curl -fL "$releases/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2" |
  tar xjO sherpa-onnx-pyannote-segmentation-3-0/model.onnx > "$target/segmentation.onnx"
# 3D-Speaker CAM++, Apache 2.0
curl -fL -o "$target/embedding.onnx" \
  "$releases/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx"

cd "$target"
sha256sum -c - <<'SUMS'
220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079  segmentation.onnx
53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b  embedding.onnx
SUMS
echo "Ready."
