#!/usr/bin/env bash
# =============================================================================
# SIGURNOSNA KOPIJA TAJNI — šifrovan fajl koji SE MOŽE staviti u privatni repo.
#
#   bash scripts/secrets-pack.sh
#
# Pakuje:  .env  +  data/giga-voice.db  +  data/knowledge.json
# Šifruje: AES-256 (openssl, PBKDF2), lozinku ti traži pri pokretanju
# Rezultat: secrets/backup-<datum>.tar.gz.enc  (bez lozinke je beskoristan)
#
# Na novom računaru:  bash scripts/secrets-unpack.sh secrets/backup-XXXX.tar.gz.enc
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
cd "$PROJ"

DBF="$(grep -E '^DB_PATH=' .env 2>/dev/null | cut -d= -f2-)"
DBF="${DBF:-data/giga-voice.db}"
FILES=(.env "$DBF" data/knowledge.json)
OUTDIR="secrets"
STAMP="$(date +%Y-%m-%d-%H%M)"
OUT="$OUTDIR/backup-$STAMP.tar.gz.enc"

for f in "${FILES[@]}"; do
  [ -f "$f" ] || { echo "GREŠKA: nedostaje $f" >&2; exit 1; }
done

mkdir -p "$OUTDIR"

echo "Pakujem:"
for f in "${FILES[@]}"; do echo "  • $f"; done
echo

# Lozinka se ne prima kao argument (da ne ostane u istoriji komandi).
if [ -n "${GB_SECRET_PASS:-}" ]; then
  PASS1="$GB_SECRET_PASS"; PASS2="$GB_SECRET_PASS"
else
  printf "Lozinka za šifrovanje (zapamti je, bez nje nema povratka): "
  read -r -s PASS1; echo
  printf "Ponovi lozinku: "
  read -r -s PASS2; echo
fi
# Skini slova za novi red (CRLF) — copy/paste sa Windowsa ih često doda
PASS1="$(printf '%s' "$PASS1" | tr -d '\r\n')"
PASS2="$(printf '%s' "$PASS2" | tr -d '\r\n')"

if [ -z "${PASS1:-}" ]; then echo "GREŠKA: prazna lozinka." >&2; exit 1; fi
if [ "$PASS1" != "$PASS2" ]; then echo "GREŠKA: lozinke se ne poklapaju." >&2; exit 1; fi

# Lozinka ide preko promjenljive okruženja — ne kroz cev i ne kroz argument.
TMPTAR="$(mktemp)"
tar czf "$TMPTAR" "${FILES[@]}"
GB_PASS="$PASS1" openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -pass env:GB_PASS -in "$TMPTAR" -out "$OUT"
rm -f "$TMPTAR"
unset PASS1 PASS2 GB_PASS

SIZE=$(du -h "$OUT" | cut -f1)
echo
echo "Gotovo: $OUT  ($SIZE)"
echo
echo "Sljedeći korak (ako želiš u GitHub):"
echo "  git add $OUT && git commit -m \"Sifrovana kopija podesavanja\" && git push"
echo
echo "Na novom računaru:"
echo "  bash scripts/secrets-unpack.sh $OUT"
