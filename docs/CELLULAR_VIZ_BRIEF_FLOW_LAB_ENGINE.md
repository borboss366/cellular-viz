# cellular-viz — brief: Flow Lab's page split into an engine and its parts, then onto the host with its controls

Owner, 2 Dec, on the user's word; **live since 21 Dec**: "let's focus
on the fluid as it is one of the best scenes so far", and he wants
knobs for it. Owner of the work: the Mac builders under herdr, **one
worker, one stage after another** (it is one file). The show runs
from a pin, so `main` may change.

**Why the split comes first:** the controls built in December
(faders, buttons, names on the display, the mapping on the sets
page) exist only for scenes on the scene host, and a scene on the
host is a module. Flow Lab is one page script of globals. So: the
split (stages 1 to 4, written on 2 Dec, below), then the host
(stage 5), then the controls (stage 6). The spin brief
(`docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_SPIN.md`) comes after stage 4 and
can run beside 5 and 6.

**What changed since 2 Dec, to read into the text below:** there is
no box team. `qa/check-13.mjs` and the page server's
`EXPERIMENT_DIRS` are the builders' own files now
(`docs/TEAMS.md`). Where this brief says "ask the box", read "say so
in the pull request and change both sides in it". The rule that
stages 1 to 4 change nothing a viewer or a test can see stands as
written.

## Finding

`experiments/13-flow-lab.html` is one page of 1,156 lines. It holds
the recipes, about 270 lines of shader text, the solver, the mapping
from music to flow, the QA read-backs, the buttons and the frame
loop, all as globals of one script. Six recipes live in it and the
user wants more. Three long-run faults were fixed in it on 2 Dec,
each by a worker reading the whole page to change a few lines.

`13-flow-lab-set.mjs` (273 lines) already shows the way: pure
helpers with tests in `flowlab13.test.mjs`.

## What changes, and what must not

**Nothing a viewer or a test can see changes.** Same pixels, same
URL options, same `window.__qa`, same recipes. This is a move of
code, not a rewrite, and not the scene host's stage 2 (the page
stays `13-flow-lab.html`).

The files, flat in `experiments/` (the show's server serves that
folder and `host/` only; a new folder would need the box to change
`EXPERIMENT_DIRS`):

| File | Holds | Depends on |
|---|---|---|
| `13-flow-lab-recipes.mjs` | `BASE`, `PRESETS`, `effective()` (the blend of a morph), the randomiser | nothing |
| `13-flow-lab-shaders.mjs` | `HEAD_A` and the text of every pass | nothing |
| `13-flow-lab-engine.mjs` | `createFluid(gl, opts)`: the targets, `allocate`, `pass`, `splat`, the mask of the obstacles, `step`, `project`, the read-backs (`divergenceRMS`, `dyeMass`, `probe`, `solidAt`), `dispose` | shaders |
| `13-flow-lab-music.mjs` | `strouhal()`, `onHit()`, what a beat does per recipe | recipes, set helpers |
| `13-flow-lab.html` | the page: options, buttons, the HUD, the frame loop, `__qa` | all of the above |

Rules for the engine:

- **No `window`, no `document`, no clock, no audio.** It gets a `gl`
  and plain numbers. A node test can drive it with a stand-in `gl`.
- **Obstacles are data the engine is given each step**, a list of
  `{ x, y, r, sides, rot, amp, phase }` with a weight, as the page
  gathers them today. The spin brief adds fields to this list and
  nothing else to the page.
- The engine never reads a recipe's name. What differs per recipe is
  in the recipe or in the music file.

**The page's globals stay.** `qa/check-13.mjs` (the box's) hooks into
`project`, `F`, `st`, `settings`, `readTarget`, `obsU`, `obsN`, which
is why the main script is a classic script today. The page keeps
those names, now pointing at the engine's. `check-13.mjs` is not
edited. If a hook cannot be kept, stop and ask the box; do not work
round it.

## The proof, zero tolerance

`trackGL(gl)` in `13-flow-lab-set.mjs` already records GL calls. For
**every recipe** (vortex, kh, plume, ink, rocks, curl) and one morph
between two recipes, at a fixed seed on the metronome, 600 frames:

- the stream of GL calls with their arguments is **identical** before
  and after, call for call;
- a still at frames 60, 300 and 600 is **identical**, byte for byte;
- `__qa`'s keys and the values of `divergenceRMS()`, `dyeMass()` and
  `strouhal` at frame 600 are identical.

