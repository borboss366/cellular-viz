# cellular-viz — brief: Flow Lab, solids that move (a spinning cylinder, a propeller)

Owner, 2 Dec, on the user's idea. Owner of the work: the Mac builders
under herdr. After 4 Dec. Built on the engine file from
`docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md`, stage 3; if the user
wants this first, it can go into the page as it is, and the engine's
proof is then recorded after it.

## What the user asked for

The Magnus effect in Flow Lab: a spinning cylinder in a stream bends
its wake to one side. And obstacles that move, such as a rotating
propeller.

## Our own look

The physics is common knowledge. The user's reference is someone's
explainer; its layout, labels, panels and colours are not taken. We
take one idea from it: the solid shows that it spins.

## Finding

Flow Lab has solid obstacles (discs, and star-shaped stones with a
`rot` angle), and the `vortex` recipe is already a stream past a
cylinder that sheds one vortex per beat. But every solid is **at
rest**: the faces next to it are shut, with zero velocity. Both wishes
need one thing: **the fluid feels the velocity of the solid's
surface.** One change to the solver, two new recipes.

## The solver: a solid has a velocity

An obstacle gets three more numbers: `omega` (its spin, radians per
sim-second) and `vx`, `vy` (its drift). The velocity of the solid at
a point is `v + omega x r`, `r` from its centre.

1. **The wall moves.** A face between fluid and solid takes the
   solid's velocity along the face's normal, where it is zero today.
   The pressure step uses that, so a blade pushes fluid and fluid
   closes in behind it.
2. **The surface drags.** In the fluid cells next to a solid (a band
   of one to two cells), the velocity along the surface is pulled
   toward the solid's, by a recipe number `grip` from 0 (slips, as
   today) to 1 (sticks). This is what makes a spinning cylinder carry
   fluid round with it. Without it there is no Magnus effect.
3. **The mask follows.** The mask of the obstacles is already drawn
   once per step; it is drawn with this step's angle and place.
4. **Inside a solid** the stored velocity is the solid's, and no dye.

With `omega`, `vx`, `vy` all zero, every existing recipe is **exactly
as before**: the engine brief's proof (identical GL calls and stills)
must still pass for vortex, kh, plume, ink, rocks and curl.

Honest limits of this solver: at our grid it smears fine motion, so
the lift will not match a textbook's numbers. The bent wake will be
there, and that is what is seen.

## Recipe: `magnus`

- The `vortex` setup: a stream from the left past one cylinder, the
  shedding locked to the beat as it is.
- **Spin** is given as surface speed over stream speed. The spin knob
  runs from 0 (the plain vortex street) to about 2.5 (the wake swept
  clean to one side).
- **The kick** gives the spin a push that dies away over about a
  beat, so the wake whips sideways and comes back.
- **Each bar the direction turns round**, easing through zero over a
  beat, so the whole wake swings up, then down. A button turns it
  now.
- **The cylinder shows its spin:** a glowing ring with a few marks on
  it that go round, lit on the side where the flow is fast.
- Dye enters upstream in two colours, above and below the centre
  line, so the bend is read as one colour pushed over the other.

## Recipe: `propeller`

- A rotor in the middle of still or slowly drifting fluid: a hub
  with 2, 3 or 4 blades (a star shape, which the obstacle code
  already draws).
- **One blade passes per beat:** the turn rate is
  `2 pi x (BPM / 60) / blades`, from the clock's phase, so it does
  not drift off the music.
- **Dye comes off the blade tips**, a colour per blade, so the trails
  wind into spirals. The kick thickens the trail for a moment.
- Knobs: beat, blades (2, 3, 4; the shape eases between them),
  fade, and how far the rotor's centre wanders. A button turns the
  rotation round.

## Later, only if the first two are kept: solids that travel

A stone that drifts across the frame must push fluid out of its way.
Slow is safe: a solid moves at most a quarter of a cell per step.
Faster ones leak or shake, and are not attempted here.

## Controls

`magnus`: beat, spin, fade, curl. `propeller`: beat, blades, fade,
wander. Each with one button as above.

## Limits

- The surface speed of a solid is capped (a recipe number), so no
  knob end makes the step unstable.
- Comfort: the light, comfort and GPU rows bind at the middle
  setting. The flash row is a notice (the user, 1 Dec). Nothing is
  dimmed to pass.
- GPU: ink already measures about 10.7 ms of its own timer on the
  box. The moving wall adds one small pass per step; state the cost
  before and after.
- **Holds over time**, from the start: `?qaLog` over 10 minutes, mean
  brightness inside a band and without a trend, for both recipes.
- The page's defaults and the three test-set recipes do not change.

## Checks

- Maths, in node: the solid's velocity at a point; the turn rate for
  one blade per beat at 100, 128 and 174 BPM; the spin's cap; the
  eased turn-round passes through zero.
- With the engine and a real `gl` on the box:
  - `divergenceRMS()` with a spinning solid stays under the bound it
    has today with a still one;
  - a cylinder spinning in still fluid gives a circulation round it
    of the spin's sign;
  - **the Magnus check:** in the stream, the wake's mean sideways
    velocity at the probe has one sign for spin one way and the
    opposite sign for the other, and near zero for no spin;
  - no dye inside a solid.
- Stills: `magnus` at spin 0, 1 and 2.5 and both directions; the
  propeller with 2, 3 and 4 blades across one beat; knob ends;
  no-beat; silence.

## How it ships

Two new test-set entries on the existing page, `?preset=magnus` and
`?preset=propeller`. This changes a page the test set already uses,
so it does **not** merge by itself: the user merges after the box's
PASS, then auditions on the projector for ten minutes each.

Work split for the head: one worker on the solver change and its
checks; when that is merged, two workers, one recipe each.

## Out of scope

Lift shown as a number or an arrow; text on screen; more than one
rotor; solids steered by people (the `bodies` input, later); a
lattice-Boltzmann engine.
