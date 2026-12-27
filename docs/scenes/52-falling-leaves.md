# 52 Falling Leaves (`52-falling-leaves`): the brief

Owner, 27 Dec, on the user's word. **Status: live, not built in the repo yet.** This page is the brief first and the
scene's page after (habit 1, `docs/AGENT_MAC_BUILDERS.md`). If 52 is taken when you start, use the next free number.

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
