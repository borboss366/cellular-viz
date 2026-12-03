# cellular-viz — brief: 32 Crab Walk (a crowd of crabs that clack to the beat)

Owner, 1 Dec, on a guest's wish. Owner of the work: the Mac builders
under herdr, with the scene skill. A new scene on the scene host, for
the test set. It is also the demo of how a scene gets built here: the
head splits the work, workers build in their own worktrees, the box
tests, the scene lands in the test set by itself.

**Not for 4 Dec.** The show is tagged on 2 Dec. This scene is for the
rehearsal after it.

## What was asked for

Many crabs moving left and right, clacking their claws to the beat.

## Our own look

A crab is a common subject. These are our own crabs: drawn by our
shader from simple shapes, with our colours and our name. No cartoon,
game or mascot crab is copied, and no image or model is downloaded.

## The look (the skill's five lines)

1. **Reference.** A beach at night under a blacklight: rows of
   glowing crabs shuffling sideways across wet sand, all snapping
   their claws on the beat like a crowd clapping.
2. **Palette.** Deep blue-black sand `#05070f`. Crab shells in one
   warm hue at a time: coral `#ff5a4d`, hot pink `#ff4fa3`, amber
   `#ffb347`. Rim light and eyes in cyan `#3fe0ff`. Accent: white
   `#f4fbff`, only on the spark of a snap.
3. **Light.** The crabs are the light, as glowing outlines with a
   soft fill. The sand carries faint ripples and a slow tide line
   that catch a little of the glow, so the frame is dark and never
   empty. Far rows are smaller and dimmer than near rows.
4. **Motion.** Within a beat: legs step, claws open and snap shut.
   Across a bar: rows drift past each other, a crab here and there
   stops, looks, turns. Across a section (16 bars): the hue changes
   and every row turns round.
5. **Kick and silence.** On the kick the claws snap shut, with a
   small spark at the tip. With no beat, the music's own kicks snap
   them. In silence the crabs walk slowly and the claws only sway.

## The crabs

- **Drawn, not loaded.** Each crab is one quad whose shader draws the
  body, two eye stalks, eight legs and two claws from distance
  functions. Each has its own seeded size, shell shape, hue offset
  and walking phase, so no two match.
- **How many.** The crowd knob runs from about 12 to about 80. A crab
  must stay readable as a crab on the wall: at 960x540 the nearest
  are about 120 pixels wide, the farthest about 40.
- **Rows give depth.** Four or five rows from far (top, small, dim,
  slow) to near (bottom, large, bright, fast). Neighbouring rows walk
  in opposite directions.
- **Sideways.** Crabs walk sideways, which is the joke and the
  truth. A crab that leaves one edge comes in at the other; the frame
  never shows an empty edge.
- **Legs step in time.** The four legs of a side move in two pairs,
  one step per division of the beat (the speed knob: quarter, eighth
  or sixteenth). Distance walked follows the steps, so feet do not
  slide.
- **Small life.** Eye stalks bob with the walk and lean toward where
  the crab is going. Now and then one crab stops for a beat, raises
  both claws, and walks on.

## The claws

- **A snap lands on the beat, so it starts before it.** The clock
  knows when the next beat comes. A claw opens over the half beat
  before it and shuts in about 60 ms, so the shut is on the beat and
  not after it.
- **Left, right.** Odd beats snap the left claw, even beats the
  right. The first beat of a bar snaps both.
- **The beat knob sets how many join in:** from a few crabs, picked
  anew each beat, to all of them. At the middle setting about half.
- **The spark.** A snap makes a small white spark at the claw tip
  that fades within a quarter beat. It is local to the claw. The
  frame as a whole does not brighten.
- **Highs** make the shells glint along the rim. **The bass** makes
  the bodies bounce a little on their legs.

## The twerk (added 3 Dec, a guest's wish)

Asked for after the audition of 3 Dec: now and then a crab turns
its back to the room and shakes its rear to the music.

- **Who and when.** Seeded and random, decided on a bar line: at the
  middle crowd about one crab starts every two bars. Never the same
  crab twice in a row, and never more than about one crab in eight
  at once, so it stays a surprise and the walk stays the scene.
- **The turn.** The crab stops (its feet stay where they are),
  squeezes thin and opens out again facing away, like a card turned
  over, in a quarter beat. From behind it has no eyes and no claws to
  show: the back of the shell, with a marking of its own so the turn
  reads at once, and the legs bent wide.
