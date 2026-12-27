#!/bin/bash
# Handing build outputs between jobs, without workflow artifacts.
#
# 8 Dec: the account's artifact storage is full, so every actions/upload-artifact step fails with "Artifact storage
# quota has been hit". That took out the linux and android jobs and left the release job with nothing to publish: a
# quota, not a build, was deciding whether a tested update could go live. Release assets still upload, so a run hands
# its own files to itself through a private prerelease tagged ci-build-<run id>, and the release job reads them back.
#
#   bash tools/release/exchange.sh put <file>...   # any job: keep the files this run produced
#   bash tools/release/exchange.sh get <dir>       # the release job: fetch everything this run produced
#
# Every file is checked in both directions: the upload must report "uploaded", and the download must land the same
# number of bytes the asset says it holds. A handoff that silently skips a file would let a release publish without
# it, which is the failure this whole path exists to prevent.
set -u
# The Windows runners have python but often no python3 on PATH, and this script runs in the Windows job too.
PY=$(command -v python3 || command -v python || true)
[ -n "$PY" ] || { echo "::error::no python on this runner to read and write the API answers with"; exit 1; }
MODE=${1:?usage: exchange.sh put <file>... | exchange.sh get <dir>}
shift
REPO="${GITHUB_REPOSITORY:-aethongroup/overdrive}"
TAG="ci-build-${GITHUB_RUN_ID:-local}"
BASE="${GITHUB_SERVER_URL:-https://github.com}/$REPO"
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
API=https://api.github.com/repos/$REPO
[ -n "$TOKEN" ] || { echo "::error::no token to hand the build output over with"; exit 1; }
api(){ curl -sS -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" "$@"; }
# A DRAFT RELEASE IS NOT RETURNED BY /releases/tags, SO THE HANDOFF IS FOUND BY LISTING.
# Measured 2026-12-27: this handoff was created draft=false, which means every one of them was a PUBLISHED release, and a
# published release fires every `on: release: published` listener in the fleet - the door's pipeline spent 36m46s on one
# whose own body says it is not for anyone to download, holding the release concurrency group the whole time. It is a draft
# now (see open_release), so the lookup has to be the list, which does include drafts for an authenticated caller.
rid(){ api "$API/releases?per_page=100" | "$PY" -c "import json,sys
tag=sys.argv[1] if len(sys.argv)>1 else ''
try: rels=json.load(sys.stdin)
except Exception: rels=[]
if not isinstance(rels,list): rels=[]
for r in rels:
    if r.get('tag_name')==tag: print(r.get('id','')); break" "$TAG"; }

# DRAFT, BECAUSE A HANDOFF IS NOT A RELEASE EVENT. The assets upload to a draft and the release job reads them back
# through the authenticated API exactly as before; what changes is that no `release: published` fires, so no listener in
# the fleet wakes up for a release whose body says it is not a product release.
open_release(){
  local id
  id=$(rid)
  [ -n "$id" ] && { echo "$id"; return; }
  local body
  body=$("$PY" - "$TAG" <<'PY'
import json,sys
print(json.dumps({"tag_name": sys.argv[1], "name": "CI build output, run " + sys.argv[1].replace("ci-build-", ""),
  "body": "The files one CI run built, handed from the build jobs to the release job. Not a product release: this is "
          "not what anyone should download, and it is replaced by the next run.",
  "prerelease": True, "draft": True}))
PY
)
  id=$(api -X POST "$API/releases" -d "$body" | "$PY" -c "import json,sys
try: print(json.load(sys.stdin).get('id',''))
except Exception: print('')")
  [ -n "$id" ] || { echo "::error::could not open the handoff release $TAG" >&2; exit 1; }
  echo "$id"
}

case "$MODE" in
put)
  [ "$#" -gt 0 ] || { echo "::error::nothing to hand over"; exit 1; }
  shopt -s nullglob
  files=()
  for pat in "$@"; do
    got=("$pat")
    [ "${#got[@]}" -gt 0 ] || true
    for f in $pat; do [ -f "$f" ] && files+=("$f"); done
  done
  [ "${#files[@]}" -gt 0 ] || { echo "::error::no file matched $*"; exit 1; }
  release=$(open_release) || exit 1
  existing=$(api "$API/releases/$release/assets?per_page=100" | "$PY" -c "
import json,sys
try:
    for a in json.load(sys.stdin): print(a['id'], a['name'])
except Exception: pass")
  for f in "${files[@]}"; do
    name=$(basename "$f")
    size=$(wc -c < "$f" | tr -d ' ')
    [ "$size" -gt 0 ] || { echo "::error::$name is empty, so the release job would publish nothing"; exit 1; }
    # A re-run of the same run id must replace its file, not sit beside the old one.
    old=$(echo "$existing" | awk -v n="$name" '$2==n{print $1}')
    [ -n "$old" ] && api -X DELETE "$API/releases/assets/$old" >/dev/null
    out=$(curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/octet-stream" \
          --data-binary @"$f" "https://uploads.github.com/repos/$REPO/releases/$release/assets?name=$name")
    echo "$out" | grep -q '"state": *"uploaded"' || { echo "::error::could not hand over $name: $out"; exit 1; }
    got=$(echo "$out" | "$PY" -c 'import json,sys;print(json.load(sys.stdin).get("size",-1))')
    [ "$got" = "$size" ] || { echo "::error::$name went up as $got bytes, not $size"; exit 1; }
    echo "handoff: $name $size bytes -> $BASE/releases/tag/$TAG"
  done
  # Keep the newest two: one for the run being released, one for the run before it.
  n=0
  for id in $(api "$API/releases?per_page=100" | "$PY" -c "
import json,sys
try: rels=json.load(sys.stdin)
except Exception: rels=[]
for r in rels:
    if r['tag_name'].startswith('ci-build-'): print(r['id'])
"); do
    n=$((n+1))
    [ "$n" -le 2 ] && continue
    api -X DELETE "$API/releases/$id" >/dev/null
  done
  ;;
get)
  dest=${1:?usage: exchange.sh get <dir>}
  mkdir -p "$dest"
  release=$(rid)
  [ -n "$release" ] || { echo "::error::this run handed over nothing, so there is nothing to release"; exit 1; }
  api "$API/releases/$release/assets?per_page=100" > /tmp/handoff-assets.json
  "$PY" - /tmp/handoff-assets.json "$dest" <<'PY' || exit 1
import json,sys
d=json.load(open(sys.argv[1]))
print("handoff: %d file(s) for this run" % len(d))
for a in d: print(a["id"], a["size"], a["name"])
# The trailing newline is load bearing. Without it the read loop below never runs for the last line, and on
# 8 Dec 2026 that dropped the Windows installer from run 48106178821 while this step still exited 0.
open("/tmp/handoff-list.txt","w").write("".join("%s\t%s\t%s\n" % (a["id"], a["size"], a["name"]) for a in d))
PY
  [ -s /tmp/handoff-list.txt ] || { echo "::error::the handoff release carries no files"; exit 1; }
  # `|| [ -n "$name" ]` keeps a final line that has no newline from being dropped as well.
  while IFS=$'\t' read -r id size name || [ -n "${name:-}" ]; do
    curl -sSL -H "Authorization: Bearer $TOKEN" -H "Accept: application/octet-stream" \
      "$API/releases/assets/$id" -o "$dest/$name" || { echo "::error::could not fetch $name"; exit 1; }
    got=$(wc -c < "$dest/$name" | tr -d ' ')
    [ "$got" = "$size" ] || { echo "::error::$name arrived as $got bytes, not $size"; exit 1; }
    echo "handoff: $name $got bytes in $dest"
  done < /tmp/handoff-list.txt
  # What the handoff listed is the definition of complete. A step that wrote five of six files and exited 0 is how
  # a build fault got blamed on the build, so every listed file is checked for on disk and named when it is missing.
  missing=$(while IFS=$'\t' read -r id size name || [ -n "${name:-}" ]; do
    [ -n "$name" ] || continue
    [ -f "$dest/$name" ] || printf '%s ' "$name"
  done < /tmp/handoff-list.txt)
  if [ -n "$missing" ]; then
    echo "::error::the handoff listed $(grep -c . /tmp/handoff-list.txt) file(s) and these are not in $dest: $missing"
    exit 1
  fi
  echo "handoff: all $(grep -c . /tmp/handoff-list.txt) file(s) the handoff listed are in $dest"
  ;;
*)
  echo "::error::usage: exchange.sh put <file>... | exchange.sh get <dir>"; exit 1;;
esac
