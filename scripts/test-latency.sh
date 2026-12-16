#!/usr/bin/env bash
# Mjeri koliko ms od javljanja do prvog glasa asistentice (pravi poziv kroz Asterisk).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-latency.ts "$@"
