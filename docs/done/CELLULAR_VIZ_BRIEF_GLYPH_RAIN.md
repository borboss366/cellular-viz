# cellular-viz — brief: 30 Glyph Rain (falling characters, with waves that break the picture)

Owner, 30 Nov, on the user's idea. Owner of the work: the Mac
builders, one worker, with the scene skill. A new scene on the scene
host, for the test set.

## What the user asked for

Characters falling down the screen in columns. The colour can
change; it is not only green. On top of it, wave pulses that beat
with the music, as if the picture were a surface that gets hit and
ripples, and at big moments breaks.

## Our own look

Falling characters are a common technique, and this scene is our own
take on it, not a copy of any film's or artist's version. The
characters, the colours, the layout and the name are ours. The
user's reference screenshots are not in the repo, and no code or
composition is taken from them.

## The look (the skill's five lines)

1. **Reference.** A wall of terminal text seen through a pane of
   water: columns of characters streaming down, and every bass hit
   sends a ripple across the pane that bends the text.
2. **Palette.** One hue at a time on true black, with a near-white
   head on each stream. Hues the scene moves through: amber
   `#ffb347`, cyan `#3fe0ff`, magenta `#ff4fa3`, green `#59ff8a`,
   violet `#9a7bff`. Accent: white `#f4fbff`, only on stream heads
   and the wavefront.
3. **Light.** The characters are the light. Heads are bright, tails
   fade over 10 to 25 cells to almost nothing. A faint glow around
   bright cells. Columns differ in brightness, so there is depth.
4. **Motion.** Within a beat: streams step down in time with the
   music, and a ripple crosses the frame. Across a bar: columns start
   and die, the density breathes. Across a section (16 bars): the hue
   changes, the character set may change, and the picture breaks
   once and re-forms.
5. **Kick and silence.** The kick starts one ring that spreads from
   a point and bends the text as it passes. With no beat, the music's
   own kicks start the rings. In silence the rain falls, calm, with
   no rings.

## The rain

- A grid of cells. At the capture size (960x540) a cell is about
  12x20 pixels, so about 80 columns by 27 rows; characters must stay
  readable as shapes on the wall. The density knob changes how many
  columns are running, not the cell size.
- Characters come from a texture drawn once at load from a system
  monospace font: no font files. Sets: digits and operators;
  brackets and punctuation; box-drawing lines; mathematical symbols
  (sums, integrals, Greek letters), which suit this project. One set
  at a time; a button steps through them.
- Each column has its own seeded speed, length and brightness.
  Characters in a stream change now and then.
- **Stepped in time.** Streams advance on divisions of the beat
  (the speed knob: one cell per quarter, eighth or sixteenth of a
  beat), so the fall is locked to the music without flashing.
- Highs make stream heads glint. The bass sets how many columns run.

## The waves

- **A ring per kick.** It starts at a seeded point (a different one
  each time, never the same twice in a row) and spreads across the
  frame in about a beat.
- **What the wavefront does** to the cells it passes: pushes them
  outward a little and lets them spring back (the text bends);
  swaps their characters; brightens them toward the accent; and
  splits the colour slightly at the edge. Behind the front the rain
  is as it was.
- **The beat knob** sets the strength, from none to strong, with a
  cap on how far a cell may move.
- **The first beat of a bar** sends a larger, slower ring.
- **The break, once per section** and on a button: the picture
  cracks into a few dozen shards along straight lines, the shards
  slip apart by a few cells and show the text at different offsets,
  then slide back together over a bar. One break, not a strobe.

## Controls

Knobs: beat (wave strength), speed (the beat division), density,
colour (picks the hue; at the top it cycles by section). Buttons:
break now; next character set.

## Limits

- Comfort: the wavefront is local and thin; the frame as a whole
  never brightens. The break moves shards by a capped distance and
  happens at most once per 8 bars. The box's light and flash gates
  apply unchanged.
- "Dark, never empty": at the lowest density a third of the columns
  still run.
- One pass for the grid plus the bloom chain. It must hold 60 fps as
  slot B beside another set scene; measure with
  `tools/frame-time.mjs`.
- No change to shared files.

## Checks

- Maths tests: the streams are the same for the same seed; a stream
  advances exactly one cell per chosen division; a ring's radius
  against time; no cell moves further than the cap; two rings in a
  row start at different points; the break's shards return exactly.
- Stills: a strip of 8 frames across one bar showing a ring crossing;
  one frame mid-break; each hue; both ends of each knob; no-beat.
- The scene host's contract as the other hosted scenes meet it.

## How it ships

On the scene host, with no page of its own: `scene.html?s=30-glyph-rain`.
The pull request opts into the test set (the skill, section 6), so
the box merges it after its PASS and the user auditions it. It
reaches the party on 4 Dec only if he promotes it by Tuesday
evening.

## Out of scope

Waves started by people (the `bodies` input, later); words or
readable messages in the rain; any second font or downloaded asset.
