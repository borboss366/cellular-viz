# 43 Shape Shifter Three

`scene.html?s=43-shape-shifter-three`. 25's morphing shapes built again with three.js r187, six generated textures,
on the scene host (#574). Code: `experiments/43-shape-shifter-three.mjs`, `experiments/43-shape-shifter-three-math.mjs`;
tests `qa/runner/test/shifter43.test.mjs`; measures on the Mac `experiments/43-shape-shifter-three-check.mjs`.

This page was started on 25 Dec with #602. The earlier history is in #574 and its review.

## The user's requests

**25 Dec, droplets:**
> With shape shifter: let's add the droplets drip from it like water, and preserve the texture on them. Also a control for how many droplets there are.

**25 Dec, sudden jumps** (seen on one track, with dense, syncopated percussion):
> For the shape shifter: there are sometimes some disturbing rapid movements. Maybe it depends on the track; I saw it on one particular track. The shape suddenly jumps left or right.

## The plan, OKed 25 Dec (built in #602)

**The jumps: the cause.** The clock itself jumps. The beat tracker jumps while it finds the phase, and the shared
clock jumps on any phase error over ¼ beat. Syncopated percussion makes that happen more often. The scene took a jump
for played music:
- The camera ran on the beat count, so a forward jump moved the eye a stretch of its orbit in one frame. The look
  turns at most 90°/s (#574), so the shape slid sideways.
- A backward jump counted as a seek: the look snapped and the running morph landed at once.
- The morph's progress stepped with the jump.

Measured on the stepper with a made-up clock (`node experiments/43-shape-shifter-three-check.mjs --jumps --ref bdfbf54`):
a jump of 0.3 to 2 beats moved the shape up to 33.5 % of the frame width in one frame; a steady clock moves it at
most 0.5 %.

**The fix:**
- A jump is a frame whose beats go back, or go on by more than 0.12 beats and faster than 7.5 beats a second.
- The camera runs on its own clock, at the tempo smoothed over 1.5 s.
- On a jump, the marks kept in beats move with it, and the running morph keeps its progress and still lands on a
  whole beat.
- After the fix every jump stays under 0.5 % (`--jumps`; test "43 clock jumps").

**The droplets:**
- **Form:** they form on the undersides at seeded places and swell while they hang, following the skin through the
  morphs and the jelly.
- **Let go:** a ripe drop necks off on the beat or on a kick (the music's own kicks with no beat), stretches and
  falls under gravity. It also lets go when the skin moves out from under it. A drop stops swelling when it lets go.
- **Texture:** a drop keeps the shape's material and the texture of the place it left.
- **End:** a drop that lands on the shape is taken back in; the others fade after a fall.
- **Program:** they have their own light program, so the shape's heavy one is not copied and the start stays short.
- **Births:** they come on the eighths of the beat, more on the beat's halves and after every kick.

**The control: droplets** (macro 8, default 0.5):
- 0: none.
- The middle: about 2 drops a beat.
- The top: a heavy drip of about 20 a beat, places that drip again, some drops larger, at most 160 at once.

## The user's rulings
- 25 Dec: the top end is a real drip, many more drops and some larger; the middle stays as in the stage-1 "normal"
  still.
- 25 Dec: a seek clears the drops; a small phase fix of the clock does not.
- 25 Dec: a drop landing on the shape is taken back in, with no splash.
- 25 Dec: the jump fix goes first, in its own commit.
- 25 Dec: the look approved: "the droplets look good".
- 25 Dec: all four of review 1's to-consider items taken: every kick adds its births, a clock jump is never a kick,
  unused code removed, and this page.

## Rig comments
None yet.
