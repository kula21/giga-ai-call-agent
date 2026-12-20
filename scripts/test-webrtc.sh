#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../dashboard"
exec node --no-warnings=ExperimentalWarning scripts/test-webrtc.cjs "$@"
