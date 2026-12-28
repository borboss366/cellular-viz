#!/bin/sh
# 47 · stage 3's clips for the user (#609, the brief's "Stage 3": clips from Blender at 120 bpm with a click). Turns
# the frames clips.py, leaf_clips.py, vine_sim.py and sheets.py render (out/47-tiger/clips/<name>/NNNN.png, 24 a beat)
# into small H.264 clips (960x540, yuv420p, faststart) at 120 bpm, 48 frames a second, with a click on each beat (a
# higher one on each bar's first), made by ffmpeg's own tone source; out/47-tiger/clips/<name>.mp4, never committed.
# A one-beat action plays four times and a two-beat one twice, so it can be seen; the loops are rendered twice already.
# Each clip must be a whole number of beats (24 frames a beat), or a repeat would leave the click; it refuses one that
# is not. `--check <dir> ...` runs only that check (the node test tiger47-stage3.test.mjs uses it).
#   sh tools/blender/47-tiger/clips.sh [name ...]
set -eu
beats_whole() {   # $1: a folder of frames; fails unless it holds a whole number of beats
  n=$(ls "$1" | grep -c '\.png$' || true)
  if [ "$n" -eq 0 ] || [ $((n % 24)) -ne 0 ]; then echo "clips.sh: $1 has $n frames, not a whole number of beats (24 a beat)" >&2; return 1; fi
}
if [ "${1:-}" = "--check" ]; then shift; for d in "$@"; do beats_whole "$d"; done; exit 0; fi
cd "$(dirname "$0")/../../../out/47-tiger/clips"
names=${*:-$(ls -d */ | tr -d /)}
for a in $names; do
  beats_whole "$a"
  n=$(ls "$a" | grep -c '\.png$')
  case "$a" in tiger-ear|tiger-tail_flick) reps=4 ;; tiger-growl|tiger-shake_off) reps=2 ;; *) reps=1 ;; esac
  secs=$(awk "BEGIN { print $n * $reps / 48 }")
  ffmpeg -loglevel error -y -stream_loop $((reps - 1)) -framerate 48 -i "$a/%04d.png" \
    -f lavfi -i "aevalsrc='0.5*exp(-mod(t,0.5)*90)*sin(2*PI*(if(lt(mod(t,2),0.25),1800,1200))*t)*lt(mod(t,0.5),0.06)':s=44100:d=$secs" \
    -vf "scale=960:540" -c:v libx264 -pix_fmt yuv420p -crf 24 -preset slow -movflags +faststart \
    -c:a aac -b:a 64k -shortest "$a.mp4"
  echo "$a.mp4 $(wc -c < "$a.mp4" | tr -d ' ') bytes, $secs s"
done
