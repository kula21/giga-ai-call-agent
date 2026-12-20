#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ"

echo "════════ PROVJERA KLJUČA ════════"

if [ -f .env.txt ]; then
  echo "  ✗ postoji .env.txt — Notepad je sačuvao pogrešno ime!"
  echo "    U Windowsu preimenuj .env.txt u .env (ili: copy .env.example .env pa ponovo upiši)"
  exit 1
fi

KEY="$(grep -E '^GEMINI_API_KEY=' .env 2>/dev/null | head -1 | cut -d= -f2- | tr -d '\r\n ')"
if [ -z "$KEY" ]; then
  echo "  ✗ GEMINI_API_KEY nema vrijednost u .env"
  exit 1
fi
case "$KEY" in
  AQ.*|AIza*) echo "  ✓ ključ upisan (${KEY:0:3}…, ${#KEY} znakova)" ;;
  *) echo "  ✗ ključ neobičnog oblika (${#KEY} znakova) — provjeri da je cijeli prekopiran" ;;
esac

ENV_T=$(stat -c %Y .env 2>/dev/null || echo 0)
GW_T=$(stat -c %Y .runtime/gateway.log 2>/dev/null || echo 0)
GW_UP=$(curl -s -m 3 http://127.0.0.1:4001/api/status 2>/dev/null | sed -n 's/.*"uptimeMs":\([0-9]*\).*/\1/p' | head -1)
if [ "${GW_UP:-0}" -gt 0 ]; then
  STARTED=$(( $(date +%s) - GW_UP / 1000 ))
  if [ "$ENV_T" -gt "$STARTED" ]; then
    echo "  ✗ gateway je pokrenut PRIJE nego što si upisao ključ — restartuj ga:"
    echo "    bash scripts/gateway-start.sh stop && bash scripts/gateway-start.sh"
  else
    echo "  ✓ gateway je pokrenut poslije izmjene .env"
  fi
else
  echo "  ✗ gateway ne odgovara na 4001 — pokreni: bash scripts/gateway-start.sh"
fi

echo -n "  … pitam Google: "
HTTP=$(curl -s -m 15 -o /tmp/gk.json -w '%{http_code}' -H "x-goog-api-key: $KEY" \
  "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1" 2>/dev/null)
echo "HTTP $HTTP"
case "$HTTP" in
  200) echo "  ✓ ključ je važeći" ;;
  400|403) echo "  ✗ ključ nije važeći — napravi novi na aistudio.google.com/apikey" ;;
  402) echo "  ✗ nalog NEMA KREDITE — dodaj sredstva na aistudio.google.com/projects" ;;
  *) echo "  ? neobičan odgovor — provjeri internet vezu" ;;
esac

ERR=$(curl -s -m 3 http://127.0.0.1:4001/api/status 2>/dev/null | sed -n 's/.*"lastError":\(null\|"[^"]*"\).*/\1/p' | head -1)
echo
case "${ERR:-null}" in
  null|"") echo "  ✓ gateway ne pamti nijednu Gemini grešku" ;;
  *) echo "  ✗ zadnja greška iz Gemini-ja: $ERR" ;;
esac

echo
echo "Ako su sve četiri ✓ — pozovi 600 i AI će govoriti."
