#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
PJSIP="$PROJ/asterisk/pjsip.conf"
OUT="$PROJ/asterisk/pjsip-3cx.conf"

die() { echo "GRESKA: $*" >&2; exit 1; }

vrednost() {
  local k="$1" v
  v="$(grep -E "^${k}=" "$PROJ/.env" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r' | sed 's/^["'\'']//; s/["'\'']$//')"
  printf '%s' "$v"
}

HOST="$(vrednost THREECX_HOST)"
PORT="$(vrednost THREECX_PORT)"; PORT="${PORT:-5060}"
EXT="$(vrednost THREECX_EXT)"
AUTHID="$(vrednost THREECX_AUTHID)"; AUTHID="${AUTHID:-$EXT}"
PASS="$(vrednost THREECX_PASS)"

[ -n "$HOST" ] || die "THREECX_HOST nije upisan u .env (npr. giga.3cx.hr)"
[ -n "$EXT" ] || die "THREECX_EXT nije upisan u .env (broj ekstenzije, npr. 9001)"
[ -n "$PASS" ] || die "THREECX_PASS nije upisan u .env (lozinka ekstenzije)"

if [ "$1" = "--disable" ] 2>/dev/null; then :; fi
if [ "${1:-}" = "disable" ]; then
  sed -i '/^#include pjsip-3cx.conf$/d' "$PJSIP" 2>/dev/null
  rm -f "$OUT"
  echo "3CX iskljucen (include uklonjen)."
  bash "$HERE/ast-cli.sh" "pjsip reload" >/dev/null 2>&1
  exit 0
fi

cat > "$OUT" <<KONFIG
[3cx]
type=registration
transport=transport-udp
outbound_auth=auth3cx
server_uri=sip:${HOST}:${PORT}
client_uri=sip:${EXT}@${HOST}:${PORT}
contact_user=${EXT}
retry_interval=60
forbidden_retry_interval=600
expiration=300
line=yes
endpoint=3cx

[auth3cx]
type=auth
auth_type=userpass
username=${AUTHID}
password=${PASS}

[3cx](endpoint-internal)
context=from-3cx
callerid=AI Agent <${EXT}>
disallow=all
allow=ulaw,alaw
direct_media=no
rtp_symmetric=yes
force_rport=yes
rewrite_contact=yes
dtmf_mode=rfc4733

[3cx](aor-internal)
contact=sip:${EXT}@${HOST}:${PORT}

[identify3cx]
type=identify
endpoint=3cx
match=${HOST}
KONFIG

chmod 600 "$OUT"

if ! grep -q '^#include pjsip-3cx.conf$' "$PJSIP"; then
  printf '\n#include pjsip-3cx.conf\n' >> "$PJSIP"
fi

bash "$HERE/ast-cli.sh" "pjsip reload" >/dev/null 2>&1
sleep 2

echo "=== 3CX konfiguracija upisana ==="
echo "host: ${HOST}:${PORT}  ekstenzija: ${EXT}"
echo
bash "$HERE/ast-cli.sh" "pjsip show registrations" 2>/dev/null | sed -n '1,6p'
echo
bash "$HERE/ast-cli.sh" "pjsip show endpoint 3cx" 2>/dev/null | grep -Ei "endpoint:|aors|context|Allow:" | head -6
