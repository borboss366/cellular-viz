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

## Stage 2, made concrete (owner, 8 Dec): the show set moves onto the host

The user's word of 8 Dec: start with the scenes. Owner of the work:
the Mac builders under herdr. The bullets above stay as the wider
plan; this section is the order of work for the first of them.

### Where the set stands

19 entries. 5 already run on the host (Glyph Rain, Crab Walk, Gauge
Lattice, Octopus in Boots, Sushi Factory). 14 open their own page:

| Tier | Scenes | State | Work per scene |
|---|---|---|---|
| 1 | Aurora, Neon Tunnel, Little Bang Tunnel | Module in the host's shape, and the proof of stage 1 already passes (`host-proof-*.test.mjs`) | Switch the set's entry |
| 2 | Neon Lines, Lattice Gas, Paint Pour | A scene module exists; its page is 300 to 380 lines of its own wiring | Adapter, proof, switch |
| 3 | Hodge Kaleidoscope, Lenia Effects, Little Bang Beamline, Riemann Ribbon | One page of 970 to 1,350 lines, everything inline | Lift the scene out into a module first, then as tier 2 |
| - | Flow Lab ink, vortex, kh | Their own brief (`CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md`); the host comes after its stage 4 | Not here |
| - | EQ Calibrate | A tool, not a scene | Stays as it is |

### Why now

Everything planned next is written once in the host and reaches
only hosted scenes: the stage's overlays and transparent layers, the
monitor showing a scene's knobs, the `bodies` input, the ten-minute
brightness log. With 14 scenes outside it, each of those is built 14
times or left out.

### One scene, one pull request, the same four steps

1. **The proof first.** A test in the pattern of
   `host-proof-aurora.test.mjs`: the old page and
   `scene.html?s=<name>` run in node against the recording WebGL
   stand-in, same seed, same stepped clock, same size, **with the
   set entry's own query**. Compared frame by frame: every GL call
   with its arguments, the `__qa` fields, the drop hook. Across a
   bar, in no-beat mode, at both ends of each knob the entry names,
   and each button once. **Identical, no tolerance.** For tier 1 the
   test exists; check it covers the entry's query and extend it if
   not.
2. **The adapter lives in the scene's own module**, as
   `export const HOST = { ... }` (the shape `host/adapters.js`
   checks). Not a new row in `host/adapters.js`: workers must not
   meet in a shared file.
3. **The switch**: the set's entry points at `scene.html` with
   `s=<name>` and the same knob options as before. One line.
4. **The box and the user.** `runner-test` and `qa-ready` on the
   pull request, with the scene's experiment file opening the hosted
   page. Then the user looks at it on the stage and merges. A port
   never joins the set by itself.

The old page **stays** for now. It is the other half of the proof
and the way back.

### Tier 3: lifting a scene out of its page

The page's script becomes `NN-name.mjs` with `createScene()`,
`MACROS`, `TRIGGERS`, `DETAIL`, as the newer scenes have, and the
old page then loads that module in place of its inline script. That
is **its own pull request, before the port**, with its own proof:
the page before and after the lift gives identical GL calls. Only
then the four steps above.

Move code; do not improve it. No renamed uniform, no reordered
call, no tidied shader. If a page does something the module shape
cannot hold, stop and say what.

### When the host is missing something

A worker does not change `scene-host.js` or `host/*.js`. It stops
and reports what the scene needs. The head decides, makes the host
change as its own pull request with **every existing proof still
green**, and the worker continues after it is merged. A feature
goes into the host when a second scene needs it (the rule below).

### Order, and how many at once

- **First, tier 1, all three**, one worker, one after another. They
  are nearly free and they prove the routine: three switches, three
  looks by the user.
- **Then tier 2**, up to three workers at once, one scene each.
- **Then tier 3**, one worker per scene; Hodge Kaleidoscope, Lenia
  Effects, Little Bang Beamline.
- **Riemann Ribbon last, and only on the user's word.** He named it
  and Paint Pour on 2 Dec as scenes to rework or drop. Ask before
  starting either; a scene that is leaving the set is not ported.

### After a scene has been played on the host

When the user has played a ported scene in one session and kept it,
one clean-up pull request per batch: the old page is deleted, and
the proof test becomes a frozen record of the host's GL calls for
that scene (a hash per checked frame), so a later change to the
host is still caught. Until then nothing is deleted.

### Not in this stage

Scenes declaring their knobs so the `?speedKnob=2` options go away;
the contract tests; the `gl/` kit; the archive folder. Each is a
bullet above and comes after the set has moved. Keeping them out
keeps every pull request here a pure move with a yes-or-no proof.

### Done when

Every scene the user keeps, bar Flow Lab and EQ Calibrate, opens
through `scene.html`, each with its proof on main and his look on
the stage.

## Stage 2: done (11 Dec), and what was ruled on the way

13 of the 18 show scenes run on the host. Off it by the user's
decision: Paint Pour and Riemann Ribbon (a rework later), the three
Flow Lab entries (their own brief), EQ Calibrate (a tool). Little
Bang Beamline left the set on 10 Dec (`trash/`). The six old pages
the user played on 10 Dec are deleted and their proofs are frozen
records (#489). Lattice Gas keeps its old page until its re-review.

Rulings that hold for any later port:

- **Init order.** Where the old page sets up in a different order,
  the proof compares from frame 2 and must be identical for the whole
  run; frame 1's differing calls are listed, setup and sizing only.
- **`__qa` differences** are accepted without asking when the GL
  calls are identical, no check or test reads the differing field
  (or the part read is proven identical), and the pull request lists
  the field and the reason.
- **Inherited failures.** A port is judged against its old page. A
  gate row that fails the same way on the old page is listed as
  inherited and does not block the move.
- **`noDrop`.** A page with no musical drop sets `__qa.noDrop`.
- **The host's seams** (#471, #475, #482): `controls`, `beforeFrame`,
  `setup`, `hudLine`, a seed rule, `maxSize`, `ownEnergy`; the scene
  is set up before the page's load event. A thing one scene needs
  goes through a seam in its own adapter. A new seam needs a second
  scene that wants it.
- **Frozen records** are made on one machine and checked on another.
  If they ever differ between machines, the values are hashed at the
  precision the GL call receives, never regenerated per machine.

Next on the host: what a scene can be told and which control tells
it, `docs/CELLULAR_VIZ_BRIEF_CONTROLS.md`.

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
