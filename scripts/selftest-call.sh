#!/usr/bin/env bash
# Provjera kompletnog pozivnog toka kroz gateway (bez softphone-a).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ/gateway"
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=../.env src/cli/selftest-call.ts
