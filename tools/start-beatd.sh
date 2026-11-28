#!/bin/sh
# tools/start-beatd.sh: start beatd on the show Mac (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 2), in the style of
# tools/start-chrome.sh.
#
#   sh tools/start-beatd.sh                       the fake metronome at 120 bpm, to the relay through the tunnel
#   sh tools/start-beatd.sh --source fake:128     any beatd arguments (python3 -m beatd --help)
#   sh tools/start-beatd.sh --in M-Track ...      the live audio input (needs beatd/.venv, see below)
#   sh tools/start-beatd.sh --dry-run             print the command, run nothing
#
# The relay is conduct-serve's on the box, reached through the normal tunnel (ssh -L 8790:localhost:8790 ...):
# ws://127.0.0.1:8790/relay?v=1 (BEATD_RELAY to change it). With beatd/.venv (the live env, built from the "# build:"
# lines of beatd/pins/beatd.txt with .venv changed to beatd/.venv) it runs in that env's python3; without it, in the
# system python3 (the standard library only: the fake and --in-file work, --in does not). Nothing is installed here.
# Stop it with Control-C; if it stops, the pages and the conductor carry on without it.
HERE=$(cd "$(dirname "$0")/.." && pwd)
RELAY=${BEATD_RELAY:-ws://127.0.0.1:8790/relay?v=1}
PINS=$HERE/beatd/pins/beatd.txt
# the env's python3, not python: the same name as without the env (conda envs have both)
VENV_PY=$HERE/beatd/.venv/bin/python3
DRY=0 HAS_SRC=0 HAS_RELAY=0 HAS_IN=0
for a do
  shift
  case $a in
    --dry-run) DRY=1; continue ;;
    --source|--source=*) HAS_SRC=1 ;;
    --relay|--relay=*) HAS_RELAY=1 ;;
    --in|--in=*) HAS_IN=1 ;;
  esac
  set -- "$@" "$a"
done
[ "$HAS_RELAY" = 1 ] || set -- --relay "$RELAY" "$@"
[ "$HAS_SRC" = 1 ] || set -- "$@" --source fake:120
if [ -x "$VENV_PY" ]; then PY=$VENV_PY
elif [ "$HAS_IN" = 1 ]; then
  echo "start-beatd: --in needs the live env beatd/.venv; build it from $HERE: $(sed -n 's/^# build: //p' "$PINS" | sed 's#\.venv#beatd/.venv#g' | awk '{ printf "%s%s", (n++ ? " && " : ""), $0 }')" >&2
  exit 1
else PY=python3; fi
if [ "$DRY" = 1 ]; then echo "cd $HERE && $PY -m beatd $*"; exit 0; fi
command -v "$PY" >/dev/null 2>&1 || { echo "start-beatd: no python3 (install Python 3.11)" >&2; exit 1; }
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' || { echo "start-beatd: $("$PY" -V 2>&1) is too old (3.9+)" >&2; exit 1; }
cd "$HERE" || exit 1
exec "$PY" -m beatd "$@"
