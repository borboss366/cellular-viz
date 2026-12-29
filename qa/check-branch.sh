#!/bin/sh
# RETIRED (#703): its cover table came from qa/run.mjs reading the page's global `auto`, which 06's old page had;
# 06-lenia-effects.html was deleted 11 Dec and its module (scene.html?s=06-lenia-effects) keeps `auto` to itself,
# so no cover table can be written. It says so and exits 2; the lines below are what it ran, unchanged (their extra
# query never reached the variants: $x sits in single quotes).
# 90 s cover check of 06 look-dream + look-glow on any branch, with this branch's harness.
#   sh qa/check-branch.sh auto-no-blank [seconds] [extra query, e.g. aStep=0.0001&aKick=0.2]
# Writes qa/06-effects/runs/<stamp>-<branch>/ (report.md has the cover table). Does not push.
set -eu
echo 'qa/check-branch.sh is retired: 06 has no page-global auto for the cover table since its page was deleted (#703)' >&2
exit 2
branch=${1:?branch}; dur=${2:-90}; extra=${3:-}
x=${extra:+&$extra}
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git fetch -q origin "$branch"
git archive FETCH_HEAD experiments | tar -x -C "$tmp"
printf 'look-dream :: preset=four&sigma=0.02&look=dream$x ::tap\nlook-glow :: preset=four&sigma=0.02&look=glow$x ::tap\n' > "$tmp/v.txt"
out=$(node qa/run.mjs --exp 06-lenia-effects.html --variants "$tmp/v.txt" --warm 4 --dur "$dur" \
  --experiments "$tmp/experiments" --tag "$branch-$(git rev-parse --short FETCH_HEAD)$(printf %s "${extra:+-$extra}" | tr -c "[:alnum:].\n-" -)" | tail -1)
echo "$out"
sed -n '/Cover over time/,$p' "$out/report.md"
