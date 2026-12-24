#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
export OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NUM_PARALLEL=1 OLLAMA_NO_CLOUD=1
if [ -x .local/ollama/ollama ]; then
    export OLLAMA_MODELS="$PWD/.local/ollama/models"
    exec .local/ollama/ollama "$@"
fi
exec ollama "$@"
