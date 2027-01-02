#!/bin/bash
# Live picture, skeleton and depth from the Femto Bolt: ~/femto-bolt/live/start.sh [fps] [--save-far]
# --save-far keeps up to 60 raw pictures of this run in live/far, on this Mac only.
# Only the camera part runs as root. Ctrl+C in this Terminal stops everything; so does closing the window, within a minute.
set -u
live="$(cd "$(dirname "$0")" && pwd)"
fps=30; far=()
for a in "$@"; do case "$a" in --save-far) far=(--save-far "$live/far");; 5|15|25|30) fps="$a";; *) echo "Unknown option: $a. Use: [5|15|25|30] [--save-far]"; exit 1;; esac; done
bin="$live/../depth/build/macOS/bin"
[ -x "$live/viewer" ] && [ -x "$live/bolt_stream" ] || { echo "Not built yet: run $live/build.sh"; exit 1; }
if pgrep -x bolt_stream >/dev/null || pgrep -x bolt_capture >/dev/null; then echo "The camera is already in use by another test."; exit 1; fi

sudo -n -v 2>/dev/null || { echo "The camera needs your Mac password. Nothing shows while you type."; sudo -v || exit 1; }
"$live/viewer" "$live/bolt.sock" "$live/last-session.json" ${BOLT_VIEWER_ARGS:-} ${far[@]+"${far[@]}"} > "$live/viewer.log" 2>&1 &
viewer=$!; echo "$viewer" > "$live/viewer.pid"; echo $$ > "$live/start.pid"   # for dance.sh, to end this one and no other
trap 'kill "$viewer" 2>/dev/null; rm -f "$live/viewer.pid" "$live/start.pid"' EXIT
trap ':' INT   # Ctrl+C goes to the camera part, then this script tidies up
for _ in $(seq 200); do grep -q ready "$live/viewer.log" && break; kill -0 "$viewer" 2>/dev/null || break; sleep 0.1; done
kill -0 "$viewer" 2>/dev/null || { echo "The viewer did not start:"; cat "$live/viewer.log"; exit 1; }

grep "^save-far" "$live/viewer.log"
cd "$bin" || exit 1
sudo "$live/bolt_stream" "$live/bolt.sock" "$fps" 2>&1 | tee -i "$live/camera.log"
sleep 1   # the viewer writes its numbers
echo "Numbers of this session: $live/last-session.json"
grep "^joints" "$live/viewer.log"   # where every joint is saved, and if that stopped early
[ ${#far[@]} -eq 0 ] || { kill "$viewer" 2>/dev/null; wait "$viewer" 2>/dev/null; grep "^save-far" "$live/viewer.log" | tail -1; }
