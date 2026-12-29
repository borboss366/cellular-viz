---
name: webgl-scene
description: Build or restyle a cellular-viz scene (three.js for objects, a camera and lights; raw WebGL2 for fields) so it looks good on a projector and follows the repo's scene conventions. Read before writing any shader or scene module.
---

# Writing a scene for cellular-viz

Adopted on 26 Nov after a trial on one scene (28 Aurora; see
`docs/CELLULAR_VIZ_BRIEF_SKILL_TRIAL.md`). Read it before any work on
how a scene looks.

A scene here is judged by eye, in a dark room, on a projector, next to
a second scene blended over it. Passing checks is the floor. The work
is the look.

## 1. Before any code: write the look (five lines, in the PR)

1. **Reference.** A real thing or a named piece of work. "Aurora over
   water", not "flowing colours".
2. **Palette.** Two or three hues and one accent, as hex. Say which is
   the background (normally true black).
3. **Light.** Where it comes from, and what is bright. Most of the
   frame should be dark or mid; highlights are small.
4. **Motion at three scales.** What changes within a beat, across a
   bar, across a section (16 to 32 bars).
5. **Kick and silence.** The one or two things the kick does, and what
   the scene looks like with no beat at all.

If you cannot write these, ask. Do not start.

## 1a. Which tool: three.js or raw WebGL (the user, 21 Dec, #551)

The test in #551 built the strawberry cake twice, ray-marched (35) and
with three.js (42), and the user kept the three.js one. The rule that
came out of it:

- **Objects, pieces, characters, a camera and lights: three.js.** A
  scene of things in a room (a cake, animals, props) is built with
  meshes, materials, lights and shadows. `42-cake-three.mjs` is the
  pattern.
