#!/usr/bin/env bash
# =============================================================================
# DIJAGNOSTIKA — pokreni na računaru gdje nešto ne radi, pa pošalji ispis.
#
#   wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/diagnose.sh"
#
# Ne mijenja ništa. Samo čita stanje i na kraju sam napravi testni poziv
# (bez telefona) da vidi da li AI uopšte proizvodi zvuk.
# =============================================================================
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ"

line() { printf '\n──────── %s ────────\n' "$1"; }

line "1) VERZIJE"
echo "node:     $(node -v 2>/dev/null || echo 'NEMA')"
echo "asterisk: $(asterisk -V 2>/dev/null | head -1 || echo 'NEMA')"
echo "wsl:      $(uname -r)"

line "2) PORTIVI (5160 SIP, 8090 ARI, 4001 gateway, 3007 panel)"
ss -lntup 2>/dev/null | grep -E ":5160|:8090|:4001|:3007" | awk '{print $1, $5, $7}' | head -8 || echo "ss nije dostupan"

line "3) GATEWAY"
curl -s -m 3 http://127.0.0.1:4001/api/health || echo "gateway NE odgovara"
echo

line "4) .ENV — koje su tajne postavljene (samo imena, bez vrijednosti)"
for k in GEMINI_API_KEY ARI_PASSWORD DASHBOARD_PASSWORD GEMINI_LIVE_MODEL AUDIO_HALF_DUPLEX; do
  v="$(grep -E "^${k}=.+" .env 2>/dev/null | head -1)"
  if [ -n "$v" ]; then echo "  $k = postavljeno"; else echo "  $k = PRAZNO/NEMA"; fi
done

line "5) GEMINI KLJUČ — oblik (stvarna provjera je u sekciji 9)"
KEY="$(grep -E '^GEMINI_API_KEY=' .env 2>/dev/null | cut -d= -f2- | tr -d '')"
if [ -z "$KEY" ]; then
  echo "  ključ nije upisan u .env"
elif [ "${KEY:0:4}" = "AIza" ] && [ ${#KEY} -ge 35 ]; then
  echo "  ključ izgleda ispravno (AIza…, ${#KEY} znakova)"
  echo "  napomena: Google odbija 'list models' za ovaj tip ključa — to NIJE greška."
  echo "  Radi li ključ stvarno, vidi sekciju 9 (snimka govora AI)."
else
  echo "  ključ je neobičnog oblika (${#KEY} znakova) — provjeri da je cijeli prekopiran"
fi

line "6) ASTERISK"
AST="asterisk -C $PROJ/.runtime/asterisk.conf"
$AST -rx "core show version" 2>/dev/null | head -1 || echo "  Asterisk ne odgovara na CLI"
$AST -rx "ari show status" 2>/dev/null | head -4
$AST -rx "pjsip show endpoints" 2>/dev/null | grep -E "Endpoint:" | head -5

line "6b) DA LI JE GEMINI KLJUČ ODBIJEN"
if grep -q "API key not valid" .runtime/gateway.log 2>/dev/null; then
  echo "  ✗ KLJUČ JE ODBAČEN (API key not valid)"
  echo "    Znači: poziv se spaja, ali AI ne može da govori. Nije problem u telefonu ni u mreži."
  echo "    Rješenje: napravi novi ključ na https://aistudio.google.com/apikey"
  echo "              i zamijeni GEMINI_API_KEY u .env, pa restartuj gateway."
else
  echo "  ✓ nema odbijenih ključeva u logu"
fi

line "7) ZADNJI POZIVI IZ GATEWAY LOGA"
grep -E "Poziv|audio paket|Gemini|GREŠKA|greška|NIJE STIGAO" .runtime/gateway.log 2>/dev/null | tail -22 || echo "  nema loga"

line "8) TEST BEZ TELEFONA — da li AI proizvodi zvuk"
echo "  (traje do 40 s, podiže poziv na 600 i sluša prvi glas)"
timeout 70 bash scripts/test-latency.sh 2>&1 | grep -E "PRVI GLAS|GREŠKA|Nema|nije|error" | head -6 || echo "  test nije dao rezultat"

line "9) ZADNJA SNIMKA — koliko je AI zapravo izgovorila"
LAST=$(ls -t .runtime/recordings/*-out.wav 2>/dev/null | head -1)
if [ -n "${LAST:-}" ]; then
  echo "  fajl: $LAST"
  bash scripts/analyze-recording.sh "$LAST" 2>&1 | grep -E "trajanje|udio tišine|prekida|najjači" | head -5
else
  echo "  nema snimki — uključi AUDIO_RECORD_CALLS=1 u .env i ponovi poziv"
fi

line "KRAJ"
echo "Pošalji cijeli ovaj ispis — iz njega se vidi tačno gdje zastoj nastaje."
