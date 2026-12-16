#!/usr/bin/env bash
# Ručna sinhronizacija javnog kataloga giga.ba u lokalnu bazu.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ/gateway"
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=../.env src/cli/sync-catalog.ts
