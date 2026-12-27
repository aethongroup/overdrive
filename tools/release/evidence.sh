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
# The Windows runners have python but often no python3 on PATH, and this script runs in the Windows job too.
PY=$(command -v python3 || command -v python || true)
[ -n "$PY" ] || { echo "::error::no python on this runner to read and write the API answers with"; exit 1; }
LABEL=${1:?usage: evidence.sh <label> <dir>...}
shift
REPO="${GITHUB_REPOSITORY:-aethongroup/overdrive}"
TAG="ci-evidence-${GITHUB_RUN_ID:-local}"
BASE="${GITHUB_SERVER_URL:-https://github.com}/$REPO"
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
API=https://api.github.com/repos/$REPO
[ -n "$TOKEN" ] || { echo "::error::no token to keep the evidence with"; exit 1; }
api(){ curl -sS -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" "$@"; }

# Any file a step wrote is evidence, not only pictures and logs: a gate that leaves out the file it produced is a
# gate whose result nobody can check. Empty files are skipped out loud (an empty crashes.txt means no crash), and a
# file too big to be evidence (a build output that belongs in the handoff release) is skipped out loud too.
MAXBYTES=${EVIDENCE_MAX_BYTES:-26214400}
stage=$(mktemp -d)
kept=0
for d in "$@"; do
  [ -d "$d" ] || { echo "evidence: $d is not a directory"; continue; }
  while IFS= read -r f; do
    rel=${f#"$d"/}
    name=${rel//\//_}
    if [ ! -s "$f" ]; then
      echo "evidence: $rel is empty, so there is nothing to keep (an empty crashes file means no crash)"
      continue
    fi
    size=$(wc -c < "$f" | tr -d ' ')
    if [ "$size" -gt "$MAXBYTES" ]; then
      echo "evidence: $rel is $size bytes, too big to keep as evidence (limit $MAXBYTES)"
      continue
    fi
    cp "$f" "$stage/${LABEL}-${name}"
    kept=$((kept+1))
  done < <(find "$d" -maxdepth 3 -type f | sort)
done
if [ "$kept" -eq 0 ]; then
  echo "evidence: nothing to keep from $*"
  rm -rf "$stage"
  exit 0
fi

# THE SAME FIX AS THE HANDOFF, FOR THE SAME REASON. This release was created draft=false, so every ci-evidence release was
# PUBLISHED and fired every `on: release: published` listener in the fleet - for a release whose own body says nothing here
# is something to install. It is a draft now, and the lookup is the list because /releases/tags does not return drafts.
rid=$(api "$API/releases?per_page=100" | "$PY" -c "import json,sys
tag=sys.argv[1] if len(sys.argv)>1 else ''
try: rels=json.load(sys.stdin)
except Exception: rels=[]
if not isinstance(rels,list): rels=[]
for r in rels:
    if r.get('tag_name')==tag: print(r.get('id','')); break" "$TAG")
if [ -z "$rid" ]; then
  body=$("$PY" - "$TAG" <<'PY'
import json,sys
print(json.dumps({"tag_name": sys.argv[1], "name": "CI evidence, run " + sys.argv[1].replace("ci-evidence-", ""),
  "body": "Pictures and logs from one CI run. Not a product release: nothing here is something to install.",
  "prerelease": True, "draft": True}))
PY
)
  rid=$(api -X POST "$API/releases" -d "$body" | "$PY" -c "import json,sys
try: print(json.load(sys.stdin).get('id',''))
except Exception: print('')")
  [ -n "$rid" ] || { echo "::error::could not open the evidence release $TAG"; rm -rf "$stage"; exit 1; }
fi

for f in "$stage"/*; do
  name=$(basename "$f")
  case "$f" in
    *.png) ct=image/png;;
    *.jpg|*.jpeg) ct=image/jpeg;;
    *.webp) ct=image/webp;;
    *.json|*.txt|*.log|*.md|*.csv|*.html|*.xml|*.yml|*.yaml) ct=text/plain;;
    *) ct=application/octet-stream;;
  esac
  out=$(curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: $ct" \
        --data-binary @"$f" "https://uploads.github.com/repos/$REPO/releases/$rid/assets?name=$name")
  echo "$out" | grep -q '"state": *"uploaded"' || { echo "::error::could not keep $name: $out"; rm -rf "$stage"; exit 1; }
  echo "evidence: $BASE/releases/download/$TAG/$name"
  echo "evidence-api: $(echo "$out" | "$PY" -c 'import json,sys;print(json.load(sys.stdin)["url"])')"
done
echo "evidence: $kept file(s) under $BASE/releases/tag/$TAG (private repository: sign in to open them)"
rm -rf "$stage"

# Keep the newest five evidence releases.
n=0
for id in $(api "$API/releases?per_page=100" | "$PY" -c "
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
