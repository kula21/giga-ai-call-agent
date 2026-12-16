#!/usr/bin/env bash
# Provjera alata koje AI koristi (pretraga kataloga, dostava, reklamacije, transfer).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ/gateway"
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=../.env src/cli/selftest-tools.ts
