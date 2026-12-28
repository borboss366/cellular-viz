#!/bin/sh
# 47 · stage 3's clips for the user (#609, the brief's "Stage 3": clips from Blender at 120 bpm with a click). Turns
# the frames clips.py, leaf_clips.py, vine_sim.py and sheets.py render (out/47-tiger/clips/<name>/NNNN.png, 24 a beat)
# into small H.264 clips (960x540, yuv420p, faststart) at 120 bpm, 48 frames a second, with a click on each beat (a
# higher one on each bar's first), made by ffmpeg's own tone source; out/47-tiger/clips/<name>.mp4, never committed.
# A one-beat action plays four times and a two-beat one twice, so it can be seen; the loops are rendered twice already.
#   sh tools/blender/47-tiger/clips.sh [name ...]
set -eu
cd "$(dirname "$0")/../../../out/47-tiger/clips"
names=${*:-$(ls -d */ | tr -d /)}
for a in $names; do
  n=$(ls "$a" | grep -c '\.png$')
  case "$a" in tiger-ear|tiger-tail_flick) reps=4 ;; tiger-growl|tiger-shake_off) reps=2 ;; *) reps=1 ;; esac
  secs=$(awk "BEGIN { print $n * $reps / 48 }")
  ffmpeg -loglevel error -y -stream_loop $((reps - 1)) -framerate 48 -i "$a/%04d.png" \
    -f lavfi -i "aevalsrc='0.5*exp(-mod(t,0.5)*90)*sin(2*PI*(if(lt(mod(t,2),0.25),1800,1200))*t)*lt(mod(t,0.5),0.06)':s=44100:d=$secs" \
    -vf "scale=960:540" -c:v libx264 -pix_fmt yuv420p -crf 24 -preset slow -movflags +faststart \
    -c:a aac -b:a 64k -shortest "$a.mp4"
  echo "$a.mp4 $(wc -c < "$a.mp4" | tr -d ' ') bytes, $secs s"
done