"Before" is recorded once from `main` at the start and committed as
the fixture. A difference of one call or one byte is a failed stage,
not a tolerance to discuss. If an order of calls must change to make
the split possible, say so first.

Also: `flowlab13.test.mjs` and `check-13.mjs` pass unchanged; the
three test-set entries open with their queries as they are.

## Stages, one pull request each

1. **The fixture and the proof's test**, on today's page. Nothing
   moves yet. This is the net.
2. **Recipes and shaders out.** Data only.
3. **The engine out.** The large one.
4. **Music out**, and the page is what is left. New tests for the
   engine with a stand-in `gl`: allocate and dispose leave nothing
   behind; a step with no forces keeps a still fluid still; the mask
   has a solid where an obstacle is given.

Each stage: `runner-test`, and `qa-ready` on the three test-set
recipes. A stage that cannot hold the proof is put back, not patched.

## Limits

- No new feature, no renamed option, no changed default, no "while
  I am here".
- No change to `clock.js`, `audio-in.js`, `panic.js`, the scene host
  or `check-13.mjs`.
- The page may stay a classic script that loads modules first, as it
  does now.

## After the split: onto the host, and the controls (21 Dec)

Stages 1 to 4 move code and prove nothing changed. These two change
what the user can do, so their proof is different.

### Stage 5: Flow Lab on the scene host

- One hosted scene, `13-flow-lab`, with the recipe as a
  `value:choice` (vortex, kh, ink first; plume, rocks and curl as
  the engine has them). `scene.html?s=13-flow-lab&recipe=ink`.
- The three show-set entries (Flow Lab ink, vortex, kh) point at it.
  `13-flow-lab.html` is deleted in the same pull request, as the
  ports of December did, with a frozen record per recipe made from
  the old page first.
- **The proof:** the same as the December ports
  (`docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md`, "Stage 2: done"): the GL
  call stream of the hosted scene equals the old page's per recipe,
  compared from frame 2 where the order of set-up differs; `__qa`
  differences are accepted only when the GL is identical, no check
  reads the field, and the pull request lists them.
- `qa/check-13.mjs` reads the page's globals today. It is rewritten
  in this pull request to read what the hosted scene publishes; its
  gates and thresholds do not change, and the pull request shows its
  numbers before and after on the same commit.
- The fixed-step hitch away from 120 BPM (notes of 10 Dec) is fixed
  here or in its own pull request straight after, not hidden in the
  port: it changes pictures, so it cannot share a proof with a move.

**Stage 5: built (22 Dec, the pull request "Flow Lab, stage 5: on the
scene host").** `experiments/13-flow-lab.mjs` with its own HOST;
`13-flow-lab.html` deleted; `frozen-flow-lab.test.mjs` holds the hosted
scene to the old page's record (`fixtures/frozen/flow-lab.json`) in
every case, and to its own (`flow-lab-host.json`); the browser pixel
net retired. The user's rulings of 22 Dec: Morph and 🎲 are the host's
two triggers (Z, X); the recipe buttons, sliders, Save and Copy are
gone as UI (their values stay address options); `recipe=` takes a
name only; drag to stir stays; the recipe is the host's detail
choice; old options (`preset=`, the three knobs) are read in the
scene's HOST, `set.js` (MOVED) and `sets.mjs` (the catalogue's
`oldOptions`). No CONTROLS until stage 6. The hitch is still open.

### Stage 6: the controls

Declared as `CONTROLS`, mapped in the set entries, as every hosted
scene. The first layout, agreed with the user on 21 Dec; he changes
it on the sets page after trying it.

