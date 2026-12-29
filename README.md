# 13 Flow Lab, stage 7: the stir clips (#526)

Made by `node tools/flow-lab-stir-clips.mjs` on the branch mac/flowlab-stir at 6130573b, not by hand.

- clips/stir/<recipe>.mp4, one each for the three show-set recipes (ink, vortex, kh): 6 s, 960x540, H.264, 30 frames
  a second, no sound. Stepped time at 120 bpm, seed 1, after 3 bars: 2 beats before the stroke, the stroke over 3
  beats (an S from left to right, one point a frame), 7 beats after.
- clips/stir/<recipe>.png: the frame at the stroke's end.

The stroke goes in with the stage monitor's own drag code (experiments/stage-monitor.js, MonitorLib.createDrag and
pointOn on the monitor's 480x270 picture) into the scene window's gesture inbox, as a mouse on the monitor would.
