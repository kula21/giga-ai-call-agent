#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJ="$(dirname "$HERE")"
exec asterisk -C "$PROJ/.runtime/asterisk.conf" -rx "$*"
