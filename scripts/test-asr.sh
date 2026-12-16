#!/usr/bin/env bash
# ASR test: da li model razumije nazive artikala kroz telefonski zvuk.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-asr.ts "$@"
