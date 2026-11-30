#!/bin/sh
# beatd task 1: the offline comparison of live beat trackers on one recording (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md
# task 1, docs/CELLULAR_VIZ_BRIEF_BEAT_BAKEOFF.md). Approved by the user (26 Nov) as a fixed script QA box may run.
#
# QA box types it the same way every time, from the runner's clone (RUNNER_HOME):
#   sh /path/to/cellular-viz-runner/qa/bakeoff.sh <session> <row> [tracker ...]
#   e.g.  sh qa/bakeoff.sh conductor-20261126-223503 wired-1
# <session>: the conductor session whose recording is compared (<sessions>/<session>.wav, with its .jsonl log and
# .wav.json when they are there); <row>: the name the report uses (wired-1, mic-1, mix-1). Trackers: aubio madmom
# madmom-house beatnet by default (qa/bakeoff/<id>.txt; madmom-house is madmom with the house sets' 110-140 bpm range,
# in madmom's venv). btrack is the replacement (VIZ research, 28 Nov): it runs when an arm was dropped or failed
# (BAKEOFF_REPLACE=0: never), offline-only. Each arm also writes <id>.beats.jsonl (qa/bakeoff_run.py).
#
# Steps, each one line of output:
#   1. the reference: Beat This! over the recording (the venv of qa/ref-beats.sh; run that script once first)
#   2. per tracker: its own venv under the data folder, installed within an hour (BAKEOFF_INSTALL_S, default 3600) or
#      dropped with one line why: qa/bakeoff/<id>.pre.txt (build tools, numpy), then <id>.txt with
#      --no-build-isolation (source builds against the venv's own numpy), then <id>.nodeps.txt with --no-deps; then
#      qa/bakeoff_run.py runs it causally over the recording (at most BAKEOFF_RUN_S, default 4 h). A dropped or
#      failed tracker is a row in the report, never a stop. Pins and recipes: VIZ research's install check, 26 Nov.
#   3. the scorer (qa/bakeoff-score.mjs): <out>/report.md and <out>/result.json
# Output: <data>/bakeoff/<row>/ (outside git). The recording is read in place, never copied; the outputs hold beat
# times and numbers only, no names (R9). Heavy steps wait for the GPU lock (qa/gpu-lock.sh), as the runner does.
# Nothing is tuned to the recording; each tracker runs with its authors' online defaults (madmom-house: one genre range,
# 110-140 bpm, the same for every recording, as its own row beside madmom's defaults).
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
DATA=${QA_DATA_DIR:-/home/puggie/pi-durable-worker/data/qa-audio}
SESS=${CONDUCTOR_SESSIONS:-$DATA/sessions}
INSTALL_S=${BAKEOFF_INSTALL_S:-3600}
RUN_S=${BAKEOFF_RUN_S:-14400}
export PIP_CACHE_DIR="$DATA/.cache/pip" PIP_DISABLE_PIP_VERSION_CHECK=1 TORCH_HOME="$DATA/.models"
# one thread for BLAS / OpenMP in every run: CPU per second of audio compares trackers, not BLAS builds (madmom #524)
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1

die() { echo "bakeoff.sh: $*" >&2; exit 1; }
[ $# -ge 2 ] || die "usage: sh qa/bakeoff.sh <session like conductor-20261126-223503> <row like wired-1> [tracker ...]"
SESSION=$1; ROW=$2; shift 2
echo "$SESSION" | grep -Eq '^conductor-[0-9]{8}-[0-9]{6}(-[a-z0-9]{1,8})?$' || die "not a session name: $SESSION"
echo "$ROW" | grep -Eq '^[a-z][a-z0-9-]{0,23}$' || die "not a row name (like wired-1): $ROW"
TRACKERS=${*:-aubio madmom madmom-house beatnet}
REPLACE=${BAKEOFF_REPLACE:-1}
# BAKEOFF_REUSE=1: a tracker whose last run here is ok is not run again (a scorer update re-reads its JSON)
REUSE=${BAKEOFF_REUSE:-0}
# BAKEOFF_LIVE=beatd-MMDD-HHMM.jsonl: the live beatd file of this session (in the sessions folder), for the diagnosis
LIVE=${BAKEOFF_LIVE:-}
if [ -n "$LIVE" ]; then
  echo "$LIVE" | grep -Eq '^beatd-[0-9]{4}-[0-9]{4}\.jsonl$' || die "not a beatd file name (like beatd-1129-2352.jsonl): $LIVE"
fi
# BAKEOFF_CLICKS=230.4-299.5@120,2160-2209.5@112.8: the click sections (recording s, @ bpm) for the click delay (#389)
CLICKS=${BAKEOFF_CLICKS:-}
if [ -n "$CLICKS" ]; then
  echo "$CLICKS" | grep -Eq '^[0-9]+(\.[0-9]+)?-[0-9]+(\.[0-9]+)?@[0-9]+(\.[0-9]+)?(,[0-9]+(\.[0-9]+)?-[0-9]+(\.[0-9]+)?@[0-9]+(\.[0-9]+)?)*$' || die "not click windows (like 230.4-299.5@120,2160-2209.5@112.8): $CLICKS"
fi
base_of() { case $1 in madmom-house) echo madmom ;; *) echo "$1" ;; esac; }   # the install list and venv an arm uses
for id in $TRACKERS btrack; do b=$(base_of "$id"); [ -f "$HERE/bakeoff/$b.txt" ] || die "no install list qa/bakeoff/$b.txt for tracker $id"; done

