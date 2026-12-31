# 52 Falling Leaves (`52-falling-leaves`): the brief

Owner, 27 Dec, on the user's word. **Status (27 Dec): built in pull request #641 (open; the box's run passes all but
the clipped-pixel limit); the monitor's mouse in #654.** The user, 28 Dec (decision page #662): "Keep the look; 52's
limit becomes 12 % at the defaults", the gated row in `qa/experiments/641.json` (the box measured 10.9 % and 11.4 %). This page is the brief
first and the scene's page after (habit 1, `docs/AGENT_MAC_BUILDERS.md`).

## See it

- **The strip** (`node tools/scene-strip.mjs 52-falling-leaves`: a bar, no-beat, every range at both ends), on the
  side branch `mac/falling-leaves-strip`, not on main: [half size](https://github.com/borboss366/cellular-viz/blob/mac/falling-leaves-strip/52/strip-half.jpg?raw=true),
  [quarter size](https://github.com/borboss366/cellular-viz/blob/mac/falling-leaves-strip/52/strip-quarter.jpg?raw=true).
- **Beside the prototype** (the plan's moments: falling, a kick, the two strokes, still air, the whirl):
  [pairs.jpg](https://github.com/borboss366/cellular-viz/blob/mac/falling-leaves-strip/52/pairs.jpg?raw=true). **Where it clips** (the lit leaves, the same in the prototype):
  [clip-pair.jpg](https://github.com/borboss366/cellular-viz/blob/mac/falling-leaves-strip/52/clip-pair.jpg?raw=true).
- **Live**: `scene.html?s=52-falling-leaves&clock=metronome&audio=clock`, on the Mac's served clone (its own port, as
  in "Showing work to someone at a phone", `docs/AGENT_MAC_BUILDERS.md`): the metronome clock and no audio device, so
  it runs on a phone with no conductor. Drag on the picture in the monitor once #654 is in (`sets.html`, slot A or B).
  Checked 27 Dec in headless Chrome: ready, no errors, about 970 leaves in the air after 6 s. The prototype's own
  page, for comparison: the "Run it" line under "What exists".

It replaces `docs/CELLULAR_VIZ_BRIEF_LIDAR_LEAVES.md` (November) wherever the two differ. Of
`docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md`, the message, the fake walkers with their faults and the lidar bridge stay
as written; how a scene receives them changes ("One input", below). Say so at the top of both files in your first PR.

## The user's requests

- 19 Nov: by default the leaves fall like autumn and pulse to the kicks and beats; movement acts like wind; it must
  look natural, a gust must not push every leaf the same way. Leaves of different kinds and sizes, some more yellow,
  some more green. Light that looks natural.
- 27 Dec: "At first i want to build the falling leaves and then add the lidar, whose inputs will be converted to the
  strokes in ine scene (similar to the mouse drag events)."
- 27 Dec: "i want at first the scenes to react through clicks and drags of mouse in the monitor. Then attach the lidar
  as input through adapter. Modular design"
- 27 Dec, on the prototype: "now its awesome".

## Three pull requests, in this order

| PR | what | done when |
|---|---|---|
| **1. The scene** | the prototype on the scene host, with music, knobs and a `wind` gesture declared; until PR 2 only tests and a dev option send it | it looks like the prototype, gates pass, the user has seen the strip and seen it move |
| **2. Clicks and drags in the monitor** | gestures, stage 4 of `docs/CELLULAR_VIZ_BRIEF_CONTROLS.md` (issue #514). This scene is the one scene that proves them | he drags on a slot's picture in the monitor and the leaves on the stage answer |
| **3. The lidar's side, without the lidar** | the `bodies` message, the fake walkers, and one adapter that turns bodies into gestures | a fake walker crosses and the leaves swirl, with no change to the scene |

The real lidar's bridge comes after these, when the user has started to use the device. He has not yet. **Start with a
plan for PR 1 only**, and stop for his OK.

## What exists

A working prototype in `prototype/52-falling-leaves/` on the branch `claude/falling-leaves`. It is a page of its own,
not on the scene host. Run it: `python3 -m http.server 8796 --bind 127.0.0.1 -d prototype/52-falling-leaves`.

| file | what it is |
|---|---|
| `falling-leaves.js` | the scene: `createScene()` with init, resize, frame, stroke, click, gust, reset, dispose, qa. Raw WebGL2 |
| `falling-leaves-math.js` | the camera, the knobs' curves, strokes to fluid segments. Runs in node |
| `inputs.js` | two adapters, the mouse and a fake walker: the modular part, small enough to read first |
| `leaves.json`, `leaves.jpg` | five leaf models at two levels of detail (62 KB); veins, blotches and edge distance in one atlas (175 KB) |
| `forest.jpg` | the forest, 1920x1080 (301 KB) |
| `52-leaves.py`, `52-forest.py`, `52-haze.py` | the Blender 5.3.1 scripts that made them, and the haze added after the render |
| `index.html` | the test page: a made-up 32-bar song, a track player, sliders |

**The look in the prototype is the reference. Port it, do not redesign it.** The folder `prototype/` does not go to main.

## The look: five lines (the skill's section 1)

1. **Reference.** An autumn forest at low sun. Leaves fall between the viewer and the light and glow when it comes
   through them. It is lit and deep, where 47 Tiger in the Leaves is flat and painted.
2. **Palette.** Each leaf keeps its own place on green, yellow, orange, red, brown (`ramp` in `LEAF_F`); ginkgo leans
   yellow. Dark brown trunks, a warm gold glow at the upper left, cool grey-violet at the right.
3. **Light.** One low sun behind the scene (`SUN`). Light through a leaf is most of the picture: veins stay dark
   against it. Leaves on the ground are at 0.42 of it. Shafts from the sun, cut by whatever passes.
4. **Motion.** Kick: a ring of air runs out from one place, a new place each kick. Breakdown: the air goes still and
   the leaves hang. Drop: the pile lifts into one whirl, spills over at the top and rains down.
5. **Kick and silence.** The kick moves air and turns leaves to the sun. No leaf grows, and the frame does not flash.
   With no beat and no music the leaves still fall.

## How it works

- **The wind** is a 2D incompressible flow across the picture, 192 x 108 cells, 24 pressure steps. Closed at the ground,
  open at the sides and the top. A push therefore comes back as a swirl on each side: this is why a gust does not
  push every leaf one way. It lies in the picture's plane and not on the floor plan (the November idea), so a stroke
  can lift leaves.
- **A leaf is a thin plate.** Strong drag through its face, little along it, and the push acts ahead of its middle.
  Flutter, glide and tumble come out of those forces. Nothing is animated by hand; do not replace it with sine waves.
- **8192 leaves** in four RGBA32F textures (place and time lain; speed and life; turn; spin and glow), stepped in one
  pass with four outputs. Nothing is read back. About 1000 are in the air at the middle settings and 4000 on the
  ground; the rest are held back for the amount knob.
- **The pile.** A leaf that lies still stops being simulated until a gust near the ground, a kick or the whirl takes
  it up. Old ones sink into the litter and start again at the top.
- **Picture.** Five instanced meshes, 4x MSAA, a real outline in the mesh (no alpha test). 36 leaves close to the camera
  go to a third-size target and are blurred. Bloom at a sixth, shafts at a quarter of the size.
- **The camera is the one Blender rendered the forest with** (`CAM` and `52-forest.py`). Change both or neither. The
  picture always covers the window, cropping whichever side is too long.

**Raw WebGL2, on purpose.** The skill asks for three.js where there are objects; here a fluid field and a GPU simulation
do the work and the meshes are one instanced draw per kind. Do not port it to three.js. The solver is a
small one of its own (seven short shaders, no dye); do not wait for Flow Lab's engine (#526), whose dye, obstacles and recipes this scene does not need.

## One input: the modular part

The user's word is a modular design. The rule is the one the controls brief already has: **a scene never reads a
device.** It declares one gesture, `wind`, and gets runs of events. Everything else is an adapter:

    the monitor's mouse ----------------+
    fake walkers --> bodies --> adapter +--> the host's gesture --> scene
    lidar bridge --> bodies --> adapter +

- **The gesture** is the controls brief's: start, moves, end, each with `x, y` from 0 to 1, 0, 0 top left. It needs two
  additions, both optional, so other scenes are not touched: an `id`, because two people are two strokes at once; and a
  size `r` (1 a hand, 2 a person). "At most one move per frame" becomes one per frame and id.
- **A click** is a start and an end at one point, as that brief says: a puff of air there. In the prototype: under
  400 ms and under 1.2 % of the picture.
- **Only movement makes wind.** A gesture that stands still does nothing, so a person who stands still does nothing.
- **What a sensor gets wrong is the adapter's job, not the scene's.** In the prototype these limits sit in
  `makeStrokes` (`STROKE`); move them into the bodies adapter:
  - under 0.7 m/s across the picture is noise or standing still, and eases in up to twice that;
  - over 14 m/s is two bodies swapped or a new one: end the gesture and start another, never one long push;
  - a gap of over 0.35 s ends the gesture.
- **A slow source still pushes smoothly.** The scene spreads each move over the time since the last one, so 10
  readings a second do not come as 10 jerks. That stays in the scene.

## The work of PR 1

1. **The module.** `experiments/52-falling-leaves.mjs` and `52-falling-leaves-math.mjs` with `MACROS`, `TRIGGERS`,
   `CONTROLS`, `DETAIL`, `HOST`, and `scene.html?s=52-falling-leaves`. The nearest pattern is 51 Liquid Face (#637):
   raw WebGL2, files loaded by the module, programs linked in parallel, a failed load to the panic path.
2. **The files** in `experiments/assets/52/`, with a small `.json` that states how they were made; the scripts in
   `tools/blender/`. All our own: no outside model or photo.
3. **`experiments/52-falling-leaves-math.mjs` keeps `falling-leaves-math.js`'s names** where it can, so that the two can be compared.
4. **Flip the pictures when you decode them** (`createImageBitmap(..., { imageOrientation: 'flipY' })`).
   `UNPACK_FLIP_Y_WEBGL` does nothing to an ImageBitmap; the forest came out upside down once.
5. **Never `pow(x, 2.)` with an `x` that can be negative.** GLSL leaves it undefined. It gave NaN on the user's
   machine: every leaf stood still at the top. The cloud's software renderer hid it. Use `sq()`. Two checks:
   a node test that no shader of this scene calls `pow` with the exponent `2.`; and one run with `pow` replaced by a
   version that returns NaN for a negative base, in which the leaves must fall. Then add one line on it to the skill,
   `.claude/skills/webgl-scene/SKILL.md`.
6. **A NaN must not hide.** The simulation puts a broken leaf back at the top, so a fault looks like a still picture.
   Have the scene's check read the state a few times and fail if the leaves in the air do not move (their mean speed
   is about 1 m/s at the middle settings).
7. **The level.** The prototype reads `level` as 0 to 1 against the track's recent peak. The host's `energy.level` is
   absolute. Use what 51 settled: `follow()` in its maths file, one curve for all music.
8. **Breakdown and drop.** `frame` takes `hang` and `storm`, 0 to 1. The test page makes them from its made-up song, or
   for a track from the bass going missing and coming back; that detector has never been tried on real music. 47 has
   section logic with tests (`sectionStep`). Compare the two on real tracks and keep one. The whirl also has a button.
9. **Clock jumps, resize, dispose** as in 51. After a jump: no whirl left over, no kick rings from before it.
10. **Tests** in `qa/runner/test/falling-leaves52.test.mjs`: the strokes (standing noise makes no wind, a swap is
    refused, a 10 Hz source gives an even push, every gesture ends); the camera against the numbers in
    `52-forest.py`; init, dispose and init again leak nothing.
11. **The experiment file, the strip and the still**, as for 51. Show in the strip: falling, a stroke through the
    air, a stroke along the ground, a kick, the still air, the whirl at 2 s and at 6 s.

## Knobs and buttons

The middle of every range is the look as built.

| range | what it does | hardware knob |
|---|---|---|
| beat | gain 0 to 2 on the kick's ring and on the whirl | 1 |
| amount | share of the 8192 leaves in use: 0.16, 0.62, 1 | 2 |
| wind | how hard a stroke pushes: 0.25, 1, 2.6 | 3 |
| colour | the whole mix toward green or toward red | 4 |
| breeze | the air's own movement: 0, 1, 2.6 | |
| fall | gravity: 0.35, 1, 2.2 | |
| size | 0.6, 1, 1.6 | |
| light | the sun: 0.45, 1, 1.7 | |
| intensity | exposure 0.6 to 1.4 | |

Buttons: whirl; puff (a click at a seeded place).

## Look at these first: they may change the design

- **Frame time.** The user reports 120 fps for the page on his computer (27 Dec): alone, picture size not noted. Beside
  a second scene it is not measured, and that is how it will be played. The costly parts are likely about 720,000 leaf triangles a
  frame with 4x MSAA, then the 24 pressure steps, then the shafts' 32 samples a pixel. The page draws at 0.8 of full
  size. Run `tools/frame-time.mjs` alone and beside a second scene before polishing anything. If it is too heavy, in this
  order: the coarser model for all but the nearest leaves; not drawing leaves that are not in use (they are thrown away in the
  vertex shader today, after the cost); `renderScale`; fewer leaves last.
- **Brightness on the kick** (#598: the beat never drives whole-screen brightness). The ring turns leaves to the sun,
  so a part of the picture brightens on each kick, and the whirl brightens a lot of it. Measure both early. If a row fails,
  slow the turn (`tq += to_ * kw * 34.`) or narrow the ring. Do not dim the scene.

## For the user to decide, on the strip

1. How strong the kick is. The November wish was "pulse to the kicks and beats"; the prototype does it with air, not
   by making leaves grow.
2. Whether the scene may go into the test set by itself (no `testSet` until he says so).

## Not in this brief

- The lidar's bridge, its calibration, and where the device sits (across the room at chest height, or flat along the screen).
- Any change to the clock, the tracker or the audio input. PR 2 and 3 change the host, the relay and the monitor
  only as far as gestures and bodies need.
- Other scenes taking gestures. After this one is kept.

## Done means

- PR 1: `scene.html?s=52-falling-leaves` looks like the prototype at the same settings, stills side by side; tests pass,
  the box passes `test-pr` and `qa-ready`, the review rounds are answered; the user has seen the strip and seen it move.
- PR 2: the controls brief's checks for gestures pass, and he has dragged and clicked in the monitor.
- PR 3: with walkers off the frames are the same as without the adapter. One walker crossing: the leaves near the path go with it,
  some leaves go against it, and it settles within a few seconds. Two walkers: two swirls.

## What was checked in the prototype, and what was not

In a software renderer at 960x540, in the stepped clock. A stroke across the middle at the air's top speed: leaves within 0.6 m of
it went at 2.35 m/s along it, those 0.6 to 1.4 m away at 0.36, those further at 0.16; 11 %, 27 % and 29 % of
them moved against it; after 4 s more they were back at 0.1. A stroke along the ground took up about 2650 of 4060 lying
leaves. Standing still with 3 cm of noise at 10 Hz made no wind. The user has run it on his own computer, at 120 fps, and likes it.

Not checked: frame time beside a second scene or on the box, real music, the projector, the controller, an hour-long run.

# The plan for PR 1 (27 Dec; OKed by the user 27 Dec)

Measured on the prototype before the port, on an M3 Pro, in its own muted headless Chrome. Tracks are named by letter only.

### The results first

1. **Frame time: no problem on this Mac.** The prototype runs at 60 fps at 1920x1080, alone and beside 16 Hodge, in the
   normal fall and in the whirl. 1 frame of about 14,400 went over 17.5 ms. The GPU's own time is 3.6 ms a frame
   (p50) at the page's scale of 0.8. **The box's GPU gate is still open:** its gate is 7 ms at 1440p, on a weaker GPU.
2. **Beat light: the row fails, but there is no pulse.** With the beat on, the whole frame is 0.040 of white brighter
   than with the beat off (the limit is 0.03). The brightness does not move with each kick: the step after a kick is
   0.001, and the curve's range over a bar is 0.007. The cause is the kick turning leaves to the sun (34 in the
   shader). Without that turn the gap is 0.008. **The whirl** raises the frame's mean by up to 0.134 of white, slowly
   (at most 0.014 per 100 ms).
3. **Breakdown and drop: neither 51's `follow()` on the level nor 47's `sectionStep` gets the drops right.** 51's
   follow() fires its flood 3 to 15 s before the drop, and it missed 2 of 9 drops. 47's sectionStep found no drop at
   all on any of the four tracks. **The same follow() run on the host's bass bands** (`(sub + kick) / 2`, the bass 47
   already uses) found every breakdown and all 9 drops within about 1 s. A small rule on top (below) removed the
   extra triggers. It found 9 of 9 drops on the four tracks. On two tracks held out from the tuning it found 3 of 3, plus one extra
   whirl on a short bass return (section 1.4).
4. **Blocker found: the stage's server does not serve pictures from `experiments/assets/`.** It serves only `.glb` and
   `.json` there (`qa/conduct-serve.mjs`, `ASSET_FILE`). `forest.jpg` and `leaves.jpg` would 404 on the stage, and the
   scene would panic. Every local server would still show it working. I propose a small PR for that before the scene
   (section 2).

### 1. The numbers, and what each changes

Every number below came from a script, run on this Mac (Apple M3 Pro, Chrome headless, ANGLE on Metal, muted, own
ports 8796 and 8797, the clock on the metronome). The step-1 scripts were scratch files outside the repo
(`tools/frame-time.mjs` on the prototype; a stepped driver of the prototype's page; a recorder and a replay of the
host's energy for the music). The numbers that count are the port's, below in "The scene as built", measured with
the repo's own tools and tests.

#### 1.1 Frame time

`tools/frame-time.mjs --size 1920x1080` (10 s warm-up, 30 s measured, rAF interval). The prototype page was served
from the scratch checkout through a symlink in `experiments/`, now removed. `?fixed=1` was added to the scratch copy
only: it turns off the page's own step down in scale when fps drop, so the scale stayed at 0.8. Two runs each:

| run | prototype p50 / p95 / p99 ms | over 17.5 ms | fps | 16 Hodge beside it |
|---|---|---|---|---|
| alone, normal fall | 16.70 / 16.70 / 16.80, twice | 0 of 1800, twice | 60.0 | – |
| alone, whirl (pressed every 5 s) | 16.70 / 16.70–16.80 / 16.80 | 0 of 1800, 0 of 1801 | 60.0 | – |
| beside 16 Hodge, normal fall | 16.70 / 16.70–16.80 / 16.80 | 1 of 1799, 0 of 1800 | 60.0 | 0 of 1801, 0 of 1800; 60 fps |
| beside 16 Hodge, whirl | 16.70 / 16.70–16.80 / 16.80 | 0 of 1801, 0 of 1800 | 60.0 | 0 of 1800, twice; 60 fps |

The rAF interval stops at vsync, so it cannot show how much room is left. The time of the GPU's work tells more:
one `scene.frame()` plus a 1x1 readPixels, which waits until the GPU is done. 900 stepped frames at 1920x1080, the
first 60 not counted:

| | render | p50 ms | p95 ms | max ms |
|---|---|---|---|---|
| normal fall, scale 0.8 (the page's default) | 1536x864 | 3.6 | 4.4 | 7.0 |
| normal fall, scale 1 | 1920x1080 | 4.4 | 5.6 | 8.8 |
| normal fall, scale 0.5 | 960x540 | 2.5 | 3.0 | 4.6 |
| whirl, scale 0.8 | 1536x864 | 3.7 | 4.7 | 6.9 |
| whirl, scale 1 | 1920x1080 | 4.3 | 5.4 | 6.9 |
| whirl, scale 0.5 | 960x540 | 2.7 | 3.0 | 4.0 |

From scale 1 to 0.5, the time only falls from 4.4 to 2.5 ms. So the cost is mostly not pixels: it is the 728,655 leaf
triangles drawn every frame, used or not (counted from `leaves.json` and the draw loop), and the simulation.

**What it changes:** nothing on this Mac. I keep the page's scale, 0.8, as the default (`renderScale` in DETAIL).
The box's 7 ms gate at 1440p is the real test, on its first `qa-ready`. If that fails, I follow the brief's order and
report before each step:
1. Draw only the leaves in use. Today a leaf is in use if `hash(id).x < share`, so the leaves in use are spread over
   all 8192 ids, and the unused ones are thrown away in the vertex shader after their cost is paid. Give each leaf a
   place in a table sorted by that hash, and only the first `share x 8192` are drawn. The picture does not change; the
   stills must match.
2. The coarse model for all but the nearest leaves (today 1 in 3 get the fine one).
3. `renderScale` 0.5.
4. Fewer leaves, last.

#### 1.2 Brightness: the kick and the whirl (#598)

The beat-light row's own arithmetic (`qa/beat-light.mjs`): the frame's mean L in linear light, read in the same task
as the frame. 960x540, stepped time, 120 bpm, a kick on every beat (as the metronome gives), level 0.6. Bar 5,
half a beat before it, and 8 bars for the fold. Beat on is the beat knob at its middle (gain 1); off is gain 0. The
control is a second beat-on load.

| | one-bar gap (L) | in display luma (Y′) | control | fold, 8 bars | step after a kick | range over the bar, beat on | mean, on / off |
|---|---|---|---|---|---|---|---|
| **the prototype** | **0.040** | 0.051 | 0.000003 | 0.042 | 0.0011 | 0.0071 | 0.172 / 0.133 |
| no turn to the sun (34 → 0) | 0.008 | 0.009 | 0.000 | 0.008 | 0.0006 | 0.0088 | 0.140 / 0.133 |
| turn at half (34 → 17) | 0.025 | 0.032 | 0.000 | 0.030 | 0.0005 | 0.0096 | 0.160 / 0.133 |
| turn at a quarter (34 → 8.5) | 0.017 | 0.023 | 0.000 | 0.020 | 0.0007 | 0.0095 | 0.151 / 0.133 |
| no lift from the ground by the kick | 0.040 | 0.051 | 0.000 | 0.042 | 0.0012 | 0.0076 | 0.173 / 0.133 |
| no glow on the kick | 0.026 | 0.034 | 0.000 | 0.027 | 0.0001 | 0.0043 | 0.159 / 0.133 |

The variants were changed in scratch copies only, to find the cause. The scene repeats exactly from load to load
(control 0.000003), so the one-bar row stands.

What it means: each kick turns some leaves' faces to the sun, and in this light a leaf facing the sun is brighter.
The kicks come every beat, faster than the leaves turn back. So with the beat on, more leaves face the sun all the
time, and the whole frame sits 0.04 higher. It is a level, not a pulse: no kick can be seen in the frame's mean. The
glow on the kick adds about a third of the gap. Lifting leaves off the ground adds nothing.

**The whirl**, from 16 beats of normal fall, against the same run with no whirl:

| | peak rise of the mean (L) | when | in display luma | mean rise over its 8 s | fastest change |
|---|---|---|---|---|---|
| drop (`storm` 1 for 8 s, as the test page's bars 24 to 28) | 0.134 | 10.3 s after the drop began (2.3 s after the storm flag ended: the lifted leaves are still coming down) | 0.137 | 0.055 | 0.014 per 100 ms |
| the whirl button (one press; it lasts 5.5 s) | 0.125 | 7.2 s after the press | 0.130 | – | – |

**What it changes:**
- The row is report-only (#598). The rule says the beat must not lift the whole frame. Your rule for this task says I
  must not slow or dim anything to pass a gate. The brief offers "slow the turn" as a fix. These two disagree, so I
  will **port the turn as it is (34)** and give you the numbers above. The choices are yours (section 9).
- The whirl comes from the music's drop, not from the beat. It rises slowly (0.014 per 100 ms at most), so it should
  pass the flash rows; `qa-ready` will say. The skill allows a whole-screen change only as a button the user presses.
  The drop is neither a beat nor a button, so that is also yours to rule on (section 9).

#### 1.3 The level, breakdown and drop on real tracks

**How.** Four tracks from the music folder the other checks use, read in place and not copied. Each was played
whole through the host (`scene.html?s=16-hodge-kaleidoscope&audio=file:…`, muted headless Chrome), and every frame's
`__qa.energy` (level, sub, kick) and the clock's beats were recorded. Then each detector was run again in node on that
recording. The prototype's own detector (`listen()` in its index.html) needs the raw spectrum, so it was run on the
track's samples (ffmpeg at 48 kHz, its FFT of 2048, smoothing 0, bass bins 35 to 130 Hz).

**The reference** (where the music's breakdown and drop really are) does not use any of the detectors. It is the
40–150 Hz band of the track itself (ffmpeg), 1 s at a time. A breakdown is 8 s or more at least 12 dB under the
track's 80th percentile. The drop is the second the bass comes back. I checked each against the 2 s timeline of that
band.

Times are seconds into the track. "g" is 47's 32-bar grid, which fires whatever the music does (on the metronome's
bars here, not the track's). A flag that flickered at its threshold was merged across gaps under 1 s ("n pieces").

| track | breakdown, drop (reference) | 51 follow() on the level: quiet / flood | 47 sectionStep | the prototype's detector: hang / whirl | follow() on the bass: quiet / flood |
|---|---|---|---|---|---|
| A, 524 s | 303–360, **361** | 295–336 (6 pieces) / **346** (15 s early) | none (only g) | 317–318 / none | 303–346 (20 pieces) / **361**, then 369, 376, 383 |
| B, 318 s | 45–75, **75**; 151–165, **167**; 195–211, **212** | 46–60 (8 pieces), 151–166 / **71** (4 early), **178** (11 late); 212 missed | none (only g) | none / none | 45–75, 150–166, 195–212 / **75, 167, 212** |
| C, 248 s | 46–76, **77**; 108–122, **124**; 156–199, **200** | 47–59 (14 pieces), 158–184 (22 pieces) / **74** (3 early), **186** (14 early); 124 missed | none (only g) | 52–60, 173–185 / **60** (17 early), **185** (15 early) | 46–77, 108–123, 156–200 / **77, 124, 200** |
| D, 518 s | 157–187, **188**; 373–389, **390** | 158–172 (11 pieces), 361–389 / **173** (15 early), **390** | none (only g) | 162–172, 378–390 / **172** (16 early), **390** | 157–188 (8 pieces), 372–390 / **188, 390** |

The host's level on music: p5 / p50 / p95 = 0.31 / 0.57 / 0.64 (A), 0.36 / 0.62 / 0.69 (B), 0.45 / 0.59 / 0.68 (C),
0.01 / 0.55 / 0.64 (D).

What it shows:
- **The level is the wrong signal for the drop.** In a build the other instruments come back before the bass, so the
  level rises and follow()'s flood fires 3 to 15 s early. Then the real drop is not a jump any more, and it is missed
  twice. The quiet flag also flickers at its threshold of 0.12; it has no hysteresis.
- **47's sectionStep** looks for a sudden jump of the level after a build. On these tracks the level rises over
  seconds, so it never fires. Only its 32-bar grid does.
- **The prototype's detector** finds nothing on two tracks. On the others its whirl comes about 16 s early: it fires
  5 s after the bass goes thin, not when the bass comes back. It found one drop of the nine.
- **follow() on the bass** (the host's `bands.sub` and `bands.kick`, the bass 47 already reads) finds every breakdown
  as it starts and every drop within about 1 s. It has two faults: its quiet flickers at the threshold, and on A the
  bass comes back in steps, so it fires three more times after the drop.

**The rule I propose** (`plan-rule.mjs`), on 51's `follow()` code unchanged, with the bass as its input:
- `hang` turns on after the bass's rel has been under 0.12 for 1 bar. It turns off when rel goes over 0.25.
- No `hang` in silence (the level under follow's `SILENT`, 0.05). The brief says "with no music the leaves still
  fall", and hang drops gravity to a tenth.
- `storm` (the whirl) starts on follow()'s flood when there were at least 4 bars of hang in the last 16 bars, and at
  most once every 16 bars. It lasts as the prototype's does (it eases in at 6/s and out at 1.1/s; the test page holds
  it 4 bars).
- Bars are counted on the host's clock.

| track | hang | whirl | drops (reference) |
|---|---|---|---|
| A | 303–338, 363–369, 371–376 | **361** | 361 |
| B | 45–75, 150–166, 195–212 | **75, 167, 212** | 75, 167, 212 |
| C | 46–77, 108–123, 156–200 | **77, 124, 200** | 77, 124, 200 |
| D | 157–177, 186–188, 345–351, 374–390 | **188, 390** | 188, 390 |

That is 9 of 9 drops within 1 s and no extra whirl. The extra hangs are short (6 s at most), and they come where the
bass really drops out for a moment (A after its drop, D at 345). **I chose the 0.25 and the "4 bars in the last 16"
after looking at these four tracks**, so I tested the rule on two held-out tracks (section 1.4).

**What it changes:** the scene reads one curve for all music: 51's `follow()` on the bass, with the rule above in the
scene's maths, and the button for the whirl. I do not keep the prototype's detector or 47's sectionStep. The tests use
a recorded fixture of the host's bands (metronome, and a made-up song like 51's), never a track.

#### 1.4 Held-out tracks

Two more tracks from the same folder, recorded and replayed the same way after the rule was fixed. Nothing was changed
after seeing them.

| track | breakdown, drop (reference) | the rule: hang | the rule: whirl | follow() on the level: flood | the prototype's detector |
|---|---|---|---|---|---|
| E, 336 s | 96–108, **109**; 264–288, **288** | 96–108, 264–288; short ones at 55–58, 116–120, 192–198, 204–210, 324–330, 337–340 | **109, 288**, and 211 | 109, 124, 198, 210, 282, 288, 321, 331 | none |
| F, 243 s | 122–135, **136**; the outro fades out from 228 | 123–136, 228–238 (ends at silence) | **137** | 136 | none |

3 of 3 drops within 1 s. The extra whirl on E at 211 comes after two 6 s bass cuts (192–198, 204–210), when the bass
comes back: a real return of the bass, but a short break, not a breakdown. E also has six short hangs of 3 to 6 s,
each where the bass really stops for a moment; the leaves would hang for those few seconds. If you find that too
busy, the hang could wait 2 bars instead of 1; I would not change it before you have seen it move.

### 2. The files and the order

**A. A small PR first, with no scene in it** (it changes shared files, so it cannot go in the scene PR, #555):
1. `qa/conduct-serve.mjs`: `ASSET_FILE` also takes `.jpg`, with a test beside #609's. Without this the scene cannot
   load on the stage. The box's own server serves all of `experiments/`, so the box would never see the fault.
2. `.claude/skills/webgl-scene/SKILL.md`: the one line the brief asks for, "never `pow(x, 2.)` with an x that can be
   negative: undefined in GLSL, NaN on Apple's GPU; use `sq()`".
3. One line at the top of `docs/CELLULAR_VIZ_BRIEF_LIDAR_LEAVES.md` and of `docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md`
   saying that 52's brief replaces them where they differ. The brief asks for these in "your first PR". They are
   owner's briefs, so I would add only that line.

**B. PR 1, the scene: new files only**, in this order, a commit for each step that works:
1. `docs/scenes/52-falling-leaves.md`: the brief as it is, then the plan you OK, then "The scene as built" (habit 1).
2. `tools/blender/52-leaves.py`, `52-forest.py`, `52-haze.py`: the prototype's scripts, each with a header (Blender
   5.3.1; the haze needs numpy, OpenEXR and pillow; the commands). No outside model or photo.
3. `experiments/assets/52/leaves.json` (62 KB), `leaves.jpg` (175 KB), `forest.jpg` (301 KB), and `assets.json`: how
   each file was made, its size and its hash. The test checks that the files match it.
4. `experiments/52-falling-leaves-math.mjs`: the prototype's maths file, its names kept (`CAM`, `camera`, `SUN`,
   `knobs`, `STROKE`, `makeStrokes`, `rnd`), plus the gesture in, the section rule (`followBass`, `sectionsStep`), the
   knob curves and the camera's crop.
5. `experiments/52-falling-leaves.mjs`: the scene on the host. The prototype's shaders unchanged, apart from what
   section 8 lists. 51's way of working: loading the files from the module, a black frame until they are ready,
   programs linked in parallel, an answer after a dispose dropped, a failed load to the panic path, every GL object
   recorded and freed, a failed init freeing what it made, resize by allocating then swapping. `MACROS`, `TRIGGERS`,
   `CONTROLS`, `GESTURES`, `DETAIL`, `HOST`.
6. `qa/runner/test/falling-leaves52.test.mjs`, and a fixture of the host's bands
   (`qa/runner/test/fixtures/falling-leaves52-bands.json`: the metronome and a made-up song, recorded through the host).
7. `qa/experiments/641.json` (g1, g0, nobeat, both ends of every range; testSet since the user's word, 27 Dec), `experiments/stills/52-falling-leaves.jpg`,
   and the strip.

### 3. The controls, and what each end does

The middle of every range is the prototype's look. Hardware knobs 1 to 4: beat, amount, push, colour.

| range | 0 | 0.5 (as built) | 1 | knob |
|---|---|---|---|---|
| beat (beatGain) | no kick rings, no turn, no whirl from the music (the button still works) | gain 1 | gain 2 on the ring and the whirl | 1 |
| amount (share of 8192) | 0.16: about 1,300 leaves | 0.62 | 1: all 8,192 | 2 |
| push (label "wind strength"; the brief's `wind`, renamed, section 8) | x 0.25: a stroke barely moves the air, and the breeze moves the leaves less too, as in the prototype | x 1 | x 2.6 | 3 |
| colour | the whole mix toward green (tint −1) | as built | toward red and brown (tint +1) | 4 |
| breeze | 0: still air; only the leaves' own turbulence and the kicks | x 1 | x 2.6 | |
| fall (gravity) | x 0.35: they float | x 1 | x 2.2: they drop | |
| size | x 0.6 | x 1 | x 1.6 | |
| light (the sun) | x 0.45: dusk | x 1 | x 1.7 | |
| intensity (exposure) | 0.6 | 1 | 1.4 | |

Buttons (`TRIGGERS`, actions): **whirl** (the prototype's `gust`: 5.5 s, lifts the pile) and **puff** (a click at a
place chosen from the seed and the press count).

DETAIL: `seed` (1), `renderScale` (0.8, the prototype page's), `windDemo` (false: the dev option below).

### 4. The `wind` gesture: declared once, so PR 2 and PR 3 change nothing in the scene

The host has no gestures yet (#514), and its `CONTROLS` check (`host/map.js`) accepts only range, choice, switch and
action. PR 1 may not change the host. So the scene declares the gesture beside `CONTROLS`, as plain data, and takes
events through one method:

```js
export const GESTURES = [{ name: 'wind', label: 'wind', ids: true, size: true }];   // data: readable without running the scene
// on the scene object (the default export):
gesture(name, ev)   // ev = { phase: 'start' | 'move' | 'end', x, y, id = 0, r = 1, t }
                    // x, y 0..1 across the picture, 0, 0 top left; id: one stroke per id; r: 1 a hand, 2 a person;
                    // t: the host's frame time in seconds. Returns false for a name it does not declare.
```

- That is the controls brief's gesture, with its two optional additions (`id` and `r`). A click is a start and an end
  at one point: the scene makes a puff there if it lasted under 400 ms and moved under 1.2 % of the picture.
- **What the scene keeps** (true for any source): only movement makes wind (slower than `STROKE.STILL`, nothing);
  each move is spread over the time since the last one, so 10 readings a second push evenly; speed is capped at
  `STROKE.MAX`; a start with no move or end for 0.7 s is dropped, as a guard (the host always sends the end).
- **What moves to PR 3's bodies adapter**: the sensor's faults: noise under 0.7 m/s, a jump over 14 m/s (end the
  gesture and start another), a gap over 0.35 s (end the gesture). In the prototype these are in `makeStrokes`
  (`STROKE.JUMP`, `LOST` and the walker's `still`). The scene also keeps a jump guard, because a mouse that leaves
  the picture and comes back jumps too.
- **PR 2** reads `GESTURES` from the module (like `CONTROLS`), turns the monitor's mouse into those events (one move per
  frame and id, an end for every start) and calls `scene.gesture()`. **PR 3** makes bodies into the same events. The
  scene does not change in either.
- **Until PR 2**, two things send gestures: the tests, through `gesture()` itself and `__qa`; and
  `?windDemo=1`, a stroke through the air every 4 bars and one along the ground every 8, made by the scene's own
  maths, so that you can see the wind move on the stage before PR 2.

### 5. The tests (`qa/runner/test/falling-leaves52.test.mjs`)

- **Strokes:** a gesture standing still with 3 cm of noise at 10 Hz makes no wind; a 10 Hz source gives as many
  segments, and as long, as a 60 Hz one along the same path (an even push); a jump inside a gesture is refused; every
  start ends (the guard drops it at 0.7 s); a click makes one puff; two ids make two strokes.
- **The camera** against the numbers in `52-forest.py` (eye, target, lens, 16:9), and the crop for 4:3 and 21:9.
- **No `pow(x, 2.)`** in any shader of this scene (the brief's item 5). Plus the run where `pow` is replaced in the
  shaders' text by a version that gives NaN for a negative base: the leaves must still fall. That one needs a GPU, so
  it is a headless check in the PR (named), and the node test checks the text.
- **A NaN must not hide** (item 6): `HOST.qa` reads the leaves' state a few times, and the experiment file fails if
  the mean speed of the leaves in the air is under 0.3 m/s (it is about 1 m/s at the middle settings).
- **The section rule** on the fixture: the metronome gives no hang and no whirl; the made-up song gives hang in its
  breakdown and one whirl at its drop; silence gives no hang; the whirl waits 16 bars before it can fire again.
- **Clock jumps:** after a jump, no whirl left over and no kick ring from before it.
- **Knobs:** every range's both ends reach the scene (the values the scene used, in `__qa`).
- **The beat knob's g** (the box's g rows, viz-641-1 read -1): `__qa.beat.g` is the host's gain as it came (0..3), from
  the scene's `metrics.beat = { g, strength }` as in every scene; `__qa.fallingLeaves.beat` stays the strength the
  scene uses (capped at 2). `node --test qa/runner/test/falling-leaves52-values.test.mjs` loads g1, g0, g3 and nobeat
  with the experiment file's params and its own value expressions and checks every value gate of theirs (headless
  Chrome on the Mac): g 1 / 0 / 3 / 1, strength 1 / 0 / 2 / 1.
- **Leaks:** init, dispose, init again: the same number of GL objects, and none left after dispose. Also after a failed
  init and a failed load.
- **The files** match `assets.json`.

### 6. Stills and the strip

The prototype's own frames (960x540, stepped, seed 1), on one page. Top row: falling; 8 frames after a kick; a stroke through the air (1 s, at the air's top speed);
a stroke along the ground. Bottom row: still air (hang, 5 s); the whirl at 2 s; the whirl at 6 s; the frame of a kick.
In PR 1 the port's strip shows the same moments, beside these, at the same settings.

### 7. The look in five lines (the brief's, kept)

Autumn forest at low sun, leaves lit from behind; each leaf on green to brown, a gold glow at upper left, cool
violet-grey at right; one sun behind the scene, light through the leaf, veins dark, leaves on the ground at 0.42;
kick: a ring of air from a new place each time, breakdown: still air and hanging leaves, drop: the pile whirls up;
the kick moves air and turns leaves, nothing grows, no flash; with no music the leaves still fall.

### 8. Where I disagree with the brief, or it with the repo

1. **The pictures will not load on the stage** (above). The brief puts them in `experiments/assets/52/`, which the
   stage serves only for `.glb` and `.json`. Fix: the small PR A. (The other way, wrapping the JPEGs in a `.json` as
   base64, adds about 160 KB and is a trick.)
2. **The brief's edits to shared files** (the skill's line, the two older briefs) cannot go in a scene PR (#555: new
   files only). They go in PR A.
3. **The breakdown and drop come from the bass, not the level.** Brief item 8 says to keep the prototype's detector
   or 47's sectionStep. Neither works on real music (1.3). I propose 51's follow() on the bass bands, with the rule above.
4. **Slowing the turn** (the brief's fix for the beat-light row) is forbidden by your rule for this task. I port it
   as it is and leave the choice to you (section 9).
5. **The range `wind` and the gesture `wind` would have the same name.** A set's `map` addresses both by name, so I
   rename the range to `push` and label it "wind strength", as the prototype's slider is labelled. The gesture keeps
   `wind`.
6. **The gesture is declared in `GESTURES`, not `CONTROLS`**, because the host's check refuses a kind it does not know,
   and PR 1 does not change the host. PR 2 can move it into `CONTROLS` with a `gesture` kind if it prefers. Then the
   scene changes by one line of data, and its code not at all.
7. **The sensor's limits** (brief: "move them into the bodies adapter"): the scene keeps the jump guard and the
   still-gate as well, because the mouse needs them too. The adapter (PR 3) does the sensor's own work.
8. **Two small changes to shaders, neither visible:** the final dither uses a `sin` hash (the skill says Hoskins'
   hash, because `sin` differs between GPUs); and the noise `n3()` uses `sin`/`cos` as a smooth function, not as a
   hash, so it stays. The stills must match to within the dither (1/255).
9. **The picture is bright for this house.** Its mean is 0.17 of white in linear light, and it has no true black (the
   forest fills the frame). The skill asks for true blacks so a second scene can be faded over it. The look is
   approved, so I keep it. But the #88 light limiter and the light rows may notice it; `qa-ready` will say.
10. The canvas in `tools/frame-time.mjs` was 1920x993 for the prototype page (the headless window's height), and
    1920x1080 for the scene host (capture layout). On the port both are 1920x1080.

### The user's answers (27 Dec)

1. The kick's turn to the sun stays at 34; the beat-light row stays report-only, its numbers go in the pull request.
2. The whirl stays, from the music's drop and from the button.
3. The breakdown and drop rule: OK (51's `follow()` on the bass, with the rule above).
4. PR A first, on its own, with no testSet (#640).
5. The range is `push` ("wind strength").
6. Test set: yes. The scene's files beyond `experiments/` (its assets, this page, its Blender scripts) go with it,
   by the user's option a (#640 widens the runner's list).
7. Added: the flight (wind, leaves, strokes, the gesture) is a module of its own, `experiments/52-leaf-flight.mjs`,
   so that 53 Cyber Leaves imports it.

### Not checked (step 1)

- The box's GPU (its `qa-ready` measures it), the projector, the controller, a line input (`audio=line` uses the same
  bands, not measured here), an hour-long run.
- The detectors were run in node on recordings of the host, not live in the scene. The prototype's detector was run on
  a copy of its arithmetic in node, not in its page.
- The tracks' tempo: bars were counted on the metronome's 120 bpm, as the host's clock would count them without a tracker.
- The other machine load: other sessions were running on this Mac (load average 4.4). All frame-time runs were still
  at 60 fps.

# The scene as built (PR 1, 27 Dec)

## Files

| file | what it is |
|---|---|
| `experiments/52-falling-leaves.mjs` | the scene on the host: the picture (the prototype's shaders), loading, the music, the buttons, the gesture, `__qa` |
| `experiments/52-leaf-flight.mjs` | the flight, a module of its own: the wind, the leaves, the strokes, the gesture's events. 53 imports it |
| `experiments/52-falling-leaves-math.mjs` | the camera, the knobs, the breakdown and the drop, where a kick or a puff lands, the dev option's stroke. No GL |
| `experiments/assets/52/` | `leaves.json`, `leaves.jpg`, `forest.jpg` (the prototype's, unchanged; 0.54 MB in all) and `assets.json` describing them |
| `tools/blender/52-leaves.py`, `52-forest.py`, `52-haze.py` | the scripts that made them, each with its command at the top |
| `qa/runner/test/falling-leaves52.test.mjs` | the flight alone, the maths, the files, the scene's life (a WebGL2 stand-in) |
| `qa/runner/test/falling-leaves52-gpu.test.mjs` | the pow-NaN run and the motion after 8 s, on a real GPU (headless Chrome on the Mac) |
| `qa/runner/test/falling-leaves52-frames.test.mjs` | the smoothstep fix on a real GPU: the 11 stepped frames with and without it |
| `qa/experiments/641.json` | g1, g0, g3, nobeat and both ends of every range; the testSet entry |
| `experiments/stills/52-falling-leaves.jpg` | the catalogue's still |

The prototype (`prototype/52-falling-leaves/`) stays on its branch.

## The flight's interface (for 53)

52 uses the flight only through this; a test drives it alone.

- `createFlight(gl, tune?)`: compiles (in parallel where the driver can), makes the state and the wind. It throws, having
  freed what it made, when the device cannot. `tune` holds what a variant may set differently, `FLIGHT`'s numbers:
  the wind's grid (`WX`, `WH`), the pressure steps, gravity, the kick's turn to the sun (`TURN`), how many leaves fly
  close (`NEAR`), the kick ring's speed, width, decay and life. They are written into the shaders. Two more are for 53
  (the user, 27 Dec, from 53's plan): `CLEAR { HALF, SHARE, FROM, SPREAD }` moves lying leaves out of the middle at the
  start, and `SINK { MID, SIDE, EDGE }` gives the seconds a lying leaf waits before it sinks, in the middle and at the
  sides. With the defaults (`HALF` 0, `MID` = `SIDE` = [16, 30]) the shader text is 52's own: no clearing line, and
  52's wait.
- `.linked(par)`, then `.step({ dt, t, cam, sun, share, push, fall, breeze, level, hang, storm, lift, kicks, segs })`
  once a frame. `.tex` (`A`, `B`, `C`, `D`, `wind`) holds what to draw from. `.reset()`. `.read()` reads the state back
  (for tests and the motion check). `.live`. `.dispose()`.
- `makeGestures()`: `.event(ev, cam)` takes the gesture's `{ phase, x, y, id, r, t }` and returns `{ puff }` for a
  click; `.take(dt, now)` gives the segments for `step`.
- `motionOf(read())`: the leaves in the air, their mean speed, and a NaN if there is one.
- `COMMON`, `TW`, `TH`, `MAX`: the hash and turn helpers and the state's layout, for a scene's own leaf shader.
- `programKit(gl, keep, label)` and `cleanState(gl)`: the GL helpers the flight uses. `programKit` compiles, links once
  the driver says done, and `use`s a program. `cleanState` sets the state a pass must not inherit. 52 draws with the same two.
- In the maths file, for 53 too: `driveStart()` and `driveStep(st, { dt, now, music, beat, weight, jump, kicks,
  energyKick, seed, cam, ring })`. It is the frame's drive between the music and `step()`: the level and the hang
  eased; the whirl eased up at 6/s and down at 1.1/s, the music's whirl by the beat gain; the button's 5.5 s and its
  lift; a clock jump clearing the rings and the whirl; and the kick list, aged out and kept to `KICKS`. `DRIVE` holds
  its numbers, the prototype's.

**53's flight changes and 52's frames (27 Dec).** The three reversed `smoothstep`s (the whirl, twice, and the lift of a
lying leaf) are `1. - smoothstep(b, a, x)`; GLSL leaves a reversed one undefined, and a test now finds any. The 11
stepped frames of the strip's moments, taken with the fix and with the old form put back into the shader text, in one
page: `node --test --test-reporter=spec qa/runner/test/falling-leaves52-frames.test.mjs` (headless Chrome on this Mac,
960x540, seed 1; skipped where there is no Chrome). Mean luminance (out of 255) is the same to two decimals in every
frame. 8 frames are pixel-identical: falling, 0, 3 and 8 frames after a kick, the stroke through the air at 0.5 s and
1 s, and still air. The rest differ only where the three smoothsteps act, in the whirl and in the lift of lying leaves:
the stroke along the ground (3 pixels at most 1/255 apart at 0.5 s, 14 at most 11/255 at 1 s), and the whirl (487
pixels at most 14/255 at 2 s, 6,732 at most 40/255 at 6 s, of 518,400). The two forms are equal in exact arithmetic
and round differently on the GPU. `CLEAR`, `SINK` and `driveStep` change no pixel (the same frames, old smoothsteps,
before and after the commit; the review's check found the same).

| frame | mean luminance | pixels that differ |
|---|---|---|
| falling | 98.58 | 0 |
| a kick, +0 / +3 / +8 frames | 98.61 / 98.46 / 98.11 | 0 / 0 / 0 |
| stroke through the air, 0.5 s / 1 s | 97.12 / 94.49 | 0 / 0 |
| stroke along the ground, 0.5 s / 1 s | 106.76 / 101.83 | 3 / 14 |
| still air, 5 s | 80.72 | 0 |
| the whirl, 2 s / 6 s | 118.20 / 115.17 | 487 / 6,732 |

## What the port changed, and why

- **The final dither's hash** is Hoskins', not `fract(sin(...))` (the skill). It is a ±0.5/255 dither, not a visible change.
- **The host's opacity** is multiplied in at the end, as in every hosted scene.
- **The music** is the host's: 51's `follow()` on the level (how much the air moves) and on the bass (the breakdown
  and the drop, by the rule in the plan, `SECTION`). The prototype's own detector found 1 drop of 9.
- **A jump of the beat clock** (camera-kit's `cameraClock`) leaves no kick ring and no whirl from the music.
- **No-beat mode:** the clock's kicks are weighted by the beat weight, and the audio's own low onsets give the rest.
- **The beat gain** is capped at 2 (the brief); the host's knob reaches 3.
- **Loading:** the module fetches the files and decodes the pictures flipped. The screen is black until the programs
  have linked and the files are in. An answer that comes after a dispose is dropped. A failed load or link throws from
  every frame (the panic path). Every GL object is recorded and freed. A resize makes the new targets first. The decoded
  pictures are closed on every path: used, answered after a dispose, or left by a failure. Each pass starts from a clean GL
  state: no colour mask, scissor, stencil or blending left by whatever drew before.
- **The gesture** `wind` (`GESTURES`, `gesture(name, ev)`), as the plan declares it. Until the host has gestures
  (#514, PR 2), the tests and `?windDemo=1` send it.

## Measured on the port (this Mac, an M3 Pro; headless Chrome muted; metronome clock)

- **Frame time**, `tools/frame-time.mjs --size 1920x1080`: 60.0 fps, p50 16.70 ms, p95 16.80 ms, alone and beside
  16 Hodge, two runs each. In all, 1 frame of about 7,200 was over 17.5 ms.
- **Beat light** (`tools/beat-light.mjs`, report-only): one-bar gap 0.042 (Y′ 0.054) at beat 3.67, control 0.000,
  folded 0.050, kick step +0.001, mean L on / off 0.162 / 0.125, beat-on range 0.010. The prototype gave 0.040, so
  the port is the same look. Most of the gap is the kick's turn to the sun (34), which the user kept on 27 Dec.
- **The motion check and the pow-NaN run**, `node --test qa/runner/test/falling-leaves52-gpu.test.mjs` (headless
  Chrome on the Mac; skipped where there is none). With every `pow` in the page's shaders replaced by one that gives
  NaN for a negative base (11 calls in 6 shaders), the leaves still fall: 1200 flying at 1.05 m/s, no NaN. After 8 s
  without it: 1220 flying at 1.050 m/s at the defaults, 425 at 0.952 m/s at amount 0, and 1839 at 0.605 m/s at fall 0.
  The experiment file fails a run under 0.3 m/s (the plan). `__qa.fallingLeavesMotion` reads the leaves back at most
  once a frame.
- **The strip** (`tools/scene-strip.mjs`): every range at both ends reaches the picture. The whirl and the puff are
  buttons, so they are not on it. **The plan's moments beside the prototype's** (section 6: falling, a kick, the two
  strokes, still air, the whirl at 2 s and 6 s) were taken by a stepped driver of the module at the prototype's
  settings (the same moments and driving as `falling-leaves52-frames.test.mjs`, which saves no pictures). They are on the side branch `mac/falling-leaves-strip` (`52/pairs.jpg`), not on main. The port's level comes from
  `follow()` on a steady signal (about 0.87); the prototype's page used a fixed 0.6. Still air and the whirl come
  from the music (a breakdown, then the drop), because the port has no `hang` or `storm` input to set by hand.
- **Strokes and noise:** 3 cm of noise at 10 Hz moves at most 0.3 m/s, just over `STROKE.STILL` (0.28, the
  prototype's). The push eases in from there up to twice that, so the noise gives under 2 % of a 1 m/s stroke's push
  (a test). A body's noise, up to 0.7 m/s, is its adapter's to remove (PR 3).

# PR 2: the monitor's mouse (#514, the controls brief's stage 4; work stretch of 27 Dec)

The user's go, 27 Dec: plan and build it in one stretch. PR 1 declared the gesture, so this PR does not change the
scene: no file `experiments/52-*` differs from PR 1.

## How a click or a drag reaches the scene

1. **The monitor** (`stage-monitor.html`) already finds each slot's scene canvas through the stage's layers, to copy
   its pixels. Now a pointer pressed on slot A's or slot B's picture becomes a gesture for the scene in that slot:
   - x and y run 0..1 across the picture, (0, 0) top left, clipped to it;
   - the pointer is captured, so a drag that leaves the picture keeps going, held at the edge;
   - press: `start`; each move: `move`; release: `end`.
   
   The monitor sends to the scene window it found at the press. If that window goes (a slot switch), it stops
   sending and that host ends the gesture. When the monitor window loses focus or is hidden, or the pointer is
   cancelled, it sends the end itself. The mix picture takes no gestures, since it shows two scenes.
2. **The scene's window** gets `window.__gestures = { names, event(ev) }` from the scene host, only when the scene
   declares `GESTURES` and has `gesture()`. The monitor finds it beside the canvas, as it finds `__controls`. A scene
   that declares no gesture has no inbox, and its picture keeps the plain cursor.
3. **The host** (`host/gestures.js`, new, about 120 lines: the brief allows one file of about 200) holds the events and
   gives them to `scene.gesture(name, ev)` at the start of the next frame, with that frame's time `t`. These are the
   brief's rules:
   - at most one move per frame and stroke: the latest;
   - every start gets its end: a new start on a held id ends the old stroke first; a move or end with no start
     is dropped; when the scene is switched away (its window's `pagehide`) or the host is disposed, every held
     stroke is ended at once, before the scene is freed.
4. **Which gesture:** the scene's first declared one. 52 has one, `wind`.

## Files (shared files: this is not a test-set PR)

| file | change |
|---|---|
| `experiments/host/gestures.js` | new: the inbox, one move a frame, every start gets its end |
| `experiments/scene-host.js` | makes the inbox when the scene declares gestures; `window.__gestures`; ends held strokes on dispose and pagehide; `__qa.gestures` |
| `experiments/host/loop.js` | gives the held events to the scene just before `frame()` |
| `experiments/stage-monitor.js` | pure helpers: the point on a picture, the drag (start, move, end; the target fixed at the press) |
| `experiments/stage-monitor.html` | the pointer on slot A's and B's pictures; a crosshair and "drag: wind" under a picture whose scene takes one |
| tests | `qa/runner/test/gestures.test.mjs` (new), `qa/runner/test/monitor-gestures-gpu.test.mjs` (new, headless Chrome on the Mac); one more case each in `stage-monitor.test.mjs` and `scene-host.test.mjs` |
| `docs/CELLULAR_VIZ_BRIEF_CONTROLS.md` | stage 4: built for the monitor's mouse; the pad came later (#653, below) |

## Tests

- The inbox: a click (a start and an end in one frame) reaches the scene as both, in order; ten moves in one frame
  give one, the last; a move or an end with no start is dropped; a second start on a held id ends the first;
  `releaseAll` ends every held stroke at once; x and y are clipped to 0..1; junk (no phase, NaN) is dropped and counted.
- The host: a scene with `GESTURES` gets `window.__gestures`, a scene without gets none; an event reaches
  `scene.gesture` in the next frame with that frame's `t`; dispose and pagehide end a held stroke before the scene is freed.
- The monitor: the point under the pointer from the picture's box, clipped; a drag sends start, moves and end to the
  target it found at the press, and nothing after that target goes; blur and cancel send the end; the page wires
  pointerdown, move, up, cancel and lost capture on both pictures, and not on the mix.
- 52: no diff in `experiments/52-*`. In headless Chrome (`monitor-gestures-gpu.test.mjs`, its own server, a test set
  holding 52 only, the stage on `?set=test`, the monitor opened from it): real mouse events on slot A's picture
  reach 52 as its wind (strokes with segments), a click as its puff, every start ends, and a drag off the edge
  holds there with no jump refused (`__qa.metrics`, `__qa.gestures`).

## Trying it (for the user)

1. Make a set with Falling Leaves in it in `sets.html` and use it now. On the stage, step slot A to Falling Leaves,
   then press W for the monitor (before F: W does nothing in fullscreen).
2. Under slot A's picture, the line reads "drag: wind", and the pointer is a cross over the picture.
3. Drag across the picture's sky: on the projector, leaves follow the stroke, and slower drags push less. Drag
   along the ground: the lying leaves lift. A short click makes a puff where you clicked.
4. Drag off the edge of the picture and back: the stroke holds at the edge and does not jump. Let go outside the
   window: the stroke ends.
5. Switch slot A to another scene mid-drag: nothing is left held, and the next scene gets no stray stroke.

Assumed (on the decision page, not waiting): the mouse drives the scene's first gesture, with no map line for it; the
mix picture takes no gestures; the pad (two knobs and a button), also in stage 4, is not in this PR (leftover #653).

## Trying the pad (#653, for the user at the rig)

The pad came after this PR: a map line `"pad": "wind"` in Falling Leaves' set entry puts row 3's last two knobs of
the slot (x and y) and its fourth scene button on the wind (`docs/CELLULAR_VIZ_BRIEF_CONTROLS.md`, stage 4). Not
testable on the box: the controller.

1. In the set file, give Falling Leaves' entry `"map": { "pad": "wind" }` (the sets page keeps the line, but has no
   place on its picture to set it), use the set now, step slot A to Falling Leaves, page down on the controller.
2. Under slot A's picture the monitor lists "wind x" on knob11, "wind y" on knob12 and "wind" on button4 (hover:
   "(pad)"). Turning either knob, the device's display names it ("A wind x" and the value); button 4 is lit dimly, and
   fully while held. The two knobs are lit.
3. Turn the two knobs to aim (nothing moves on the projector yet), then hold button 4 and turn: the leaves follow,
   as with a mouse drag. Let go: the stroke ends. A short press is a puff where the knobs point.
4. Hold button 4 and step slot A to another scene: nothing is left held there.
5. Say whether x and y turn the right way (x right goes right, y right goes up), and whether a full turn across the
   picture is too much or too little.

# PR 3: the lidar's side, without the lidar (30 Dec night)

The user, 30 Dec: work on the lidar may go on at night; his words of 27 Dec: "Then attach the lidar as input through
adapter. Modular design". This PR builds row 3 and nothing else: no device, no bridge, no calibration, no port. No
file `experiments/52-*` differs from main: the walkers reach the scene the way the monitor's mouse does.

    fake walkers (bodies-fake.mjs) --> bodies message --> bodies adapter (host/bodies.js) --> the inbox (host/gestures.js) --> 52's wind

## Files

| file | what it is |
|---|---|
| `experiments/host/bodies.js` | `bodiesOf(m)`: the message of `docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md`, checked (a bad body skipped and counted, at most 32). `createBodiesAdapter({ event, wide, row, r })`: bodies into gesture events, with the sensor's limits |
| `experiments/bodies-fake.mjs` | `fakeWalkers({ walks, seed })`: the bodies brief's five scenes as `bodies` messages, seeded, runnable in node, faults on |
| `experiments/scene-host.js`, `experiments/host/loop.js` | `?walkers=one`, `two`, `crowd`, `empty` or `wave` (`1` and `2` are one and two): that scene of fake walkers through the adapter into the inbox, each frame before the gestures are given. Off by default: without it nothing is made. `__qa.bodies` |
| `qa/runner/test/bodies.test.mjs` | the message, the walkers, each of the adapter's limits, and the adapter's strokes through 52's own `makeGestures` |
| `qa/runner/test/scene-host.test.mjs` | one more case: walkers on and off; switched away or disposed, every start gets its end |
| `tools/bodies-walk.mjs` | the proof on a real GPU: `same` (walkers off against main), `walk` (the leaves' answer), `clip` |

## The adapter's limits (moved here from the prototype's makeStrokes, as "One input" says)

Speeds are across the picture, in metres of the picture: `wide`, the picture's width in metres. **Its default is 52's
picture at 16:9, 11.682 m** (`PICTURE_WIDE`, `camera(16 / 9).wide` in `52-falling-leaves-math.mjs`; a test pins the
two together), so the adapter's limits and the scene's own guards (`STROKE`) are in the same metres. It is an option
on purpose: the real bridge may later know the room and pass its own (a choice made with t10, 30 Dec).

- Under 0.7 m/s a body is noise or standing: its stroke's point does not move. Above it, the point follows the body by
  `smooth((v - 0.7) / 0.7)` of each step, so the push eases in up to 1.4 m/s.
- Over 14 m/s is two bodies swapped or a new one: the stroke ends and the body starts afresh where it now is.
- A gap of over 0.35 s with no reading ends the stroke: on the frame clock, or in the readings' own times (a sensor
  gap whose messages then arrive close together).
- In the easing band the stroke's point moves less than the body and falls behind; more than 0.5 m behind (or held
  at an edge), the stroke ends and, if the body is still moving, a new one starts where it is (review rounds 1-2).
- A stroke that has given the scene nothing for 0.5 s since its last start or move ends (a body standing under 0.7 m/s,
  or a short gap in the readings and then standing), so 52's 0.7 s guard never drops it; the next movement starts a new
  one where the body is, so a stroke never trails behind its body (a choice of this PR: the page does not say).
- An end for every start; one move per frame and id (the readings are held and given at the frame, the latest only).
- A body never makes the scene's click (a puff): a stroke starts only on movement, and its end waits until the scene
  has had its start for 0.45 s.
- `wide` must be a finite number above 0, `row` 0..1 and `r` above 0, or the adapter is not made.
- The point on the picture: x from the body's x; **y is a fixed row, 0.6** (the prototype's walkers, at chest height),
  because a body's `y` is its distance from the wall, which the picture does not show; r is 2 (a person). The row,
  and whether a body's distance from the wall should move its stroke up or down the picture, are the user's to decide
  (asked on PR 731).

## The fake walkers

The bodies brief's five scenes, all built (`?walkers=` names them): **one** crossing (the prototype's walker: every
9 s, walking 62 % of the time, about 2.4 m/s on average across the picture, then gone a while, then back the other
way); **two** crossing (the prototype's walkers 0 and 1, at nearly the same distance from the wall); a **crowd** of
eight milling on slow curves; an **empty** room (an empty list ten times a second); one person standing and
**wave**-ing (8 cm at 1.5 Hz). Faults always on (`FAULTS`): 10 readings a second, noise of up to 0.6 % of the half
width (about 3.5 cm), 5 % of readings dropped, a 0.6 s loss once a crossing, a ghost reading half the picture away
once a crossing (one), the two walkers' `k` swapped for the rest of a crossing (two), and two bodies close together
seen as one at their middle, the other coming back with a new `k` when they part (two, crowd). The clips and the
numbers below use one and two; the node tests use all five (waving pushes under 2 % of what a crossing does, through
52's own gesture code).

## Measured (this Mac, an M3 Pro; headless Chrome, muted; stepped clock, 60 frames a second; 960x540 window, canvas 1920x1080; seed 1)

- **Walkers off** (`node tools/bodies-walk.mjs same --other <a checkout of main>`): the frames at 2, 6, 12 and 20 s of
  this branch with no `?walkers`, with `?walkers=0`, and of main (no adapter) have the same hashes; 0 pixels differ,
  and the control (the first address again) too. The first page in a fresh Chrome draws about 10,000 pixels
  differently from every later page, the same address included, so the tool loads one page first and does not count it.
- **One walker** (`node tools/bodies-walk.mjs walk --people 1`), its second crossing, left to right, against the same
  run with walkers off, every 0.5 s from 10.5 to 13.5 s (the walker in the picture). Leaves in the air inside the
  stretch it walked in the last 1.5 s, by height from the stroke's line (1.74 m): on the line (within 0.6 m) they go
  with it at 0.81 to 1.81 m/s (walkers off: -0.23 to 0.04), 0 to 8 % against it (walkers off: 38 to 66 %); 0.6 to
  1.4 m over it, 0.52 to 1.08 m/s, 4 to 18 % against; 1.4 to 3 m over it, -0.11 to 0.18 m/s, 18 to 58 % against,
  about the breeze's own drift (walkers off: -0.21 to 0.08). So the push is along the path, some leaves near it
  still go against it, and the leaves further up keep the breeze's own way.
  Settling: the mean horizontal speed of the leaves in the air is 0.371 m/s against 0.258 with walkers off at 14 s,
  as the walker leaves the picture; 0.319 / 0.276 at 15 s; 0.322 / 0.307 at 16.5 s; 0.309 / 0.300 at 17 s.
- **Two walkers** (`--people 2`), crossing in opposite directions and merging where they pass: while they are apart
  (10.5 to 12 s), the leaves on each one's line go its own way, walker 0's at 1.08 to 1.40 m/s and walker 1's at
  0.45 to 1.29 m/s, each 0 to 11 % against it: two strokes, two streams. Settling: 0.391 / 0.276 at 15 s (a walker
  still in the picture), 0.359 / 0.302 at 16 s, 0.350 / 0.300 at 17 s, 0.333 / 0.300 at 18 s.
- In both runs the adapter refused nothing and the inbox dropped nothing; every start ended (one walker: 6 strokes,
  4 jumps and 4 losses taken; two: 11 strokes, 2 jumps, 9 losses). Measured again after review round 1: walkers off
  and one walker gave the same numbers; two walkers changed by the merge.
- The clips for the user, 20 s each: the branch `mac/bodies-adapter-clips` (`52-one-walker.mp4`, `52-two-walkers.mp4`;
  `node tools/bodies-walk.mjs clip --people 1|2 --out <file>`). The ring in them is the tool's, not the scene's.

## The scan step (a second pull request, stacked on the first)

The user, 30 Dec 23:30: lidar recordings for the preparation, raw scan to bodies, tested offline from a file. One
scan at a time becomes the people in it, then a `bodies` message, then the adapter above. Still nothing reads a device.

| file | what it is |
|---|---|
| `experiments/bodies-scan.mjs` | `createScanTracker()`: the empty room learnt per beam (a beam missing in 90 % or more of its last 100 readings is open, a doorway; otherwise the 0.8 quantile of its returns), the beams nearer than it grouped into blobs (read round the whole circle, up to 2 missing returns bridged), leg-sized blobs under 0.6 m apart paired nearest first as one person, the blobs tracked (a k confirmed after 3 hits, dropped after 0.6 s unseen, or 1.5 s while hidden behind someone or inside one blob with them; the drop comes before a scan is matched, so a gap in the scans ends every k (0.6 s: before review round 2 the drop came after matching, so 0.5 s was 0.6 s in effect); place and velocity smoothed). A bad scan, a repeated one, one from the past or one under 4 ms after the last gives no body. `toBodies(tracks, t, area)`: a `bodies` message |
| `experiments/bodies-fake-scan.mjs` | `fakeScans({ walks, legs })`: a made-up room and people, ray-cast in the C1's shape (500 beams of 0.72 deg, mm, 0 for no return, 12 m), with range noise and missing returns; people as torsos, or as two swinging legs; scenes: one, cross, stand, empty, a doorway, two side by side, one behind the sensor (across -180/180 deg), one leaving someone's side |
| `qa/runner/test/bodies-scan.test.mjs` | the tracker on the fake scans, and scans through to the adapter |
| `tools/scan-check.mjs` | a check by hand on a recording: `node tools/scan-check.mjs <file.jsonl>` prints summary numbers only (scans by bodies in them, ks by length, the tracker's counts); it writes nothing and prints no scan or place |

**The area.** `toBodies` needs `area`, a rectangle in the sensor's metres that becomes the picture (x to -1..1, the
distance to 0..1). It is an option with no default; nothing is saved, and there is no procedure to find it. Where the
device sits and how the rectangle is found are the calibration's (t10, 30 Dec), not this PR's.

**On the fake scans** (`node --test qa/runner/test/bodies-scan.test.mjs`): an empty room gives no body; one walker is
one body with one k, tracked in all but at most 3 of its scans, about 3 cm off; a person standing for 6 s stays one
body and makes no stroke through the adapter (20 seeds); a person passing an open doorway after 20 s of an empty room
is seen both ways; at leg height a walker is one body (two without the leg merge) and two people side by side stay
two; a person straight behind the sensor is one blob, not two halves; one who leaves someone's side is dropped 0.65 s
after (0.6 s and a scan), not 1.6; after a 3 s gap in the scans a walker comes back with a new k. Two people crossing at one point at one moment stay two bodies with no false body, and each keeps
its own k, in 20 of seeds 1-20 (the test asks 19) and in 99 of seeds 1-100 (in the other, one of them gets a
new k as they part, 0.64 m apart; no k changes hands). That crossing is the hard case. On the tracker before review round 1 (d99e921e) nine of these tests
fail (the crossing, the doorway, legs and the seam, leaving, bad scans, a standing person's stroke, and round 2's gap,
90 % boundary and 4 ms tests) and five pass.

**On private recordings, checked by hand with `tools/scan-check.mjs`, not in the repo** (their source states no
licence, so no file, excerpt, number as a fixture, picture or clip of them is in the repo or the pull request; summary
numbers only, on this tracker (after review round 2) and, in brackets, on the one before review round 1):
- Two recordings of one person walking past a still lidar, a different sensor thinned to the C1's 10 scans a second
  and 500 beams. That lidar stands at leg height, so a person is two leg blobs up to about half a metre apart: the
  leg merge was widened from 0.45 to 0.6 m after the first check. The diagonal walk: 300 of 532 scans with a body
  (270), at most two at once in 2 scans (never), 6 ks (4), 1 of them under 10 scans (1), the longest two 13.2 s and
  10.9 s (16.4 s and 8.8 s). The walk along a line: 209 of 439 scans with a body (180), 9 ks (7), 2 under 10 scans
  (3), the longest two 7.6 s and 4.7 s (12.0 s and 6.6 s): here a long pass now breaks where it did not before.
- Three recordings of several people at once, from a sensor that is not an RPLIDAR (about 5.6 m and 255 degrees), so
  they test telling people apart and keeping their ks, not the C1's noise. They were picked by the project's
  coordinator to go with the user's "use this data for the preparations"; the user did not name these three himself.
  The one described as about three people with two crossing later: 197 of 315 scans with a body (157), three at once
  in 41 (25), 6 ks (8), 1 under 10 scans (3). The second: 315 of 377 scans with a body (277), three at once in 22 (4),
  14 ks (12), 3 under 10 scans (2); with no ground truth, how many ks are the same person again cannot be told. The
  third, people mostly standing: 155 of 372 scans with a body (53), 8 ks (2), 3 under 10 scans (1). Review round 2's
  fix of the open-beam boundary (exactly 90 % missing is open now) costs the diagonal walk one k (5 before it).
- A limit to check on the C1's first recording: a beam counts as open while 90 % or more of its last 100 readings are
  missing, so someone standing still in an open doorway becomes the room after about 1 s (10 scans), where against a
  wall it takes over 6 s. A person walking through is seen.
- The old tracker learnt beams with no return as nothing, so on beams that are mostly open it took the people as the
  room; the new one sees people in more scans of every recording. Calling a beam open only when 90 % of its
  readings are missing (not half, the first try) came from these recordings: with half, beams that this sensor
  reads only now and then counted as open, and their returns came out as ks (19 ks on the diagonal walk). The gate
  went from 0.45 to 0.6 m for the same reason (the line walk's long pass broke at 0.45); the fake crossings keep their
  ks in 99 of 100 seeds with it.

## Not in this PR

Of the bodies brief, built here: the message, the fake walkers (all five scenes, every fault named there) and the one
adapter of "One input". **Not built, a stated deviation:** the relay and `shared-link` do not carry `bodies` yet (the
fake walkers run inside the scene's window), and the brief's pad, replay and `host/bodies.js` prediction and fading
(`bodies(now)`, the per-slot switch) are not here: 52's "One input" puts the bodies through the gesture instead, and
the scene's own move-spreading does the smoothing. Carrying the message, the pad, replay and the bridge come with the
device. No scene changes, no other scene.
