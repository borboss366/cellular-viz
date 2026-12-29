#!/bin/sh
# qa/prune-runs.sh: old run folders in the QA tree (QA_HOME/qa/<scene>/runs/<run>), the folders the runner writes one
# build's reports, stills and clips into (6.3 GB on 13 Dec). Lists the runs older than the cut (30 days by default),
# keeping each scene's newest run however old; deletes them only with --delete. A run's age is the date its name starts
# with (YYYY-MM-DD-HHMM-..., the runner's names), else its folder's mtime.
# With --cap-mb N (#692, the disk filled on 28 Dec with 18 GB of runs): if the runs left after that are still above N MB
# in all, the oldest go next, one by one, until they fit. "Oldest" is the same key as the age and "newest": the date
# from the name (else the mtime), then the name, so YYYY-MM-DD-HHMM-... sorts by its time; never the mtime of a named
# run. Each scene's newest run is never taken, even when that leaves the total over the cap: a line says so.
#
#   sh qa/prune-runs.sh                       list what would go (QA_HOME from the environment)
#   sh qa/prune-runs.sh --delete              delete those runs
#   options: --qa-home <dir> (default $QA_HOME), --days <n> (default 30), --cap-mb <n> (default none),
#            --today YYYY-MM-DD (tests)
#
# It never leaves QA_HOME's run folders: a link anywhere in a runs/ folder is refused, every path it would delete is
# checked to be <QA_HOME>/qa/<scene>/runs/<run> after resolving, all of them before the first is deleted, and it refuses
# outright when QA_HOME or a run resolves under a qa-audio folder (the private
# tracks and session recordings, docs/BOX.md). Nothing else is read or written; builds.json keeps its lines (the viewer
# shows a pruned run's report as missing).
set -eu

QA=${QA_HOME:-}; DAYS=30; DELETE=0; TODAY=""; CAP=""; CAPSET=0
while [ $# -gt 0 ]; do
  case "$1" in
    --qa-home) QA=${2:-}; shift 2 ;;
    --days) DAYS=${2:-}; shift 2 ;;
    --today) TODAY=${2:-}; shift 2 ;;
    --cap-mb) CAP=${2-}; CAPSET=1; shift; [ $# -gt 0 ] && shift ;;
    --delete) DELETE=1; shift ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "prune-runs: unknown option $1" >&2; exit 2 ;;
  esac
