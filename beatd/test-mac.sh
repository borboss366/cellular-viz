#!/bin/sh
# beatd/test-mac.sh: the Mac run (docs/TEAMS.md, "Testing: who proves what", layer 3).
#
#   sh beatd/test-mac.sh        from anywhere inside a clean checkout; no arguments, nothing to configure
#
# For each tracker (aubio, madmom, beatnet): remove .venv, build it fresh from the "# build:" lines of
# beatd/pins/<id>.txt only, run beatd/pins/smoke_<id>.py and compare its "120 bpm:", "128 bpm:" and "delay:" lines with
# beatd/pins/<id>.md ("speed:" is printed, not compared); for aubio and beatnet, also python -m beatd.test_<id> in that same .venv
# (BEATD_VENV_<ID>=.venv); remove .venv. Then beatd's live env the same way, from
# beatd/pins/beatd.txt, and in it: sounddevice lists the input devices (listing opens no device, so macOS asks nothing)
# and python -m beatd.test_audio and python -m beatd.test_madmom run. Then beatd's own tests (python3 -m beatd.selftest,
# node --test qa/runner/test/beatd.test.mjs), and the timing test in the live env; remove .venv. The timing test runs
# only with the audio interface plugged in (found as tools/mac-check.sh's "Line input", the first one listed):
# python -m beatd.timing opens it with audio.LiveInput for 10 s, so macOS may ask for microphone permission the first
# time (allow it for the terminal: System Settings > Privacy & Security > Microphone). Without it: "not run".
#
# Refuses (exit 2, one line "refused: <reason>", nothing run) unless: macOS on arm64, a clean checkout (untracked files
# included), OBS and Resolume not running, conda, node and python3 on PATH. stdout is only the summary; every step's
# output goes to its own file in a fresh mktemp -d folder outside the checkout, named on the last line. Exit 0 when
# nothing failed, 1 when anything failed ("not run" is not a failure). On any end, Control-C included, the checkout is
# clean again: no .venv (the smoke scripts' wav files live in it), no __pycache__. POSIX sh. Plain ASCII.

TRACKERS='aubio madmom beatnet'

refuse() { echo "refused: $1"; exit 2; }

# ---- preconditions
[ "$(uname -s 2>/dev/null)" = Darwin ] || refuse "not macOS"
[ "$(uname -m 2>/dev/null)" = arm64 ] || refuse "not arm64 ($(uname -m 2>/dev/null))"
command -v git >/dev/null 2>&1 || refuse "no git on PATH"
ROOT=$(cd "$(dirname "$0")" 2>/dev/null && git rev-parse --show-toplevel 2>/dev/null)
[ -n "$ROOT" ] && [ -f "$ROOT/beatd/test-mac.sh" ] || refuse "not inside a cellular-viz checkout"
cd "$ROOT" || refuse "cannot enter $ROOT"
dirty=$(git status --porcelain 2>/dev/null | head -n 3 | awk '{ printf "%s%s", (n++ ? ", " : ""), $2 }')
[ -z "$dirty" ] || refuse "the checkout is not clean ($dirty)"
# the run must never happen during a set; OBS or Resolume running is the sign the script can see
for p in OBS Arena Avenue; do
  pgrep -ix "$p" >/dev/null 2>&1 && refuse "$p is running (never during a set)"
done
for c in conda node python3; do
  command -v "$c" >/dev/null 2>&1 || refuse "no $c on PATH"
done

# ---- the run
TMP=${TMPDIR:-/tmp}
LOG=$(mktemp -d "${TMP%/}/beatd-mac-run.XXXXXX") || refuse "mktemp -d failed"
export PYTHONDONTWRITEBYTECODE=1
STARTED=$(date '+%Y-%m-%d %H:%M:%S')

cleanup() {
  rm -rf "$ROOT/.venv"
  find "$ROOT/beatd" -name __pycache__ -type d -prune -exec rm -rf {} + 2>/dev/null
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

NPASS=0; NFAIL=0; NNOT=0; OUT=''
line() {   # status text : one summary line, counted
  case "$1" in PASS) NPASS=$((NPASS + 1)) ;; FAIL) NFAIL=$((NFAIL + 1)) ;; *) NNOT=$((NNOT + 1)) ;; esac
  OUT="$OUT$2
"
}

