#!/bin/bash
# Automated QA, run before every release: npm run qa
# Then do the hand checks in QA.md. Needs Google Chrome and Firefox installed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

npm test

if [ ! -d test-browser ]; then
  echo "QA INCOMPLETE: the browser tests (test-browser/) aren't on this branch. Merge them before releasing." >&2
  exit 1
fi
for browser in chromium:chrome firefox:firefox; do
  build=${browser%:*}; test=${browser#*:}
  npm run "$build" && npm run "test:$test"
  npm run "$build:mime" && MIME=1 npm run "test:$test"
done

echo
echo "Automated QA passed. Now do the hand checks in QA.md."
