#!/usr/bin/env bash
# Starts SELAH on a Mac or on Linux. The first start installs what it needs.
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f .venv/installed.txt ]; then
  for python in python3.13 python3.12 python3.14 python3.11 python3; do
    if "$python" -c 'import sys; sys.exit(not (3, 11) <= sys.version_info[:2] <= (3, 14))' 2>/dev/null; then
      break
    fi
    python=""
  done
  if [ -z "$python" ]; then
    echo "Install Python 3.13 from https://www.python.org/downloads/ and try again."
    exit 1
  fi
  "$python" -m venv .venv
  .venv/bin/python -m pip install --disable-pip-version-check -r requirements.txt
  touch .venv/installed.txt
fi
exec .venv/bin/python -m streamlit run streamlit_app.py