| Control | Name | What it does |
|---|---|---|
| Fader 2 | beat | beat strength (the slot's, as everywhere) |
| Fader 3 | energy | how hard a beat splats, pushes or heats (the scene's "amount") |
| Fader 4 | fade | how long dye lives (dissipation, with the recipe's mix fade) |
| Knob 1 | swirl | curl |
| Knob 2 | wind | wind strength; inflow speed for the recipes that have no wind |
| Knob 3 | size | splat radius |
| Knob 4 | colour | a turn through the recipe's palette |
| Knob 5 (row 2) | thick | viscosity |
| Knob 6 | exposure | the picture's level, inside the brightness gates at its middle |
| Knob 7 | speed | the simulation's pace |
| Button 1 | splat | one splat now (action) |
| Button 2 | clear | the dye fades out fast, the flow stays (action) |
| Button 3 | palette | the next palette (action) |
| Button 4 | recipe | the next recipe, by the morph the page already has (action) |

Rules:

- Every range's **middle is today's look** for that recipe: with
  nothing touched, each of the three set entries draws what it drew
  before stage 6 (its frozen record still matches).
- The ends are the user's to judge. An end may be wild; it may not
  blow up the solver: at every end, alone and all together, for two
  minutes, no NaN, `divergenceRMS` bounded, the frame time inside
  the gate.
- A control that means nothing for a recipe (wind for vortex) is
  mapped to its nearest meaning or left out of that recipe's map,
  never left dead on a lit knob.
- `curlKnob`, `fadeKnob` and `windKnob` in old set files and pins
  keep working through the host's map of old options, as the other
  ported scenes' options do.
- Names fit the controller's display.

**Stage 6: built (22 Dec, the pull request "Flow Lab, stage 6: the controls").** `CONTROLS` in
`experiments/13-flow-lab.mjs`, what each does per recipe in `experiments/13-flow-lab-controls.mjs`. Since #579
(26 Dec) the scene's own layout is the whole table: fade is marked `fader4: true`, and the three entries carry no
map (before, each had `{ "fader4": "fade" }`, and a Flow Lab entry added on the sets page had fade on knob 1). Untouched, a
value is null and nothing changes; at its middle each range is the recipe's own number, exactly. The frozen
records hold unchanged (`frozen-flow-lab.test.mjs`, with the entries' maps and with every range held at 0.5).
The user's rulings of 22 Dec:
- **Q1:** a nearest meaning for every recipe, never left out. Button 4 takes any entry through all six
  recipes.
  - vortex: wind is the inflow's strength, with the shedding kept on the beat; speed is ½, 1 or 2 sheddings a
    beat.
  - size: the source radius for vortex, plume and curl.
  - kh: wind is the shear, size the nudge's width.
  - curl: swirl is the noise scale, thick the octaves.
- **Q2:** fade up means it fades faster. Thick down is slipperier, thick up is syrupy. Speed is the step's dt.
  Colour is a hue turn of ±180°.
- **Q3:** the full ends run, `qa/check-13-ends.mjs`, about 5 h on the box, by hand.
- **Q4:** energy and beat as designed, judged at the rig.
- **Q5:** `?recipe=` stays the address option, and the recipe is also a declared choice.

A host change on the user's word: a page reads up to 12 ranges by place (`host/map.js` VIRTUAL, the table in
`host/values.js`), because Flow Lab has 10. `curlKnob`, `fadeKnob` and `windKnob` are the controls `curl`,
`fade` and `wind`'s own options.

### Stage 7, with controls stage 4: stir

A gesture on the fluid: start, move, end push the flow along the
drag and drop dye at the start. It is the first user of the gesture
kind (`docs/CELLULAR_VIZ_BRIEF_CONTROLS.md`, stage 4; issue #514) and
is built with it, from the monitor window. Not before stage 6 is
tried at the rig.

**Stage 7: built (29 Dec, in the user's work stretch, before the rig
try of stage 6; the rig try of the stir is still to come).**
`GESTURES = [{ name: 'stir' }]` and `gesture(name, ev)` in
`experiments/13-flow-lab.mjs`, the strokes as plain numbers in
`experiments/13-flow-lab-stir.mjs`, delivered by the host's inbox
(`host/gestures.js`) as for 52's wind. A start drops dye at the point;
each move (at most one a frame) pushes the flow along the drag and lays
dye on it, at the old drag's sizes; the end pushes the last bit and
stops; a scene switched away mid-drag gets its end from the host and
draws nothing after. "Drag to stir stays" (22 Dec): the page's own
pointer listener on the stage now feeds the same inbox, so the page's
drag and the monitor's are one path. `?stirDemo=1` is a scripted
stroke through the inbox (every other bar from bar 1), for the box's
runs; `tools/flow-lab-stir-clips.mjs` makes the clips with the
monitor's own drag code.

### Checks for 5 to 7

- The box's gates for the three recipes, unchanged thresholds.
- A session at the rig after stage 6: each control on each recipe,
  the helper's notes saying "does something I can see" or not.
- The engine is importable by another scene: one test builds a
  fluid from `createFluid` with a stand-in `gl` outside Flow Lab's
  files (the shared parts, issue #544).

## Out of scope

For stages 1 to 4: moving onto the scene host and any new control
(those are stages 5 and 6). For the whole brief: the spin work
(its own brief); Paint Pour (a rework, later, the user's word); new
recipes.
