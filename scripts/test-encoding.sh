#!/usr/bin/env bash
# Provjera da nasa slova (c/c/s/z/dj) prolaze cijeli put bez promjene.
# Pokretanje: bash scripts/test-encoding.sh
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-encoding.ts "$@"
