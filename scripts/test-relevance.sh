#!/usr/bin/env bash
# Dokazuje da alat pretraži_proizvode nikada ne nudi pogrešan artikal.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-relevance.ts "$@"
