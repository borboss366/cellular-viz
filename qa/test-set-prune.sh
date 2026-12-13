#!/bin/sh
# The test set's 7 days (docs/TEAMS.md "The test set", #359): lists the scenes in experiments/test-set.json that came in
# 7 or more days ago and were not promoted, and with --open opens ONE pull request that removes them: their entries
# and the files their pull request added (the page, its modules, its QA file, its tests). A file that a scene still
# in the repo names (a module a later scene reuses) is kept, and the pull request says so. The user merges it by hand:
# it removes files, so the test set's automatic merge never takes it (qa/runner/test-set.mjs).
#   sh qa/test-set-prune.sh           # the list only (no GitHub writes)
#   sh qa/test-set-prune.sh --open    # the list, then the pull request (a branch test-set-prune-<day>, labelled
#                                     # runner-test so the box tests it like any other)
# A scene's age is its entry's "added" day (test-pr.sh writes it at the merge); an entry without it is never removed.
# Promotion takes the entry out of test-set.json, so a promoted scene is never in the list.
# TEST_SET_DAYS (default 7) and TEST_SET_TODAY (YYYY-MM-DD, default today, UTC) change the clock, for a dry look.
# Reads a shallow clone of main in /tmp/test-set-prune; writes nothing to the QA tree or the runner clone. Like
# test-pr.sh, its GitHub writes go through gh api only (the clone is read, never pushed).
set -u
REPO=borboss366/cellular-viz
HERE=$(cd "$(dirname "$0")" && pwd)   # the runner's own qa/: test-set.mjs comes from here
DIR=${TEST_SET_PRUNE_DIR:-/tmp/test-set-prune}
DAYS=${TEST_SET_DAYS:-7}
TODAY=${TEST_SET_TODAY:-$(date -u +%F)}
OPEN=0
[ "${1:-}" = "--open" ] && OPEN=1

rm -rf "$DIR"
git clone -q --depth 1 "https://github.com/$REPO.git" "$DIR" || { echo "test-set-prune: clone failed"; exit 2; }
MAIN=$(git -C "$DIR" rev-parse HEAD)
cd "$DIR" || exit 2
STALE=$(node "$HERE/runner/test-set.mjs" stale experiments/test-set.json "$TODAY" "$DAYS") || { echo "test-set-prune: test-set.json did not read"; exit 2; }
if [ -z "$STALE" ]; then echo "test-set-prune: no scene in the test set is $DAYS days old or more ($TODAY, main ${MAIN%${MAIN#???????}})"; exit 0; fi
echo "test-set scenes $DAYS days old or more ($TODAY):"
printf '%s\n' "$STALE" | awk -F '\t' '{ printf "  #%s %s (%s, added %s)\n", $1, $4, $2, $3 }'

# the files each scene's pull request added, that are still in main
FILES=""; PAGES=""
TAB=$(printf '\t')
while IFS="$TAB" read -r PR PAGE ADDED NAME; do
  [ -n "$PR" ] || continue
  PAGES="$PAGES $PAGE"
  ADDS=$(gh api --paginate "repos/$REPO/pulls/$PR/files?per_page=100" --jq '.[] | select(.status == "added") | .filename' 2>/dev/null) \
    || { echo "test-set-prune: could not read the files of #$PR"; exit 2; }
  for f in $ADDS; do [ -f "$f" ] && FILES="$FILES $f"; done
done <<EOF
$STALE
EOF
VERDICT=$(node "$HERE/runner/test-set.mjs" unused "$PWD" $FILES)
REMOVE=$(printf '%s\n' "$VERDICT" | sed -n 's/^remove\t//p')
# the catalogue's stills of the pruned scenes go too (a scene merged before the catalogue has one its PR did not add)
for f in $(node "$HERE/runner/test-set.mjs" stills "$PWD" $PAGES); do case " $REMOVE " in *" $f "*) ;; *) REMOVE="$REMOVE $f" ;; esac; done
KEEP=$(printf '%s\n' "$VERDICT" | sed -n 's/^keep\t//p')
echo "files to remove:"; printf '%s\n' "$REMOVE" | sed 's/^/  /'
[ -n "$KEEP" ] && { echo "files kept (still named):"; printf '%s\n' "$KEEP" | sed 's/\t/ (by /; s/$/)/; s/^/  /'; }
if [ $OPEN = 0 ]; then echo "test-set-prune: the list only; --open opens the pull request"; exit 0; fi

