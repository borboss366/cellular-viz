# 57 The Darkroom: clips (made test pictures only)

- `57-turn-face.mp4`: beats 26 to 66 at 120 bpm, real speed (stepped time, every other frame at 60 fps). The test card
  pours off; the face made of circles arrives as threads in the tray's colours, locks on the downbeat, holds 4 bars
  with its line, and pours off in turn.
- `sheet.png`: every 50th frame of that clip.
- `57-turn-1080.mp4`: a turn at the show's size (1920x1080), beats 27 to 37 (review 3 of #725): the test card pours
  off, its threads fade into the pigment by the leave's end, and the face's threads grow out of it. Before the fix, the
  last frame of a leave showed the old threads at full strength and the next frame new ones.
- `57-strip-quarter.jpg`: `node tools/scene-strip.mjs 57-darkroom` (a bar in the hold, no beat, every range's ends).
- `clip57.mjs`: the script that made the clip (`node clip57.mjs 26 66 out.mp4`; `W=1920 H=1080` for the show's size; from the PR branch's checkout).

No guest's photo: every picture is from `experiments/assets/photo-factory/`, drawn by script.
