#!/usr/bin/env bash
# Mjeri kvalitet 24k->8k konverzije na stvarnom glasu Gemini.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-audio-quality.ts "$@"
