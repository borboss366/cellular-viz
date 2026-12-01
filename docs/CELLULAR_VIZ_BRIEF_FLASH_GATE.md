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
| 9 | A full-contrast grating drifting so each pixel makes 5 full cycles (5 flashes) a second | **disputed** |
| 10 | The same grating drifting slowly (each pixel under 2 a second) | pass |
| 11 | Speckle: separate dots of half a degree, 30 % of the window in all, flashing together at 5 a second | **disputed** |
| 12 | Slow irregular bands, as in a fluid, with a steady mean | pass |
| 13 | A change of 8 % (under the 10 %) at 5 a second | pass |
| 14 | A bright state above 0.80 on both sides | pass |
| 15 | Fast noise, the case that looks like our fluids (defined below) | **disputed** |
| 16 | A recorded stretch of Flow Lab ink at the middle setting, 10 s, as the gate saw it | **disputed** |

"5 a second" in this table always means 5 full cycles, which is 5
flashes and 10 transitions.

**Control 15.** Noise in several octaves, the finest about half a
degree to one degree across, drifting so that the median pixel makes
5 full cycles a second. A fixed seed (no `Math.random`). Each pixel's
swing is at least 0.10 with its darker state under 0.80. The frame
mean stays within 0.01. A sped-up control 12 would not do: four sine
bands are a wide grating, which is control 9 again.

One more condition, found on #426 (owner, 1 Dec): **no 10 degree
window may flash as a whole.** The mean of every window swings less
than 0.05 over the run, as ink's worst window does (0.044, no
flashes). The first build had octaves of 6 and 3 degrees; its window
means swung 0.20 to 0.24 and made about 3.5 flashes a second, which
is real flicker and not the case in question. So the coarsest octave
is about 1.5 degrees, well under a window, and the drift is slow
enough that the finest octave moves less than one of its cells per
frame.

**Control 16** is not synthetic. It is the frames of ink that failed
on #400, kept at a fixed rate. The box says how it stores them.

The squares of control 8 are far above the 0.1 degree of the
standard's exception for fine patterns, so it tests the rule and not
the exception.

If a control with an expectation disagrees, the rule is wrong and is
not adopted.

### What the first table showed (owner, 1 Dec, on #421; corrected after the box's review on #425)

The Mac builders ran the first fourteen through the **current**
worker. Thirteen give the expected verdict. **Control 3 does not:**
2 failing frames of 180, and the gate is zero failing frames. The
cause is in #421: at exactly 3 a second four flashes span exactly one
second, and `ring > t - 1000` on float frame times lets the fourth
in.

- The box settles that boundary on purpose, in the old rule and in
  the new one: a second is half-open, and is counted on whole frames.
- Control 3 passes under both rules before any table is compared.
- This is a change to the gate, so it waits for 4 Dec like the rest.

Apart from that boundary, the old rule already agrees with every
control that has an expectation. So those controls prove a rule is
not broken. They do not show that a new rule is better. Only the
disputed controls can.

**The scattered share will probably not clear our failing scenes.**
Where most of a window's pixels each flash several times a second, a
quarter of them go up in most stretches of 100 ms. That is argued,
not measured. So the run beside the old rule (step 1 below) also
reports, for the worst window, the **mean number of up transitions a
second over all its pixels**, uncapped (the heat map of #413 stops at
4). That number, not the argument, says how far a scene is from the
line. Known so far: ink's worst window is 69 to 81 %; kh is 79 to
84 % at beat gain 1 and 32.7 % at gain 0.

**Two questions go to the outside tool, and it may answer them
differently.**

- **A. Does texture that moves fast, with no area changing as a
  whole, count as flashing?** Controls 9, 15 and 16.
- **B. Do separate small regions that flash in step add up?**
  Control 11. Its dots really do change together.

| A (9, 15, 16) | B (11) | Then |
|---|---|---|
| fail | either | The old rule was about right. The scattered share gates. Flow Lab's fix is in the scenes (slower or softer fine structure), which the user takes or leaves. |
| pass | pass | The connected share gates. |
| pass | fail | The connected share gates, and regions that change in the same frames add up. How "in the same frames" is told from a moving front is not designed here; the box brings the tool's numbers to the owner first. |
| 9, 15 and 16 disagree among themselves | | To the owner before anything is chosen. A regular grating may be judged as a pattern, which is another rule than flashing. |

## Status: parked (the user, 1 Dec)

The outside tools are postponed, and without them questions A and B
have no answer. So the rule does not change:

- No connected share, no scattered share, no new verdicts.
- **The general flash row is report-only for every scene (the user,
  1 Dec, evening).** His words: the rule was meant for a significant
  part of the screen changing brightness very fast; bright spots that
  are "super local" are not that. Gauge Lattice was the third scene,
  after ink and kh, where the per-pixel count failed a picture with no
  visible flash. He takes the row as a notice to look.
  - The row stays in every report with its numbers, shown as a
    warning. It does not fail a run and does not stop a merge or a
    promotion.
  - **A warning is not silence.** The result comment names it on its
    first lines ("flash notice: 61.9 % of a window"), so the user sees
    it without opening the report. A scene with a flash notice does
    not merge into the test set by itself; it waits for his look.
  - Red flash, the light and comfort rows (frame mean, window mean,
    the rise in 100 ms, bright pixels) and GPU still bind.
  - **The owner's addition, to build unless the user says no: one
    flash row that still fails a run.** The mean light of any
    10 degree window making more than three flashes in a second (the
    10 % rule on the window's mean; the evidence of #413 already
    computes it). It cannot be tripped by moving texture: ink's worst
    window swings 0.044, control 15's 0.041. A real strobe trips it:
    controls 1, 2, 4, 5 and 7 swing 0.26 to 0.88. It is stricter than
    the standard on a small bright block (control 6) and blind to a
    swapping checkerboard (control 8); it is a backstop, not the rule
    this brief is looking for.
- The skill's sentence holds more than before: a builder never dims a
  scene or slows it to quiet a flash notice.
- What may still be done after 4 Dec, because it needs no outside
  tool: the one-second boundary (control 3), the controls as tests of
  the current gate, and the uncapped transition rate in the report.
- Nobody builds the new rule until the user takes this up again.

## How it is brought in

1. **Beside the old rule first.** Both run on every set and test-set
   scene at the middle setting. One table: old result, new result,
   and the worst window's numbers under each. The evidence from #413
   (clips, the plot, the heat map) goes with any scene where they
   differ.
2. **A second opinion, from two outside tools. Postponed (the user,
   1 Dec): neither is run for now.** What is written here is kept for
   when it is taken up.
   - **IRIS** (Electronic Arts, open source, BSD-3) on the box. It
     reads video files, finds luminance flashes, red flashes and
     regular patterns, and writes a result per frame. It is the first
     to run: it can be automated on every control and scene.
   - **PEAT** (the Trace Center's tool, which the standard lists). It
     runs on Windows only and takes AVI at 1024 by 768, 25 or 30
     frames a second; nobody in the teams has Windows.
   - **The files.** The box renders each control frame by frame to a
     constant-rate file at real speed: 30 frames a second, the size
     IRIS is given stated in the report. Never the evidence clips of #413: those are
     webm with uneven frame times, and one is quarter speed. Control
     4 (15 a second) is one frame on, one off at 30; say so in the
     table. Control 16 is resampled to 30 and the report says how.
   - IRIS's own thresholds (the size of a change, the area, the
     rate) are read from its source and put beside ours. Where they
     differ from the standard's, the report says which is stricter.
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