- **The shake.** The rear of the shell bounces down and up **twice
  per beat**, tipping left on one bounce and right on the next, with
  the body following a little late. The legs stay planted and bend
  with it. It lands on the clock like the claws do: the lowest point
  is on the beat and on the half beat.
- **How long.** Two beats or four, picked with the seed. Then it
  turns back the same way and walks on in the direction it had.
- **A crab that shakes does not clack.** The beat knob's share is
  counted among the crabs facing the room.
- **The neighbours notice.** The crab on each side of it, in the same
  row, may stop for those beats and hold both claws up. Not more than
  that.
- **A button: "everybody".** One bar in which a third of the crowd
  turns and shakes together, then all turn back on the next bar line.
  If the host has no room for a third button, say so; the random
  ones are the wish, the button is extra.
- **No beat, silence.** With no clock there is no twerk. In silence
  nobody turns.

It is a cartoon crab's dance: a bounce of the shell, drawn from the
same simple shapes as the rest.

Checks added: the same crabs turn for the same seed; the bounce's
lowest point is at the beat and the half beat within one frame, at
100, 128 and 174 BPM; a shaking crab's feet do not move; it faces
away for exactly 2 or 4 beats and leaves in its old direction; the
cap on how many at once; the share of clacking crabs is unchanged
among those facing the room; none starts without a clock. A strip of
8 stills across the turn and one beat of the shake.

Limits that already hold and must still: the frame's mean brightness
level over ten minutes; GPU p95 at or under 7 ms at the largest
crowd (the first build failed this on spikes; no new work per frame
on the CPU side, no arrays made per frame). Everything else about
the scene stays as it is: with the twerk's rate at zero, the GL
calls are identical to today's.

How it ships: Crab Walk is in the show set, so this does not merge
by itself. The box's PASS (`runner-test`, `qa-ready`), then the
user's look. The show for 4 Dec runs from its tag; this goes into
that show only if the user tags again after seeing it.

## Controls

Knobs: beat (how many crabs snap), speed (the step division), crowd
(how many crabs), colour (picks the hue; at the top it changes by
section). Buttons: everyone turn round; the wave (claws go up one
after another across the frame, once).

## Limits

- Comfort: sparks are small and local, and the frame's mean
  brightness stays level through a snap. The flash row is a notice
  (the user, 1 Dec); the light, comfort and GPU rows bind at the
  middle setting.
- "Dark, never empty": at the lowest crowd every row still has
  crabs, and the sand is never plain black.
- It must hold 60 fps as slot B beside another set scene at the
  largest crowd; measure with `tools/frame-time.mjs`.
- **Holds over time.** Mean brightness sampled every 10 s over 10
  minutes stays level (the lesson of the Flow Lab audition, 1 Dec).
- No change to shared files.

## Checks

- Maths tests: the crowd is the same for the same seed; a foot
  planted does not move until it lifts; a claw is fully shut at the
  beat's time, within one frame, at 100, 128 and 174 BPM; left and
  right alternate and the bar's first beat has both; the beat knob's
  share of snapping crabs; a crab leaving one edge enters at the
  other; the wave reaches each crab once.
- Stills: a strip of 8 frames across one beat showing open to shut;
  each hue; both ends of each knob; no-beat; silence.
- The scene host's contract as the other hosted scenes meet it.

## How the work splits (for the head)

Three workers, each in its own worktree, joined by the head:

1. **Maths and tests** (`32-crab-walk-math.mjs`): the crowd, the
   walk, the claw's timing, the knobs' meaning. No drawing.
2. **The crab** (the shader in `32-crab-walk.mjs`): one crab from
   distance functions, its legs and claws driven by numbers the maths
   gives, the sand, the glow. Stills of one crab first, then the
   crowd.
3. **The host side**: the module's exports (`MACROS`, `TRIGGERS`,
   `DETAIL`, `HOST`), the experiment file, the test-set entry.

The maths' interface (what numbers a crab gets each frame) is agreed
by the head before workers 1 and 2 start, and written at the top of
the maths file.

## How it ships

On the scene host: `scene.html?s=32-crab-walk`. The pull request opts
into the test set (the skill, section 6), so the box merges it after
its PASS and the user auditions it.

Hosted scenes are black on the show's server until the fix asked of
the box on 1 Dec is merged (`qa/conduct-serve.mjs` does not serve
`experiments/host/`). The audition waits for that.

## Out of scope

Crabs that react to people (the `bodies` input, later); sound; a
story; any other animal.
