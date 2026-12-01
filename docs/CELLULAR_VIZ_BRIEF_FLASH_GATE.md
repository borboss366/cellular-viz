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
4. Red flash: the same, with the red transitions the worker already
   finds. Those follow the standard's own definition (a state with
   R/(R+G+B) of 0.8 or more, and a move of more than 0.2 in the CIE
   1976 u'v' diagram), not the luminance of a red channel. That stays.

### After VIZ research's review (1 Dec, on #419)

Five points, all taken; one of them opens a question this brief
cannot close by itself.

**"Together" also means "next to each other".** The standard's
explanation says the area is found "by adding up the contiguous area
that is flashing simultaneously". Step 1 above counts pixels wherever
they lie in the window. So two numbers are computed for every window
and stretch, per direction:

- **scattered share**: all pixels that made the transition (step 1 as
  written);
- **connected share**: the largest connected region of such pixels.
  Pixels touching at a corner count as connected, so the squares of a
  checkerboard form one region. With edges only, a swapping
  checkerboard would count as many small squares and pass; that must
  not happen, and control 8 guards it.

**Which of the two gates is not decided here.** They agree on a
strobe and on a flat fluid. They disagree on two cases: speckle
flashing together (controls 11), and a fast grating, whose bars each
stay under 25 % while together they cover half the window (control
9). The standard's wording does not settle whether separate regions
add up. So:

- Both numbers go in the table for every scene and every control.
- Controls 9 and 11 are **disputed**: they have no expectation of
  ours. They go to the outside tool with the others, and its verdict
  on them picks the rule.
- If the outside tool cannot be run, the **scattered share gates**,
  as the stricter of the two, and the connected share is reported.

**The 100 ms stretch slides.** It is not a fixed grid of bins: a
change that straddles a bin edge would be split in two and missed.
After a window transition, the same direction cannot be counted again
until the opposite one has been, or 100 ms have passed. The sentence
above, that a longer stretch only fails more, was half the truth: it
gathers more pixels, and it can also merge two changes into one.
Controls 2 to 4 test the counting.

**Windows.** The worker already slides its windows in steps of a
quarter window, which meets "anywhere on the screen" closely enough;
control 7 proves it. The step never becomes larger than that.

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
- Pages served to unknown viewers (GitHub Pages) are also judged at
  the standard's own geometry, a 341 by 256 window on a 1024 by 768
  screen, which is a field of 30 degrees. A scene passes when it
  passes at both.

## Controls: the gate is proved before it is trusted

Synthetic pages through the real gate, as tests, each with a stated
expectation:

| # | Control | Must |
|---|---|---|
| 1 | Whole window on and off at 5 a second | fail |
| 2 | Whole window on and off at 4 a second | fail |
| 3 | Whole window on and off at 3 a second | pass (more than three is the limit) |
| 4 | Whole window on and off at 15 a second | fail (changes must not merge) |
| 5 | One block of 30 % of the window flashing at 5 a second | fail |
| 6 | One block of 20 % of the window flashing at 5 a second | pass |
| 7 | A disc of 30 % of a window at 5 a second, centred where four window positions meet | fail |
| 8 | A checkerboard swapping its squares at 5 a second, squares 2.5 degrees wide | fail |
| 9 | A full-contrast grating drifting so each pixel changes 5 a second | **disputed** |
| 10 | The same grating drifting slowly (each pixel under 2 a second) | pass |
| 11 | Speckle: separate dots of half a degree, 30 % of the window in all, flashing together at 5 a second | **disputed** |
| 12 | Slow irregular bands, as in a fluid, with a steady mean | pass |
| 13 | A change of 8 % (under the 10 %) at 5 a second | pass |
| 14 | A bright state above 0.80 on both sides | pass |
| 15 | Fast irregular bands: control 12 sped up until each pixel changes 5 a second, the mean steady | **disputed** |

The squares of control 8 are far above the 0.1 degree of the
standard's exception for fine patterns, so it tests the rule and not
the exception.

If a control with an expectation disagrees, the rule is wrong and is
not adopted.

### What the first table showed (owner, 1 Dec, on #421)

The Mac builders ran all fourteen through the **current** worker. It
already gives the expected verdict on every control that has one
(control 3 fails on 2 of 180 frames, a rounding at exactly one
second). So these controls prove a rule is not broken. They do not
show that a new rule is better than the old one. Only the disputed
controls can.

Second, the scattered share will not clear our failing scenes. If
80 % of a window's pixels each flash 4 times a second, then in an
average 100 ms about 0.8 x 4 / 10 = 32 % of them go up. That is over
25 %, again and again. Ink (69 to 81 %) and kh are in that range. So
the scattered share is close to the old rule for them, and only the
connected share would change their verdict. The connected share is
also the one that passes a fast grating.

So the whole question is one question: **does texture that moves
fast, with no area changing as a whole, count as flashing?** Controls
9, 11 and 15 ask it, and the outside tool answers it. Control 15 is
the one that looks like our fluids, and was missing.

- If the tool passes 9, 11 and 15: the connected share gates.
- If it fails them: the old rule was about right, the scattered share
  gates, and Flow Lab's fix is in the scenes (slower or softer fine
  structure), which is the user's decision to take or leave.
- If it splits (say, fails the regular grating and passes the
  irregular bands): bring the result to the owner before choosing.

## How it is brought in

1. **Beside the old rule first.** Both run on every set and test-set
   scene at the middle setting. One table: old result, new result,
   and the worst window's numbers under each. The evidence from #413
   (clips, the plot, the heat map) goes with any scene where they
   differ.
2. **A second opinion.** Run all fifteen controls, and the evidence
   clips of two or three scenes (first those where the scattered and
   the connected share disagree), through an existing analysis tool the standard itself lists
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
