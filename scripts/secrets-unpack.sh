#!/usr/bin/env bash
# =============================================================================
# VRAĆANJE TAJNI iz šifrovanog paketa (na novom računaru).
#
#   bash scripts/secrets-unpack.sh secrets/backup-2026-12-17-0900.tar.gz.enc
#
# Vraća: .env  +  data/giga-voice.db  +  data/knowledge.json
# Postojeći fajlovi se NE prepisuju — pravi se kopija sa sufiksom .pre-vracanja
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ"

SRC="${1:-}"
if [ -z "$SRC" ] || [ ! -f "$SRC" ]; then
  echo "Upotreba: bash scripts/secrets-unpack.sh <fajl.tar.gz.enc>" >&2
  echo
  echo "Dostupni paketi:"
  ls -1 secrets/*.tar.gz.enc 2>/dev/null | sed 's/^/  /' || echo "  (nema ih — napravi ih na starom računaru: bash scripts/secrets-pack.sh)"
  exit 1
fi

if [ -n "${GB_SECRET_PASS:-}" ]; then
  PASS="$GB_SECRET_PASS"
else
  printf "Lozinka: "
  read -r -s PASS; echo
fi
PASS="$(printf '%s' "$PASS" | tr -d '\r\n')"
if [ -z "${PASS:-}" ]; then echo "GREŠKA: prazna lozinka." >&2; exit 1; fi

# Prvo u privremeni folder, pa tek onda u projekat (da loša lozinka nešto ne pokvari)
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if ! GB_PASS="$PASS" openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:GB_PASS -in "$SRC" -out "$TMP/backup.tar.gz" 2>/dev/null    || ! tar xzf "$TMP/backup.tar.gz" -C "$TMP" 2>/dev/null; then
  echo "GREŠKA: pogrešna lozinka ili oštećen fajl." >&2
  exit 1
fi
unset PASS GB_PASS

STAMP="$(date +%Y%m%d-%H%M%S)"
DBF="$(grep -E '^DB_PATH=' .env 2>/dev/null | cut -d= -f2-)"
DBF="${DBF:-data/giga-voice.db}"
for f in .env "$DBF" data/knowledge.json; do
  if [ -f "$TMP/$f" ]; then
    mkdir -p "$(dirname "$f")"
    if [ -f "$f" ]; then
      cp -f "$f" "$f.pre-vracanja-$STAMP"
      echo "  postojeći sačuvan: $f.pre-vracanja-$STAMP"
    fi
    cp -f "$TMP/$f" "$f"
    echo "  vraćeno: $f"
  fi
done

echo
echo "Gotovo. Sada pokreni: bash scripts/dev.sh   (ili scripts\\start.ps1 na Windowsu)"
