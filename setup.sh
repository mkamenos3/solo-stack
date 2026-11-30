#!/usr/bin/env bash
# Solo Stack setup for macOS / Linux: creates .venv, installs everything, creates .env, renders a demo post.
set -euo pipefail
cd "$(dirname "$0")"
PY=$(command -v python3 || command -v python)
[ -z "$PY" ] && { echo "Python 3.10+ is required: https://www.python.org/downloads/"; exit 1; }
[ -d .venv ] || "$PY" -m venv .venv
# shellcheck disable=SC1091
source .venv/bin/activate
python solo.py setup
echo
echo "Activate the environment next time with:  source .venv/bin/activate"
