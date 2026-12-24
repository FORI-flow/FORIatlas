#!/bin/sh
# Local-only, isolated database. Never uses production DATABASE_URL.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p .local
if [ -z "${ATLAS_PYTHON:-}" ]; then
  if [ ! -x .venv/bin/python ]; then
    python3 -m venv .venv
    .venv/bin/python -m pip install -r backend/requirements.txt
  fi
  ATLAS_PYTHON="$PWD/.venv/bin/python"
fi
if [ -z "${NODE_BINARY:-}" ]; then NODE_BINARY="$(command -v node)"; fi
if [ ! -d frontend/node_modules ]; then (cd frontend && npm ci --no-audit --no-fund); fi
(cd frontend; "$NODE_BINARY" node_modules/typescript/bin/tsc --noEmit; ATLAS_API=/ "$NODE_BINARY" node_modules/vite/bin/vite.js build)
if [ ! -f .local/campaign-session-secret ]; then
  (umask 077; "$ATLAS_PYTHON" -c 'import secrets; print(secrets.token_hex(32))' > .local/campaign-session-secret)
fi
unset DATABASE_URL CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
export SESSION_SECRET="$(cat .local/campaign-session-secret)"
export ATLAS_DB="$PWD/.local/campaign-dev.sqlite3"
export DEMO_MODE=true
export PORT="${PORT:-18127}"
export BASE_URL="http://127.0.0.1:$PORT"
export ATLAS_AI_PROVIDER="${ATLAS_AI_PROVIDER:-rules}"
case "$ATLAS_AI_PROVIDER" in rules|ollama) ;; *) echo "Local script permits only rules or Ollama" >&2; exit 1 ;; esac
export ATLAS_AI_DAILY_LIMIT="${ATLAS_AI_DAILY_LIMIT:-20}" ATLAS_AI_SESSION_LIMIT="${ATLAS_AI_SESSION_LIMIT:-5}"
exec "$ATLAS_PYTHON" -m uvicorn mvp:app --app-dir backend/app --host 127.0.0.1 --port "$PORT" --no-access-log
