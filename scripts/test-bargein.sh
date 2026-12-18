#!/usr/bin/env bash
# Dokazuje da asistentica ućuti kad je kupac prekine (bez Gemini-jevog signala).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-bargein.ts "$@"
