#!/bin/sh
# tools/lenia-box-run.sh, inside the runner's container on the box: #590's proof batch (06 Lenia Effects' backbeat hold), under qa/gpu-lock.sh, in a scratch clone /tmp/lenia2
# (removed at the end). Lenia Effects' shared variant as the runner runs it (#495/#501/#502: beatKnob 1, lights=1).
#   1. main's check-shared, untouched, flash pass (before)                                  ~2 min
#   2-4. the branch, the whole shared check (GPU pass + flash pass), three times             ~6 min each
#        through stage 1's scratch copy of check-shared (arithmetic untouched; adds every frame's rise and the
#        clock's beat log, for the kick-alone / backbeat split)
#   5. the branch, flash pass at beatKnob 8: meant as beat strength's top, but beatKnob picks the knob, not its
#      value (knob 8 untouched is strength 1), so it is one more run at strength 1; the top is ?beatGain=2   ~2 min
#   sh lenia-box-run.sh <branch>        (copied into the container; queue idle; recheck idle right before it starts)
#   then: node tools/lenia-box-split.mjs <out>/run1 <out>/run2 <out>/run3 <out>/knob8
set -eu
T=/tmp/lenia2; Q='capture=1&beatKnob=1&s=06-lenia-effects&lights=1&map='; B=${1:-mac/lenia-rise}
rm -rf "$T"; git clone -q https://github.com/borboss366/cellular-viz.git "$T"
ln -s "$QA_HOME/qa/node_modules" "$T/qa/node_modules"
cd "$T"; mkdir -p out
echo "$(date -u +%FT%TZ) start batch, node $(node -v)"
git checkout -q main; echo "$(date -u +%FT%TZ) 1 main $(git rev-parse --short HEAD) flash pass"
sh qa/gpu-lock.sh lenia2-main node qa/check-shared.mjs --experiments "$T/experiments" --page scene.html --query "$Q" --only flash --out "$T/out/main" >/dev/null 2>&1 || echo "rc $?"
git checkout -q "origin/$B"; node tools/lenia-split-shared.mjs qa/check-shared.mjs qa/lenia-split-shared.mjs
for n in 1 2 3; do
  echo "$(date -u +%FT%TZ) $((n+1)) branch $(git rev-parse --short HEAD) shared run $n"
  sh qa/gpu-lock.sh lenia2-run$n node qa/lenia-split-shared.mjs --experiments "$T/experiments" --page scene.html --query "$Q" --out "$T/out/run$n" >/dev/null 2>&1 || echo "rc $?"
done
echo "$(date -u +%FT%TZ) 5 branch beatKnob 8 flash pass"
sh qa/gpu-lock.sh lenia2-knob8 node qa/lenia-split-shared.mjs --experiments "$T/experiments" --page scene.html --query "capture=1&beatKnob=8&s=06-lenia-effects&lights=1&map=" --only flash --out "$T/out/knob8" >/dev/null 2>&1 || echo "rc $?"
echo "$(date -u +%FT%TZ) end batch"
for d in main run1 run2 run3 knob8; do echo "== $d"; grep -E "frame mean|rises|flash capture|window mean|flash notice|general|red" "$T/out/$d/check.md" | cut -c1-220; done
tar -C "$T/out" -czf /tmp/lenia2-out.tgz .
rm -rf "$T"
