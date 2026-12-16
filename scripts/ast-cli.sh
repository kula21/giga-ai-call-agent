#!/usr/bin/env bash
# Asterisk CLI wrapper za projektni Asterisk.
# Primjer:  bash scripts/ast-cli.sh "pjsip show endpoints"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
exec asterisk -C "$PROJ/.runtime/asterisk.conf" -rx "$*"
