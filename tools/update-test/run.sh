#!/bin/bash
# Checks that a logged-in phone moves to a new version by itself (under a minute).
# Needs Node and Playwright with Chromium. Uses the pretend sheet; nothing touches Google.
#   bash tools/update-test/run.sh [folder with the build that is live now]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WORK="$(mktemp -d)" # left for the system to clean up
export PYTHONDONTWRITEBYTECODE=1
export PLAYWRIGHT="${PLAYWRIGHT:-$(npm root -g)/playwright}"
for v in v1 v2; do # two uploads of the site, each marked so the test can tell them apart
  cp -r "$ROOT/site" "$WORK/$v"
  sed "s/^const VERSION = .*/const VERSION = 'prism-test-$v';/" "$ROOT/site/sw.js" > "$WORK/$v/sw.js"
  echo "document.documentElement.dataset.build = '$v';" >> "$WORK/$v/js/main.js"
done
node "$HERE/test.js" "$WORK" "${1:-}"
