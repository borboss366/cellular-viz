# 53 Cyber Leaves (`53-cyber-leaves`): the brief

Owner, 27 Dec, on the user's word. **Status: live, not built in the repo yet.** This page is the brief first and the
scene's page after (habit 1, `docs/AGENT_MAC_BUILDERS.md`). If 53 is taken when you start, use the next free number.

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