WAV=$SESS/$SESSION.wav; LOG=$SESS/$SESSION.jsonl; WJ=$SESS/$SESSION.wav.json
[ -f "$WAV" ] || die "no recording $WAV"
command -v python3 >/dev/null 2>&1 || die "no python3 on PATH"
command -v node >/dev/null 2>&1 || die "no node on PATH"
command -v timeout >/dev/null 2>&1 || die "no timeout (coreutils) on PATH"
OUT=$DATA/bakeoff/$ROW
mkdir -p "$OUT" "$PIP_CACHE_DIR" "$TORCH_HOME" "$DATA/.cache"
echo "bakeoff $ROW: $(du -m "$WAV" | cut -f1) MB recording; out $OUT; trackers: $TRACKERS"

# a JSON row for a tracker that never ran: { tracker, status, why } (python3 writes it, so the why is escaped)
note() {   # id status why
  python3 - "$OUT/$1.json" "$1" "$2" "$3" <<'EOF'
import json, sys
out, tid, status, why = sys.argv[1:5]
with open(out, 'w') as f:
    json.dump({'version': 1, 'tracker': tid, 'status': status, 'why': why[:200]}, f)
    f.write('\n')
EOF
  echo "$1: $2 ($3)"
}

# ---- 1. the reference ----------------------------------------------------------------------------------------------
REFPY=$DATA/.venv-beatthis/bin/python
if [ ! -s "$OUT/ref.beats" ] || [ "$WAV" -nt "$OUT/ref.beats" ]; then
  [ -x "$REFPY" ] || die "no Beat This! venv at $DATA/.venv-beatthis: run qa/ref-beats.sh once first"
  sh "$HERE/gpu-lock.sh" "bakeoff-ref-$ROW" "$REFPY" "$HERE/bakeoff_ref.py" --wav "$WAV" --out "$OUT/ref" || die "the reference failed"
else
  echo "reference: up to date ($(wc -l < "$OUT/ref.beats") beats)"
fi

