# 50 Paint Water (`50-paint-water`)

The scene's page (habit 1, `docs/AGENT_MAC_BUILDERS.md`). Dated; no track, artist or people's names.

## State

Pull request #634, open (27 Dec). A prototype on the scene host: `scene.html?s=50-paint-water`. Not in `set.json`
and not in the test set (no `testSet` opt-in: the user has not said that it may merge by itself). 24 Paint Pour is
untouched.

## Where it came from

Built on 26 Dec in a cloud session the user started, as "Paint Pour made again as a real fluid": paint poured into a
lit pool of water, marbling with the old paint, thinning, sinking and fading. That session's ask is not in the repo;
the five lines below are the ones its pull request carried. The Mac builders took the pull request over on 27 Dec
(strip, experiment file, frame times, review).

## The look: five lines (the skill's section 1)

1. **Reference.** Glossy acrylic poured into a tiled pool at night under one lamp.
2. **Palette.** Teal water (tile about `#4DA2AD` before light) as the ground. Four paint sets of five; the first is
   24's: `#C4121F`, `#4FD3E8`, `#F2D21F`, `#E8409A`, plus cream `#F6EFE2`. The others: reef, orchid, gold ink
   (`experiments/50-paint-water-math.mjs`, `PALETTES`).
3. **Light.** One warm lamp (glints, caustics on the floor, shadows of the paint and the stream) and one dim cool
   window in the reflections. Most of the frame is mid water; the highlights are the glints.
4. **Motion.** Beat: the pour gushes and a ring of waves leaves it. Bar: the paint changes, with a thin ring of another
   paint at the end of the bar. Four bars: the pour moves to a new place. Eight bars: the order of the paints changes.
5. **Kick and silence.** The kick moves paint and water, never the frame's brightness. With no beat the pour and the
   stirring go on, and the music's own kicks strike the waves.

Raw WebGL2, since it is a field (the skill's section 1a): a coarse velocity solver, 24's exact marbling step for every
source, a wave equation, caustics from the surface's curvature, a sunk-paint layer, one shaded pass, bloom, a final
pass. Paint is kept as optical density, so yellow and cyan mix to green.

## The choreography (from the code)

- **The pour** (`pourAt`): one place for four bars. Its first paint lands on the phrase's downbeat; it stops 3 beats
  before the next phrase, and the next stream starts falling so that it lands on that downbeat. A ring of waves
  marks each phrase. The place alternates sides.
- **The paint** (`paintAt`): one paint a bar; beats 1.5 to 1.75 a thin ring of the next paint; the bar's last half
  beat a ring of another. Every 8 bars the order starts from another paint.
- **The drops** (`dropAt`): on beats 2 and 4, each with its own place, size and paint; one in five is big.
- **The kick**: the pour gushes (more paint for a moment, so its rings move out) and a ring of waves leaves the pour.
  Its strength is the beat knob's gain times the beat weight.
- **No beat**: as the beat weight falls (the host fades it over a bar), the clock's kicks give way to the music's own
  kicks, each struck at one minus the weight. The pour, the drops and the stirring go on.

## Knobs and buttons

Every range has its middle as the look as built.

| range | 0 | 1 |
|---|---|---|
| beat | gain 0: the pour does not gush, no kick waves | gain 3: stronger gush and waves round the pour |
| pour (how much paint) | a quarter of the paint: thin trickle, the old paint in islands, mostly lit water | four times: wide flat sheets over the left half and the middle |
| fade (paint lasts) | 2.5 s: paint gone in seconds, clear water with cyan caustic rings | 160 s: the pool full of marbled bands |
| stir | none: concentric rings round where each drop landed | twice: bands drawn into long thin streaks |
| light (lamp and caustics) | lamp 0.35: glints and caustics faint, water darker | lamp 1.65: strong glints and caustics, cream near white |
| camera | from above (88°): the stream comes at the lens as a red wedge over the right third | low (34°): the far half goes to dark water, the paint near |
| intensity | exposure 0.6: darker, still with true darks | exposure 1.4: brighter, cream and yellow keep their bands |

Buttons: **splash** (seven drops thrown round one place), **next paints** (the next of the four sets), **rinse**
(the paint thins out within about 2 s).

Options: `renderScale` (default 0.75), `paintSize` (the paint grid's width, default 1536).

## Measures (27 Dec, on the Mac)

- Strip: `node tools/scene-strip.mjs 50-paint-water`, on a side branch:
  `strips/50-paint-water-634.jpg` on `mac/paint-water-strip`.
- Frame time, `node tools/frame-time.mjs --size 1920x1080`, 30 s after 10 s: alone p95 16.70 ms, 60 fps; beside 16
  Hodge Kaleidoscope and beside 24 Paint Pour (each its own Chrome) both scenes p95 16.70 ms, 0 frames over 17.5 ms,
  60 fps. Not heavy at the defaults.
- Beat light, `node tools/beat-light.mjs 50-paint-water`: one bar, largest gap 0.022 of white at beat 1.63 (the
  rule's limit 0.03), repeatable (control 0.000); folded over 8 bars 0.017, its swing gap 0.002; kick step +0.001.
- The box's light, flash and GPU rows: `qa/experiments/634.json`, run pending.

## His rulings

- 27 Dec, on the strip (all knob ends, camera 0's red wedge from above included): "looks great!" The look stays as it
  is.

## Rig comments

- None yet.