NEW=$(mktemp)
node "$HERE/runner/test-set.mjs" remove experiments/test-set.json $PAGES > "$NEW" || { rm -f "$NEW"; exit 2; }
B="test-set-prune-$TODAY"
gh api -X POST "repos/$REPO/git/refs" -f ref="refs/heads/$B" -f sha="$MAIN" >/dev/null || { echo "test-set-prune: could not make branch $B"; rm -f "$NEW"; exit 2; }
for f in $REMOVE; do
  BLOB=$(gh api "repos/$REPO/contents/$f?ref=$B" --jq .sha 2>/dev/null)
  gh api -X DELETE "repos/$REPO/contents/$f" -f branch="$B" -f sha="$BLOB" -f message="test set: remove $f (not promoted in $DAYS days)" >/dev/null \
    || { echo "test-set-prune: could not remove $f on $B"; rm -f "$NEW"; exit 2; }
done
BLOB=$(gh api "repos/$REPO/contents/experiments/test-set.json?ref=$B" --jq .sha 2>/dev/null)
gh api -X PUT "repos/$REPO/contents/experiments/test-set.json" -f branch="$B" -f sha="$BLOB" \
  -f message="test set: remove the scenes not promoted in $DAYS days" -f content="$(base64 -w0 < "$NEW")" >/dev/null \
  || { echo "test-set-prune: could not write test-set.json on $B"; rm -f "$NEW"; exit 2; }
# the catalogue made again from the pruned tree (sets brief, stage 1): the clone with the files gone and the new
# test-set.json, then the clone's own tools/scene-catalogue.mjs; the clone is read and changed here, never pushed
for f in $REMOVE; do rm -f "$f"; done
cp "$NEW" experiments/test-set.json
if [ -f tools/scene-catalogue.mjs ]; then
  node tools/scene-catalogue.mjs >/dev/null || { echo "test-set-prune: the catalogue could not be made from the pruned tree"; rm -f "$NEW"; exit 2; }
  BLOB=$(gh api "repos/$REPO/contents/experiments/scenes.json?ref=$B" --jq .sha 2>/dev/null)
  gh api -X PUT "repos/$REPO/contents/experiments/scenes.json" -f branch="$B" -f sha="$BLOB" \
    -f message="test set: the catalogue without the pruned scenes (tools/scene-catalogue.mjs)" -f content="$(base64 -w0 < experiments/scenes.json)" >/dev/null \
    || { echo "test-set-prune: could not write scenes.json on $B"; rm -f "$NEW"; exit 2; }
fi
rm -f "$NEW"
BODY=$(mktemp)
{
  echo "**Team:** box (qa/test-set-prune.sh). The test set's 7 days (docs/TEAMS.md \"The test set\"): these scenes came in $DAYS or more days ago ($TODAY) and were not promoted."
  echo
  printf '%s\n' "$STALE" | awk -F '\t' '{ printf "- #%s %s (`%s`, added %s)\n", $1, $4, $2, $3 }'
  echo
  echo "Removed: their entries in experiments/test-set.json, their stills and the files their pull requests added; experiments/scenes.json made again from the pruned tree:"
  printf '%s\n' "$REMOVE" | sed 's/^/- `/; s/$/`/'
  if [ -n "$KEEP" ]; then echo; echo "Kept (another file still names them):"; printf '%s\n' "$KEEP" | sed 's/^/- `/; s/\t/` (by `/; s/$/`)/'; fi
  echo
  echo "The user merges this by hand. To keep a scene instead, promote it (or close this PR)."
  echo
  echo '<!-- pi -->'
} > "$BODY"
N=$(gh api -X POST "repos/$REPO/pulls" -f title="test set: remove the scenes not promoted in $DAYS days ($TODAY)" -f head="$B" -f base=main \
  -F body=@"$BODY" --jq .number 2>/dev/null) || { echo "test-set-prune: could not open the pull request for $B"; rm -f "$BODY"; exit 2; }
rm -f "$BODY"
gh api -X POST "repos/$REPO/issues/$N/labels" -f 'labels[]=runner-test' >/dev/null 2>&1 || echo "test-set-prune: label runner-test not added to #$N"
echo "test-set-prune: opened #$N ($B)"
