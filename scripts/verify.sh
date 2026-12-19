#!/usr/bin/env bash
# =============================================================================
# PROVJERA SISTEMA — sve što se MOŽE potvrditi bez Gemini ključa.
#
#   wsl bash -lc "cd /mnt/c/giga-ai-call-agent && bash scripts/verify.sh"
#
# Za svaku stavku: ✓ radi  /  ✗ ne radi  /  – nije primjenjivo
# Jedina stavka koja traži ključ je "Gemini glas" (na kraju).
# =============================================================================
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ"

OK=0; BAD=0
ok()   { printf '  ✓ %s\n' "$1"; OK=$((OK+1)); }
bad()  { printf '  ✗ %s\n' "$1"; BAD=$((BAD+1)); }
note() { printf '  – %s\n' "$1"; }

echo "══════════ PROVJERA SISTEMA ══════════"

# 1) Programi
echo
echo "1) PROGRAMI"
command -v node >/dev/null && ok "Node $(node -v)" || bad "Node nije instaliran"
command -v asterisk >/dev/null && ok "Asterisk $(asterisk -V 2>/dev/null | head -1 | cut -d' ' -f2)" || bad "Asterisk nije instaliran"

# 2) Gateway
echo
echo "2) GATEWAY"
H=$(curl -s -m 4 http://127.0.0.1:4001/api/health 2>/dev/null)
if [ -n "$H" ]; then ok "Gateway odgovara (port 4001)"; else bad "Gateway ne odgovara — bash scripts/gateway-start.sh"; fi

# 3) Asterisk + ARI + SIP
echo
echo "3) ASTERISK / ARI / SIP"
AST="asterisk -C $PROJ/.runtime/asterisk.conf"
if $AST -rx "core show version" >/dev/null 2>&1; then
  ok "Asterisk CLI odgovara"
  $AST -rx "ari show status" 2>/dev/null | grep -q "Enabled: Yes" && ok "ARI uključen" || bad "ARI nije uključen"
  REG=$($AST -rx "pjsip show endpoints" 2>/dev/null | grep -cE "Not in use|In use|Unavailable")
  [ "$REG" -gt 0 ] && ok "SIP ekstenzije učitane ($REG)" || bad "SIP ekstenzije nisu učitane"
  INUSE=$($AST -rx "pjsip show endpoints" 2>/dev/null | grep -cE "Not in use|In use")
  [ "$INUSE" -gt 0 ] && ok "MicroSIP registrovan ($INUSE ekstenzija spremno)" || note "nijedan softphone nije registrovan (upali MicroSIP)"
else
  bad "Asterisk ne odgovara — bash scripts/ast-start.sh"
fi

# 4) Baza i sadržaj
echo
echo "4) BAZA"
DBF="${DB_PATH:-./data/giga-voice.db}"
if [ -f "$DBF" ]; then
  ok "baza postoji ($(du -h "$DBF" | cut -f1)) — $DBF"
  P=$(curl -s -m 4 http://127.0.0.1:4001/api/status 2>/dev/null | sed -n 's/.*"products":\([0-9]*\).*/\1/p' | head -1)
  [ "${P:-0}" -gt 100 ] && ok "katalog: $P proizvoda" || bad "katalog prazan — bash scripts/sync-catalog.sh"
else
  bad "baza ne postoji — bash scripts/sync-catalog.sh"
fi
R=$(curl -s -m 4 http://127.0.0.1:4001/api/rules 2>/dev/null | grep -o '"id":' | wc -l)
[ "$R" -gt 0 ] && ok "pravila: $R" || bad "nema pravila — bash scripts/seed-rules.sh"

# 5) Audio put kroz Asterisk (bez ključa)
echo
echo "5) AUDIO PUT (bez Gemini)"
if timeout 60 bash scripts/selftest-media.sh 2>&1 | grep -q "AUDIO PUT RADI"; then
  ok "zvuk prolazi kroz Asterisk u oba smjera"
else
  bad "audio put ne radi — provjeri .runtime/asterisk-console.log"
fi

# 6) Gemini
echo
echo "6) GEMINI (jedino što traži važeći ključ)"
GERR=$(curl -s -m 4 http://127.0.0.1:4001/api/status 2>/dev/null | sed -n 's/.*"lastError":"\([^"]*\)".*//p' | head -1)
if [ -n "${GERR:-}" ]; then
  bad "AI ne može govoriti — Google vraća: $GERR"
else
  KEY_LEN=$(grep -E '^GEMINI_API_KEY=' .env 2>/dev/null | cut -d= -f2- | tr -d '\r' | wc -c)
  if [ "$KEY_LEN" -gt 30 ]; then note "ključ upisan, ali valjanost se vidi tek na pozivu"; else bad "ključ nije upisan u .env"; fi
fi

echo
echo "══════════════════════════════════════"
echo "  radi: $OK   ne radi: $BAD"
if [ "$BAD" -eq 0 ]; then
  echo "  SVE JE U REDU."
else
  echo "  Vidi ✗ stavke gore — svaka ima komandu za popravku."
fi
