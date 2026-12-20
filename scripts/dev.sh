#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"

case "${1:-start}" in
  stop)
    bash "$HERE/gateway-start.sh" stop
    bash "$HERE/ast-start.sh" stop
    exit 0
    ;;
esac

echo "=== 1/2 Asterisk ==="
bash "$HERE/ast-start.sh" || exit 1

echo
echo "=== 2/2 Gateway ==="
bash "$HERE/gateway-start.sh" || exit 1

echo
bash "$HERE/status.sh"
