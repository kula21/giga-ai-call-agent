#!/usr/bin/env bash
# Kratak pregled stanja: Asterisk, gateway, SIP ekstenzije, katalog.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
PORT="${GATEWAY_HTTP_PORT:-4001}"

echo "──────── GIGA AI VOICE — status ────────"

if asterisk -C "$PROJ/.runtime/asterisk.conf" -rx "core show version" >/dev/null 2>&1; then
  echo "Asterisk:  RADI ($(asterisk -C "$PROJ/.runtime/asterisk.conf" -rx "core show version" | head -1 | cut -d' ' -f2))"
  asterisk -C "$PROJ/.runtime/asterisk.conf" -rx "pjsip show endpoints" 2>/dev/null \
    | grep -E "^ +Endpoint: +[0-9]+/" | sed 's/^/           /'
else
  echo "Asterisk:  NE RADI  (bash scripts/ast-start.sh)"
fi

if curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
  echo "Gateway:   RADI   http://127.0.0.1:$PORT"
else
  echo "Gateway:   NE RADI (bash scripts/gateway-start.sh)"
fi

curl -sf "http://127.0.0.1:$PORT/api/status" 2>/dev/null | python3 -c '
import sys, json
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
c = d["catalog"]
g = d["gemini"]
print(f"Katalog:   {c[\"products\"]} proizvoda, {c[\"categories\"]} kategorija")
print(f"Gemini:    {\"kljuc postavljen\" if g[\"configured\"] else \"BEZ KLJUCA (echo rezim)\"} · model {g[\"model\"]}")
print(f"Pozivi:    {len(d[\"calls\"][\"active\"])} aktivnih · {d[\"calls\"][\"total\"]} ukupno")
' 2>/dev/null

echo "────────────────────────────────────────"
