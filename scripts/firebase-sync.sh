#!/usr/bin/env bash
# Sync kataloga (samo namještaj) u Firebase Realtime Database.
set -euo pipefail
cd "$(dirname "$0")/.."
exec node --no-warnings=ExperimentalWarning --env-file-if-exists=.env \
  gateway/src/cli/sync-firebase.ts "$@"