build() {   # id : runs the "# build:" lines of beatd/pins/<id>.txt in order; prints why on failure
  pins="beatd/pins/$1.txt"
  [ -f "$pins" ] || { echo "no $pins"; return 1; }
  steps=$(sed -n 's/^# build: //p' "$pins")
  [ -n "$steps" ] || { echo "no # build: lines in $pins"; return 1; }
  # the whole recipe is checked before any of it runs
  bad=$(printf '%s\n' "$steps" | grep -v -E '^(conda create -y -p \.venv |\.venv/bin/python -m pip install )' | head -n 1)
  [ -n "$bad" ] || bad=$(printf '%s\n' "$steps" | grep -E "[;&|\`$<>()\\\\'\"*?[]" | head -n 1)
  [ -z "$bad" ] || { echo "refused build line: $bad"; return 1; }
  n=0
  set -f
  while IFS= read -r s; do
    n=$((n + 1))
    echo "\$ $s" >> "$LOG/env-$1.log"
    # shellcheck disable=SC2086 # the line is split into words on purpose; globbing is off and metacharacters refused
    $s >> "$LOG/env-$1.log" 2>&1 < /dev/null || { set +f; echo "build line $n failed"; return 1; }
  done <<EOF
$steps
EOF
  set +f
}

for id in $TRACKERS; do
  rm -rf .venv
  t0=$(date +%s)
  why=$(build "$id")
  if [ $? -eq 0 ]; then
    line PASS "env $id: PASS $(( $(date +%s) - t0 )) s"
    .venv/bin/python "beatd/pins/smoke_$id.py" > "$LOG/smoke-$id.log" 2>&1 < /dev/null
    rc=$?
    speed=$(sed -n 's/^speed: //p' "$LOG/smoke-$id.log" | head -n 1)
    got=''; fails=''
    for key in '120 bpm' '128 bpm' delay; do
      want=$(grep -m 1 "^$key: " "beatd/pins/$id.md")
      have=$(grep -m 1 "^$key: " "$LOG/smoke-$id.log")
      got="$got | ${have:-$key: missing}"
      if [ -z "$want" ]; then fails="$fails; no $key line in $id.md"
      elif [ -z "$have" ]; then fails="$fails; no $key line in the output"
      elif [ "$want" != "$have" ]; then fails="$fails; expected \"$want\", actual \"$have\""; fi
    done
    if [ "$rc" -ne 0 ]; then line FAIL "smoke $id: FAIL exit $rc (see smoke-$id.log)${fails:+$fails}"
    elif [ -n "$fails" ]; then line FAIL "smoke $id: FAIL ${fails#; } | speed: ${speed:-missing}"
    else line PASS "smoke $id: PASS$got | speed: ${speed:-missing}"; fi
    # an own-env source (aubio, beatnet) through beatd's path, in the env just built: env_python takes it from
    # BEATD_VENV_<ID> (sources/child.py), so no second env is built
    case $id in aubio|beatnet)
      if env "BEATD_VENV_$(echo "$id" | tr a-z A-Z)=.venv" .venv/bin/python -m "beatd.test_$id" > "$LOG/beatd-$id.log" 2>&1 < /dev/null; then
        line PASS "beatd $id: PASS | $(grep -m 1 "^beatd test_$id: ok" "$LOG/beatd-$id.log")"
      else line FAIL "beatd $id: FAIL exit $? ($(grep -m 1 "^beatd test_$id: FAIL" "$LOG/beatd-$id.log" || tail -n 1 "$LOG/beatd-$id.log"))"; fi
    esac
  else
    line FAIL "env $id: FAIL $why (see env-$id.log)"
    line 'not run' "smoke $id: not run (no env)"
    case $id in aubio|beatnet) line 'not run' "beatd $id: not run (no env)" ;; esac
  fi
  rm -rf .venv
done

