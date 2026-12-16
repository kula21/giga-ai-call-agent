#!/usr/bin/env bash
# Test: alat vraca dimenzije, boje, materijal i dostupnost za svaki proizvod.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-specs.ts "$@"
