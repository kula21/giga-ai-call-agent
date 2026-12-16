#!/usr/bin/env bash
# Test tacnog transkripta: TTS izgovori, STT prepiše i uporedi.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/test-transcript.ts "$@"
