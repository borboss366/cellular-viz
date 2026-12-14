#!/bin/sh
# tools/pin-set.sh: make a pinned set, ~/cv-shows/<name>/ (docs/CELLULAR_VIZ_BRIEF_SETS.md, "A pinned set").
#
#   sh tools/pin-set.sh <set> <name> [<commit>] [--profile <offset profile>] [--no-push] [--dry-run]
#   sh tools/pin-set.sh --verify <name>
#
# The work is in tools/pin-set.mjs (its header says what a pin holds); this checks Node first.
set -eu
need=26
v=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$v" -lt "$need" ]; then echo "pin-set: Node $need or newer is needed (found: $(node -v 2>/dev/null || echo none))" >&2; exit 2; fi
exec node "$(dirname "$0")/pin-set.mjs" "$@"
