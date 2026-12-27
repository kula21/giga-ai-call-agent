#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
LOG="$PROJ/.runtime/catalog-wait.log"

echo "=== cekam da giga.ba prestane da blokira (429) ===" >> "$LOG"
for i in $(seq 1 12); do
  CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 20 -A "GigaAiVoice/1.0" "https://giga.ba/products.json?limit=5&page=1")
  echo "$(date '+%H:%M:%S') pokusaj $i: HTTP $CODE" >> "$LOG"
  if [ "$CODE" = "200" ]; then
    echo "=== blokada prosla, pokrecem punu sinhronizaciju ===" >> "$LOG"
    bash "$HERE/sync-catalog.sh" >> "$LOG" 2>&1
    echo "=== sinhronizacija zavrsena ===" >> "$LOG"
    exit 0
  fi
  sleep 300
done
echo "=== blokada jos traje, odustajem ===" >> "$LOG"
