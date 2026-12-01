# cellular-viz — brief: Flow Lab kh, past the flash gate without spoiling it

Owner, 30 Nov. The user: "I don't want to spoil what was created."
Owner of the work: the Mac builders, one worker. Follows #400.

## Where it stands

#400 gives 13 Flow Lab what the box needs for its flash and GPU rows
to count. With that, ink and vortex pass every gate. **kh fails the
flash gate**, and the attempt to fix it by darkening made it worse:

| kh | failing frames | worst window |
|---|---|---|
| as it was | 981 | 40.8 % |
| darkened 2 stops, the kick's swing halved | 3783 | 46.9 % |

kh is the recipe the user ranked first on 25 Oct. Darkening it until
it passes would change the thing he liked and, on the evidence, does
not even work.

## Decisions

1. **Split #400.** One pull request carries the gate plumbing with
   ink and vortex unchanged; it passes and those two can be promoted.
   kh's look goes back to what it is on main: exposure 0, no halved
   kick. kh stays in the test set and is not promoted until this
   brief is done.
2. **kh's look is not a variable.** No change to its exposure, its
   colours, its fade or its fluid. With the beat gain at 0 its frames
   must be identical to main's, shown by the replay test.
3. **The flash gate is not a variable either.** Its thresholds, its
   windows and the variants it runs on stay as they are. No variant
   is removed to get a PASS.

## Step 1: find where the flashes come from (report before changing)

Nobody has measured this; the numbers so far come from a node port
of the display pass. Run the box's flash row on kh, unchanged from
main, three ways, and post the failing-frame counts and the worst
window for each:

- beat gain 0 (no kick anywhere);
- beat gain 1 with the display's kick switched off and everything
  else on;
- beat gain 1 as it is.

That says which of two things is true:

- **The kick lights the frame.** kh fills the frame with bright dye,
  and the kick raises the display curve's gain over the whole
  picture, so every kick is a frame-wide brightness step. Then step 2
  fixes it.
- **The fluid itself flashes.** Bright and dark bands moving fast
  through a window count as flashes with no kick at all. Then no
  change to the beat can pass it; go to step 3.

## Step 2 (if the kick is the cause): the kick moves the fluid, it does not light the frame

For kh only, the kick's frame-wide gain is removed, and its energy
goes where it does not change the frame's mean brightness:

- **Motion.** The kick strengthens kh's own interface nudge and adds
  a short push along the shear layer, so the billows surge on the
  beat. This is the recipe's physics, not an overlay.
- **Rims.** The existing rim light along the dye's edges takes the
  kick: thin, local, and capped so that the frame's mean luminance
  moves by less than a stated small amount per kick.
- **Colour at constant brightness**, if more is wanted: a small shift
  of hue on the kick with the luminance held.

The beat knob scales all three. At gain 0 the scene is today's kh.
The beat row (check-pulse, when it gates) must still show the picture
moving more at gain 1 than at gain 0: a beat that cannot be seen is
not a fix.

## Step 3 (if the fluid itself flashes): the user decides, with numbers

Then kh as ranked cannot pass, and it is a choice about the look, not
an engineering task. Put these in front of him, each with its
failing-frame count and a still strip, and change nothing until he
picks:

- soften only the band edges (a wider transition between bright and
  dark, same colours, same brightness);
- slow the recipe's flow speed range at the top;
- keep kh exactly as it is, for his own use at home, never in the
  show set.

## Checks

- Replay test: kh at beat gain 0 is identical to main's kh, frame for
  frame; ink and vortex are identical at every gain.
- The box's flash and light rows on kh and ink at the test set's
  query with no knob moved (beat gain 1): gated. The same rows at
  beat gain 0 and 3 are run and reported, not gated: the user's rule
  (29 Nov, again 1 Dec) is that gates judge a scene at its middle
  setting and the knob ends are his to judge.
- The frame's mean luminance swing per kick at gain 1 and 3, stated
  and tested.
- `tools/frame-time.mjs` beside another set scene, as before.

## The party on 4 Dec

Ink and vortex can go through promotion on the split pull request.
kh does not play on Friday unless step 2 passes and the user has kept
it on the projector by Tuesday evening. That is unlikely and not
worth forcing.

## A separate finding for the user

The worker reports that vortex is near black. "Dark, never empty" is
the house rule since 26 Nov. He should look at vortex on the wall
before promoting it; it is not changed here.

## Out of scope

Changing the flash gate; the fluid solver; ink and vortex; the shared
fluid module.

## Addendum, 1 Dec: ink fails too, and it had never been tested

The split run of #400 (round 3) put **ink** through the flash gate on
the metronome for the first time, look unchanged from main:
3109 failing frames, worst window 80.7 %. That is worse than kh.

Corrections:
- The owner said on 30 Nov that ink and vortex passed everything.
  That was wrong for ink: rounds 1 and 2 ran kh and vortex only. Only
  vortex has passed.
- So this brief covers **kh and ink**. Everything above applies to
  both: neither look is a variable, the gate is not a variable, and
  step 1 (the three measuring runs) is done for each.

What it means:
- The likely common cause is the one named in step 1: these recipes
  fill the frame with bright dye, and the beat changes brightness
  over the whole picture. ink also throws a coloured splat on every
  hit, hats included, which at 4 or more a second is a flash rate by
  itself. Step 1 for ink therefore adds a fourth run: beat on, the
  frame-wide kick off, and splats on the kick only (no hats).
- **#400 stays open as the working branch.** Its plumbing is good
  (37 of 38 gates), but it is not merged on a FAIL, and no variant is
  taken out to turn it green. The measuring runs and the fix for both
  recipes happen on it; it merges when ink, kh and vortex all pass.
- **Flow Lab is not for the party on 4 Dec.** vortex passes but is
  near black and has not been kept by the user. Nothing here is worth
  rushing before Wednesday's tag.
- These recipes have been watched since October with their flash
  rows switched off by the legacy list. The gate is showing a real
  property of them, late. It is a safety gate for guests; it is not
  waived.
