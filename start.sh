#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  python3 -m venv .venv
fi
if [ ! -f .venv/installed-0.1.0 ] || [ backend/requirements.txt -nt .venv/installed-0.1.0 ]; then
  .venv/bin/python -m pip install -r backend/requirements.txt
  touch .venv/installed-0.1.0
fi
exec .venv/bin/python start.py "$@"
