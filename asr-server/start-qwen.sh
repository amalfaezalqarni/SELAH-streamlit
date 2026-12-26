#!/usr/bin/env bash
# Serves Qwen3 on http://127.0.0.1:8091 for the API server. Extra arguments go
# to llama-server; on a GPU add: -ngl 99
set -euo pipefail
cd "$(dirname "$0")"
exec llama.cpp-qwen/build/bin/llama-server \
  -m "${QWEN_MODEL_FILE:-models/qwen/qwen3-4b.gguf}" \
  --host 127.0.0.1 --port "${QWEN_PORT:-8091}" \
  -c 16384 -np 1 -t "${QWEN_THREADS:-4}" --jinja "$@"
