#!/bin/bash
# Your hands and feet stir the fluid in Flow Lab: ~/femto-bolt/live/dance.sh [fps] [--save-far] [--video [seconds]]
# --video records the scene (45 s, at most 90) into live/videos once you were in view for 5 s, and shows it in Finder at the end.
# --save-far also keeps up to 60 raw pictures of this run in live/far, on this Mac only.
# Starts the bridge (the camera window's joints -> the scene), opens the scene full screen in a Chrome of its own (profile in
# live/chrome; your normal Chrome is not touched), then start.sh with a small camera window.
# Cmd+Q in the scene, closing the camera window, or Ctrl+C in this Terminal stops all of it.
set -u
video=0; rest=()
while [ $# -gt 0 ]; do case "$1" in
  --video) video=45; case "${2:-}" in ''|*[!0-9]*) ;; *) video="$2"; shift;; esac
    if [ "${#video}" -gt 3 ] || [ "$video" -lt 5 ] || [ "$video" -gt 90 ]; then echo "--video takes 5 to 90 seconds."; exit 1; fi;;
  --save-far|5|15|25|30) rest+=("$1");;
  *) echo "Unknown option: $1. Use: [5|15|25|30] [--save-far] [--video [seconds]]"; exit 1;; esac; shift; done
live="$(cd "$(dirname "$0")" && pwd)"
bridge="$live/../flow/bolt/bridge.mjs"
if [ "$video" -gt 0 ]; then
  [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ] || { echo "--video needs Google Chrome."; exit 1; }
  [ "$(df -k "$live" | awk 'NR == 2 { print $4 }')" -ge 2000000 ] || { echo "No video: less than 2 GB is free on this Mac. Make room, or run it without --video."; exit 1; }
fi
command -v node >/dev/null || { echo "node is not installed."; exit 1; }
[ -f "$bridge" ] || { echo "The scene's files are missing: $bridge"; exit 1; }
taken() {  # what, lsof's filter
  local who; who="$(lsof -nP "${@:2}" 2>/dev/null | awk 'NR > 1 { print $1 " (process " $2 ")" }' | sort -u | paste -sd, -)"
  [ -z "$who" ] && return 1
  echo "$1 is already in use by $who. Nothing was started or stopped. If that is an older dance.sh, press Ctrl+C in its Terminal first."
}
if taken "Port 8795 (the scene's)" -iTCP:8795 -sTCP:LISTEN; then exit 1; fi
if taken "Port 8796 (the joints')" -iUDP:8796; then exit 1; fi
if pgrep -x bolt_stream >/dev/null || pgrep -x bolt_capture >/dev/null; then echo "The camera is already in use by another test."; exit 1; fi

echo "First your Mac password, for the camera. Nothing shows while you type."
sudo -v || exit 1   # before the browser comes up in front of this Terminal

node "$bridge" > "$live/bridge.log" 2>&1 &
bridge_pid=$!
scene_pid=""; watch_pid=""; video_pid=""
finish() {  # the video first, while its scene is still there
  if [ -n "$video_pid" ]; then kill "$video_pid" 2>/dev/null; wait "$video_pid" 2>/dev/null; fi
  for p in $watch_pid $scene_pid "$bridge_pid"; do kill "$p" 2>/dev/null; done; wait 2>/dev/null
  rm -f "$live/video.status"
  if [ "$video" -gt 0 ]; then
    cat "$live/video.log"; clip="$(sed -n 's/^video: //p' "$live/video.log" | tail -1)"
    [ -z "$clip" ] || [ -n "${BOLT_NO_REVEAL:-}" ] || open -R "$clip"
  fi
}
trap finish EXIT
trap ':' INT        # Ctrl+C goes to start.sh, which tidies up first; then this script ends
trap 'exit 1' TERM HUP
url=""
for _ in $(seq 50); do url="$(grep -o 'http://localhost[^ ]*' "$live/bridge.log" | head -1)"; [ -n "$url" ] && break; kill -0 "$bridge_pid" 2>/dev/null || break; sleep 0.1; done
sleep 0.3
if [ -z "$url" ] || ! kill -0 "$bridge_pid" 2>/dev/null; then echo "The bridge did not start:"; cat "$live/bridge.log"; exit 1; fi
echo "The scene: $url"
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
if [ -n "${BOLT_OPEN:-}" ]; then "$BOLT_OPEN" "$url"
elif [ -x "$chrome" ]; then
  profile="$live/chrome"; mkdir -p "$profile"
  [ -f "$profile/Local State" ] || echo '{"browser":{"confirm_to_quit":false}}' > "$profile/Local State"   # one Cmd+Q is enough
  # the second display when there is one, else the Mac's own; Chrome counts from the top left
  at="$(osascript -l JavaScript -e 'ObjC.import("AppKit"); const s = $.NSScreen.screens, m = s.objectAtIndex(0).frame, f = s.objectAtIndex(s.count > 1 ? 1 : 0).frame; Math.round(f.origin.x) + "," + Math.round(m.size.height - f.origin.y - f.size.height)' 2>/dev/null)"
  port=(); if [ "$video" -gt 0 ]; then rm -f "$profile/DevToolsActivePort"; port=(--remote-debugging-port=0); fi   # this machine only, this run only
  "$chrome" ${port[@]+"${port[@]}"} --user-data-dir="$profile" --app="$url" --start-fullscreen --window-position="${at:-0,0}" --no-first-run --no-default-browser-check \
    --autoplay-policy=no-user-gesture-required --disable-sync --disable-background-networking --disable-component-update --use-mock-keychain \
    --hide-crash-restore-bubble --disable-features=Translate ${BOLT_CHROME_ARGS:-} > "$live/chrome.log" 2>&1 &
  scene_pid=$!
  # the scene closed: the camera window goes, and with it the camera and start.sh
  ( trap '' INT; while kill -0 "$scene_pid" 2>/dev/null; do sleep 0.5; done; v="$(cat "$live/viewer.pid" 2>/dev/null)"; [ -n "$v" ] && [ "$(ps -o ppid= -p "$v" | tr -d ' ')" = "$(cat "$live/start.pid" 2>/dev/null)" ] && kill "$v" ) &
  watch_pid=$!
  if [ "$video" -gt 0 ]; then
    mkdir -p "$live/videos"; : > "$live/video.status"
    node "$live/video.mjs" "$profile" "$video" "$live/videos" "$live/video.status" > "$live/video.log" 2>&1 &
    video_pid=$!; echo "Video: $video seconds, from 5 seconds after you come into view."
  fi
  echo "To stop: Cmd+Q in the scene, or Ctrl+C here."
else
  open "$url"; echo "Chrome is not installed: in your browser, click once on the scene, then press Ctrl+Cmd+F for full screen."
fi
rm -f "$live/viewer.pid"
export BOLT_VIEWER_ARGS="--corner ${BOLT_VIEWER_ARGS:-}"   # the corner window shows live/video.status

"$live/start.sh" ${rest[@]+"${rest[@]}"}
code=$?
echo "Bridge: $(tail -1 "$live/bridge.log")"
exit "$code"
