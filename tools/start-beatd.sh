#!/bin/sh
# tools/start-beatd.sh: start beatd on the show Mac (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md tasks 2 and 5), in the
# style of tools/start-chrome.sh.
#
#   sh tools/start-beatd.sh --in CODEC            madmom on the live input whose name has CODEC in it, to the relay
#   BEATD_IN=CODEC sh tools/start-beatd.sh        the same, the input from the environment
#   sh tools/start-beatd.sh --source fake:120     the fake metronome, no input, no live env needed
#   sh tools/start-beatd.sh --source madmom ...   any beatd arguments (python3 -m beatd --help)
#   sh tools/start-beatd.sh --dry-run ...         print the command, run nothing
#
# With no --source it starts madmom. madmom needs an input and the live env:
#   - the input is --in (a part of the input's name), else the environment variable BEATD_IN (--in-file <wav> also
#     does). With neither, it stops and prints the names of the audio inputs it can see (from system_profiler, as
#     tools/mac-check.sh lists them; nothing is opened) and an example line. It never guesses a device.
#   - the live env is beatd/.venv, built from the "# build:" lines of beatd/pins/beatd.txt with .venv changed to
#     beatd/.venv. Without it, it stops with that build command. Nothing is installed here.
# A source list of only fakes needs neither: it runs in the system python3 (the standard library only) when there is no
# beatd/.venv, and BEATD_IN is not used.
#
# The relay is conduct-serve's on the box, reached through the normal tunnel (ssh -L 8790:localhost:8790 ...):
# ws://127.0.0.1:8790/relay?v=1 (BEATD_RELAY to change it).
# Stop it with Control-C; if it stops, the pages and the conductor carry on without it.
HERE=$(cd "$(dirname "$0")/.." && pwd)
RELAY=${BEATD_RELAY:-ws://127.0.0.1:8790/relay?v=1}
PINS=$HERE/beatd/pins/beatd.txt
# the env's python3, not python: the same name as without the env (conda envs have both)
VENV_PY=$HERE/beatd/.venv/bin/python3
DRY=0 HAS_SRC=0 HAS_RELAY=0 HAS_IN=0 HAS_FILE=0 LIVE=0 NEXT=
for a do
  shift
  # a source other than the fake needs the input and the live env (the value of --source X is the next argument)
  if [ "$NEXT" = src ]; then case $a in fake|fake:*|fake@*) ;; *) LIVE=1 ;; esac; fi
  NEXT=
  case $a in
    --dry-run) DRY=1; continue ;;
    --source) HAS_SRC=1 NEXT=src ;;
    --source=*) HAS_SRC=1; case ${a#--source=} in fake|fake:*|fake@*) ;; *) LIVE=1 ;; esac ;;
    --relay|--relay=*) HAS_RELAY=1 ;;
    --in|--in=*) HAS_IN=1 ;;
    --in-file|--in-file=*) HAS_FILE=1 ;;
  esac
  set -- "$@" "$a"
done
[ "$HAS_RELAY" = 1 ] || set -- --relay "$RELAY" "$@"
[ "$HAS_SRC" = 1 ] || { set -- "$@" --source madmom; LIVE=1; }
if [ "$LIVE" = 1 ] && [ "$HAS_IN" = 0 ] && [ "$HAS_FILE" = 0 ]; then
  if [ -n "$BEATD_IN" ]; then set -- "$@" --in "$BEATD_IN"; HAS_IN=1
  else
    {
      echo "start-beatd: madmom needs an input: give --in <part of its name>, or set BEATD_IN. Nothing started."
      if command -v system_profiler >/dev/null 2>&1; then
        # the same reading as tools/mac-check.sh's "Line input": every device with input channels (no stream opened)
        ins=$(system_profiler SPAudioDataType 2>/dev/null | awk '/^        [^ ].*:$/ { n = $0; sub(/^ +/, "", n); sub(/:$/, "", n) } /^ +Input Channels: *[1-9]/ { if (n != "") print n; n = "" }')
        if [ -n "$ins" ]; then echo "The audio inputs this Mac can see:"; printf '%s\n' "$ins" | sed 's/^/  /'
        else echo "No audio input found: connect the USB audio interface."; fi
      else echo "(no system_profiler here, so no list of the audio inputs)"; fi
      echo "For example, for the interface named \"USB AUDIO  CODEC\":"
      echo "  sh tools/start-beatd.sh --in CODEC"
      echo "  BEATD_IN=CODEC sh tools/start-beatd.sh"
    } >&2
    exit 1
  fi
fi
if [ -x "$VENV_PY" ]; then PY=$VENV_PY
elif [ "$LIVE" = 1 ] || [ "$HAS_IN" = 1 ]; then
  if [ "$LIVE" = 1 ]; then what=madmom; else what=--in; fi
  echo "start-beatd: $what needs the live env beatd/.venv; build it from $HERE: $(sed -n 's/^# build: //p' "$PINS" | sed 's#\.venv#beatd/.venv#g' | awk '{ printf "%s%s", (n++ ? " && " : ""), $0 }')" >&2
  exit 1
else PY=python3; fi
if [ "$DRY" = 1 ]; then echo "cd $HERE && $PY -m beatd $*"; exit 0; fi
command -v "$PY" >/dev/null 2>&1 || { echo "start-beatd: no python3 (install Python 3.11)" >&2; exit 1; }
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' || { echo "start-beatd: $("$PY" -V 2>&1) is too old (3.9+)" >&2; exit 1; }
cd "$HERE" || exit 1
exec "$PY" -m beatd "$@"
