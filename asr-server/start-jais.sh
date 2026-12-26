#!/usr/bin/env bash
# Serves Jais-ASR on http://127.0.0.1:8090 for the API server.
set -euo pipefail
cd "$(dirname "$0")"
exec llama.cpp/build/bin/llama-server \
  -m "models/jais/${JAIS_DECODER:-Jais-ASR-Q4_K_M.gguf}" \
  --mmproj "models/jais/${JAIS_ENCODER:-mmproj-Jais-ASR-Q6_K.gguf}" \
  --host 127.0.0.1 --port "${JAIS_PORT:-8090}" \
  -c 4096 -np 1 "$@"
