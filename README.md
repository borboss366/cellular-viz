# 52 Falling Leaves with fake walkers (PR 3: the lidar's side, without the lidar)

Two 20 s clips, 960x540, 30 fps, host time 6 to 26 s, seed 1, the metronome clock, no audio device; stepped, so each
frame is the scene as it would draw at 60 fps. Made with `node tools/bodies-walk.mjs clip --people 1|2 --out <file>`
on the PR's branch, in headless Chrome on the Mac.

- `52-one-walker.mp4`: one fake walker (`scene.html?s=52-falling-leaves&walkers=1`), crossing left to right at about
  9 to 14 s and right to left from about 18 s.
- `52-two-walkers.mp4`: two (`&walkers=2`), crossing in opposite directions at about 9 to 16 s.

The thin white ring is where the walker truly is, drawn by the clip tool, not by the scene. The walkers have a
sensor's faults on: noise, 10 readings a second, short dropouts, a 0.6 s loss once a crossing, a jump (one walker) or
two walkers' ids swapped and, where they pass, the two seen as one and then parting with a new id (two). The two-walker clip was remade after round 1 of the review, when the merge was added. The scene is unchanged: the walkers reach it through the bodies adapter as its `wind`
gesture, as the monitor's mouse does.

GIFs to watch in the PR text without a download (made from the mp4s above, nothing else): `52-one-walker.gif` and
`52-two-walkers.gif`, the crossing only (clip time 2 to 12 s), 360x203, 10 frames a second, 64 colours, made with
ffmpeg's palettegen/paletteuse. The mp4s stay the full-size clips.
