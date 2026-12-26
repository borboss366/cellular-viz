#!/bin/sh
# tools/study-bench/box-run.sh: #616 stage 2's box run, as one test in a scratch clone ("Working on the box",
# docs/AGENT_MAC_BUILDERS.md). Inside the runner's container, with the queue idle (qa/status.sh); it takes the GPU
# lock the way the runner does (qa/gpu-lock.sh), so it waits for a run in progress rather than sharing the GPU, and
# then, with the lock held, waits for the GPU itself to go idle as qa/test-pr.sh does (qa/runner/gpu-idle.mjs: the lock
# does not see ollama or other work on the host). Busy again after the run: the log and out/ say so, exit 3.
# Chromium gets radeonsi_sync_compile=true, as every pixel-measuring Chrome on the box (#562, qa/runner/gpu.mjs).
#   1. scratch clones: cellular-viz at <branch> in /tmp/study-bench, glsl-studies at fbd8580 in /tmp/study-bench-refs
#   2. the 28 of tools/study-bench/list-616.txt through run.mjs --browser box, about 32 min (65 s a study), once the
#      GPU has been idle (up to STUDY_BENCH_GPU_WAIT_MIN, default 30, then exit 2 with nothing run)
#   3. the results and stills packed into /tmp/study-bench-box.tgz; both scratch clones removed
#
#   sh box-run.sh [<branch>]        copied into the container first (podman cp; README.md, "On the box"); the branch
#                                   defaults to mac/study-bench
# Nothing of the studies leaves the box but the stills and numbers in the tarball, which is fetched to the Mac's out/.
# Exit: run.mjs's code (0; 4 when a study lost the WebGL context), 2 when the GPU never went idle, 3 when it was busy
# again after the run (the numbers may be shared with that work).
set -eu
T=/tmp/study-bench; R=/tmp/study-bench-refs; B=${1:-mac/study-bench}; WAIT=${STUDY_BENCH_GPU_WAIT_MIN:-30}
export radeonsi_sync_compile="${radeonsi_sync_compile:-true}"
COMMIT=fbd8580b87b6b29578f3a4a0f9249128a7de64c9
: "${QA_HOME:?QA_HOME is not set, run it inside the cv-runner container with the env file}"
rm -rf "$T" "$R"
trap 'rm -rf "$T" "$R"' EXIT
trap 'exit 143' TERM INT   # dash runs the EXIT trap on exit only: a caught TERM must end the script, not go on
git clone -q https://github.com/borboss366/cellular-viz.git "$T"
git -C "$T" checkout -q "origin/$B"
git clone -q https://github.com/gokayfem/glsl-studies.git "$R"
git -C "$R" checkout -q "$COMMIT"
# Playwright, from the QA tree: run.mjs imports it from the checkout's root
ln -s "$QA_HOME/qa/node_modules" "$T/node_modules"
echo "$(date -u +%FT%TZ) start, cellular-viz $(git -C "$T" rev-parse --short HEAD), glsl-studies $(git -C "$R" rev-parse --short HEAD), node $(node -v)"
cd "$T"
O="$T/out/study-bench/box"; mkdir -p "$O"
# under the lock: idle first (exit 2 if it never is), the run, then the GPU read once more with the bench's Chrome gone
RC=0
sh qa/gpu-lock.sh study-bench sh -c '
  node qa/runner/gpu-idle.mjs wait "$1" > "$2/gpu-before.txt" || { cat "$2/gpu-before.txt"; exit 2; }
  cat "$2/gpu-before.txt"
  rc=0; node tools/study-bench/run.mjs --browser box --clone "$3" --out "$2" || rc=$?
  if node qa/runner/gpu-idle.mjs now > "$2/gpu-after.txt"; then :; else [ $? = 3 ] && [ $rc = 0 ] && rc=3; fi
  cat "$2/gpu-after.txt"
  exit $rc' study-bench "$WAIT" "$O" "$R" || RC=$?
cat "$O/table.md" 2>/dev/null || echo "no table written"
tar -C "$T/out/study-bench" -czf /tmp/study-bench-box.tgz box
echo "packed /tmp/study-bench-box.tgz"
# the outcome last, so the log's last two lines say it (README.md: tail -3)
case $RC in
  0) echo "done" ;;
  2) echo "the GPU stayed busy for $WAIT min: nothing run" ;;
  3) echo "the GPU was busy after the run: the numbers may be shared with that work (gpu-after.txt)" ;;
  4) echo "a study lost the WebGL context: its row has no numbers" ;;
  *) echo "run.mjs failed" ;;
esac
echo "$(date -u +%FT%TZ) end, exit $RC"
exit $RC
