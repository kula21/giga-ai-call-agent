#!/usr/bin/env bash
# Ubaci/osvježi početna pravila za AI asistenticu.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/seed-rules.ts "$@"
