#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
export PYTHONPATH="${ROOT}/backend"
PY_BIN="${ROOT}/.venv/bin/python"
if [ ! -x "$PY_BIN" ]; then PY_BIN="python3"; fi
exec "$PY_BIN" -m app.launcher
