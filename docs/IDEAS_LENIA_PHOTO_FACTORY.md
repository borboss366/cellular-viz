# Ideas: Flow Lenia, Particle Lenia and two Photo Factories

Claude, 29 Dec, at the user's ask ("add your ideas for all - lenia 1
and 2 and photo factories"). For #716 and #515. **Proposals: the user
has not ruled on any of them.** They feed the looks the builders write
first; his own words win over this page. Nothing here was prototyped.
Costs marked "to measure" are guesses.

His asks, 29 Dec: Flow Lenia and Particle Lenia with shaders, rebuilt
with Carbon; a cartoonish Photo Factory "similar to the sushi factory -
with two conveyors" for photos and videos; a second one, "something
gorgeous with shaders".

The four are kept far apart on purpose: soft cold glass, hard warm
jewels, a comic, a dark liquid.

---

## 1. Flow Lenia: "Glass Plankton"

**What is wrong today** (clip on `mac/703-stills`): one small flat blue
disc in the middle, the rest black. The guest DJ already named Lenia
for too much black.

1. **Reference.** Plankton under a dark-field microscope: glass
   animals, lit from the side, in deep water.
2. **Palette.** Black water `#02060c`. Three species: ice blue
   `#7fd4ff`, violet `#8a5cff`, sea green `#2fd6a0`. Accent, only in
   the nuclei: ember `#ff8a3c`.
3. **Light.** The mass is the thickness of the glass. Its slope gives
   a normal: bright thin rims, clear bodies, a small glint. Water in
   between carries faint drifting specks and soft out-of-focus
   creatures, so no part of the wall is empty.
4. **Motion.** Beat: a push. Bar: the current turns. 16 bars: the rule
   itself drifts, so round cells become worms, then lace, then cells.
5. **Kick and silence.** A kick sends one ring of current from one
   place, and the creatures it passes are shoved and dent. The place
   moves each bar. No beat: they drift and divide by themselves.

**The big moment (a drop).** All three species are pulled into one huge
animal over four bars, then it bursts back into hundreds.

**Why this rule suits us.** Mass is only moved, never made or lost. So
the picture cannot fill up or die, and the total light stays about
level by itself, which is what the no-whole-screen-flash rule wants.

**Building it**
- A native 16:9 grid, about 480 x 270, not the page's square one.
- Three species in the red, green and blue channels: one ring pass
  reads all three. They share one crowding pressure, so they press
  against each other and do not mix to grey.
- Drift the rule slowly and only between settings known to be good.
  The page's header says no settings with stable gliders are known. So
  the first delivery is **a sheet of about 24 settings, 20 s in, for
  the user to pick from**, before any glass shading.
- The ring pass is the cost (radius 13 is about 530 reads a cell). To
  measure; first saving is a smaller radius, not a smaller picture.

**Controls.** Species (one to three), how restless the rule is, current.

**Other looks considered.** Liquid chrome (close to 51 Liquid Face);
ink on paper (a bright page, hard to fade over).

---

## 2. Particle Lenia: "Living Rosette"

**What is good today.** The wheel with its spokes is already a
beautiful shape, and nobody drew it. Keep it. What is missing is
material, size and company: it is 200 white dots with a green haze.

1. **Reference.** A rose window made of glass beads and gold wire,
   that is alive.
2. **Palette.** Black, gold wire `#d9a441`, ruby `#c2183c`, amber
   `#ff9d2e`. Accent: turquoise `#38e0d0`, only on beads that move
   fast.
3. **Light.** Each bead is a small glass ball with a lit side and a
   glint. The field between beads becomes thin gold threads. Far out,
   the field's faint rings go on to the edges of the wall, as ripples
   round a stone.
4. **Motion.** Beat: the rosette opens. Bar: it turns by one spoke.
   16 bars: the setting changes and the beads walk to a new figure.
5. **Kick and silence.** A kick starts a wave of repulsion in the
   middle; it runs outward, and each ring of beads steps out and back
   as it passes. A snare runs a light along one spoke. No beat: it
   breathes slowly and turns.

**The big moment.** The rosette bursts, the beads cross the whole wall,
and they find a different figure by themselves in about four bars.

**Company.** One large rosette in the middle and four to six small ones
round it. The rule only reaches a few units, so separate groups live
separate lives; when two drift close, they join.

**Building it**
- The figures are the user's own four picks from October: `small-ring`,
  `dense`, `loose`, `hard-rep`. No new search needed.
- Move the maths from the processor to a shader: positions in a float
  texture, one pass a step. About 2,000 beads, each against each, is
  4 million pairs a step. To measure at 5 steps a frame.
- Draw the field by adding a soft ring per bead into a half-size float
  target, not by looping over all beads in every pixel.
- "Turns by one spoke" is the camera or the drawing, not a force.
- Keep a fixed seed and a warm-up, so it shows a formed rosette in its
  first second in a slot.

**Controls.** Figure (the four), how far it opens, number of rosettes.

**Other looks considered.** 50,000 particles as dust (needs a neighbour
grid, and loses the figure, which is the point of this scene).

---

