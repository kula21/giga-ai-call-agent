#!/usr/bin/env bash
# Provjera da AI tacno prenosi dostupnost (katalog + pravila).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-availability.ts "$@"
