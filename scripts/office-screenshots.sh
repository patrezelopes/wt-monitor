#!/usr/bin/env bash
# Regenerates docs/img/office*.png from the fictional demo data, and fails on any page error.
# Needs Chrome and playwright (PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs if not installed here).
set -euo pipefail
cd "$(dirname "$0")/.."
port="${SHOT_PORT:-8798}"
python3 -m office --demo --port "$port" >/dev/null &
server=$!
trap 'kill $server 2>/dev/null' EXIT
node office/tests/shots.mjs "http://127.0.0.1:$port/" "${1:-docs/img}"