## 3. Photo Factory, cartoon: "The Night Shift"

33 Sushi Factory's sister: same side view, same dark steel and neon
strips, so the two belong together in a set.

**Two belts, two products.**

| | Upper belt: photos | Lower belt: videos |
|---|---|---|
| What rides on it | a white-edged print | a loop of film strip with real frames in its windows |
| Steps on | beats 1 and 3 | beats 2 and 4 |
| Neon | amber `#ffb030` | cyan `#4fd3e8` |

The belts answer each other, so the beat is visible in the factory
itself.

**Photo machines, each using the real picture**
- **The slicer** cuts the print into five strips that ride separately.
- **The bath.** A strip goes in grey and comes out in colour, dripping.
- **The inspector.** A huge eye behind a magnifier stares at one very
  ordinary patch, blinks twice, stamps "OK".
- **The joiner** glues the strips in the wrong order. Everybody stops
  for one beat and looks. It shakes the print, and it is right.

**Video machines**
- **The mangle** squeezes the film out flat, a frame on every kick.
- **The hamster** runs in a wheel that turns the reel, faster as the
  music does.
- **The scissors** snip one frame out; it tries to climb back in.
- **The test lamp** throws the running video on a small sheet.

**The ending.** Both belts meet at one press. It opens and the finished
picture flies to the centre: a photo, then a video, in turn. It hangs
for 4 bars, as sent, with its line of text, then goes to the wall of
small prints. All belts slow down and the workers turn to look at it.
That is the best joke here: the whole factory admires your photo.

**Workers.** The user's own octopus from 34 as the foreman, one stamp
in every arm. If it does not carry over easily, plain gloves on
levers.

**Kick and silence.** Machines strike on the kick; dust and drops fly;
the neon stays level. No beat: the belts crawl, the foreman yawns.

**Building it**
- three.js, flat side-on camera, simple toon shading, pictures as
  textures on real pieces (the skill's rule for objects).
- Videos first run from a **made test clip**. That pulls one part of
  the brief's steps 14 and 15 forward; videos from guests stay there.
- Only one video plays at a time. The strips on the belt carry stills
  taken from it.
- One machine a pull request, as the brief says. First look: both
  belts, the slicer, the joiner, the press.

---

## 4. Photo Factory, gorgeous: "The Darkroom"

No machines. The wall is a tray of dark liquid, and the pictures
develop out of it.

1. **Reference.** A print coming up in the developer tray, under a red
   safelight, filmed very close.
2. **Palette.** Black liquid, safelight `#c81e1e` as a dim edge light,
   amber `#ffb46a` for glints. All other colour comes from the photo.
3. **Light.** One low lamp across the surface: long thin glints on the
   ripples, caustics on the tray's floor, deep black between.
4. **Motion.** Beat: a drop falls. Bar: pigment currents turn. Each 8
   bars: one picture's whole life.
5. **Kick and silence.** On the kick a drop lands beside the picture;
   its ring bends the light around the print, never across the print
   while it holds. No beat: slow swell, a drop now and then.

**One picture's life (8 bars)**
- **Bars 1-2.** Threads of colour rise and swirl. You cannot tell yet
  what it is. The dark parts come first, as in a real tray.
- **Bar 3.** The currents fold together and lock into the picture, on
  the downbeat.
- **Bars 4-7.** It holds, sharp, true colours, the line of text under
  it. A video starts to play here, under a thin film of clear water.
- **Bar 8.** It lets go. The colours pour off, and **that pigment makes
  the next picture**.

This last point is the idea of the scene: every guest is painted from
the guest before. Over a night, one river of colour runs through
everybody.

**Building it**
- Raw WebGL2, a field. Start from 50 Paint Water: it has the fluid, the
  waves and the caustics, and it stores paint as density, so colours
  mix like paint and not like light.
- The exact landing: keep a displacement for each pixel and run it to
  zero. At zero the picture is the original, pixel for pixel.
- The river: the leaving picture's colours are blurred into the paint
  layer, and the next one's threads start in those colours and slide to
  their own.
- The brief's rules hold: no distortion, colour change or flash while it
  holds; at most 60 % of the height; peak light limited.

**Controls.** Hold time, how wild the currents are, drops.

**Other looks considered.** The photo as 200,000 grains of light
gathering out of a spiral: safe and pretty, but much seen. A good
second mode later.

---

## What the two factories share

- Both read the same list (`docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md`,
  "The seams"). So step 1, the list and the made test pictures plus one
  made test clip, is done once, first.
- Guests' pictures stay out of the repo, off the box and away from
  every agent, on any model. Building uses made pictures only.
- Phones, approval and the QR code come after both look right.

## Order I would take

1. **Living Rosette**: the shape is already good and the figures are
   picked.
2. **The factories' step 1**, small, beside it.
3. **Glass Plankton's sheet of 24 settings**, for his pick; shading
   after.
4. **The Darkroom**, then **The Night Shift**. The Darkroom starts from
   existing code; the comic one is many small pieces and can grow one
   machine at a time.

Before code, each gets its five lines agreed with him, as the skill
says.
