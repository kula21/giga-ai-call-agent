#!/usr/bin/env bash
# Test: adresa + postanski/grad + kolicki popusti 5/7/10%.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-discount.ts "$@"
