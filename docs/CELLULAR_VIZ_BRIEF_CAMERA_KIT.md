# A camera kit: the parts the 3D scenes keep rewriting

Owner, 26 Dec. The user the same day: "we are rebuilding the camera.
Seems that different scenes can share it … does it make sense to move
it out to a separate module?" and then "make a brief too".
**Status: live, stage 1 first.** Owner of the work: the Mac builders,
one worker. Part of the shared parts (#544).

## Not one camera

Six three.js scenes, six paths: 42 and 48 circle a plate, 43 circles
and dives through holes, 44 chases a rider with a dolly zoom, 46
drifts a few degrees, 47 stands still. A module that flew all of
those would be a list of modes. The paths stay in their scenes.

What repeats is underneath the path, and it is where the bugs were:

| Bug | Scene | Found |
|---|---|---|
| The picture jumped left or right when the beat clock jumped | 43 | by the user on a track; fixed in #602 |
| The camera cut back every 16 bars: the turn was read from the cycle's beat, not from the beats passed | 48 | review 1 of #612, must-fix 1 |
| The picture turned upside down in one frame when the look passed its up | 44, and main before it | the box's rise row, #601 |
| The look swung through straight down between two level looks | 44 | review 2 of #601 |
| 60 and 120 Hz cut a frame apart after a jump of the target | 44 | review 3 of #601 |

Each was fixed in one scene. The next scene with a moving camera
starts without any of the fixes.

## The source is 44

#601 rebuilt 44's camera over six rounds, against the light rows and
with tests on every frame of 18 runs. It is the best camera code in
the repo. The kit is lifted out of it, not written new. 43 gives one
more part: how a camera's clock rides over a jump of the beat clock.

## What goes into `experiments/host/camera-kit.js`

Plain maths. No three.js import, so the ray-marched scenes (35, 16,
24, 26, 31) can use it. No state of its own: a scene keeps its
camera's state and passes it in. Names below are today's; keep them
where they exist.

| Part | From | What it does |
|---|---|---|
| The vector helpers the kit needs (`add3`, `sub3`, `mul3`, `dot3`, `cross3`, `norm3`, `lerp3`) | 43 and 44 carry the same eight | One copy |
| A camera's clock | 43 (`JUMP_MIN`, `JUMP_RATE`, `TEMPO_EASE`) | Says whether this frame's beats are play or a jump, and gives beats that run on at the tempo through a jump |
| A turn by the beats passed | 42 (`!jumped && dB > 0`), 43 | An angle that advances by this frame's beats and holds on a jump. Never read from the cycle's beat |
| The eye from heading, elevation, distance and target | 42, 43, 46, 48 | Four spellings of three lines |
| `panTilt` | 44 | The look turns as a tripod head does, at most a given angle a frame |
| `carry`, and the up turned toward its reference at most `ROLL_MAX` | 44 | The up follows the look with no twist and cannot flip |
| `holdPitch`, `holdOffset` | 44 | The look, and an eye round its subject, held softly under a steepest angle |
| The eye's heading and elevation round its subject, capped, stepped on a fixed 240 Hz grid | 44 (`AZ_STEEP`, `AZ_GRID`, `EL_MAX`) | The eye cannot swing half round its subject in a few frames; 60 and 120 Hz agree |
| `capAim`, `keepInView` | 44 | The aim stays within an angle of its subject; a named point stays inside a share of the view |
| The lag that splits a frame at a jump of its target | 44 (`JUMP_LOOK`, `JUMP_MIN`, the 14 halvings) | 60 and 120 Hz take a cut on the same frame |
| A shake that dies away, seeded | 42 | One hit, one shake |

The limits (`TURN_MAX` 90°/s, `ROLL_MAX` 120°/s, `PITCH_MAX` 60°
and the rest) are exported as the defaults, each with the reason
that is in 44's comments today. A scene may pass its own.

**Which way is up.** 44 is built with z up; the cakes with y up.
Every part that uses the vertical takes the axis, and 44's results
do not change by a bit for it.

**One part for three.js**, in `host/three-kit.js`: the eye, the look,
the up and the field of view put onto three's camera, with the view
widened on a tall window (44 does it; the others skip the tall case).

## What stays in the scenes

- The path: where the eye wants to be and what it looks at.
- 43's dive through a hole.
- 44's chase, its dolly zoom, `keepFlame`, and the clearance from the
  glass, the rails and the rider.
- Every scene's own numbers.

## The checks come along

This is half the worth of the kit. 44's tests check, on every frame:
the look never near straight up or down, the horizon level, the look
and the up turning no faster than their limits, 60 and 120 Hz giving
the same look and up, a named point in view. Lift them into
`qa/runner/lib/camera-checks.mjs` as functions that take a list of
frames (eye, look, up, field of view, time), so a new scene with a
moving camera gets them in a few lines. 44's own tests call them.

## Stages

**Stage 1. The kit, and 44 on it, bit for bit.**

- First, before any code moves: a record of 44's camera on main (the
  eye, the look, the up and the field of view of every frame, 64 bars,
  the three cameras by the three glides, with and without the box's
  two forced drops, at 60 and 120 Hz). After the move the same run
  gives the same numbers exactly, not within a tolerance. A pure
  function moved with its arithmetic in the same order does not change
  a bit; if a number moves, the move changed the maths, and that is
  the bug to find.
- 44's 26 tests pass with no assert changed. Only imports change.
- The kit has its own tests for each part, on small made cases.
- 43's clock is copied into the kit here; 43 itself moves in stage 3.
- One pull request. It edits 44's two files.

**It must be merged before stage 3 of the Blender badger
(`docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md`) starts**, because that
stage edits 44's files too. If the badger gets there first, this
stage waits for it.

**Stage 2. 48 Carousel Cake's camera on the kit**, in #612: its turn
from the beats passed, held on a jump. This is the kit's first use by
a scene it was not lifted from, so it is the test of whether the
parts are the right size. If 48 needs a part bent, say so on the
issue before bending it.

Built 27 Dec (branch `mac/camera48`). One part grew, the user's
choice on #622: the host's clock stands still for its first frames
and then steps, and `cameraClock` kept the camera about 3 beats
behind for good, so 48's look changed. `cameraClock` now takes an
optional `pull` (off by default: 43's copy, 44 and 51 unchanged): the
camera's beats are drawn back onto the clock's, critically damped
(`PULL`, 1 s, at most `PULL_MAX`, half the tempo, off it), and snap
onto them exactly. 48 turns it on and seeds its tempo from the
host's bpm. Rule 2 below then reads: a jump moves nothing at once;
it is spread over seconds.

**Stage 3. The others, when each is next opened, not as a sweep.**
43 (its clock and `TURN_MAX`), 42, 46. Each has a frozen record: it is
made again on the code before the move, as #606 did, and the move
matches it.

**Stage 4. The scene skill.** A short section in
`.claude/skills/webgl-scene/SKILL.md`: a scene whose camera moves
uses the kit and the checks, and the three rules below.

## The rules a moving camera follows (for the skill, stage 4)

1. A turn advances by the beats that passed this frame. It is never
   computed from the beat within a cycle.
2. A jump of the clock moves nothing by itself. What was half done
   stays half done.
3. The look, the up and an eye round its subject each have a fastest
   rate. The light rows are why: a fast turn sweeps a bright thing
   across the frame.

## Done when

44 is on the kit with its record unchanged, 48's camera uses it, and
the skill has the section. Stage 3 closes scene by scene.
