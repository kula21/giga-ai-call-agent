#!/usr/bin/env bash
# Podigne poziv na 600 i snimi sta AI kaze (za mjerenje kvaliteta zvuka).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-call-audio.ts "$@"
