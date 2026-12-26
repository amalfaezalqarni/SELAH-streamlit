#!/usr/bin/env bash
# Listens on this machine only; the app's server is the only client.
set -euo pipefail
cd "$(dirname "$0")"
exec .venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port "${ML_PORT:-8092}"
