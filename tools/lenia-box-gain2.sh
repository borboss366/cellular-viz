#!/bin/sh
# tools/lenia-box-gain2.sh, on the box host as the runner's user: one flash pass of a branch at beat strength's top
# (?beatGain=2; the brief: reported, not gated), #590.
# Waits (up to 60 min) until the runner is idle with queue 0, no test-pr runs and the GPU reads 0 five times; the
# check is repeated right before the run takes the GPU lock. Scratch clone /tmp/lenia2k in cv-runner, removed after.
#   sh lenia-box-gain2.sh <branch>       (copied to the host; prints the gate's own rows)
set -eu
B=${1:-mac/lenia-rise}; E="--env-file $HOME/.config/cellular-viz-runner.env"
idle() {
  s=$(podman exec $E cv-runner sh -c 'cd $RUNNER_HOME && sh qa/status.sh 2>&1 | grep -E "^  (now|queue)" | tr "\n" " "')
  t=$(podman exec cv-runner sh -c 'pgrep -f "[q]a/test-pr.sh" | tr "\n" " "')
  l=$(podman exec cv-runner sh -c 'cat /tmp/cellular-viz-gpu.lock 2>/dev/null' || true)
  g=$(for i in 1 2 3 4 5; do cat /sys/class/drm/card*/device/gpu_busy_percent; sleep 1; done | tr '\n' ' ')
  echo "$(date -u +%FT%TZ) check: $s| test-pr: [$t] lock: [$l] gpu: $g"
  echo "$s" | grep -q "now: idle" && echo "$s" | grep -q "queue (0)" && [ -z "$(echo $t)" ] && [ -z "$l" ] && [ "$(echo $g)" = "0 0 0 0 0" ]
}
n=0; until idle; do n=$((n+1)); [ $n -lt 60 ] || { echo "not idle after 60 min"; exit 1; }; sleep 60; done
podman exec $E cv-runner sh -c "rm -rf /tmp/lenia2k && git clone -q https://github.com/borboss366/cellular-viz.git /tmp/lenia2k && cd /tmp/lenia2k && git checkout -q origin/$B && ln -s \$QA_HOME/qa/node_modules qa/node_modules && git rev-parse --short HEAD"
idle || { echo "busy again after the clone: stopped"; podman exec cv-runner rm -rf /tmp/lenia2k; exit 1; }
echo "$(date -u +%FT%TZ) start gain2 flash pass"
podman exec $E cv-runner sh -c 'cd /tmp/lenia2k && sh qa/gpu-lock.sh lenia2-gain2 node qa/check-shared.mjs --experiments /tmp/lenia2k/experiments --page scene.html --query "capture=1&beatKnob=1&beatGain=2&s=06-lenia-effects&lights=1&map=" --only flash --out /tmp/lenia2k/out >/dev/null 2>&1 || echo "rc $?"; grep -E "frame mean|rises|window mean L|flash notice|red flash|flash capture" out/check.md | cut -c1-220' || true
echo "$(date -u +%FT%TZ) end"
podman exec cv-runner rm -rf /tmp/lenia2k
