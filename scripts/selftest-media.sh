#!/usr/bin/env bash
# Provjera audio puta kroz Asterisk (bez softphone-a i bez Gemini ključa).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ/gateway"
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=../.env src/cli/selftest-media.ts
