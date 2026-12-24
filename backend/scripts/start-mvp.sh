#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
if [ ! -x .venv/bin/uvicorn ]; then
  python3 -m venv .venv
  .venv/bin/python -m pip install -r backend/requirements.txt
fi
(cd frontend; npm ci --no-audit --no-fund; ATLAS_API=/ npm run build)
export DEMO_MODE="${DEMO_MODE:-true}"
export ATLAS_AI_PROVIDER="${ATLAS_AI_PROVIDER:-rules}"
exec .venv/bin/uvicorn mvp:app --app-dir backend/app --host 127.0.0.1 --port "${PORT:-8000}" --no-access-log
