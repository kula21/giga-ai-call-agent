#!/usr/bin/env bash
# Audicija glasova: isti tekst na svakom glasu (snimke u .runtime/voices).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/voice-audition.ts "$@"
