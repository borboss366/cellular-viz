# Lenia Effects: pass the rise row without dimming the scene

Owner, 24 Dec. The user's ruling the same day, on issue #510: the row
stays a gate ("let's fix lenia"). **Status: live, stage 1 first.**
Owner of the work: the Mac builders, one worker.

## The row, and what Lenia does to it

`qa/check-shared.mjs`, comfort: in any 10° window, the mean
luminance may rise by at most 0.25 within 100 ms.

`06-lenia-effects` fails it on every run that gates it, at beat
strength 1 (the middle), and has been merged past each time:

| Run | Failing frames | Worst rise | Where, when |
|---|---|---|---|
| #495 | 88 | 0.452 | 1600,320 at 31.77 s |
| #501 | 39 | 0.459 | 1760,480 at 31.77 s |
| #502 | 80 | 0.463 | 960,640 at 42.78 s |

So it is not one accident in a run: dozens of frames, and a worst
case near twice the limit.

## Where a fast rise can come from (read from the code, not measured)

All of these act on the mass only, within a frame or two of a hit:

| Source | In the code | Size at beat strength 1 |
|---|---|---|
| The snare's flash | `col * (1 + 0.5 uSnare) + palette(0.8) * glow * 0.7 * uSnare` | up to ×1.5 and a glow on top; `SNARE_CAP` 2 |
| The kick's bloom pump | `uBloom = fxBloom * (1 + bloomKick)`, `BLOOM` 1.5 | the glow ×2.5 on a full kick |
| The beat lights | `06-beat.js` `LIGHTS`: attack 25 ms, `JUMP_MAX` 0.35 | a jump of up to 0.35 under the spot, by its own limit already above 0.25 |
| New mass | Auto's refill drops Orbiums on a kick; a blob on a downbeat | small patches |
| The trails | `max(col, echo)` | keeps a jump, does not make one |

A kick and a snare on the same beat, with the lights on, stack.

## What may not change, and what may

The standing rule: a scene is not dimmed or slowed to pass a gate.
Here that means, at beat strength 1 and at every other strength:

- **Not changed:** how bright a hit gets at its peak; its colour;
  how long it glows; how many hits a second; which hits fire; the
  simulation; anything with no beat.
- **May change:** how the luminance gets to that peak in the first
  100 ms after a hit.
- **Wanted, if it helps:** a hit reads more through colour and
  motion (the hue of the flash, the light's swing, the zoom, the
  bulge), which the row does not measure. The user has twice called
  the beat lights "almost unnoticeable" (10 and 11 Dec, issue #521):
  a fix that makes a hit clearer while its luminance step is smaller
  is the best outcome, and is allowed.

By the row's own definition, passing it means the luminance step
inside 100 ms gets smaller in the densest windows, from about 0.45
to under 0.25. That part is not avoidable and is not "dimming" as
long as the peak is still reached.

## Stage 1: say which source it is (no fix)

With the `diagnosing-bugs` skill. A loop on the box that shows the
failure on demand, then one source off at a time, same seed, same
clock, beat strength 1:

- the snare's flash off; the bloom pump off; the lights off; the
  refills and blobs off; then pairs, if no single one explains it
- for each: failing frames and the worst rise, beside the full run
- the report's own trace of the worst window (its mean over ±1 s)
  for the full run, so the shape of the rise is seen: one frame, or
  a ramp over several

First read the row again on main after `qa/update-runner.sh`: since
#572 the box compiles shaders synchronously and pixel numbers may
have moved once.

**Done when:** a table in the issue says how much of the 0.45 each
source carries, and which hits (a kick, a snare, both) make the
failing frames. Shown to the owner before stage 2.

## Stage 2: a rise budget

The design, to be confirmed or replaced by stage 1's numbers:

- **A hold on the luminance step, per pixel, in the display
  shader.** The shader knows a pixel's colour before the beat's
  terms (the snare's flash, the pumped part of the bloom, the spot)
  and after them. The luminance those terms add is held to a budget
  that starts under the limit at the hit and opens with time:
  `B(t) = B0 + (1 - B0) * smoothstep(0, T, t)`, `t` since the hit,
  `B0` about 0.20, `T` about 150 ms. The colour of the added light
  is kept; only its luminance is scaled.
- Per pixel, so any window's mean obeys it whatever the mass covers,
  and a sparse region is not held back for a dense one.
- **The peak is reached:** by `T` the budget is fully open. A hit's
  terms that have already decayed below the budget are never
  touched. If a term decays faster than the budget opens (the spot's
  170 ms), lengthen nothing and dim nothing: say so with the numbers
  and bring the choice to the owner (a shorter `T`, a larger `B0`
  with the measured margin, or colour carrying that hit).
- The beat lights' own `JUMP_MAX` 0.35 goes under the same budget,
  not beside it.
- The constants live in `06-beat.js` beside `LIGHTS`, with the
  arithmetic that ties them to the row in a comment.
- No per-track constants, no dependence on the tempo beyond `t`.

**Proof:**
- The row passes on the box at beat strength 1 with room: worst rise
  at most 0.22, on three runs.
- At beat strength at its top the number is reported. The ends are
  the user's to judge; nothing is gated there.
- A node test of the budget: for every `t`, the added luminance is
  at most `B(t)`; at `t >= T` the output equals today's, bit for
  bit; with no hit the shader's output is today's.
- The peak is unchanged: the brightest frame after an isolated snare
  and after an isolated kick has the same window mean as today
  within 0.01, measured, in the pull request.
- Lenia's frozen record changes in the frames after hits and nowhere
  else; it is re-recorded in its own commit, and the pull request
  shows which frames differ.
- The other light rows (frame mean, window mean, the flash notice)
  do not get worse.
- For the user: the report's quarter-speed clip of the worst window,
  before and after, and the same thirty seconds side by side on the
  stage. He looks before the merge.

## Not in this brief

- 43 Shape Shifter Three's camera, slowed for the same row in #574:
  it stays as merged. Its rise came from the camera sweeping a
  bright shape into a dark window, a different cause. If the budget
  idea proves itself here, a like idea for 43 is a new issue.
- Lenia's weak look at low level (#521): checked at the rig first.
- Any change to the row or its limit.
