# cellular-viz — brief: 31 Gauge Lattice (a pulsing field on a lattice, for Yang-Mills)

Owner, 30 Nov, on the user's idea and reference picture. Owner of the
work: the Mac builders, one worker, with the scene skill. A new scene
on the scene host, for the test set.

## What the user asked for

Something that still praises Yang-Mills, but as a pulsing field with
particles rather than a diagram. His reference: a lattice of glowing
nodes joined by fine threads, seen at an angle, cyan on one side and
turning amber where a wave passes and the lattice dissolves into
sparks.

The picture is a reference for the feel and is not in the repo. Do
not copy it.

## Why a lattice is the right picture

Physicists compute the strong force on exactly this: a lattice of
points, with the field living on the links between them. And the
Yang-Mills prize is about the **mass gap**: the field cannot carry
an arbitrarily small excitation. Either nothing moves, or a whole
lump of energy does. That gives the scene its rule for the music:

**Quiet music only makes the lattice shimmer in place. A kick puts in
enough energy for a lump, and the lump travels.** There is never a
faint smear in between.

`12-mass-gap.html` already tells this story in a flat field (three
coupled wave fields, a gap that switches on at the drop). This scene
is its successor as a set scene; take the maths idea from there. It
is an honest analogy, not a simulation of the strong force, and the
module's header says so, as scene 12's does.

## The look (the skill's five lines)

1. **Reference.** A physicist's lattice made of light: small glass
   beads at the points, fine glowing threads between them, hanging
   in the dark like a net seen from slightly above, with a wave
   rolling through it.
2. **Palette.** Calm field: cyan `#35d6ff` on near-black blue
   `#03070d`. Excited field: amber `#ffb14a` to white-gold
   `#fff1c9`. The colour of a thread or bead is its energy, cyan
   through to amber. Accent: pure white, only where three charges
   meet.
3. **Light.** The beads and threads are the light. A calm thread is
   thin and dim; a stretched one glows and thickens. A faint
   reflection below the lattice, and fine dust in the air, so the
   dark is never empty.
4. **Motion.** Within a beat: a lump of amber runs along the threads
   from bead to bead. Across a bar: a wave front rolls across the
   whole net and the beads ride it. Across a section: the gap
   changes, so the field goes from racing ripples to lumps that ring
   in place.
5. **Kick and silence.** The kick drops one lump at a bead. Quiet
   music makes the net shimmer where it hangs. In silence the net
   breathes slowly and the dust drifts.

## The field

- A lattice of about 28 by 16 points (set for the 960x540 capture,
  so beads stay at least 6 pixels and threads at least 2). Each point
  has a displacement; each link stretches with the difference
  between its ends.
- The field obeys a wave equation with a mass term, on the lattice:
  with the gap at zero, ripples spread and fade; with the gap on,
  slow waves cannot spread, so energy rings in place as a breathing
  lump. The gap knob moves between the two.
- **Lumps are whole.** A kick adds energy at a seeded point only if
  it is at least the gap; a hit below that adds nothing visible but
  shimmer. A test states this.
- Beads ride the field (they lift and sink); the net is drawn in
  perspective with a slow drift of the view.

## The particles

- **Colour charge on the sparks only.** Small sparks in red, green
  and blue travel along the threads, pushed by the field's energy.
  Where three different ones meet at a bead they merge into a white
  flash and a neutral spark. That is the one place the three colours
  of the theory appear; the field itself stays cyan to amber.
- Where a wave front passes at full strength, threads shed amber
  dust that drifts off and fades, as in the reference.
- Highs make sparks glint.

## Music

- Kick: one lump, at a different bead each time.
- The first beat of a bar: a wave front across the net, from one
  side, in the excited colours.
- A section (16 bars): the build-up runs with the gap near zero
  (ripples race away); at the drop the gap switches on and the lumps
  ring in place. This is scene 12's arc.
- The beat knob scales lumps and fronts, each with its cap. With no
  beat, the music's own kicks drop the lumps.

## Controls

Knobs: beat; gap (from free ripples to ringing lumps); view (from
nearly flat-on to a low grazing angle); colour (the cyan-to-amber
scale at one end, more of the three charges in the sparks at the
other). Buttons: a wave front now; pull a pair (two opposite charges
drawn apart with a bright tube of threads between them, which snaps
into two pairs).

## Limits

- Threads are drawn as quads with soft edges, never as one-pixel
  lines. Beads and sparks are instanced.
- The frame as a whole never brightens; a front is a band, not a
  flash. The box's light and flash gates apply unchanged.
- The view drifts slowly and has a cap on its turning speed.
- It must hold 60 fps as slot B beside another set scene; measure
  with `tools/frame-time.mjs`.
- No change to shared files.

## Checks

- Maths tests (node, no GPU): a plane wave on the lattice oscillates
  at the frequency the wave equation gives for its wavelength and
  the gap, within a stated tolerance; with no damping the energy is
  conserved within a stated tolerance; a hit below the gap adds no
  lump and one at or above it adds exactly one; three different
  charges at one bead give one neutral spark; the same seed gives
  the same run.
- Stills: a strip of 8 frames across one bar with a lump travelling;
  a wave front mid-way; the gap at both ends; the view at both ends;
  no-beat.
- The scene host's contract as the other hosted scenes meet it.

## How it ships

On the scene host, with no page of its own:
`scene.html?s=31-gauge-lattice`. The pull request opts into the test
set (the skill, section 6). It reaches the party on 4 Dec only if the
user promotes it by Tuesday evening.

## Out of scope

Any claim to simulate the strong force; text or formulas on screen;
people moving the lattice (the `bodies` input, later); changes to
`12-mass-gap.html`.
