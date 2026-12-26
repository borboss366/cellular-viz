#!/bin/sh
# tools/study-bench/box-run.sh: #616 stage 2's box run, as one test in a scratch clone ("Working on the box",
# docs/AGENT_MAC_BUILDERS.md). Inside the runner's container, with the queue idle (qa/status.sh); it takes the GPU
# lock the way the runner does (qa/gpu-lock.sh), so it waits for a run in progress rather than sharing the GPU.
#   1. scratch clones: cellular-viz at <branch> in /tmp/study-bench, glsl-studies at fbd8580 in /tmp/study-bench-refs
#   2. the 28 of tools/study-bench/list-616.txt through run.mjs --browser box, about 32 min (65 s a study)
#   3. the results and stills packed into /tmp/study-bench-box.tgz; both scratch clones removed
#
#   sh box-run.sh [<branch>]        copied into the container first (podman cp; README.md, "On the box"); the branch
#                                   defaults to mac/study-bench
# Nothing of the studies leaves the box but the stills and numbers in the tarball, which is fetched to the Mac's out/.
set -eu
T=/tmp/study-bench; R=/tmp/study-bench-refs; B=${1:-mac/study-bench}
COMMIT=fbd8580b87b6b29578f3a4a0f9249128a7de64c9
: "${QA_HOME:?QA_HOME is not set, run it inside the cv-runner container with the env file}"
rm -rf "$T" "$R"
trap 'rm -rf "$T" "$R"' EXIT INT TERM
git clone -q https://github.com/borboss366/cellular-viz.git "$T"
git -C "$T" checkout -q "origin/$B"
git clone -q https://github.com/gokayfem/glsl-studies.git "$R"
git -C "$R" checkout -q "$COMMIT"
# Playwright, from the QA tree: run.mjs imports it from the checkout's root
ln -s "$QA_HOME/qa/node_modules" "$T/node_modules"
echo "$(date -u +%FT%TZ) start, cellular-viz $(git -C "$T" rev-parse --short HEAD), glsl-studies $(git -C "$R" rev-parse --short HEAD), node $(node -v)"
cd "$T"
sh qa/gpu-lock.sh study-bench node tools/study-bench/run.mjs --browser box --clone "$R" --out "$T/out/study-bench/box" || echo "run.mjs exited $?"
echo "$(date -u +%FT%TZ) end"
cat "$T/out/study-bench/box/table.md" 2>/dev/null || echo "no table written"
tar -C "$T/out/study-bench" -czf /tmp/study-bench-box.tgz box
echo "packed /tmp/study-bench-box.tgz"
