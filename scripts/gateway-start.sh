#!/usr/bin/env bash
# =============================================================================
# GIGA AI VOICE — pokretanje gateway-a (Node 22, bez build koraka)
#   bash scripts/gateway-start.sh         -> pokreni u pozadini
#   bash scripts/gateway-start.sh stop    -> zaustavi
#   bash scripts/gateway-start.sh fg      -> pokreni u prvom planu (vidi logove)
# =============================================================================
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
RUN="$PROJ/.runtime"
LOG="$RUN/gateway.log"
PIDF="$RUN/gateway.pid"

mkdir -p "$RUN"

stop_gw() {
  if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
    kill "$(cat "$PIDF")" 2>/dev/null
    for _ in $(seq 1 30); do kill -0 "$(cat "$PIDF")" 2>/dev/null || break; sleep 0.2; done
    kill -9 "$(cat "$PIDF")" 2>/dev/null
  fi
  rm -f "$PIDF"
}

case "${1:-start}" in
  stop)
    stop_gw
    echo "Gateway zaustavljen."
    exit 0
    ;;
  fg)
    cd "$PROJ/gateway"
    exec node --no-warnings=ExperimentalWarning --env-file-if-exists=../.env src/index.ts
    ;;
esac

if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
  echo "Gateway već radi (PID $(cat "$PIDF"))."
  exit 0
fi
stop_gw

cd "$PROJ/gateway"
if ! node -e "require('node:sqlite')" 2>/dev/null; then
  echo "UPOZORENJE: 'node:sqlite' nije dostupan — potreban Node >= 22.5." >&2
fi

setsid nohup node --no-warnings=ExperimentalWarning --env-file-if-exists=../.env src/index.ts >>"$LOG" 2>&1 < /dev/null &
echo $! > "$PIDF"
echo "Gateway pokrenut (PID $(cat "$PIDF")), log: $LOG"

for _ in $(seq 1 40); do
  if ! kill -0 "$(cat "$PIDF")" 2>/dev/null; then
    echo "GREŠKA: gateway je pao. Zadnjih 30 linija loga:" >&2
    tail -n 30 "$LOG" >&2
    exit 1
  fi
  if curl -sf "http://127.0.0.1:${GATEWAY_HTTP_PORT:-4001}/api/health" >/dev/null 2>&1; then
    echo "Gateway spreman: http://127.0.0.1:${GATEWAY_HTTP_PORT:-4001}/api/status"
    exit 0
  fi
  sleep 0.25
done

echo "Gateway radi, ali /api/health još ne odgovara. Provjeri log: $LOG"
tail -n 20 "$LOG"
