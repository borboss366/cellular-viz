# cellular-viz — brief: the scene host (one page of wiring for every scene)

Owner, 29 Nov. This is the owner's brief task 2 (the scene kit), made
concrete. Owner of the work: the Mac builders; tests on the box.
The user is starting stage 1 now.

## Finding

28 scene pages, about 33,500 lines. The same wiring is typed again in
each: URL options and the frame loop in 28 files, shader compiling in
25, bloom in 13, the beat gain function in 11. The five newest scenes
(24, 28, 29, 18-2 and 13 as a set scene) already share one shape: a
scene module with `createScene()`, `MACROS`, `TRIGGERS`, `DETAIL`, a
maths module, and a page of about 220 lines that is nearly the same
each time. Agents now add scenes daily, and every one copies that
page.

## Decision

One host owns the wiring. A scene is its module and its maths.
Plain ES modules, no build step, no framework, no TypeScript.

**The party on 4 Dec decides the staging.** Until the tag is cut and
the party is over, **no file a show scene loads may change**. Stage 1
is built so that it cannot: it only adds files.

## Stage 1 (now): the host, beside the old pages

1. **`experiments/scene-host.js`** takes over what the new-style
   pages repeat: the canvas and its size, capture mode, the frame
   loop, URL options, the clock and audio-in wiring, the beat lanes
   and the beat gain, knob pick-up, the no-beat weight and energy,
   triggers and keys, panic and the error path, `__qa`, and dispose.
   Small files by concern (options, loop, controls, qa), none over
   about 300 lines. It is a kit: a scene's `frame()` may still do
   anything.
2. **`experiments/scene.html?s=<name>`** loads a scene module by name
   through the host.
3. **The existing scene modules run unchanged.** If the host needs
   something a module does not export, the host adapts. Do not edit
   `24-*`, `28-*`, `29-*`, `18-little-bang-2*` or `13-*`, and do not
   touch their pages, `set.json`, `slot.*`, `clock.js` or
   `audio-in.js`.
4. **Proof: the same picture.** For each of 28 Aurora, 29 Neon Tunnel
   and 18 Little Bang 2, with the same seed, clock and capture size,
   the host page and the old page give the same frames: compare 8
   frames across a bar, plus one in no-beat mode and one at each end
   of each knob. State the tolerance (identical where the drawing is
   deterministic; otherwise a stated small difference with the
   reason). Also the same `__qa` fields, so the box's rows work on
   either page.
5. Paint Pour and Flow Lab are heavier pages; try them after the
   three, and report what the host is missing rather than bending it.

Stage 1 is done when three scenes pass the proof and the box's run is
green. Nothing in the show has changed.

## Stage 2 (after the party): move over, one scene at a time

- The set's entries for the proven scenes switch to `scene.html`, one
  pull request each, each kept by the user on the projector. Then the
  old page is deleted.
- **Scenes declare their controls**: knobs and buttons with ranges,
  labels and defaults, exported by the module. The set file names the
  scene and may override; `?speedKnob=2` style options go away. This
  needs `set.js` and `slot.js` to read the declaration.
- **Contract tests, written once**, run against every living scene
  from its declaration: starts clean, disposes, capture, no-beat,
  both ends of every knob, the beat and level row, the flash gate.
  Per-scene tests stay only for a scene's own maths. (Box.)
- **A small graphics kit**, `experiments/gl/`: compile with error
  reporting, render targets with the float fallback, the bloom
  chain, the final tone-map and dither pass, noise snippets. And
  `experiments/fluid/`, the solver out of 13 Flow Lab, which the
  leaves scene needs. Each is taken from code that exists, when a
  second scene needs it.
- **The old show scenes** (06, 11, 16 Hodge, 18 Little Bang; about
  1,000 to 1,350 lines each, all inline) are ported one at a time,
  and only those still in the set.
- **An archive.** Pages outside the show and the test set move to
  `experiments/archive/`: kept, syntax-checked, not maintained.
  Reviving one means porting it to the host. (Box, since most of the
  change is in tests and paths.)

## Rules

- A port never changes how a scene looks. The proof is the same
  picture.
- The host is extracted from the three newest scenes, not designed
  ahead of them. A feature goes in when a second scene needs it.
- If the host grows past what one person can read in an evening, stop
  and split it. It must not become a second `clock.js`.
- The scene skill's section on house conventions shrinks as the host
  takes them over; the reviewer updates it.

## Out of scope

Three.js or any library; a build step; changing any scene's look;
the clock, the conductor and `beatd`.
