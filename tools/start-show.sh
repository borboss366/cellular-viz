#!/bin/sh
# tools/start-show.sh: the show from the Mac, served from a pin on http://localhost:8790
# (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 2; docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md task 7).
#
#   sh tools/start-show.sh <pin name> [--dir <tracks folder>] [--in <input>] [--no-chrome] [--dry-run]
#
# The work is in tools/start-show.mjs (its header says what it does); this checks Node first.
set -eu
need=26
v=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$v" -lt "$need" ]; then echo "start-show: Node $need or newer is needed (found: $(node -v 2>/dev/null || echo none))" >&2; exit 2; fi
exec node "$(dirname "$0")/start-show.mjs" "$@"
