# cellular-viz — brief: Flow Lab's page split into an engine and its parts

Owner, 2 Dec, on the user's word. Owner of the work: the Mac
builders under herdr, **one worker, one stage after another** (it is
one file). After the tag for 4 Dec; the show runs from the tag, so
`main` may change.

This comes **before** the spin brief
(`docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_SPIN.md`), which changes the
solver and should land in a file made for it.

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

## Out of scope

Moving Flow Lab onto the scene host (stage 2 of that brief, later);
the spin work; splitting the recipes into pages of their own.
