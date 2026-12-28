# 53 Cyber Leaves (`53-cyber-leaves`): the brief

Owner, 27 Dec, on the user's word. **Status: built (28 Dec); the user merges it by hand (the general flash notice).**
This page is the brief first, then the plan the user OKed, then the scene as built (habit 1, `docs/AGENT_MAC_BUILDERS.md`).

It is 52 Falling Leaves in a neon street. Read `docs/scenes/52-falling-leaves.md` first: the flight, the wind, the
input, the port's traps and most of the tests are described there and hold here. This page says only what differs.

## The user's requests

- 27 Dec: "let's make the same scene different variant in the cyberpunk setting. Like cyber leaves and neon lights and
  pretty much the looks of the cyberpunk like games."
- 27 Dec, on the first version: "great, but lets make the background dimmer - as now the leaves kinda merge with
  background". Done in the prototype: the street is at about a third of its light, the leaves are not.
- 27 Dec, on the dimmer version: "ok. let's give a brief for the agents".

## Order

**After PR 1 of 52 is merged.** A scene of its own with its own number, so that both can be in a set and be faded into
each other. It is one pull request; PR 2 and PR 3 of 52 (the mouse in the monitor, the lidar's side) then reach this
scene too, since it declares the same `wind` gesture.

**One flight, two looks.** The wind, the leaves' simulation, the strokes and the camera's mathematics must exist once.
Copies would drift apart. My suggestion: a module both scenes import (`experiments/leaves-flight.mjs`, say), which owns
the solver, the four state textures and the stepping, and gives each scene the state to draw. The plan says how you split it. If
52's PR 1 is not finished yet, make that split there; it costs less than doing it later. After the split 52 must draw the same
frames as before, except for the smoothstep fix below.

What the flight takes as a setting, because this scene wants it different:

| setting | 52 | 53 |
|---|---|---|
| the light a kick turns the leaves to (`SUN`) | the low sun, upper left | the hologram, `[-.6, 8.9, -49]` normalised |
| where leaves lie at the start | everywhere | three in four of those within 2.6 m of the middle are moved to the sides |
| when a lying leaf starts to sink | after 16 to 46 s | 3 to 10 s in the middle of the street, 14 to 40 s at the sides |

The clear middle is there so that the wet street shows.

## What exists

A working prototype, `prototype/53-cyber-leaves/` on the branch `claude/cyber-leaves`. Run it:
`python3 -m http.server 8797 --bind 127.0.0.1 -d prototype/53-cyber-leaves`.

| file | what it is |
|---|---|
| `stills.jpg` | the reference: falling, the breakdown, the glitch, the whirl |
| `cyber-leaves.js` | the scene, same interface as 52's prototype. A diff against `falling-leaves.js` shows what is new |
| `cyber-leaves-math.js`, `inputs.js` | 52's, with another `SUN` and three more knobs; the inputs are the same |
| `leaves.json` | 52's models, the same file: share it, do not add a second copy |
| `circuit.jpg` | the leaves' atlas (241 KB). R the traces, G how far along from the stem, B how deep inside the outline |
| `pink.jpg`, `cyan.jpg`, `warm.jpg` | the street, 1920x1080, one picture for each colour of light (506 KB together) |
| `wet.jpg` | how wet the ground is, 0 where it is not ground (34 KB) |
| `53-street.py`, `53-haze.py`, `53-circuit.py` | how they were made: Blender 5.3.1, the haze after the render, the atlas |
| `index.html` | 52's test page with this scene's knobs |

**The look in the prototype is the reference. Port it, do not redesign it.** `prototype/` does not go to main.

The signs are set in M PLUS 1p Bold (SIL Open Font License, from Google Fonts). They are real words: fallen leaves,
autumn wind, rainy night, autumn colours, cyber, dream, night market, bar, ramen. The font file is not in the
repo; `53-street.py` takes its path. Our own models, no brand, nothing from a game.

## The look: five lines (the skill's section 1)

1. **Reference.** A side street at night in a cyberpunk game: rain, neon signs, wet asphalt. The leaves are the subject
   and the street is the dim ground behind them.
2. **Palette.** Pink `(1, .045, .34)`, cyan `(.02, .66, 1)`, violet `(.42, .08, 1)`, linear light. The accent is acid yellow, one leaf in
   twelve. Near-black blue and violet for the rest.
3. **Light.** The leaves light themselves. The street is at 0.34 of its light, its brightest signs pressed down
   the most. A pink leaf hologram over the end of the street stands where 52 has its sun.
4. **Motion.** Within a beat: a ring of air, and light in the leaves it passes. Over 16 bars: pink and cyan drift against each other. Per
   section: the breakdown and the drop, below.
5. **Kick and silence.** The kick lights the leaves in its ring and one of four signs, a different one each time. With no beat
   the leaves fall, the light still runs in them, and it rains.

## What is new against 52

- **Leaves** (`LEAF_V`, `LEAF_F`). Dark glass, cut flat by face (the normal comes from `dFdx`, `dFdy`, with a guard for a face of no size).
  Circuit traces in place of veins, light that runs from the stem to the tips, a lit edge, reflections from a small made-up
  street (`street()`). On the ground a leaf's power runs down to 0.07; a kick wakes it for a moment. Now and then
  bands of a flying leaf slip sideways for a tenth of a second.
- **The street in three lights** (`BACK`). Cycles rendered each colour of light alone, so each has its own level (`st.L`) and its
  glow on the walls and the wet ground goes with it. `uStreet` dims it apart from the leaves. **Keep the street and the leaves on
  separate levels: that is the user's correction.**
- **The hologram.** Lines run down it, and sometimes bands of it slip.
- **The wet street.** The flying leaves are drawn once more upside down, at a third of the size, smeared
  downwards, and added where `wet.jpg` says water. Raindrops make rings that bend that picture and the street's own reflections.
- **Rain** (`RAIN_V`). Up to 1500 streaks with a place in the street, 750 at the middle setting; the wind under each one bends it.
- **Breakdown** (`hang`). The street's power goes down: pink to 0.72, cyan to 0.30, warm to 0.16, over about a second. The
  rain almost stops in the air and its streaks shrink to drops.
- **Drop** (`storm` rising). Half a second of glitch: bands of the picture slip and its colours come apart. It moves the picture
  and adds no light. Then 52's whirl. The "whirl" button gives the whirl without the glitch.

## The work

1. **The module**, `experiments/53-cyber-leaves.mjs` and its maths file, on the scene host: `MACROS`, `TRIGGERS`,
   `CONTROLS`, `DETAIL`, `HOST`. Everything 52's list says about loading, decoding with `flipY`, clock jumps, resize,
   dispose, the level and the sections applies here.
2. **Files** in `experiments/assets/53/` with their `.json`; the scripts in `tools/blender/`.
3. **Two GLSL traps.** 52's `pow` with a negative base is one. The second I found here: `smoothstep(a, b, x)` with `a > b` is also undefined. 52's
   prototype has three in its flight shader (`FLY`: twice in the whirl, once in what lifts a lying leaf). They work on the
   user's machine today. They are written as `1. - smoothstep(b, a, x)` here; do the same in the shared flight, have the node test catch
   it wherever both ends are plain numbers, and add it to the skill's line on `pow`.
4. **Tests** in `qa/runner/test/cyber-leaves53.test.mjs`: the camera against `53-street.py`; the sign rectangles inside the picture; the glitch
   ends within a second and starts once per drop; the rain stands still at `hang` 1; init, dispose, init leak nothing.
5. **The experiment file, the strip and the still.** Show in the strip: falling, a stroke, a kick, the hanging rain, the glitch,
   the whirl, and both ends of the street knob.

## Knobs and buttons

The middle of every range is the look as built. 52's stay as they are, except:

| range | what it does | hardware knob |
|---|---|---|
| beat | as in 52, and the sign a kick lights | 1 |
| amount | as in 52 | 2 |
| street | the street's light, apart from the leaves: 0.10, 0.34, 1 (1 is the first version, which he found too bright) | 3 |
| colour | the leaves' mix, toward cyan or toward pink | 4 |
| wind | as in 52 | |
| rain | 0, 0.5, 1 | |
| glitch | how far the drop's glitch goes: 0, 1, 2 | |
| light | all the neon: the street, the rain, and what the leaves reflect | |

Buttons: whirl; puff. My suggestion, not asked for: a glitch button, the same half second.

## Look at these first: they may change the design

- **Frame time. Nobody has measured this one.** The user reported 120 fps for 52's page, alone. This one adds about 540,000 triangles
  a frame for the reflections (every leaf's coarse model, most of them thrown away in the vertex shader), the rain, and a heavier
  background pass at full size with 4x MSAA. Run `tools/frame-time.mjs` alone and beside a second scene. If it is
  too heavy, in this order: reflect only the leaves in use, and only the flying ones; draw the street before the MSAA target or at a lower
  scale; then 52's list.
- **Brightness on the kick** (the skill: within 0.03 of white of the same bar without kicks; #598). Measured in the
  prototype over 1.4 s at level 0.85, 480x270, software renderer: the largest difference in the frame's mean is **0.031**, so it is
  just over. Most of it is a steady lift, because a kick turns leaves to the viewer and wakes the ones on the ground; it is not a flash.
  If the strip confirms it, lower the ground's wake (`power + vI.x * .4`) or slow the turn. Do not dim the scene.
- **The glitch and the flash rows.** Slipping bands change many pixels at once. Measure it. If the notice fires, put the numbers
  and a clip in the pull request; the user decides.

## Later: the bought materials

The user plans to buy a pack of procedural cyberpunk materials for Blender and bring what he finds. **Do not wait for it.** When it comes, it goes into the
picture, not into the shaders: `53-street.py` gets better walls, shop windows and road, and the four pictures are rendered again.

- The camera, the signs' places and the ground at height 0 stay, or the leaves' shadows, the kick's signs and the reflections no longer fit.
- Rendering each light alone stays: every glowing material belongs to one of the three groups.
- The pack's own files and node setups stay out of the repo, whatever its licence says; read the licence before the
  rendered pictures go in. Live effects are our own shaders.
- The user sees old and new side by side before it replaces anything.

## Not in this brief

- The mouse in the monitor and the lidar (52's PR 2 and 3).
- Any change to 52's look.

## Done means

`scene.html?s=53-cyber-leaves` looks like the prototype at the same settings, stills side by side; 52 is unchanged; tests pass, the box
passes `test-pr` and `qa-ready`, the review rounds are answered; the user has seen the strip and seen it move. No `testSet`
until he says so.

## What was checked in the prototype, and what was not

In a software renderer, in the stepped clock, at 480x270 to 1920x1080: falling, a stroke along the ground, kicks, breakdown, glitch and whirl. No NaN in the
state and no GL error, also with `pow` made to return NaN for a negative base. The page's buttons, drag and click run without an error.
The user has seen it on his own computer: "great" on the first version, "ok" on the dimmer one.

Not checked: frame time anywhere, real music, the projector, the controller, an hour-long run.

## The plan (step 1, 27 Dec; OKed by the user with the answers in its last section)

Measured on this Mac on the prototype, before any code. Where the port differs, "The scene as built" below says so.

### The results first

1. **Frame time: no problem on this Mac.** The prototype ran at 60 fps at 1920x1080 in every run: alone and beside 16
   Hodge, in the normal fall and in the whirl. 1 frame of about 14,400 went over 17.5 ms. The GPU's time is
   **4.1 to 4.4 ms** a frame (p50) at the page's scale of 0.8, against 52's 3.6 ms. The reflected leaves cost about
   0.4 ms of that. **The box's GPU gate is still open:** its limit is 7 ms at 1440p, on a weaker GPU.
2. **Beat light: under the limit.** With the beat on, the frame is **0.020** of white brighter than with it off at
   level 0.6 (52: 0.040), and **0.025** at level 0.85. The limit is 0.03; the cloud measured 0.031 in a software
   renderer at 480x270. It is a level, not a pulse: the step after a kick is 0.002 and the range over a bar is 0.008.
   Most of it comes from the kick turning leaves to the hologram: without the turn the gap is 0.006. **Nothing to
   change**, so the brief's fixes (less wake on the ground, a slower turn) are not needed.
3. **Flash: the general flash notice fires, and the glitch does not cause it.** In the normal fall alone, 1,163 of
   1,200 frames fail the general row. The worst window is 71 % flashing, at the top right. Over a whole song section
   with breakdown and drop, 1,953 of 2,400 frames fail, and the worst window is 99.8 % flashing, in the whirl. It comes
   out the same with the glitch knob at 0, the middle and the top. The cause is the number of bright neon leaves
   moving over a dark street: with the fewest leaves no frame fails, and 52's prototype fails 53 frames. **The rows
   that bind all pass:** red flash fails no frame (worst 2.2 % of a window), and every comfort row passes with room
   (section 1.3). The general row is a notice since the user's ruling of 1 Dec, so I keep the look and give him the
   numbers.
4. **The flight is shared, and 53 needs two more settings in it, in 52's PR 1.** 52's worker is building it as
   `experiments/52-leaf-flight.mjs`, with `createFlight(gl, tune)` and a `FLIGHT` table of settings. 53 needs two more
   settings in that table: the clear middle at the start, and how long a lying leaf waits before it sinks. It also
   needs the brief's three reversed `smoothstep`s fixed in the flight. They must go into 52's PR 1: 53's PR may only
   add new files (#555), so it cannot change the flight afterwards (section 2).

### 1. The numbers, and what each changes

Every number below came from a script, run on this Mac (Apple M3 Pro, Chrome headless, ANGLE on Metal, muted, own
port 8797, the clock on the metronome). The prototype was run from a scratch checkout
(`git archive origin/claude/cyber-leaves prototype/53-cyber-leaves`). The scripts and their raw output are kept with
the stills: the step's scripts folder (outside the repo) (`drive53.mjs` and the `.sh` files that ran it) and
`numbers/`. `drive53.mjs` is 52's step-1 driver adapted to 53. It steps the prototype's own `window.__still` mode at
1/60 s a frame, 120 bpm, with a kick on every beat. Its brightness numbers come from `qa/beat-light.mjs`'s own
`compare()`. Its flash numbers come from the box's own tap and worker (the `FLASH` string from `qa/check-shared.mjs`,
`WORKER` from `qa/flash-worker.mjs`), fed one stepped frame at a time. In step 2 these are measured again on the port
with the repo's tools and the box's run; those are the numbers that count.

Other sessions were running on this Mac (load average 4 to 24 during the runs). All frame-time runs still held 60 fps.

#### 1.1 Frame time

`tools/frame-time.mjs --size 1920x1080 --port 8797` (10 s warm-up, 30 s measured, rAF interval), the prototype
served through a symlink in `experiments/` that is now removed. As in 52's runs, the scratch copy got `?fixed=1`
(no step down in scale, so it stays at 0.8) and `?whirl=1` (the whirl pressed every 5 s). Two runs each:

| run | prototype p50 / p95 / p99 ms | over 17.5 ms | fps | 16 Hodge beside it | 52's numbers |
|---|---|---|---|---|---|
| alone, normal fall | 16.70 / 16.70 / 16.80, twice | 0 of 1800, twice | 60.0 | – | same, 0 and 0 |
| alone, whirl | 16.70 / 16.70–16.80 / 16.80 | 0 of 1800, twice | 60.0 | – | same, 0 and 0 |
| beside 16 Hodge, normal fall | 16.70 / 16.70 / 16.80 | 0 of 1800, 1 of 1800 | 60.0 | 0 of 1801, twice; 60 fps | 1 and 0 |
| beside 16 Hodge, whirl | 16.70 / 16.70–16.80 / 16.80 | 0 of 1800, twice | 60.0 | 0 of 1800, twice; 60 fps | 0 and 0 |

The GPU's own time, as 52's plan measured it: one `scene.frame()` plus a 1x1 readPixels, 900 stepped frames at
1920x1080, the first 60 not counted (`drive53.mjs gpu`). Two runs; the second had nothing else of mine running:

| | render | p50 ms | p95 ms | max ms | 52 p50 / p95 |
|---|---|---|---|---|---|
| normal fall, scale 0.8 (the page's default) | 1536x864 | 4.4, 4.1 | 4.9, 4.4 | 6.7, 6.3 | 3.6 / 4.4 |
| normal fall, scale 1 | 1920x1080 | 5.0, 4.9 | 5.7, 5.2 | 7.5, 5.8 | 4.4 / 5.6 |
| normal fall, scale 0.5 | 960x540 | 2.9, 2.8 | 3.6, 3.0 | 6.0, 3.3 | 2.5 / 3.0 |
| whirl, scale 0.8 | 1536x864 | 4.5, 4.4 | 5.0, 4.9 | 9.9, 7.5 | 3.7 / 4.7 |
| whirl, scale 1 | 1920x1080 | 5.3, 5.1 | 6.0, 5.5 | 10.9, 7.0 | 4.3 / 5.4 |
| whirl, scale 0.5 | 960x540 | 3.0, 3.1 | 3.3, 3.2 | 5.8, 5.7 | 2.7 / 3.0 |
| normal fall, 0.8, **no reflected leaves** | 1536x864 | 3.7 | 5.3 (a noisy run) | 6.7 | |

53 draws 1,269,342 leaf triangles a frame: 723,813 for the leaves, 4,842 for the near ones and **540,687 for their
reflection**. Counted from `leaves.json` and the draw loops: every leaf's coarse model, used or not. Leaving the
reflection out saves about 0.4 ms (p50).

**What it changes:** nothing on this Mac. `renderScale` stays 0.8 by default, as in the prototype and in 52. The
box's first `qa-ready` gives the real test. If it fails, the brief's order: (1) reflect only the leaves in use, and
only the flying ones; this changes no picture, because the shader already throws away the lying ones; then (2) the
street before the MSAA target or at a lower scale; then 52's list. I report before each step.

#### 1.2 Brightness: the kick, and the sections

The beat-light row's own arithmetic (`qa/beat-light.mjs compare()`): the frame's mean L in linear light, 960x540,
stepped, 120 bpm, a kick on every beat. Bar 5 is the rule's one bar (half a beat of lead-in), and 8 bars give the
fold. Beat on means the beat control at its middle (gain 1); off means 0. The control is a second beat-on load.

| | one-bar gap (L) | display luma (Y′) | control | fold, 8 bars | step after a kick / kick+snare | range over the bar, on | mean on / off |
|---|---|---|---|---|---|---|---|
| **the prototype, level 0.6** | **0.020** | 0.032 | 0.000004 | 0.015 | 0.0020 / 0.0021 | 0.0083 | 0.075 / 0.058 |
| **the prototype, level 0.85** | **0.025** | 0.039 | 0.000 | 0.020 | 0.0021 / 0.0026 | 0.0070 | 0.080 / 0.059 |
| no turn to the hologram (34 → 0) | 0.006 | 0.010 | 0.000 | 0.006 | 0.0018 / 0.0018 | 0.0054 | 0.061 / 0.058 |
| half the turn (34 → 17) | 0.016 | 0.025 | 0.000 | 0.012 | 0.0021 / 0.0021 | 0.0079 | 0.070 / 0.058 |
| no wake on the ground (`power + vI.x * .4` → 0) | 0.017 | 0.027 | 0.000 | 0.011 | 0.0011 / 0.0012 | 0.0080 | 0.071 / 0.058 |
| no kick light in the traces and edges | 0.017 | 0.028 | 0.000 | 0.011 | 0.0013 / 0.0011 | 0.0079 | 0.072 / 0.058 |
| neither (no glow on the kick) | 0.014 | 0.023 | 0.000 | 0.008 | 0.0008 / 0.0006 | 0.0077 | 0.068 / 0.058 |
| no lit sign on the kick | 0.020 | 0.031 | 0.000 | 0.015 | 0.0012 / 0.0016 | 0.0073 | 0.075 / 0.058 |

The variants were made in scratch copies only, to find the cause. The scene repeats exactly from load to load, so the
one-bar row stands. As in 52, the kicks come every beat, faster than the leaves turn back. With the beat on, more
leaves face the light all the time, and the frame sits higher by a steady amount. No single kick shows in the mean.
The lit sign adds nothing to the gap. Its step (0.001) is the only part locked to the kick.

**The sections** (`drive53.mjs hang` and `light`). These come from the music's breakdown and drop, not from the beat:

| | frame mean L | fastest change in 100 ms |
|---|---|---|
| normal fall (level 0.85) | 0.080 | – |
| breakdown (the street's power goes down, as the brief asks) | 0.059 | 0.003 (into the breakdown) |
| drop (storm 1, level 1) | 0.093 over its 8 s, 0.101 just after | 0.007 (into the drop) |
| the whirl, against the same run without it (level 0.6) | peak rise 0.046, 9.5 s after the drop began (52: 0.134) | 0.007 |
| the whirl button (one press) | peak rise 0.052, 6.9 s after the press (52: 0.125) | – |
| **the glitch's own 0.8 s** | rises smoothly from 0.060 to 0.083 (the street's power coming back); no frame-to-frame step over 0.002 | – |

**What it changes:** nothing. The beat-light row (report-only, #598) is under its limit on the look as it is, so I
port the turn (34), the wake and the lit sign as they are. The glitch adds no light, as the brief says. The whirl
lifts the frame by a third of what 52's whirl does.

#### 1.3 Flash: the drop's glitch, and the rest

The box's flash arithmetic, run unchanged: the `FLASH` tap from `qa/check-shared.mjs` (the canvas box-averaged 4x4 in
linear light to 640x360), the worker from `qa/flash-worker.mjs`, a 10° window of 160x120 at fov 40, stride 40, 91
windows. The frames are 2560x1440 as on the box, stepped at 60 a second, every frame analysed (0 skipped). The first
run let the worker fall behind and skip two thirds of the frames. Its numbers are discarded; every run below waits for
the worker each frame.

**A song section** (`drive53.mjs flash`): 10 s warm, then 40 s analysed. Normal fall at level 0.85, the breakdown at
12 to 20 s (level 0.05), the drop at 20 to 28 s (storm 1, level 1: the glitch, then the whirl), then 12 s more:

| row (its limit) | glitch knob 0.5 (as built) | glitch 1 (the top, 2x) | glitch 0 (no glitch) |
|---|---|---|---|
| general flash (≤ 25 % of any window; a notice) | **1,953 of 2,400 frames fail; worst 99.8 %** at t 25.5 s (the whirl) | 1,954; 99.8 %, t 25.5 | 1,949; 99.8 %, t 25.5 |
| red flash (≤ 25 %; binds) | 0 frames; worst 1.4 % | 0; 2.2 % | 0; 1.2 % |
| frame mean (≤ 0.60) | 0 frames; max 0.116 | 0; 0.116 | 0; 0.116 |
| any window's mean (≤ 0.80) | 0; max 0.203 | 0; 0.203 | 0; 0.203 |
| a window's rise in 100 ms (≤ 0.25) | 0; max 0.039 (at the drop's start) | 0; 0.037 | 0; 0.038 |
| pixels at L ≥ 0.9 (≤ 5 %) | 0; 0.01 % | 0; 0.01 % | 0; 0.01 % |

**Controls on the normal fall only** (`drive53.mjs flashfall`; 10 s warm, 20 s analysed, level 0.85), to find what
the general row sees:

| run | failing frames (general) | worst window |
|---|---|---|
| **the prototype as built** | **1,163 of 1,200** | 71.4 % (top right) |
| the same frame tapped 1,200 times (control: nothing changes) | 0 | 0 % |
| rain off | 1,162 | 67.5 % |
| no light running in the traces, no slipping leaves | 1,160 | 64.0 % |
| amount 0 (about 1,300 leaves of 8,192) | **0** | 23.8 % |
| **52's prototype** through the same pipeline | 53 | 28.0 % |

**What it changes:** nothing in the look. The general row counts single pixels. It fires on the thin, bright
circuit edges of a few thousand leaves moving across a near-black street. 52's leaves are lit against a lit forest,
so their edges change less. The glitch, the rain, the running light and the slipping leaves are not the cause. Since
1 Dec the row is a notice for the user, not a gate (`qa/check-gating.mjs generalFlashRow`). Red flash and the comfort
rows bind, and they pass with room. A scene with a notice does not merge into the test set by itself; this one has no
`testSet` anyway. In the PR I put the box's row and its evidence (clips, the heat map), and the user looks. I will
not thin the leaves or soften the edges to quiet it (the skill: a builder never dims a scene or slows it for a flash
notice).

#### 1.4 Stills

The prototype's own frames, 960x540, stepped, seed 1, in the step's stills folder (outside the repo). `sheet.jpg`
shows them on one page. Top row: falling (10 s in); 3 frames after a kick; a stroke through the air; the breakdown
after 5 s (the rain hanging); the glitch's 4th frame. Bottom row: the glitch at 8 frames; the whirl at 2 s and at
6 s; the street knob at 0 (0.10) and at 1 (1, the first version). `reference-stills.jpg` is the brief's own
`stills.jpg`, for comparison. At 10 s more leaves are still in the air than in the reference, which was taken later.
In step 2 the port's strip shows the same moments beside these, at the same settings.

### 2. One flight for both scenes

**Where it lives.** 52's worker (t17c) is building it as `experiments/52-leaf-flight.mjs`: flat, so the test-set
classifier takes it and the 7-day prune keeps it while 53 imports it (`falling-leaves-testset.md`). I read its work
in progress, without touching it. Its header gives this interface, and 53 uses only that:

- `createFlight(gl, tune)`, `.linked(par)`, `.step(input)`, `.tex` `{ A, B, C, D, wind }`, `.reset()`, `.read()`,
  `.live`, `.dispose()`; `makeGestures()` (the `wind` gesture to strokes, a click to a puff); `motionOf()`; `COMMON`,
  `TW`, `TH`, `MAX`, `HEAD`, `FULL` for the scene's own leaf shaders; `FLIGHT`, the settings a variant may change
  (`WX`, `WH`, `PRESSURE`, `KICKS`, `NEAR`, `GRAVITY`, `TURN`, `RING`).
- `step()` already takes the light a kick turns leaves to as `sun`, per frame. 53 passes its hologram,
  `[-.6, 8.9, -49]` normalised.

**What 53 needs added to `FLIGHT`, in 52's PR 1** (the prototype's flight differs from 52's in exactly these places;
I compared the two shader texts line by line):

| setting | 52 (default) | 53 | in the flight shader |
|---|---|---|---|
| `CLEAR`: at the start, lying leaves within `HALF` m of the middle are moved to the sides, `SHARE` of them, to `FROM` + `SPREAD` x hash m | `{ HALF: 0 }`: none (the line is not written) | `{ HALF: 2.6, SHARE: .75, FROM: 2.4, SPREAD: 3.6 }` | `if (abs(p.x) < 2.6 && t.z < .75) p.x = sign(p.x + 1e-4) * (2.4 + 3.6 * t.w);` |
| `SINK`: seconds a lying leaf waits before it sinks, `[base, + hash x]`, in the middle and at the sides, with the edge between | `{ MID: [16, 30], SIDE: [16, 30] }` | `{ MID: [3, 7], SIDE: [14, 26], EDGE: [1.2, 3] }` | 52: `lie > 16. + 30. * h.y`; 53: `lie > mix(3. + 7. * h.y, 14. + 26. * h.y, smoothstep(1.2, 3., abs(p.x)))` |

Written the way its other settings are written (numbers put into the shader text). When `MID` equals `SIDE` and
`HALF` is 0, the shader text is 52's own line, so **52's frames do not move**.

Also in PR 1, from the brief (item 3): its three reversed `smoothstep`s (in the whirl, twice, and in what lifts a
lying leaf; lines 100 and 119 of the work in progress) become `1. - smoothstep(b, a, x)`, as 53's prototype already
has them. Add a node test that finds a `smoothstep` whose two ends are plain numbers with the first larger, in the
flight's and both scenes' shaders, and add it to the skill's line on `pow`. That changes 52's frames only where GLSL
leaves the result undefined, which the brief allows.

**From 52's maths file**, imported and not copied: `CAM` and `camera()` (53's street was rendered with the same
camera; the two prototypes' `CAM` are the same), `cropOf`, `sunOnScreen(cam, sun)`, `musicStep` / `musicJump` (the
breakdown and drop from the bass, the rule you OKed for 52), `kickAt`, `puffAt`, `pressPlace`, `intensityOf`, and
the shared knob curves. 53's maths file adds only its own parts.

**One more request, smaller: the frame's drive.** 52's scene has about eight lines between the music and the flight:
the whirl's easing (up at 6/s, down at 1.1/s, beat gain on the music's whirl), the button's 5.5 s and its lift, a
clock jump clearing the rings and the whirl, and the kick list. They are in `52-falling-leaves.mjs` (lines 200 to 214
of the work in progress). 53 needs the same lines. If they stay in 52's scene, 53 has a second copy of them. I ask
that they become one function in the flight or in 52's maths (for example `driveStep(st, { dt, now, storm, beat,
level, jump, kicks })`), used by 52, in PR 1. If not, I copy those eight lines into 53 and say so in the PR.

**In #641 at df3c4830 (t17c's names, 27 Dec; I read the commit and did not change it).** In the flight,
`FLIGHT.CLEAR { HALF, SHARE, FROM, SPREAD }` and `FLIGHT.SINK { MID, SIDE, EDGE }` go through `createFlight(gl,
tune)`, `flightShaders(tune)` and `tuneOf`. A part of either setting merges with the defaults, and the smoothsteps are
fixed. 53 passes `tune = { CLEAR: { HALF: 2.6 }, SINK: { MID: [3, 7], SIDE: [14, 26] } }`. The other values are the
defaults, which are 53's own. Going by `clearLine` and `sinkWait`, that gives the prototype's two lines. Step 2 tests
this on the shader text.
The drive, in 52's maths file: `driveStart()`, `DRIVE` and `driveStep(st, { dt, now, music, beat, weight, jump,
kicks, energyKick, seed, cam, ring })`, called from `frame()` in `52-falling-leaves.mjs` as 52 calls it. The whirl
button sets `st.pendGust = 1`, a puff does `st.pendPuff++`, and `ring` defaults to the flight's `RING.LIFE` and
`KICKS`. So 53 copies none of those eight lines. 53's own state (the glitch's `glitchAt`, the rain, the sign, the
street's light `L`) sits beside `st`, not inside it. The glitch starts on the rise of `st.storm` past 0.5, as in the
prototype.

**The leaves' models**: 53 loads `./assets/52/leaves.json`, 52's file, the same bytes (checked with `cmp`). No second
copy.

**The stage's server** (52's PR A: `ASSET_FILE` takes `.jpg`) is needed by 53 too. Without it 53's five pictures
404 on the stage.

### 3. The files and the order

**53's PR: new files only** (#555). It is built after 52's PR 1 is merged, with a commit for each step that works:

1. `docs/scenes/53-cyber-leaves.md`: the brief as it is, then this plan once you OK it, then "The scene as built"
   (habit 1).
2. `tools/blender/53-street.py`, `53-haze.py`, `53-circuit.py`: the prototype's scripts, each with a header (Blender
   5.3.1; the font's path is an argument, and the font file stays out of the repo, as the brief says; the commands).
3. `experiments/assets/53/circuit.jpg` (241 KB), `pink.jpg`, `cyan.jpg`, `warm.jpg` (506 KB together), `wet.jpg`
   (34 KB), and `assets.json`: how each was made, its size and its hash. The test checks the files against it.
   781 KB in all.
4. `experiments/53-cyber-leaves-math.mjs`: `SUN` (the hologram), `SIGNS` (the four near signs), the knobs (52's, plus
   `street`, `rain`, `glitch`, and `colour` toward cyan or pink), the light's drift over 16 bars and its cut in a
   breakdown (`L`, `cut`), the sign a kick lights, the glitch's envelope (starts once on the drop's rise, gone after
   0.8 s), the rain's fall. It imports from 52's maths and keeps the prototype's names.
5. `experiments/53-cyber-leaves.mjs`: the scene on the host, on `createFlight(gl, { CLEAR, SINK })`. The prototype's
   drawing shaders unchanged (`LEAF_V`, `LEAF_F`, `NEON`/`street()`, `BACK`, `RAIN_V/F`, `SHADE_V/F`, `BLUR`, `RAYS`,
   `FINAL` with its glitch), apart from what section 6 lists. The loading follows 51 and 52: files loaded by the
   module, black until ready; programs linked in parallel; an answer after a dispose dropped; a failed load to the
   panic path; every GL object recorded and freed; a failed init freeing what it made; resize by allocating, then
   swapping. Exports `MACROS`, `TRIGGERS`, `CONTROLS`, `GESTURES` (the same `wind` gesture as 52, so 52's PR 2 and
   PR 3 reach it), `DETAIL`, `HOST`.
6. `qa/runner/test/cyber-leaves53.test.mjs` (section 5).
7. `qa/experiments/<PR>.json` (g1, g0, nobeat, both ends of every range, `__qa.forceDrop` for the glitch, no
   `testSet`), `experiments/stills/53-cyber-leaves.jpg`, and the strip.

### 4. The controls, and what each end does

The middle of every range is the prototype's look. Hardware knobs 1 to 4: beat, amount, street, colour (the brief's).

| range | 0 | 0.5 (as built) | 1 | knob |
|---|---|---|---|---|
| beat (beatGain) | no rings, no turn, no lit sign, no whirl from the music (the button still works) | gain 1 | gain 2 on the ring, the turn, the sign and the whirl | 1 |
| amount (share of 8192) | 0.16: about 1,300 leaves | 0.62 | 1: all 8,192 | 2 |
| street (the street's light, apart from the leaves) | 0.10: almost dark, only the signs | 0.34 | 1: the first version, which the user found too bright | 3 |
| colour | every leaf toward cyan (tint −1) | as built | toward pink (tint +1) | 4 |
| push (label "wind strength"; the brief's `wind`, renamed as in 52 because the gesture is `wind`) | x 0.25 | x 1 | x 2.6 | |
| breeze | 0: still air | x 1 | x 2.6 | |
| fall (gravity) | x 0.35: they float | x 1 | x 2.2 | |
| size | x 0.6 | x 1 | x 1.6 | |
| rain | no rain | 750 streaks | 1,500 | |
| glitch (on the drop) | none | 1 | 2: bands slip twice as far, more of them | |
| light (all the neon: the street, the rain, what the leaves reflect) | x 0.45 | x 1 | x 1.7 | |
| intensity (exposure) | 0.6 | 1 | 1.4 | |

Buttons (`TRIGGERS`), the glitch button added on the user's yes (27 Dec):

| button | what it does | how long | shares with the drop |
|---|---|---|---|
| **whirl** | the whirl without the glitch | 5.5 s | the drop's whirl |
| **puff** | a click of air at a seeded place | one ring, 1.8 s | the kick's ring |
| **glitch** | the drop's glitch alone: bands of the picture slip sideways and the colours come apart; no whirl, no storm, no light added | 0.8 s (strength 0.8 x glitch knob, falling as exp(−5 s)); a press within the 0.8 s starts it again | everything: the press sets the same `glitchAt` the drop's rise sets, `glitchOf(t, glitchAt, knob)` in `53-cyber-leaves-math.mjs` gives `uGl` for both, and `FINAL` is one shader. At glitch knob 0 the button does nothing, as the drop does nothing |

DETAIL: `seed` (1), `renderScale` (0.8), `windDemo` (false, as 52: a stroke every few bars so the wind can be seen
before 52's PR 2).

### 5. The tests (`qa/runner/test/cyber-leaves53.test.mjs`)

- **The camera** against `53-street.py` (eye, target, lens, 16:9), and it is the same as 52's `CAM`.
- **The signs**: each rectangle in `SIGNS`, with its half size, inside the picture, for 16:9 and with the crop for
  4:3 and 21:9.
- **The glitch**: it starts once on the drop's rise, never on a held drop or a second frame of it; it is gone within
  0.8 s; the whirl button gives no glitch; a clock jump leaves none. The glitch button: the same `uGl` curve as the
  drop's (one function, compared at 20 points), no storm and no whirl from it, a second press restarts it, nothing at
  glitch knob 0.
- **The rain** stands still at `hang` 1: its fall per second goes under 2 % of the normal fall.
- **The breakdown**: the street's three lights go to 0.72, 0.30 and 0.16 of their level within about a second.
- **The flight settings**: 53's `CLEAR` and `SINK` reach the flight's shader text; with 52's defaults the text is
  52's.
- **No `pow(x, 2.)` and no reversed `smoothstep`** with plain-number ends in any of 53's shaders. Plus the run, named
  in the PR, with `pow` replaced by a version that returns NaN for a negative base: the leaves must still fall.
- **A NaN must not hide**: `HOST.qa` reads the leaves' motion (`motionOf`), and the experiment file fails when the mean
  speed in the air is under 0.3 m/s.
- **Knobs**: both ends of every range reach the scene (the values it used, in `__qa`).
- **Leaks**: init, dispose, init again: the same GL objects, none left after dispose; also after a failed init and a
  failed load.
- **The files** match `assets.json`; `leaves.json` is loaded from `assets/52/`, not copied.

### 6. Where I disagree with the brief, or it with the repo

1. **The brief's fixes for beat light are not needed.** On this Mac's GPU the gap is 0.020 at level 0.6 and 0.025 at
   0.85, under 0.03 (the brief's 0.031 was a software renderer at 480x270). I port the wake and the turn as they are.
2. **The general flash notice** fires on the leaves themselves, not on the glitch the brief worries about (1.3). I
   report it with the box's evidence and leave the look alone. The brief says the same for the glitch.
3. **The flight's two new settings and the smoothstep fix must be in 52's PR 1**, not "a parameter agreed later":
   53's PR can only add files (#555). If PR 1 merges without them, 53 waits for a small PR to the flight first. That
   PR touches 52's module, so it cannot auto-merge.
4. **The range `wind`** becomes `push`, labelled "wind strength", as 52 renamed it: the `wind` gesture has the same
   name, and a set's `map` addresses both by name.
5. **The hardware knobs differ from 52's** (3 is street, not push), as the brief says. That is a choice for each scene,
   so I keep the brief's.
6. **Two small shader changes, neither visible**, as in 52: the final dither's `sin` hash becomes a Hoskins hash (the
   skill), and the stills must match within 1/255. The street's own hashes are already integer hashes.
7. **The prototype's own drop detector** (`listen()` in its page) is dropped. 53 uses 52's `musicStep` on the bass,
   the rule you OKed for 52 (9 of 9 drops on real tracks, 3 of 3 held out).

### 7. The look in five lines (the brief's, kept)

A neon side street at night in the rain, the leaves the subject and the street the dim ground; pink `(1, .045, .34)`,
cyan `(.02, .66, 1)`, violet `(.42, .08, 1)`, acid yellow one leaf in twelve, near-black blue and violet; the leaves
light themselves, the street at 0.34 of its light, a pink leaf hologram where 52 has its sun; within a beat a ring of
air and light in the leaves it passes, over 16 bars pink and cyan drift, per section the breakdown (power down, rain
hangs) and the drop (a half-second glitch, then the whirl); the kick lights the leaves in its ring and one of four
signs; with no beat the leaves fall, the light runs, it rains.

### 8. Decided by the user (27 Dec)

1. **The general flash notice** (1.3): keep the look as it is. The box's row and the evidence of 1.3 go in the PR,
   and the user looks at it on the wall.
   *Addition (27 Dec):* because of the notice the user merges 53 by hand; the merge rule stays as it is. The PR
   gives the general flash notice's numbers (failing frames, worst window and where it falls) for four cases: the
   normal fall, the drop, and the Neon knob (`light`) at 0 and at 1. Each comes from the box's run, with my stepped
   runs beside it (`drive53.mjs flash` and `flashfall`, the knob set by a new `light` argument). The Neon ends are
   not measured yet: I do it in step 2, before the PR.
2. **The flight**: 52's PR #641 takes `CLEAR`, `SINK`, the smoothstep fix and the frame's drive as one function.
   t17c builds them and tells me the names; 53 imports those, with no copy. t17c's names are in section 2 (#641
   at df3c4830).
3. **The glitch button**: yes. It is in `TRIGGERS`, in section 4's table, with its test in section 5.
4. **Test set**: no `testSet` until the user says.

Step 2 starts when #641 is merged and t10 says so.

### Not checked

- The box's GPU (its `qa-ready` measures it), the projector, the controller, a line input, an hour-long run.
- The flash numbers come from stepped frames fed to the box's own tap and worker, not from `check-shared.mjs` on the
  box's 780M. The box's run decides.
- Real music: the breakdown and drop rule is 52's, measured on tracks in 52's plan. 53 adds nothing to it.
- The prototype's page buttons and drag (the brief's author ran them). I drove only the scene's own interface.

## The scene as built (28 Dec)

`experiments/53-cyber-leaves.mjs` and `experiments/53-cyber-leaves-math.mjs`, on the scene host, from 52's PR (#641).

- **One flight.** The wind, the leaves' simulation and the strokes are 52's module, `experiments/52-leaf-flight.mjs`,
  made with `createFlight(gl, M.TUNE)`: `CLEAR { HALF: 2.6 }` (the clear middle) and `SINK { MID: [3, 7], SIDE: [14, 26] }`
  (quick sinking in the middle). These write the prototype's two lines into the flight shader, and the rest of that
  text is 52's (a test compares the two). The frame's drive is 52's maths' `driveStep`; the camera, the music
  (`musicStep` on the bass), the kicks and the puffs are 52's maths, re-exported by 53's. 53 copies none of it.
- **The picture** is the prototype's shaders, unchanged apart from the final dither's hash (Hoskins', not `sin`: the
  skill) and the host's opacity: `LEAF_V`/`LEAF_F` (glass, traces, the slipping bands), `street()`, `BACK` (three
  lights, the hologram, the wet street with its rings and the leaves' mirror), `RAIN_V`/`RAIN_F`, `BLUR`, `RAYS`,
  `FINAL` with its glitch. The kicks turn leaves to the hologram (`SUN`, `[-.6, 8.9, -49]` normalised).
- **The files** come from `experiments/assets/53/` (781 KB: the atlas and four street pictures, described in
  `assets.json`) and 52's `experiments/assets/52/leaves.json`, which 53 loads and does not copy. The scripts that made
  them are in `tools/blender/53-*.py`. The pictures are the prototype's bake, unchanged.
- **Loading and life** as 51 and 52: files loaded by the module, black until they are in and the programs have linked
  (in parallel where the driver can), an answer after a dispose dropped, a failed load or link thrown from every frame,
  every GL object recorded and freed, a resize that builds the new targets before it frees the old.
- **The glitch** (0.8 s; 0.8 x the glitch knob, falling as exp(−5 s)) starts on the music's drop (`stormStart`) or on
  the **glitch button** (`glitchNow`, key C, the user's yes of 27 Dec). Both set the same `glitchAt`, and
  `glitchOf()` gives the one curve. The whirl button gives the whirl without the glitch. A clock jump leaves no glitch.
  The trigger is named `glitchNow` because the range `glitch` has the name `glitch` (a control's name is unique).
- **The breakdown** cuts the street's three lights to 0.72, 0.30 and 0.16 (eased at 2/s), and the rain hangs (its fall
  at 1.5 % of the normal fall). A kick lights the next of the four signs.
- **`?dropDemo=1`** (DETAIL, off by default; new against the plan): the breakdown and the drop with no music, every
  16 bars (bars 2 and 3 still air, bar 4 the glitch and then the whirl). Without it the box's metronome has no drop, so
  the flash rows on the drop, which the user asked for, could not come from the box. The experiment file's `drop`
  variant uses it. The plan's `__qa.forceDrop` was not possible: the runner sets a variant by its query alone.
- **Controls**: as section 4 of the plan, plus the glitch button. Hardware knobs: 1 beat, 2 amount, 3 street, 4 colour.
- **The prototype's own drop detector** (`listen()` in its page) is not ported: 53 uses 52's rule on the bass.

### The numbers of the port (28 Dec, this Mac)

Every number comes from a script in the repo: `tools/beat-light.mjs 53-cyber-leaves` (the beat light, on the scene host
with the metronome), `CL53_FLASH=1 node --test qa/runner/test/cyber-leaves53-flash.test.mjs` (the flash rows: stepped
frames at 2560x1440 fed to the box's own tap and worker, the music as energy: loud level .85 / bass .7, the breakdown
level .27 / bass .03), `node --test qa/runner/test/cyber-leaves53-gpu.test.mjs` (the motion and the pow trap), and `tools/53-clip.mjs`
(clipped pixels, below).

| what | the port | the prototype (step 1) |
|---|---|---|
| beat light, the one-bar gap (limit 0.03) | **0.021** at beat 4.33 (control 0.001; Y′ 0.033; the step after a kick +0.002; mean L 0.079 on, 0.060 off) | 0.020 at level 0.6, 0.025 at 0.85 |
| general flash notice, the normal fall (1,200 frames) | 1,163 failing; worst window 66.5 % at 9.8 s | 1,163; 71.4 % |
| the same, Neon (`light`) 0 | 1,163; 66.1 % at 7.4 s | – |
| the same, Neon 1 | 1,163; 71.6 % at 9.8 s | – |
| the same, the song with the drop (2,400 frames) | 1,998; 99.3 % at 26.2 s, in the whirl. The glitch ran 20.78 to 21.58 s | 1,953; 99.8 % at 25.5 s |
| red flash | 0 frames, all four runs (worst 0.8 %) | 0 |
| comfort rows (mean, window, rise, white) | 0 frames, all four runs | 0 |
| the leaves after 8 s on a GPU (defaults; amount 0; fall 0) | 1,817 flying at 1.13 m/s; 572 at 1.07; 2,446 at 0.67. No NaN, also with `pow` made NaN for a negative base | – |

The box's run decides. Its shared passes (flash and comfort) run on `g1` (the normal fall) and `drop`: the runner takes at most
two shared variants (`qa/runner/experiment.mjs`), so the box cannot measure the Neon ends the user asked for, and they come
from the stepped test above. Clipped pixels: the box's first run (viz-674-1) measured 1.215 % at the defaults and 2.455 % on the drop, over the usual
1 %. The user's rule of 28 Dec (#662, answer 10: an approved look that clips gets its limit at the port's measured value,
rounded up, with the clip map) sets 53's limit at **3 %**. Both measurements below come from `tools/53-clip.mjs`, 53's own
tool (its arithmetic tested in `qa/runner/test/cyber-leaves53-clip.test.mjs`).

The port clips no more than the prototype: `node tools/53-clip.mjs compare <prototype-dir>`. The prototype is not in the
repo, so the tool takes its folder (claude/cyber-leaves at 00d9433, `prototype/53-cyber-leaves/`) as an argument. Stepped,
1920x1080, every 10th frame, the worst and the mean frame; in the drop case the prototype is given the port's own hang and
storm frame by frame:

| case | prototype, worst / mean | port, worst / mean |
|---|---|---|
| the fall, level .6 | 1.372 % / 0.771 % | 1.272 % / 0.637 % |
| the fall, level .85 | 1.673 % / 0.959 % | 1.294 % / 0.631 % |
| the breakdown, the drop, the whirl and its fade (14 s + 20 s) | 3.446 % / 1.072 % | 2.875 % / 0.757 % |

The maps show the same thing clipping in both: the bright neon veins of the kick-lit leaves, and on the drop the cloud of
leaves the whirl leaves in the air.

Why the box saw 2.455 % on the drop: `node tools/53-clip.mjs box --variant drop` runs the scene host as the box does
(`?dropDemo=1`, the metronome) and samples as `qa/runner/exp-run.mjs` does. The box samples 8 s, from 12 to 20 s after the
page loads (warm-up 4 s, then the 8 s run). With `?dropDemo=1` the whirl runs from about 8.4 to 16.4 s and fades out
after that, so the box's window holds the end of the whirl and the 3 to 4 s of its fade. In four runs on this Mac the
window's worst frame was 2.742, 2.604, 2.593 and 2.408 %, every time in the fade (19.0 to 19.5 s, storm 0.03 to 0.05),
while the whirl itself peaked at 1.51 to 1.63 %. The box's 2.455 % is in that range. g1 the same way: 1.149 % (the box:
1.215 %). The earlier stepped drop case read 1.62 % because it stopped 10 s after the drop, inside the whirl, before the
fade; it now runs 20 s past the drop. What in the fade makes those frames clip more than the whirl was not measured beyond
the maps. As in step
1, the notice fires on the many bright moving neon leaves in the normal fall, at both ends of the Neon knob, not on
the glitch. The look is kept (the user, 27 Dec); the user merges 53 by hand.

Stills, port beside prototype at the same moments (falling, a kick, a stroke, the breakdown, the glitch, the whirl, the
street knob's two ends): the same look. In the normal fall the port has more leaves in the air, because 52's music
follower reads the steady test signal at about 0.87 where the prototype's page set 0.6.
