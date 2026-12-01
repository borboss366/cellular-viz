# cellular-viz — brief: the flash gate counts areas that flash together

Owner, 1 Dec, on the user's question. Owner of the work: the box
(the runner and `qa/check-shared.mjs`). **Not before the party on
4 Dec.** This changes a gate that protects guests, so it is done
slowly and proved on controls.

## Finding

The gate follows WCAG 2.3.1. That rule fails content with more than
three flashes in a second **unless** "the combined area of flashes
occurring concurrently" stays within 25 % of any 10 degree field. A
flash is a pair of opposing changes in relative luminance of 10 % or
more, with the darker state under 0.80.

Our gate counts each pixel by itself: a frame fails when more than
25 % of a window's pixels have each flashed 4 times in the last
second. It never asks whether those pixels changed **together**. So
bright and dark bands drifting through a window fail it, although no
area gets brighter and darker as a whole. That is every fluid scene.
kh fails with the beat off (#405); ink fails at the middle setting
(#400).

The gate is stricter than the standard in a way the standard does not
intend, and it has pushed builders to dim scenes to get through.

## The corrected rule

Per pixel, nothing changes: a **transition** is still the moment a
pixel's luminance has moved 10 % or more from its last extreme, with
the darker state under 0.80. Each transition has a time and a
direction, up or down.

What changes is how an area is judged:

1. **A window transition.** For a 10 degree window, look at every
   stretch of **100 ms**. If more than 25 % of the window's pixels
   made an **up** transition inside it, the window has an up
   transition at that time. The same for **down**. Up and down are
   counted apart, never netted against each other.
2. **A window flash** is an up and a down transition of the window,
   in either order.
3. **The gate.** A frame fails when any window has had more than
   three window flashes in the last second. Zero failing frames, as
   now.
4. Red flash: the same, with the red transitions.

Why these choices:
- **Up and down apart** keeps the gate right for a checkerboard that
  swaps its squares: half the area goes up while half goes down, the
  mean never moves, and it is one of the strongest triggers known. A
  rule on the window's mean luminance would miss it. This one does
  not.
- **100 ms** is the stretch inside which changes count as "together".
  It is long on purpose: a longer stretch gathers more pixels and
  fails more. It is the same 100 ms the comfort rule already uses for
  a rise.
- The standard's own exception (a fine balanced pattern with elements
  under 0.1 degree) is not used. We stay stricter there.

The comfort rules (frame mean, window mean, the rise, bright pixels)
are separate house rules and are not touched here.

## The viewing geometry is part of the rule

A 10 degree window is a number of pixels only once the screen's size
and the viewer's distance are known. The gate assumes the picture
fills 40 degrees. A wide projection seen from close fills more, and
then a 10 degree window is a smaller part of the frame, which is
**stricter**. So:

- The run takes the field of view from a venue setting, with the
  user's room as the default: he measures the projected width and the
  nearest place a guest stands, once, and the box computes it.
- The report states the field of view it used.

## Controls: the gate is proved before it is trusted

Synthetic pages through the real gate, as tests, each with a stated
expectation:

| Control | Must |
|---|---|
| Whole window on and off at 5 a second | fail |
| Whole window on and off at 3 a second | pass (more than three is the limit) |
| 30 % of the window flashing together at 5 a second | fail |
| 20 % of the window flashing together at 5 a second | pass |
| A checkerboard swapping its squares at 5 a second | fail |
| A full-contrast grating drifting so each pixel changes 5 a second | fail |
| The same grating drifting slowly (each pixel under 2 a second) | pass |
| Slow irregular bands, as in a fluid, with a steady mean | pass |
| A change of 8 % (under the 10 %) at 5 a second | pass |
| A bright state above 0.80 on both sides | pass |

If any control disagrees, the rule is wrong and is not adopted.

## How it is brought in

1. **Beside the old rule first.** Both run on every set and test-set
   scene at the middle setting. One table: old result, new result,
   and the worst window's numbers under each. The evidence from #413
   (clips, the plot, the heat map) goes with any scene where they
   differ.
2. **A second opinion.** Run the evidence clips of two or three
   scenes through an existing analysis tool the standard itself lists
   (the Trace Center's PEAT) and put its verdict beside ours. If it
   cannot be run, say so; do not skip it silently.
3. **The user signs off** on the table. Then the new rule gates and
   the per-pixel count stays in the report as "texture flicker", not
   gated.
4. Scenes that were changed to pass the old rule are listed, so the
   user can have them put back (the audit asked for on 1 Dec).

## What this does not do

- It does not make a real strobe pass. The first three controls are
  there for that.
- It does not settle kh's brightness. That is the comfort rule, and
  the user's taste.
- It is not a medical clearance. The owner is not an authority on
  photosensitivity; the rule is the standard's wording, the controls
  are its own definitions, and the second opinion is the check on
  both.

## Until then

The per-pixel gate stays as it is. Flow Lab stays out of the show
set. Nothing is waived for the party.
