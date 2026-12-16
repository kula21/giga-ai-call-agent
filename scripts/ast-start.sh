#!/usr/bin/env bash
# =============================================================================
# GIGA AI VOICE — pokretanje projektnog Asteriska (WSL2)
# Ne dira sistemski asterisk servis (/etc/asterisk, port 5060).
#   bash scripts/ast-start.sh          -> pokreni
#   bash scripts/ast-start.sh stop     -> zaustavi
# =============================================================================
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
RUN="$PROJ/.runtime"
GEN_CONF="$RUN/asterisk.conf"
PIDF="$RUN/asterisk.pid"
CONSOLE="$RUN/asterisk-console.log"
# Control socket NE MOŽE biti na /mnt/e (9p ne podržava Unix sockete) -> nativni FS
NATIVE_RUN="${HOME:-/tmp}/.giga-ai-voice/run"

mkdir -p "$RUN/log" "$RUN/spool" "$RUN/db" "$RUN/keys" "$NATIVE_RUN" "$RUN/conf"

stop_ast() {
  if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
    kill "$(cat "$PIDF")" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$(cat "$PIDF")" 2>/dev/null || break; sleep 0.2; done
    kill -9 "$(cat "$PIDF")" 2>/dev/null
  fi
  pkill -f "asterisk -C $GEN_CONF" 2>/dev/null
  rm -f "$PIDF"
}

if [ "${1:-}" = "stop" ]; then
  stop_ast
  echo "Asterisk zaustavljen."
  exit 0
fi

# 1) Generiši konfiguraciju iz šablona
sed -e "s|@PROJ@|$PROJ|g" -e "s|@NATIVE_RUN@|$NATIVE_RUN|g" \
    "$PROJ/asterisk/asterisk.conf.template" > "$GEN_CONF"

if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
  echo "Asterisk već radi (PID $(cat "$PIDF"))."
  exec "$HERE/ast-cli.sh" "core show version"
fi
stop_ast

# 2) Pokreni
echo "Pokrećem Asterisk: $GEN_CONF"
setsid nohup asterisk -C "$GEN_CONF" -f -vv >"$CONSOLE" 2>&1 < /dev/null &
echo $! > "$PIDF"

for _ in $(seq 1 60); do
  if "$HERE/ast-cli.sh" "core show version" >/dev/null 2>&1; then break; fi
  sleep 0.25
done

if ! "$HERE/ast-cli.sh" "core show version" >/dev/null 2>&1; then
  echo "GREŠKA: Asterisk nije odgovorio na CLI. Zadnjih 40 linija loga:" >&2
  tail -n 40 "$CONSOLE" >&2
  exit 1
fi

echo "--- OK ---"
"$HERE/ast-cli.sh" "core show version"
"$HERE/ast-cli.sh" "pjsip show transports"
"$HERE/ast-cli.sh" "ari show status"
