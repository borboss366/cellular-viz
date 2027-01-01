# Clips for the beat-light rework of 26 Lattice Gas and 45 Zeta Canyon (#598, branch mac/beat-light-26-45)

Made with `node tools/beat-light-clips.mjs` (on the branch; the same file copied into a copy of main 63454eb8 for the
"before"; 26's "after" clips remade on c029187e, after review 1's flare fix; 45's "after" on 3c9c416b, its scene
unchanged since): scene.html on the metronome clock, stepped (1/60 s a frame, 120 bpm, a kick on every beat, the snare on 2
and 4), seed 1, capture=1, 960x540, every second frame (30 fps). The clock the beat-light row
(`tools/beat-light.mjs`) measures on. Both checkouts give the same frames but for what the branch changes.

- `clips/598/26-before.mp4`, `26-after.mp4`: 26 Lattice Gas, bars 2 to 12 of its 16-bar song (20 s): the fluid view,
  the zoom in from bar 4, the particles (the micro view, where the kicks burst) from bar 8.
  `node tools/beat-light-clips.mjs 26-lattice-gas --from-bar 2 --bars 10 --out <file>`
- `clips/598/45-before.mp4`, `45-after.mp4`: 45 Zeta Canyon, bars 4 to 12 (16 s).
  `node tools/beat-light-clips.mjs 45-zeta-canyon --from-bar 4 --bars 8 --out <file>`
- `clips/598/26-side-by-side.mp4`, `45-side-by-side.mp4`: 1920x540, **left main, right the branch** (no labels in the
  picture: this ffmpeg has no text filter). `ffmpeg -i <before> -i <after> -filter_complex hstack=2 ...`

GIFs, one beside each mp4, 10 s each, 64 colours:
- `26-before.gif`, `26-after.gif`: seconds 8 to 18 (bars 6 to 11: the zoom in and the particles), 360 px, 10 fps.
- `45-before.gif`, `45-after.gif`: seconds 2 to 12, 360 px, 10 fps.
- `26-side-by-side.gif` (seconds 8 to 18), `45-side-by-side.gif` (seconds 2 to 12): 720 px (two pictures), 8 fps.

`ffmpeg -ss <s> -t 10 -i <clip>.mp4 -vf "fps=<10|8>,scale=<360|720>:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" -loop 0 <clip>.gif`

The limiter as the stage has it (the row measures with it off).

No track, artist or people's names; nothing private: the metronome only.
