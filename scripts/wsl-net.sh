#!/usr/bin/env bash
# Ispisuje na koju adresu softphone treba da se registruje (SIP server).
#
#  - Ako je uključen WSL "mirrored" networking -> 127.0.0.1
#  - Ako je NAT (zadano) -> WSL IP adresa (mijenja se nakon reboot-a!)
set -uo pipefail

MODE=$(grep -iE "^\s*networkingMode" "${HOME}/.wslconfig" 2>/dev/null | tr -d ' ' | cut -d= -f2 | tr -d '\r' || true)
WSL_IP=$(ip -4 addr show eth0 2>/dev/null | grep -oP '(?<=inet\s)\d+(\.\d+){3}' | head -1)

echo "SIP server za Linphone/Zoiper:"
if [ "$MODE" = "mirrored" ]; then
  echo "  host:     127.0.0.1"
else
  echo "  host:     ${WSL_IP:-<nepoznato>}   (NAT režim — adresa se mijenja nakon reboot-a)"
fi
echo "  port:     5160   (UDP)"
echo "  korisnik: 1001    lozinka: giga-dev-1001    (ili 1002 / giga-dev-1002)"
echo "  AI:       pozovi ekstenziju 600"
echo
echo "  echo test bez AI:  601        testni audio:  602"
echo
echo "WSL režim: ${MODE:-nat}"
echo "Gateway API: http://$( [ "$MODE" = "mirrored" ] && echo 127.0.0.1 || echo "${WSL_IP:-127.0.0.1}" ):4001/api/status"
