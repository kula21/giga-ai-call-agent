#!/usr/bin/env bash
# Matrica: koji model / jezik najbolje razumije bosanski preko telefona.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-asr-matrix.ts "$@"
