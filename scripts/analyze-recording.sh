#!/usr/bin/env bash
# Analiza snimke poziva: trazi prekide u govoru (progutane rijeci).
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/analyze-recording.ts "$@"