done
case "$DAYS" in ''|*[!0-9]*) echo "prune-runs: --days takes a whole number" >&2; exit 2 ;; esac
if [ "$CAPSET" = 1 ]; then   # 1 to 9999999 MB: no 0 by a slip (it would leave only the newest runs), no overflow
  case "$CAP" in ''|*[!0-9]*|0*) echo "prune-runs: --cap-mb takes a whole number of MB, 1 or more" >&2; exit 2 ;; esac
  [ ${#CAP} -le 7 ] || { echo "prune-runs: --cap-mb $CAP is too large" >&2; exit 2; }
fi
[ -n "$QA" ] || { echo "prune-runs: no QA tree (set QA_HOME or --qa-home)" >&2; exit 2; }
[ -d "$QA/qa" ] || { echo "prune-runs: $QA has no qa/ folder: not a QA tree" >&2; exit 2; }
REAL=$(cd "$QA" && pwd -P)
case "$REAL/" in */qa-audio/*) echo "prune-runs: refused: $REAL is under qa-audio" >&2; exit 3 ;; esac

# the cut as a number YYYYMMDD (days before today)
if [ -z "$TODAY" ]; then TODAY=$(date -u +%Y-%m-%d); fi
CUT=$(date -u -d "$TODAY - $DAYS days" +%Y%m%d 2>/dev/null || date -u -j -v-"$DAYS"d -f %Y-%m-%d "$TODAY" +%Y%m%d)

day_of() {   # a run folder -> YYYYMMDD from its name, else from its mtime
  n=$(basename "$1")
  case "$n" in
    [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*) echo "$n" | cut -c1-10 | tr -d '-' ;;
    *) date -u -r "$1" +%Y%m%d 2>/dev/null || stat -c %y "$1" | cut -c1-10 | tr -d '-' ;;
  esac
}

refuse() { echo "prune-runs: refused: $1" >&2; exit 3; }
TAB=$(printf '\t'); NL=$(printf '\nx'); NL=${NL%x}
CAND=$(mktemp); LIST=$(mktemp); trap 'rm -f "$CAND" "$LIST"' EXIT
kept=0; total=0   # total: KB of every run folder, measured only with --cap-mb
# 1. collect and check every candidate; nothing is deleted until all of them pass
for runs in "$REAL"/qa/*/runs; do
  [ -e "$runs" ] || continue
  [ -L "$runs" ] && refuse "$runs is a link"
  [ -d "$runs" ] || continue
  scene=$(basename "$(dirname "$runs")")
  [ -L "$(dirname "$runs")" ] && refuse "$(dirname "$runs") is a link"
  newest=""; newest_key=""
  for r in "$runs"/* "$runs"/.[!.]*; do
    [ -e "$r" ] || [ -L "$r" ] || continue
    [ -L "$r" ] && refuse "$r is a link (a run folder is a plain folder)"
    [ -d "$r" ] || continue
    # the lists below are tab-separated lines: a tab or a newline in a name would split a record. Checked here, on
    # every run folder before day_of or du -sk reads it, the newest included (#695)
    case "$r" in *"$TAB"*|*"$NL"*) refuse "a run folder in $runs has a tab or a newline in its name" ;; esac
    k="$(day_of "$r")-$(basename "$r")"
    if [ -z "$newest_key" ] || [ "$k" \> "$newest_key" ]; then newest_key=$k; newest=$r; fi
  done
  for r in "$runs"/*; do
    [ -d "$r" ] || continue
    if [ "$r" = "$newest" ]; then
      kept=$((kept + 1))
      [ "$CAPSET" = 1 ] && total=$((total + $(du -sk "$r" | cut -f1)))
      continue
    fi
    d=$(day_of "$r")
    if [ "$d" -lt "$CUT" ]; then why=age; elif [ "$CAPSET" = 1 ]; then why=cap; else continue; fi
    rr=$(cd "$r" && pwd -P)
    case "$rr/" in */qa-audio/*) refuse "$rr is under qa-audio" ;; esac
    # exactly <QA_HOME>/qa/<scene>/runs/<run>, one name each, after resolving
    [ "$(dirname "$rr")" = "$REAL/qa/$scene/runs" ] || refuse "$rr is not a run folder of $REAL"
    case "$scene/$(basename "$rr")" in */*/*|.*|*/.|*/..) refuse "$rr" ;; esac
    case "$rr" in *"$TAB"*|*"$NL"*) refuse "$rr has a tab or a newline in its path" ;; esac
    kb=$(du -sk "$rr" | cut -f1); total=$((total + kb))
    # why=age sorts before why=cap: the old runs first, then the cap's, oldest first
    printf '%s\t%s-%s\t%s\t%s\t%s\n' "$why" "$d" "$(basename "$rr")" "$kb" "$scene" "$rr" >> "$CAND"
  done
done
# 1b. what goes: every old run; then, while the rest is over the cap, the oldest of the others
age_n=0; age_kb=0; cap_n=0; cap_kb=0; left=$total
LC_ALL=C sort -t "$TAB" -k1,1 -k2,2 -o "$CAND" "$CAND"
while IFS="$TAB" read -r why key kb scene rr; do
  [ -n "$rr" ] || continue
  if [ "$why" = cap ]; then
    [ "$left" -gt $((CAP * 1024)) ] || continue
    cap_n=$((cap_n + 1)); cap_kb=$((cap_kb + kb))
  else age_n=$((age_n + 1)); age_kb=$((age_kb + kb)); fi
  left=$((left - kb))
  printf '%s\t%s\t%s\n' "$kb" "$scene" "$rr" >> "$LIST"
done < "$CAND"
# 2. list or delete
listed=0; bytes=0
while IFS="$TAB" read -r kb scene rr; do
  [ -n "$rr" ] || continue
  bytes=$((bytes + kb)); listed=$((listed + 1))
  if [ "$DELETE" = 1 ]; then rm -rf -- "$rr"; echo "deleted  $scene/runs/$(basename "$rr")  ${kb} KB"
  else echo "would go $scene/runs/$(basename "$rr")  ${kb} KB"; fi
done < "$LIST"
verb=$([ "$DELETE" = 1 ] && echo deleted || echo "would delete (run again with --delete)")
if [ "$CAPSET" = 0 ]; then
  echo "prune-runs: $listed run(s) older than $DAYS days ($((bytes / 1024)) MB) $verb; each scene's newest run kept ($kept)"
  exit 0
fi
over=""; left_mb=$((left / 1024))
if [ "$left" -gt $((CAP * 1024)) ]; then
  over=", over the cap"; left_mb=$(((left + 1023) / 1024))   # rounded up: never "N MB left, the cap is N MB"
  echo "prune-runs: still over the cap: $left_mb MB left, the cap is $CAP MB; what is left is each scene's newest run ($kept), never deleted"
fi
echo "prune-runs: $listed run(s) ($((bytes / 1024)) MB) $verb: $age_n older than $DAYS days ($((age_kb / 1024)) MB), $cap_n over the cap of $CAP MB ($((cap_kb / 1024)) MB); $left_mb MB left$over; each scene's newest run kept ($kept)"
