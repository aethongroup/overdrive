#!/usr/bin/env bash
# The commit range this push added, checked for artwork that collapsed in one go.
#
# A push that creates a branch has no before; a force-push can name a commit this repository does not have.
# Neither is a pass and neither is a failure - they are "no range to look at", said out loud.
set -uo pipefail
BASE=${BASE:-}
HEAD=${HEAD:-$(git rev-parse HEAD 2>/dev/null || echo '')}
case "$BASE" in
  ""|0000000000000000000000000000000000000000)
    echo "no range: this push has no before-commit, so no commit was examined"
    exit 0 ;;
esac
if ! git cat-file -e "${BASE}^{commit}" 2>/dev/null; then
  echo "no range: $BASE is not a commit in this clone, so no commit was examined"
  exit 0
fi
node "$(dirname "$0")/check-asset-collapse.mjs" --base "$BASE" --head "$HEAD"
