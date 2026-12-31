# Clips for #729 (55 Particle Lenia: the satellite warm spread over frames)

- `clips/729/side-by-side.mp4`: 20 s, 30 fps, 1920×540. Left: main. Right: the PR's branch. The same stepped
  clock (t = f/60, 120 bpm, the same kicks, snares and hats), seed 1, after 10 s of play. The rosettes knob:
  4 satellites (5 rosettes), 5 at 3 s, 6 at 7 s, 5 at 11 s, 4 at 15 s. Each side's label gives the rosettes it draws.
  On the branch the new satellites come 9 frames (150 ms at 60 fps) after main's. The clip is drawn on a stepped
  clock, so it shows the look, not main's dropped frames.
  Made with `node tools/lenia55-warm.mjs clip` (on the PR's branch, `--ref main`).
- `clips/729/side-by-side.gif`: seconds 2.5 to 7.5 of the mp4 (the 4→5 crossing at 3 s and 5→6 at 7 s), 720 px
  wide, 8 fps, 64 colours, 3.5 MB (3,526,834 bytes). Cut to 5 s and 8 fps to stay under about 4 MB (#737 round 1):
  `ffmpeg -ss 2.5 -t 5 -i side-by-side.mp4 -vf "fps=8,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" -loop 0 side-by-side.gif`
  (720 px rather than 360 because it holds two pictures side by side.)