# ---- 2. the trackers -----------------------------------------------------------------------------------------------
make_venv() {   # dir: a venv with pip (Debian's python3 may have no ensurepip: bare venv + get-pip.py, as ref-beats.sh)
  py=$1/bin/python
  if [ -x "$py" ] && "$py" -m pip --version >/dev/null 2>&1; then return 0; fi
  rm -rf "$1"
  if python3 -m venv "$1" >/dev/null 2>&1 && "$py" -m pip --version >/dev/null 2>&1; then return 0; fi
  rm -rf "$1"
  python3 -m venv --without-pip "$1" || return 1
  [ -s "$DATA/.cache/get-pip.py" ] || python3 -c 'import sys, urllib.request; urllib.request.urlretrieve("https://bootstrap.pypa.io/get-pip.py", sys.argv[1])' "$DATA/.cache/get-pip.py" || return 1
  "$py" "$DATA/.cache/get-pip.py" -q && "$py" -m pip --version >/dev/null 2>&1
}
check_import() {   # id -> the import that proves the tracker is usable
  case $1 in
    aubio) echo 'import aubio' ;;
    madmom) echo 'import madmom.features.beats' ;;
    beatnet) echo 'import sys, types; sys.modules.setdefault("pyaudio", types.ModuleType("pyaudio")); from BeatNet.BeatNet import BeatNet' ;;
    btrack) echo 'import btrack_beat_tracker' ;;
    *) echo 'pass' ;;
  esac
}
run_arm() {   # id: install (or reuse) its venv, then run it; a dropped or failed arm is a row, never a stop
  id=$1; b=$(base_of "$id")
  VENV=$DATA/.venv-bakeoff-$b; PY=$VENV/bin/python; REQ=$HERE/bakeoff/$b.txt; NODEPS=$HERE/bakeoff/$b.nodeps.txt
  PRE=$HERE/bakeoff/$b.pre.txt
  SUM=$(cat "$PRE" "$REQ" "$NODEPS" 2>/dev/null | cksum | cut -d' ' -f1)
  # madmom: the vote's venv (qa/ref-beats-vote.sh) already has a madmom that imports on this box (a git build, or the
  # prebuilt wheel with its metadata fixed); it is used as it is, nothing installed or changed in it
  if [ "$b" = madmom ] && [ -x "$DATA/.venv-vote/bin/python" ] && "$DATA/.venv-vote/bin/python" -c "$(check_import madmom)" >/dev/null 2>&1; then
    PY=$DATA/.venv-vote/bin/python
    echo "$id: the vote's venv, madmom $("$PY" -c 'import importlib.metadata as m; print(m.version("madmom"))' 2>/dev/null || echo '?')"
  elif [ ! -f "$VENV/.bakeoff-ok-$SUM" ]; then
    echo "$id: installing (at most ${INSTALL_S} s) from qa/bakeoff/$b.txt"
    LOGF=$OUT/$b.install.log
    if make_venv "$VENV" > "$LOGF" 2>&1 && timeout "$INSTALL_S" sh -c '
        set -e
        if [ -f "$5" ]; then "$1" -m pip install -q -r "$5"; fi
        "$1" -m pip install -q --no-build-isolation -r "$2"
        if [ -f "$3" ]; then "$1" -m pip install -q --no-deps --no-build-isolation -r "$3"; fi
        "$1" -c "$4"' sh "$PY" "$REQ" "$NODEPS" "$(check_import "$id")" "$PRE" >> "$LOGF" 2>&1; then
      rm -f "$VENV"/.bakeoff-ok-*; touch "$VENV/.bakeoff-ok-$SUM"
      echo "$id: installed"
    else
      WHY=$(grep -v '^\s*$' "$LOGF" | tail -n 1 | cut -c1-180)
      note "$id" dropped "did not install within ${INSTALL_S} s: ${WHY:-no output}"
      return 0
    fi
  fi
  if timeout "$RUN_S" sh "$HERE/gpu-lock.sh" "bakeoff-$id-$ROW" "$PY" "$HERE/bakeoff_run.py" --tracker "$id" --wav "$WAV" --out "$OUT/$id.json"; then
    :
  elif [ ! -s "$OUT/$id.json" ] || ! grep -q '"status": "failed"' "$OUT/$id.json"; then
    note "$id" failed "no result within ${RUN_S} s or the run crashed (see the output above)"
  fi
}
rm -f "$OUT/btrack.json" "$OUT/btrack.beats.jsonl"   # the replacement row is only there when it ran this time
DEAD=
for id in $TRACKERS; do
  if [ "$REUSE" = 1 ] && grep -q '"status": "ok"' "$OUT/$id.json" 2>/dev/null; then echo "$id: reused (its last run here)"; else run_arm "$id"; fi
  grep -q '"status": "ok"' "$OUT/$id.json" 2>/dev/null || DEAD="$DEAD $id"
done
# the replacement: btrack (offline-only) when an arm was dropped or failed, unless asked for already or switched off
case " $TRACKERS " in *" btrack "*) ;; *)
  if [ -n "$DEAD" ] && [ "$REPLACE" != 0 ]; then echo "replacement for$DEAD: btrack (offline-only)"; run_arm btrack; fi ;;
esac

# ---- 3. the score --------------------------------------------------------------------------------------------------
set -- --row "$ROW" --ref "$OUT/ref.beats" --dir "$OUT" --md "$OUT/report.md" --json "$OUT/result.json"
if [ -f "$LOG" ] && [ -f "$WJ" ]; then set -- "$@" --log "$LOG" --wavjson "$WJ"
else echo "no session log or .wav.json next to the recording: ours (alone, with the hand) are left out"; fi
node "$HERE/bakeoff-score.mjs" "$@" || die "the scorer failed"
echo "report: $OUT/report.md (send it as it is: rows and numbers only)"

# ---- 4. the diagnosis (qa/session-diag.mjs): the reference's tempo, offsets over time, no-beat time and level ---------
set -- --row "$ROW" --ref "$OUT/ref.beats" --dir "$OUT" --wav "$WAV" --md "$OUT/diag.md" --json "$OUT/diag.json"
if [ -f "$LOG" ] && [ -f "$WJ" ]; then set -- "$@" --log "$LOG" --wavjson "$WJ"; fi
if [ -n "$CLICKS" ]; then set -- "$@" --clicks "$CLICKS"; fi
if [ -n "$LIVE" ]; then
  if [ -f "$SESS/$LIVE" ]; then set -- "$@" --live "$SESS/$LIVE"; else echo "no live file $LIVE in the sessions folder: the live rows are left out"; fi
fi
if node "$HERE/session-diag.mjs" "$@" > /dev/null; then echo "diagnosis: $OUT/diag.md (send it as it is: rows and numbers only)"
else echo "the diagnosis failed (the report above stands)"; fi
