#!/usr/bin/env bash
# Test narucivanja telefonom (red podataka, tacnost zapisa).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-order.ts "$@"
