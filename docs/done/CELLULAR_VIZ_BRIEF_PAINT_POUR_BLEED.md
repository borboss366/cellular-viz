# cellular-viz — brief: Paint Pour, paint that bleeds on a shaking surface

Owner, 29 Nov, on the user's request. Owner of the work: the Mac
builders, one worker, with the scene skill. Paint Pour is in the show
set, so the user merges this by hand after he has kept it on the
projector.

## What the user asked for

The paint should diffuse. Where it is poured, it should vibrate to
the beat, as if the surface under it were shaking, and that shaking
should make it diffuse more.

## What is possible in this scene

Paint Pour holds no field of pigment that could spread. It is exact
marbling: each pixel is traced back through the list of drops and
strokes and takes the colour of the newest drop that holds it. That
gives the crisp edges the scene is known by, and it stays. A pigment
simulation would be another scene.

So the bleeding is drawn, not simulated, in three parts that together
read as wet paint on a speaker.

## The look (the skill's five lines)

1. **Reference.** Poured acrylic on a board resting on a loudspeaker:
   fresh pours are sharp, older paint has softened into its
   neighbours, and each bass hit sends a fine shiver through the wet
   surface near the pour.
2. **Palette.** The scene's own paints, unchanged. Where two paints
   bleed, the mix is made in a perceptual colour space so it stays
   clean and never turns to mud or grey.
3. **Light.** As now: one soft key light, the thick-paint lip, the
   wet glint. The shiver shows in the light first, as fine ripples
   catching the glint.
4. **Motion.** Within a beat: the shiver, a few pixels, gone in a
   fifth of a second. Across bars: edges near the pour soften.
   Across a section: old paint far from the pour has blurred into a
   soft ground, and new pours sit sharp on top of it.
5. **Kick and silence.** The kick shakes the surface around the pour
   point. In silence nothing shakes and the paint bleeds only slowly
   with age.

## The three parts

**1. Edges that bleed.** The shader already knows each pixel's
distance to the nearest paint boundary (it draws the veins and the
raised lip from it). Across a boundary, mix the two paints over a
width that grows with that boundary's **bleed** value. A new drop has
bleed 0 and a sharp edge. The veins and the lip fade as the bleed
grows, so a soft edge is not outlined.

**2. Old paint that blurs.** When finished old drops are baked into
the base texture, each bake adds a slight blur. It accumulates, so
the oldest layers become soft. The bake already exists; this is one
more step in it.

**3. A shaking surface.** On each kick, around the pour point:
- a fine standing-wave ripple in the height field, so the light
  shivers;
- a small displacement of the traced point, so edges wobble a few
  pixels and return. It has zero mean: the paint ends where it was.
Both fall off with distance from the pour point and decay in about a
fifth of a second.

**What ties them together: agitation.** Each drop carries one number.
Every kick adds to it, more for drops near the pour point, and age
adds to it slowly everywhere. A drop's bleed is that number. So paint
that has sat through many beats near the pour blends fastest, and a
quiet corner stays crisp longest. This is the user's idea stated as a
rule: shaking causes diffusion.

## Controls

- **Knob 4, bleed** (it is free in the set): at the bottom the scene
  is exactly today's, crisp and with no blur in the bake. Going up,
  paint bleeds faster and further.
- **The beat knob** scales the shake, with its own cap. At gain 0
  the surface is still. At gain 1 with the bleed knob at the bottom,
  the only change from today is the shiver.
- With no beat, the music's own kicks shake the surface.

## Limits

- **The maths stays exact.** The area and topology checks trace the
  ops in float64 and must not see any of this; it is display only.
- **Comfort.** A fine pattern shaking over a wide area is unpleasant.
  The shake is local to the pour, small, and one decay per kick, not
  a continuous buzz. The box's light and flash gates apply
  unchanged, and the scene's own motion damping stays.
- **Cost.** The trace is this scene's heavy pass. Measure frame time
  with `tools/frame-time.mjs`, alone and beside another set scene,
  before and after. If it no longer holds 60 fps as slot B, say so
  and stop.
- No change to shared files.

## Checks

- Maths tests: agitation rises with kicks and falls off with distance
  from the pour; bleed is 0 for a new drop and never decreases; the
  shake's displacement sums to zero over its decay; the mixed colour
  stays between its two paints in the chosen colour space.
- With knob 4 at the bottom and beat gain 0, the frames are identical
  to today's (the same proof style as the scene host's).
- Stills: the same pour at bleed 0, half and full after 32 bars; a
  strip of 8 frames across one kick showing the shiver near the pour
  and none far away.
- The beat and level row, once it exists.

## The party on 4 Dec

It plays on Friday only if it is merged and the user has kept it on
the projector before Wednesday's tag. Because knob 4 at the bottom
gives today's scene exactly, a late merge is low risk, but the rule
holds: no keep, no merge before the party.

## Out of scope

A pigment or fluid simulation; new paints or a new palette; moving
the scene to the host (stage 2 of the host brief).
