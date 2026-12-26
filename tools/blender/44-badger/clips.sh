#!/bin/sh
# 44 · the badger's action clips for the user (#609 stage 2): clips.py's frames into small H.264 clips (yuv420p,
# faststart) at 120 BPM (24 frames a beat = 48 a second) with a click on each beat (a higher one on each bar's first),
# made here by ffmpeg's own tone source. A loop plays twice, so its join shows. Into out/44-badger/clips/*.mp4.
#   sh tools/blender/44-badger/clips.sh
set -eu
cd "$(dirname "$0")/../../../out/44-badger/clips"
for dir in */; do
  a=${dir%/}
  n=$(ls "$a" | wc -l | tr -d ' ')
  case "$a" in ride|grip|jam|hang) reps=2 ;; *) reps=1 ;; esac
  secs=$(awk "BEGIN { print $n * $reps / 48 }")
  ffmpeg -loglevel error -y -stream_loop $((reps - 1)) -framerate 48 -i "$a/%04d.png" \
    -f lavfi -i "aevalsrc='0.5*exp(-mod(t,0.5)*90)*sin(2*PI*(if(lt(mod(t,2),0.25),1800,1200))*t)*lt(mod(t,0.5),0.06)':s=44100:d=$secs" \
    -vf "scale=640:400" -c:v libx264 -pix_fmt yuv420p -crf 26 -preset slow -movflags +faststart \
    -c:a aac -b:a 64k -shortest "$a.mp4"
  echo "$a.mp4 $(wc -c < "$a.mp4" | tr -d ' ') bytes, $secs s"
done
