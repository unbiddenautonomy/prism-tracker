#!/bin/bash
# Checks that a logged-in phone moves to a new version by itself, and that an invite is
# used in the installed app, what each role sees, and that deleting an entry gives the stock
# back at once (one to two minutes).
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

# The invite screens, on a site whose sheet link is the pretend sheet.
PORT=8650
cp -r "$ROOT/site" "$WORK/invite"
mkdir "$WORK/invite-data"
cp "$ROOT/app/config.json" "$WORK/invite-data/mock-config.json"
sed "s#\"url\": \"https://script.google.com[^\"]*\"#\"url\": \"http://localhost:$PORT/mock-sheet\"#" "$ROOT/site/config.json" > "$WORK/invite/config.json"
python3 "$HERE/serve.py" "$WORK/invite" "$WORK/invite-data" "$PORT" > /dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER' EXIT
until curl -fs -o /dev/null "http://localhost:$PORT/"; do sleep 0.2; done

node "$HERE/invite.js" "http://localhost:$PORT/" &
INVITE=$!
node "$HERE/roles.js" "http://localhost:$PORT/" &
ROLES=$!
mkdir "$WORK/delete"
node "$HERE/delete.js" "$ROOT/site" "$WORK/delete" &
DELETE=$!
OK=0
node "$HERE/test.js" "$WORK" "${1:-}" || OK=1
wait $INVITE || OK=1
wait $ROLES || OK=1
wait $DELETE || OK=1
exit $OK
