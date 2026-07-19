#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

PYTHON_BIN="$(command -v python3.13 || command -v python3.12 || command -v python3.11 || command -v python3)"

if [ ! -d .venv ]; then
  "$PYTHON_BIN" -m venv .venv
  ./.venv/bin/pip install -q -r requirements.txt -r requirements-dev.txt
fi

./.venv/bin/ruff format .
