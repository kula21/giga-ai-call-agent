#!/usr/bin/env bash
# Test: ukupna cijena mora doci iz alata izracunaj_ukupno (sa popustom).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-total.ts "$@"
