#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
if [ -x "$PWD/.local/node/bin/node" ]; then
    export PATH="$PWD/.local/node/bin:$PATH"
fi
export ATLAS_API="http://127.0.0.1:${ATLAS_PORT:-8000}"
(
    cd frontend
    if [ ! -x node_modules/.bin/vite ]; then
        npm ci --ignore-scripts --no-audit --no-fund
    fi
    npm run build
)
echo "FORIatlas: $ATLAS_API"
exec python3 backend/app/server.py
