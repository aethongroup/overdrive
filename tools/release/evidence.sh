#!/bin/bash
# Pictures and logs from a run, where a person can actually open them.
#
# Workflow artifacts stopped being an evidence channel on 8 Dec: the account's artifact storage ran out and every
# upload failed for the rest of the day, which left runs whose only evidence was text. Release assets still upload
# (proved with a throwaway release the same hour), so evidence goes to a release on the run itself and the step
# prints a link for every file.
#
#   bash tools/release/evidence.sh <label> <dir>...
#
# One published prerelease per run, tagged ci-evidence-<run id>, holding <label>-<file name>. The five newest are
# kept: older ones are run history nobody is looking at, and the account's storage is the thing that ran out.
# Talks to the REST API with curl rather than the gh CLI: gh opened the release as a draft, and a draft's assets are
# not downloadable, which is the opposite of the point.
set -u
LABEL=${1:?usage: evidence.sh <label> <dir>...}
shift
REPO="${GITHUB_REPOSITORY:-aethongroup/overdrive}"
TAG="ci-evidence-${GITHUB_RUN_ID:-local}"
BASE="${GITHUB_SERVER_URL:-https://github.com}/$REPO"
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
API=https://api.github.com/repos/$REPO
[ -n "$TOKEN" ] || { echo "::error::no token to keep the evidence with"; exit 1; }
api(){ curl -sS -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" "$@"; }

shopt -s nullglob
stage=$(mktemp -d)
kept=0
for d in "$@"; do
  for f in "$d"/*.png "$d"/*.txt "$d"/*.log; do
    [ -f "$f" ] || continue
    if [ ! -s "$f" ]; then
      echo "evidence: $(basename "$f") is empty, so there is nothing to keep (an empty crashes file means no crash)"
      continue
    fi
    cp "$f" "$stage/${LABEL}-$(basename "$f")"
    kept=$((kept+1))
  done
done
if [ "$kept" -eq 0 ]; then
  echo "evidence: nothing to keep from $*"
  rm -rf "$stage"
  exit 0
fi

rid=$(api "$API/releases/tags/$TAG" | python3 -c "import json,sys
try: print(json.load(sys.stdin).get('id',''))
except Exception: print('')")
if [ -z "$rid" ]; then
  body=$(python3 - "$TAG" <<'PY'
import json,sys
print(json.dumps({"tag_name": sys.argv[1], "name": "CI evidence, run " + sys.argv[1].replace("ci-evidence-", ""),
  "body": "Pictures and logs from one CI run. Not a product release: nothing here is something to install.",
  "prerelease": True, "draft": False}))
PY
)
  rid=$(api -X POST "$API/releases" -d "$body" | python3 -c "import json,sys
try: print(json.load(sys.stdin).get('id',''))
except Exception: print('')")
  [ -n "$rid" ] || { echo "::error::could not open the evidence release $TAG"; rm -rf "$stage"; exit 1; }
fi

for f in "$stage"/*; do
  name=$(basename "$f")
  case "$f" in *.png) ct=image/png;; *) ct=text/plain;; esac
  out=$(curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: $ct" \
        --data-binary @"$f" "https://uploads.github.com/repos/$REPO/releases/$rid/assets?name=$name")
  echo "$out" | grep -q '"state": *"uploaded"' || { echo "::error::could not keep $name: $out"; rm -rf "$stage"; exit 1; }
  echo "evidence: $BASE/releases/download/$TAG/$name"
  echo "evidence-api: $(echo "$out" | python3 -c 'import json,sys;print(json.load(sys.stdin)["url"])')"
done
echo "evidence: $kept file(s) under $BASE/releases/tag/$TAG (private repository: sign in to open them)"
rm -rf "$stage"

# Keep the newest five evidence releases.
n=0
for id in $(api "$API/releases?per_page=100" | python3 -c "
import json,sys
try: rels=json.load(sys.stdin)
except Exception: rels=[]
for r in rels:
    if r['tag_name'].startswith('ci-evidence-'): print(r['id'])
"); do
  n=$((n+1))
  [ "$n" -le 5 ] && continue
  api -X DELETE "$API/releases/$id" >/dev/null
done