- **A field: raw WebGL2.** Fluids, cells, particles as a texture, a
  full-screen pattern, feedback: one or more full-screen passes, with
  the shared parts (#544). `16-hodge-kaleidoscope.mjs` is the pattern
  (hosted, in the show set, a field with feedback), and section 4 is
  its technique sheet.
- In between (a 2D silhouette scene drawn with distance fields, say),
  raw WebGL stays fine; say in the PR which you chose and why.

**three.js, the house way** (each line a mistake made in #551; the
whole list is the log on #552):

- **Use the kit, `experiments/host/three-kit.js` (#554).** It holds
  what every three.js scene needs and once had to copy: `trackGL` (the
  tracker below), `makeTargets` with `targetComplete` and
  `floatTargets` (the render targets, checked, half float or else 8
  bits), `finalPass` / `fullScreenQuad` with `FINAL_VS`, `HASH12` and
  `DITHER` (the final pass), and `compileGuard` (a late
  `compileAsync` answer dropped). Scenes on it to read:
  `42-cake-three.mjs` (one target, a final pass),
  `43-shape-shifter-three.mjs` and `44-skate-park-three.mjs` (a picture
  with its glow), `46-traveller-video.mjs` (a chain of passes on one
  quad), `47-tiger-leaves.mjs`, `48-carousel-cake.mjs` and
  `49-cake-three-carbon.mjs`. Do not copy any of it into a scene;
  a test fails when `function trackGL` is written anywhere else, or
  when a file that imports three does not import the kit
  (`qa/runner/test/three-kit.test.mjs`).

- One pinned release, copied flat into `experiments/vendor/`
  (`three.module.js`, `three.core.js`, `three.LICENSE`), its version in
  the scene's header. Nothing fetched at show time. The stage's server
  (`qa/conduct-serve.mjs`) serves only the folders in
  `EXPERIMENT_DIRS`: a deeper path is a 404 on the stage while every
  local server shows it working. Add-ons only if copied the same way.
- Check every API against the vendored file, not memory: constants
  survive their removal (`PCFSoftShadowMap` in r187 only warns), and a
  render target is not an `Object3D` (no `userData`).
- It renders into the host's context:
  `new WebGLRenderer({ canvas: gl.canvas, context: gl })`. The host owns
  the loop, the size and the clock: no `setAnimationLoop`,
  `setSize(w, h, false)`, no `Math.random` or wall-clock time.
- After raw WebGL calls on the same context (your own binds, a
  completeness check, anything not through three), call
  `renderer.resetState()`, as 42 does in two places. three caches GL
  state (the bound framebuffer, program, blend) and draws wrong without
  it.
- Colour on purpose: three tone-maps and encodes only when it draws to
  the canvas, never into a target. Render the scene linear into a
  half-float target and do your own final pass (its tone-mapping and
  colour-space chunks, the vignette, the ±0.5/255 dither). State the
  output colour space and tone mapping in the header.
- three lights every object with every light (no light linking). A rim
  light behind the subject glares on a glossy floor; split the draw by
  camera layers, or give the floor a material with no specular.
- Faces: wind them outward and draw them single-sided; `DoubleSide`
  flips a back face's normal and lights it from inside.
- `renderer.dispose()` does not free everything (its scratch
  framebuffers and textures, shaders of programs never drawn with).
  The kit's `trackGL(gl)` at `init`, its `release()` in `dispose`:
  another scene must draw on the same context after it. An `init`
  that throws frees what it made, since the host skips `dispose` then.
  A `compileAsync` answer that arrives after a dispose or a new init
  is dropped: the kit's `compileGuard` (`next` at init, `drop` at
  dispose and on a failed init, `settle` on the answer; `current` for
  a start of several steps, as 44's `?rider=glb`: load, compile, warm).
- three never checks a render target's framebuffer completeness: make
  them with the kit's `makeTargets`, and fail into the panic path when
  it gives null (even 8 bits incomplete).
- Cost: the box's GPU gate is 7 ms at 1440p. Default to half render
  scale through `HOST.detail` (`['renderScale', 0.25, 1, 0.5, 'real']`),
  as 35 and 42 do; 42 at full scale with 4× MSAA and four passes was
  11 ms, at half scale 3.2 ms.

## 1b. A camera that moves (#622)

The bugs of the 3D scenes were under the camera's path: a picture that
jumped when the beat clock jumped, a turn that cut back every 16 bars,
a picture upside down in one frame. Each was fixed in one scene, and
the next scene started without the fix. Now they live in one place.

- **The path is yours, the parts under it are the kit's,
  `experiments/host/camera-kit.js`.** Plain maths, no three.js, so a
  ray-marched scene can use it too. It keeps no state: your scene keeps
  its camera's state and passes it in. Its parts:
  - `cameraClock`: the camera's own beats, which run on at the tempo
    through a jump of the beat clock. With its `pull` (#660, as 48 has
    it), the camera's beats are drawn back onto the clock's, so a jump
    moves nothing at once and is spread over seconds;
  - `turnByBeats`: an angle advanced by the beats passed, held on a
    jump;
  - `orbitEye`: the eye round a target, by heading, elevation and
    distance;
  - `panTilt`, `carry` and `followUp`: the look turned as a tripod head
    turns, and the up that cannot flip;
  - `holdPitch`, `holdOffset` and `holdEye`: the look, and an eye round
    its subject, held under the steepest angle and capped in rate;
  - `capAim` and `keepInView`: the aim kept near its subject, a point
    kept in view;
  - `follow` and `jumpLag`: the lag, and the lag split at a jump of its
    target;
  - `shake`: a shake that dies away, one hit one shake.

  Every part that uses the vertical takes the axis (`Y_UP` or `Z_UP`).
  The limits (`TURN_MAX`, `ROLL_MAX`, `PITCH_MAX` and the rest) are the
  defaults, each with its reason; pass your own if you must. On three,
  `applyCamera` in the three-kit puts the eye, the look, the up and the
  field of view on the camera, widening the view on a tall window.
- **And the checks, `qa/runner/lib/camera-checks.mjs`.** Your scene's
  test steps it frame by frame and asks: never too steep, the horizon
  level, the look and the up no faster than their limits, 60 and
  120 Hz the same, the subject in view. A few lines; 44's and 48's
  tests are the pattern. A camera that moves gets them.
- **The three rules a moving camera follows**
  (`docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md`):
  1. A turn advances by the beats that passed this frame. It is never
     computed from the beat within a cycle.
  2. A jump of the clock moves nothing by itself. What was half done
     stays half done.
  3. The look, the up and an eye round its subject each have a fastest
     rate. The light rows are why: a fast turn sweeps a bright thing
     across the frame.
- **Two older scenes are not wholly on it, on purpose (#622).** A new
  scene copies neither of them.
  - 42 Cake Three takes the kit's eye, turn and shake. It does not
    take `cameraClock`: it keeps its own rule that a frame's beats
    outside 0 to 4 are a seek. It does not take `applyCamera` either:
    42 keeps its field of view on a tall window, and the widening would
    change its look.
  - 46 Traveller Video uses none of the kit:
    - `orbitEye` multiplies in another order from 46's eye, so the move
      could not be bit for bit;
    - `applyCamera` would widen the view, and 46 keeps a fixed 40°
      field of view on a tall window;
    - its drift is read from the bars, not advanced by the beats
      passed, so it breaks rules 1 and 2 today. Fixing that is a look
      change, and the user's to decide.

## 2. House conventions (copy the wiring, do not invent it)

Take `24-paint-pour.html` + `24-paint-pour.mjs` as the pattern; it is
the newest scene.

- **Module and page.** The scene is `NN-name.mjs` exporting
  `createScene()` with `init / resize / frame / press / release /
  dispose` and `qa`, plus `MACROS`, `TRIGGERS`, `DETAIL`. The page
  `NN-name.html` loads `panic.js`, `clock.js`, `audio-in.js` and owns
  the context (`webgl2`, `antialias: false`, `alpha: false`).
- **Maths apart from drawing.** Anything a test should check goes in a
  plain module that node can run.
- **Time comes from the clock.** `beats`, `bpb`, `bpm` and the hits as
  beat positions. Never `Date.now()` or a private timer for anything
  musical.
- **Beat strength.** Read `clock.beatGain(?beatKnob)` every frame and
  multiply it only into the beat terms, each with its own cap. At
  gain 1 the scene is unchanged.
- **Knobs.** A `somethingKnob=N` query parameter (1 to 4) read with
  `clock.knob(N)`. The slot renumbers for slot B. Both ends of every
  knob must look good; a knob with an ugly end is a bug.
- **No-beat mode.** Below confidence 0.4 the beat effects fade to the
  energy envelopes (`audio.beatWeight()`, `audio.energy`) over a bar.
- **Capture mode.** `?capture=1`: no text, no buttons, no cursor.
- **Seeded.** No `Math.random()` in the scene; randomness comes from
  the seed and the beat, so a still can be reproduced.
- **Slots.** The scene is loaded and thrown away many times a night.
  It must start clean, look right within its first second, and free
  everything in `dispose`.
- **Errors are loud.** Check `getShaderInfoLog` and framebuffer
  completeness, and fail into the panic path, not a black frame.
- **Never `pow(x, 2.)` with an `x` that can be negative.** GLSL leaves
  `pow` of a negative base undefined: it gave NaN on Apple's GPU (52
  Falling Leaves' prototype: every leaf stood still at the top) while
  the cloud's software renderer hid it. Square with a helper,
  `float sq(float x) { return x * x; }`.
- **Never `smoothstep(a, b, x)` with `a >= b`**, also undefined in GLSL: write
  `1. - smoothstep(b, a, x)` (52's test finds a reversed one with plain-number ends).
- Closed files stay closed (`clock-tracker.js`). Shared files
  (`clock.js`, `audio-in.js`, `slot.js`) are not changed for a scene.

## 3. Where it is shown (this changes what looks good)

- The stage window fills the projector (1920×1080); nothing captures
  it since 13 Dec. Many scenes draw at half render scale, so at
  **960×540**, and are scaled up. Detail finer
  than two of those pixels turns to shimmer. Lines and points need real width.
- **Dark, never empty.** A scene must hold the wall by itself: most
  of the frame carries something, even if faint and slow. Large
  areas of plain black read as "empty" (the guest DJ, 22 Nov). Keep
  the darkest parts truly black and free of grey haze, so a second
  scene can still be faded over it; the user crossfades two slots
  more often than he stacks them.
- Eight bits per channel on the canvas: dark gradients band. Dither
  the final colour (noise of ±0.5/255).
- Two scenes run at once in the stage window, on one GPU. Halve
  the resolution of expensive passes first.
- Light and speed are **gated by the box, with numbers**: the #88
  light limiter and the GPU and flash gates in your PR's experiment
  file (`qa/runner/README.md`, format and gates). Build to those
  numbers. Nothing in this file replaces or loosens them; if this
  file and a gate disagree, the gate is right.

### Gates are not met by dimming (the user, 1 Dec)

The box's light and flash gates protect guests. They are not a reason
to make a scene darker, flatter or slower than it was kept.

- **Do not lower exposure, gain, bloom or contrast to pass a gate.**
  The flash rows count how fast and over how much area the picture
  changes, so the fix is in what changes: move a beat's energy out of
  frame-wide brightness into motion, edges or colour at constant
  brightness; make a change local; give it a slower attack.
- **Any change to how a scene looks that was made for a gate is
  listed in the pull request** under "look changes for gates", each
  with its before and after value and a still of both. It is not
  merged into a show scene until the user has kept it on the wall.
- **If a kept look cannot pass, stop and say so**, with the numbers
  and the evidence the runner saves for a failing flash row (clips,
  the window's mean luminance, the heat map). Whether the gate is
  right about that scene is the user's ruling, not the builder's.
- **An approved look that clips (the user, 28 Dec, decision page
  #662).** When the prototype the user approved clips over 1 % of
  pixels at the defaults, the scene's limit is set at what the port
  measures, rounded up, in its own experiment file, with the clip
  map (port beside prototype) in the pull request. The user looks
  before the merge. The port must clip no more than the prototype
  at the same settings.
- **The general flash row is a notice, not a gate (the user,
  1 Dec).** It counts single pixels and fires on fine structure that
  moves. Leave the look alone and put the notice's numbers in the
  pull request; the user looks at the scene and decides. What still
  fails a run is in `docs/CELLULAR_VIZ_BRIEF_FLASH_GATE.md`, "Status".
- A scene is judged at its defaults. The ends of a knob are the VJ's
  call (the user, 29 Nov), so do not shrink a knob's range to keep
  its top end inside a gate.

### What the audience has told us

- **Liked (the guest DJ, on Hodge Kaleidoscope):** the lights that
  fade in and out, the scene as a whole, no black spots, a pleasant
  1980s feel. Hodge is the house reference for coverage and for slow
  fades.
- **Disliked:** scenes with too much black space (Little Bang, Lenia
  wanted stars or sparkles behind).

Add to this list only what a viewer actually said, with the date.

## 4. Technique sheet (raw WebGL2)

**Colour**
- Work in linear light. Tone map at the end (the ACES fit or Reinhard
  is enough), then encode to sRGB by hand; the canvas does not do it.
- Build palettes with a cosine palette (Inigo Quilez) or fixed stops
  mixed in Oklab. Mixing in RGB gives muddy middles.
- Keep saturated colour for small areas. Large areas stay quiet.

**Glow**
- Bloom is a downsample chain, not a wide blur: render to a float
  target, downsample 5 or 6 times (13-tap or dual Kawase), upsample
  with a tent filter, add a few per cent back. No hard threshold;
  use a soft knee or none.
- Glow must come from bright sources in linear light. A glow painted
  on with a wide smoothstep looks flat.

**Buffers**
- Rendering to `RGBA16F` needs `EXT_color_buffer_float`; ask for it
  and fall back to 8 bits with dithering. Linear filtering of 32-bit
  floats needs `OES_texture_float_linear`; 16-bit is enough.
- Feedback (trails, fluid, reaction) is two targets swapped each
  frame. Never read the target you write. Give trails a decay so they
  reach zero.

**Shape and line**
- `gl.LINES` is one pixel wide. Draw lines as quads or as a distance
  field, and antialias with `fwidth`.
- Distance fields: smooth minimum for joins, `fwidth` for edges.
  Supersample only where an edge shimmers.

**Noise and flow**
- Hash without `sin` (Dave Hoskins' hashes); the `sin` hash differs
  between GPUs. Layer noise at 3 or 4 octaves, warp the domain for
  organic shapes, use curl noise when things should flow without
  piling up.

**Motion**
- Envelopes have a fast attack and a slow release. Nothing snaps
  unless the look calls for it.
- Give things inertia: the kick pushes a velocity, not a position.
- Not everything moves with the beat. One layer on the beat, one
  drifting, one changing per section.
- The kick should be readable in a still strip of one bar.
- **The beat never drives the brightness of the whole screen (the
  user, 25 Dec, after a long session at the rig: "reacting with
  brightness on the whole screen to the beat is a bad idea").** A
  hit may not raise or lower the frame's overall level: no exposure
  or gain on the kick, no bloom pumped over the whole picture, no
  flash multiplied onto everything, no background that breathes with
  the beat. This is a rule of the look, not a way to pass a gate: it
  holds for a scene that passes every light row too.
  - What a hit does instead: it moves something, changes a shape, a
    size, a speed or a colour, or lights **one thing** (an object, an
    edge, a spot) while the rest of the frame stays where it was.
  - The test: over one bar, the frame's mean brightness with the
    beat on is the same curve as with the beat off, within 0.03 of
    white on every frame. In the strip, cover the subject with a
    thumb: what is left must not tell you where the kicks are.
  - In a field (Lenia, Flow Lab, a canyon), where the whole frame is
    the subject, the hit stays local: a region, an edge, a band or a
    ring lights or moves, while the frame's mean stays on its curve.
  - The beat-strength control turns up how much things move and how
    strongly the one thing lights, never the screen.
  - A whole-screen flash is allowed only as a declared action the
    user presses himself, never from the clock or the audio.

## 5. The look loop (do this before asking for review)

1. Make a strip: `node tools/scene-strip.mjs <NN-name>`. One contact
   sheet at 960×540 a frame, `out/strips/<NN-name>.png` (and a
   quarter-size `-quarter.jpg`, the thumbnail): 8 frames across one bar
   with the clock locked, 4 frames in no-beat mode, and 1 frame at each
   end of every range the scene declares. Its own muted headless Chrome
   over this checkout, stepped time (each frame is on its beat), seed 1,
   under a minute a scene on the Mac. It exits non-zero on a page error
   or a black frame: fix that first. It takes scenes on the scene host
   only; for a page of its own, take the same frames in your own muted
   headless Chrome, as `tools/scene-stills.mjs` does, and put the sheet
   in `out/`. If you have no browser, say so in the PR and stop the
   loop. Do not pretend to have looked. Stills do not show motion: say
   so, and leave the beat to the clock's checks and the user.
2. **Look at the images yourself** and answer in writing:
   - Is there one place the eye goes?
   - Are there true blacks and only a few highlights, or grey mush?
   - Can you point at the beat from the frames alone?
   - Any banding, aliasing, shimmer, or detail lost at this size?
   - Shrunk to a thumbnail, is it still the reference?
   - Do the knob ends still look intended?
3. Change the one thing that hurts most. Capture again.
4. At most three rounds. Put the last strip in the PR, with one line
   per round on what changed, and one honest line on what still looks
   wrong.
5. Keep a change log in the PR: for each change to the look, one line
   and where it came from, as `sheet` (section 3 or 4), `loop` (you
   saw it in a strip), or `own` (neither).

## 6. What a finished scene PR contains

The five lines of the look; the scene, its check and its experiment
file with the usual gates; the strip; the change log; the list of
knobs with what each end does.

**A new scene goes to the test set.** In the pull request's
`qa/experiments/<PR>.json`, add the opt-in, written as the scene's
entry would be in `set.json`:

`"testSet": {"name": "Neon Rain", "page": "30-neon-rain.html", "query": {"speedKnob": "2"}}`

The box then merges the pull request by itself after its PASS and
lists the scene in `experiments/test-set.json`, where the user
auditions it (`docs/TEAMS.md`, "The test set"). For that to work the
pull request may hold only the new scene's own files, its experiment
file and its tests, plus its still: `node tools/scene-stills.mjs
<NN-name>` (its 320-pixel still in `experiments/stills/`). The
catalogue of scenes (`experiments/scenes.json`) is made from the
modules where it is needed and is never committed (#555); a hosted
scene is in it as soon as its module is on disk. Do not edit
`set.json` or `test-set.json`; promotion to
the show is the user's step. A change to a scene that is already in
the show set never uses this; it waits for the user's merge.
