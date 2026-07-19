#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

PYTHON_BIN="$(command -v python3.13 || command -v python3.12 || command -v python3.11 || command -v python3)"

if [ ! -d .venv ]; then
  "$PYTHON_BIN" -m venv .venv
  ./.venv/bin/pip install -q -r requirements.txt
fi

PORT=8000

# Report a busy port instead of clearing it. An earlier version of this script
# killed whatever held the port, which is wrong: a second launcher then kills
# the first one's healthy server, and two launchers race until one loses with
# SIGKILL (exit 137). Whoever owns the port may be a server someone is using,
# so say what is there and let a human decide.
if leftover="$(lsof -ti :"$PORT" 2>/dev/null)"; then
  echo "dev.sh: port $PORT is already in use by PID(s): $leftover" >&2
  ps -o pid,ppid,command -p $leftover 2>/dev/null | tail -n +2 >&2 || true
  echo >&2
  echo "If that is a leftover server, stop it with:  kill $leftover" >&2
  echo "Then run this again." >&2
  exit 1
fi

# exec so this shell is replaced by uvicorn: turbo's signals then reach the
# server directly instead of killing bash and orphaning its child.
exec ./.venv/bin/uvicorn app.main:app --reload --port "$PORT"