# beatd's live env, and the audio checks in it: the device list (no device opened) and the file input's tests
rm -rf .venv
t0=$(date +%s)
why=$(build beatd)
if [ $? -eq 0 ]; then
  line PASS "env beatd: PASS $(( $(date +%s) - t0 )) s"
  if .venv/bin/python -c 'import sounddevice as sd; ins = [d["name"] for d in sd.query_devices() if d["max_input_channels"] > 0]; print("sounddevice", sd.__version__, "input devices:", len(ins), ins)' > "$LOG/beatd-audio.log" 2>&1 < /dev/null; then
    ndev=$(sed -n 's/^sounddevice .* input devices: \([0-9]*\) .*/\1/p' "$LOG/beatd-audio.log" | head -n 1)
    if .venv/bin/python -m beatd.test_audio >> "$LOG/beatd-audio.log" 2>&1 < /dev/null; then
      line PASS "beatd audio: PASS $(grep -m 1 '^beatd test_audio: ' "$LOG/beatd-audio.log") | input devices: ${ndev:-?}"
    else line FAIL "beatd audio: FAIL exit $? ($(tail -n 1 "$LOG/beatd-audio.log"))"; fi
  else line FAIL "beatd audio: FAIL sounddevice cannot list the devices ($(tail -n 1 "$LOG/beatd-audio.log"))"; fi
  if .venv/bin/python -m beatd.test_madmom > "$LOG/beatd-madmom.log" 2>&1 < /dev/null; then
    worst=$(sed -n 's/^beatd test_madmom: worst \([0-9.]*\) ms$/\1/p' "$LOG/beatd-madmom.log" | head -n 1)
    line PASS "beatd madmom: PASS | $(grep -m 1 '^beatd test_madmom: ok' "$LOG/beatd-madmom.log") | worst ${worst:-?} ms"
  else line FAIL "beatd madmom: FAIL exit $? ($(grep -m 1 '^beatd test_madmom: FAIL' "$LOG/beatd-madmom.log" || tail -n 1 "$LOG/beatd-madmom.log"))"; fi
  liveenv=1
else
  line FAIL "env beatd: FAIL $why (see env-beatd.log)"
  line 'not run' "beatd audio: not run (no env)"
  line 'not run' "beatd madmom: not run (no env)"
  liveenv=0
fi

if python3 -m beatd.selftest > "$LOG/beatd-selftest.log" 2>&1 < /dev/null; then line PASS "beatd selftest: PASS"
else line FAIL "beatd selftest: FAIL exit $? ($(tail -n 1 "$LOG/beatd-selftest.log"))"; fi
if python3 -m beatd.test_child > "$LOG/beatd-child.log" 2>&1 < /dev/null; then
  line PASS "beatd child: PASS | $(grep -m 1 '^beatd test_child: ok' "$LOG/beatd-child.log")"
else line FAIL "beatd child: FAIL exit $? ($(grep -m 1 '^beatd test_child: FAIL' "$LOG/beatd-child.log" || tail -n 1 "$LOG/beatd-child.log"))"; fi
if node --test qa/runner/test/beatd.test.mjs > "$LOG/beatd-node-test.log" 2>&1 < /dev/null; then line PASS "beatd node test: PASS"
else line FAIL "beatd node test: FAIL exit $? (see beatd-node-test.log)"; fi

# The audio interface, found as tools/mac-check.sh finds its "Line input" (every device with input channels, minus
# BlackHole and the Mac's own microphone): its own result, read from its JSON
sh tools/mac-check.sh --no-open --json > "$LOG/timing-mac-check.json" 2>&1 < /dev/null
iface=$(sed -n 's/.*"status":"PASS","item":"Line input","detail":"\([^"]*\)".*/\1/p' "$LOG/timing-mac-check.json" | head -n 1)
iface=${iface%%, *}
if [ -z "$iface" ]; then line 'not run' "timing test: not run (no audio interface)"
elif [ "$liveenv" -ne 1 ]; then line 'not run' "timing test: not run (no env; interface: $iface)"
else
  echo "beatd mac run: opening $iface for 10 s for the timing test (macOS may ask for microphone permission)" >&2
  .venv/bin/python -m beatd.timing "$iface" > "$LOG/timing.log" 2>&1 < /dev/null
  rc=$?
  have=$(grep -m 1 '^timing test: ' "$LOG/timing.log")
  case "$rc:$have" in
    "0:timing test: PASS"*) line PASS "$have" ;;
    *"timing test: FAIL"*) line FAIL "$have" ;;
    *) line FAIL "timing test: FAIL exit $rc ($(tail -n 1 "$LOG/timing.log"))" ;;
  esac
fi
rm -rf .venv

if [ "$NFAIL" -eq 0 ]; then result=PASS; else result=FAIL; fi
echo "beatd mac run"
echo "commit: $(git rev-parse HEAD)"
echo "machine: macOS $(sw_vers -productVersion) ($(sw_vers -buildVersion)) $(uname -m), $(sysctl -n machdep.cpu.brand_string)"
echo "date: $STARTED"
printf '%s' "$OUT"
echo "result: $result ($NPASS passed, $NFAIL failed, $NNOT not run)"
echo "log: $LOG"
[ "$NFAIL" -eq 0 ] || exit 1
exit 0
