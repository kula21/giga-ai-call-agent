#!/usr/bin/env bash
# Provjera SIP preko WebSocketa (telefon u browseru registruje se na Asterisk).
set -euo pipefail
cd "$(dirname "$0")/../dashboard"
exec node --no-warnings=ExperimentalWarning scripts/test-webrtc.cjs "$@"
