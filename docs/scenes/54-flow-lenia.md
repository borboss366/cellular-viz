# 54 Flow Lenia (`54-flow-lenia`)

The scene's page (habit 1, `docs/AGENT_MAC_BUILDERS.md`). Dated; no track, artist, device or people's names.

## State

Issue #716 (29 Dec). Hosted raw-WebGL2 scene on the scene host: `scene.html?s=54-flow-lenia`, with `testSet` opt-in in
its `qa/experiments/` file. `experiments/05-flow-lenia.html` stays untouched.

## Where it came from

On 29 Dec, after reviewing 20 s clips of the old standalone pages, the user asked to keep Flow Lenia, turn it into a
set scene on the scene host, and rebuild its simulation and drawing in shaders. When the project's Section 1 proposal
("Glass Plankton") arrived, a 24-setting pre-shading sheet (`480x270` 3-species Flow-Lenia stepped 20 s / 1,200 steps
each at `1920x1080`, pushed to `clips/54-flow-lenia/` on `mac/lenia-flow-clips`) was rendered first. The user picked
settings **#5, #9, #11, #17 and #21**, approved 3–4 regional gathering gyres for the 16-bar drop, and approved the
rewritten five lines below before shading and build.

## The look: five lines (the skill's section 1)

1. **Reference.** Marine glass plankton under a dark-field microscope (`05-flow-lenia`'s mass-conserving organisms
   across a native 16:9 slide): translucent medusae, dividing cells, wriggling worms and ruffled lace lit from the side
   in deep water.
2. **Palette.** True black `#000000` water in clear gaps (`#02060c` in soft deep-water halos), three mass-conserving
   species in ice blue `#7fd4ff`, violet `#8a5cff` and sea green `#2fd6a0`, plus warm ember `#ff8a3c` strictly inside
   dense round nuclei.
3. **Light.** Side dark-field condenser light in linear HDR: mass is glass thickness whose slope gives the normal
   (clear jewel interiors, bright thin refracting rims, tight wet specular glints into a 5-level bloom chain, shoulder
   tone-map, sRGB and Hoskins dither), with out-of-focus deep creatures and shimmer-free Airy bokeh specks between
   colonies.
4. **Motion.** Beat: an expanding ring of current shoves and 3-lobe-dents passing creatures without creating or
   destroying mass. Bar: the ambient current turns 90° and the kick ring's origin steps to a new quadrant. Sixteen bars:
   the rule drifts smoothly round `#21 -> #17 -> #9 -> #5 -> #11` while 4 regional gyres gather colonies over 4 bars
   and spin them out into filaments on the section downbeat.
5. **Kick and silence.** Each kick launches one local mass-conserving current ring from that bar's spot, never
   whole-screen brightness. Below confidence 0.4 kicks fade to `audio-in`'s low-band onsets, and in silence the
   creatures divide and swim on their own.

Raw WebGL2, since it is a field (the skill's section 1a): three passes per simulation step on a `480x270` 16:9 torus
(`RGBA32F` persistent state, background warm-up stage and `48x27` mass-summary target; `RGBA16F` transient growth and
2-attachment `RGBA16F` + `RG16F` MRT flow targets; continuous-radius `25x25` `R32F` ring kernel), followed by a
linear-HDR dark-field glass pass at default `renderScale` 0.75 (`1440x810` at `1080p`), a 5-level soft-knee downsample /
9-tap tent upsample bloom chain, and a final tone-map, sRGB and Hoskins dither pass.

## Where the port differs from `05-flow-lenia.html` (and what was kept or left out)

- **Native 16:9 torus (`480x270` vs `05`'s `256x256` square).** `05-flow-lenia.html` runs on a 1:1 grid (which either
  pillarboxes or stretches under `?capture=1`). `54-flow-lenia` simulates natively on a `480x270` 16:9 torus so colonies
  swim edge-to-edge with circular rings and isotropic cell proportions.
- **Three coupled species and 2 s biological pre-warm.** `05`'s default `calm` preset (`mu 0.15, sigma 0.015, R 13`)
  seeds one scalar species in a `64x64` centre square that begins as raw noise. `54` runs three mass-conserving species
  in R, G and B (`#7fd4ff`, `#8a5cff`, `#2fd6a0`) with shared crowding pressure `alpha = clamp(A_tot^2, 0, 1)` so
  colonies press and wrap around one another without averaging to grey, pre-warmed 120 steps (2.0 s) across progressive
  3-step frames on `init` (output black until ready at ~0.67 s) and in a 1-step/frame background staging buffer on
  `reseed` / `nextSetting` so neither initial load nor button presses stall the shared GPU.
- **Dark-field glass optics vs `05`'s 5-stop sRGB ramp.** `05` maps scalar mass directly through a 5-stop colour ramp.
  `54` reconstructs smooth membranes with clamped Catmull-Rom cubic interpolation, derives a 3D surface normal from
  thickness slope, lights it from a grazing side condenser in linear light, confines `#ff8a3c` ember to wide dense
  nuclei (high peak and high ring average `U_tot`), and adds soft defocus deep plankton plus wide (`>= 3 px`) bokeh
  specks while keeping clear water gaps at `#000000` for haze-free slot crossfades.
- **Clock and music wiring.** `05` reads `clock.js` and `audio-in.js` as unwired stubs. `54` takes continuous time from
  `cameraClock`, scales beat terms only by `beatGain`, fades smoothly to `audio-in` low-band kick onsets below
  confidence 0.4, and runs four regional quadrant gyres across bars 12–16 / 0–2 of each 16-bar section (chosen instead
  of a single centre gyre so all four regions of the 16:9 wall stay populated).
- **Left out from Section 1 proposals.** Any beat-driven background glow or bloom-gain pulse (violates the 25 Dec
  beat-light rule) and sub-pixel `< 2 px` dark-field pinpoints (shimmer at fractional `renderScale`).

## The choreography (from the code)

- **Five approved rule settings** (`SETTINGS` in `experiments/54-flow-lenia-math.mjs`): `#21 ecosystem` (medusae +
  worms + cells, the default), `#17 shells` (nested glass shells), `#9 worms` (wriggling worms), `#5 mitotic` (mitotic
  droplets) and `#11 coils` (labyrinthine coils). `ruleAt` holds each setting steady for 55 % of its window, then
  interpolates `R`, `mu`, `sigma`, `dt`, `s` and cross-species coupling smoothly into the next while updating the
  continuous-radius `25x25` ring kernel without step jumps.
- **Kick current rings** (`barRingOrigin`, `FLOW_FS`): each kick launches an expanding zero-integral radial and 3-lobe
  curl current ring (`RING_LIFE = 0.62 s`) from an origin that steps to a new quadrant every bar. Mass is shoved and
  dented locally while total mass per species stays invariant.
- **Mass over time (round 3 & box fix of #727):** `wrapCell` wraps torus coordinates with branchless vector comparisons
  (`q + ivec2(lessThan(q, ivec2(0))) * s - ivec2(greaterThanEqual(q, s)) * s`) rather than signed integer `%` (whose
  result on negative operands is undefined in GLSL ES 3.00 §5.9 and lowered to unsigned modulo on the box, duplicating
  left/bottom-border mass by ~19–22 % over a 24 s run), and `buildSim` requires `RGBA32F` for persistent state. With
  defined torus wrap and `RGBA32F` state, the flow conserves mass and float reintegration loses only ~1.5e-7 of it per
  step (~0.02 % over 1,500 steps, ~3 % an hour at 60 steps/s).
- **Bar-turning current and condenser precession**: a gentle divergence-free ocean drift turns 90° every bar while the
  side condenser light precesses `+/- 0.38 rad` over 4 bars.
- **Sixteen-bar regional drop gyres** (`sectionGyres`): over bars 12–16 of each 16-bar section, four quadrant gyres
  gather nearby plankton inward; on the section downbeat (bars 0–2), reverse-pitch 4-lobe shear eddies spin the
  gathered colonies back out into ribbons and droplets. Scheduled gyres scale by `beatGain * beatWeight`.
- **No beat**: as `beatWeight` fades below confidence 0.4, scheduled section gyres fade to zero, clock kicks hand off to
  `energy.kick` onsets (`1 - w`), ambient current scales gently with `energy.level`, and in silence colonies drift and
  divide by themselves.

## Knobs and buttons

Every range has `0.5` as the look as built.

| range | 0 | 1 |
|---|---|---|
| beat | gain 0: no kick current rings and no scheduled section gyres | gain 3 (effective 2.2): strong local current rings denting passing colonies and full section gyres |
| species | 1 solo species simulated in channel 0 (`#7fd4ff`, `mu_0`, `sigma_0`, 0 cross-coupling, channels 1 & 2 folded into 0 with mass conserved), faint ember (`0.35`) | all 3 species (`#7fd4ff`, `#8a5cff`, `#2fd6a0`) with `+0.20` symbiotic cross-coupling and rich `#ff8a3c` nuclei (`1.75`) |
| drift | 0 cycles/bar: holds the current rule position without snapping back | 1 setting every 3 bars: brisk morphological metamorphosis round `#21 -> #17 -> #9 -> #5 -> #11` |
| current | `0.45x` simulation `dt` and 0 ambient drift current (still water) | `1.55x` simulation `dt` and strong (`1.05`) bar-turning ocean current |
| glass | soft satin membranes (`0.38x` rim scatter and wet glint) | crisp high-refraction dark-field rims and bright wet specular glints (`1.75x`) |
| deep | pure `#000000` water outside colonies (no deep-water bokeh or specks) | rich multi-plane microscope column (`2.1x` soft out-of-focus deep plankton and Airy specks, capped below haze) |
| intensity | exposure `0.6`: darker jewel tones, true blacks preserved | exposure `1.4`: brighter glass rims held below clip by the hue-preserving shoulder |

Buttons: **current ring** (`Z`, fires a local current ring at a fresh spot), **next setting** (`X`, steps through
`#21 -> #17 -> #9 -> #5 -> #11` and warms the new slide in the background while keeping the live slide swimming),
**regional gyres** (`C`, triggers a 4.5 s 4-gyre gather and filament release), **reseed slide** (`V`, warms a fresh
deterministic salt of the current setting in the background and swaps it in when ready).

Gesture: **stir** (pointer drag pushes local finger velocity into `FLOW_FS`, with mass conserved by reintegration
tracking; a tap launches a current ring at the tap point).

Options: `seed` (default `1`), `renderScale` (default `0.75`), `setting` (default `'ecosystem'`), `warmSteps` (default
`120`).

## The look loop

- `sheet` — Rendered the 24-setting 20 s pre-shading sheet at `1920x1080` (`clips/54-flow-lenia/` on
  `mac/lenia-flow-clips`) before writing shading; the user picked `#5, #9, #11, #17, #21` and 4 regional gyres.
- `loop` (Round 1 -> Round 2) — Round 1's strip showed sharp 5-tap background ghost copies in `deepColumn`, `1.5 px`
  specks prone to shimmer at fractional render scale, and omnidirectional rim scatter washing green and violet rims
  toward white. Replaced background taps with a 7-tap wide hex-disc filter over `uGrowth.a` (`U_tot`, already `25x25`
  ring-convolved) so deep creatures read as soft microscope bokeh, widened specks to `>= 3 px` Airy discs, made side
  condenser rim lighting directional (`side1 * sqrt(side1)`), and tightened the wet glint exponent to `78`.
- `loop` (Round 2 -> Round 3) — Round 2's strip showed `#ff8a3c` ember bleeding into narrow sea-green worm ridges where
  local peak mass exceeded `0.48`, and subtle kick-ring denting at default beat gain. Raised the `U_tot` nucleus gate
  to `smoothstep(0.18, 0.34, gr.a)` so ember lights strictly inside wide round medusa nuclei, and raised `RING_PUSH`
  from `2.45` to `3.45` while verifying `beat-light` stayed at `0.002`.
- `own` — Removed an unused `RGBA8` display-target fallback in `resize` so incomplete float framebuffers fail loudly
  and atomically preserve live targets.
- `review` (PR #727 round 1) — Made `species = 0` truly simulate one species (`cross = 0`, `mu/sigma` collapsed to
  species 0, channels 1 & 2 folded into channel 0 with mass-conserving live `1 <-> 2 <-> 3` remap), scaled scheduled
  16-bar gyres by `beatWeight` so no-beat mode drifts without gyres, held `driftPos` when `drift` is turned to `0`,
  spread the 120-step pre-warm across frames (3/frame on boot, 1/frame in a background stage on `V` / `X`) to eliminate
  360 ms single-frame stalls, narrowed MRT attachment 1 to `RG16F`, and added explicit GPU mass-conservation gates.
- `review` (PR #727 round 2) — Added `+/- 0.025` hysteresis (> 3 7-bit MIDI steps) on `species` count thresholds (`0.17`
  and `0.34`) so resting on a threshold cannot flicker `REMAP_FS`, and added `?startBar=12` (`gyre`, `g0`, `nobeat`)
  `gyrePeak` and full-gyre `massDrift` gates in `qa/experiments/727.json`.
- `box` (PR #727 `viz-727-1` diagnosis & fix, 30 Dec) — Fixed three box findings without dimming or loosening gates:
  (1) `massDrift` (`0.187` on `g1`, `0.215` on `g0` on the box vs `0.0001` on the Mac): replaced undefined negative
  signed `%` in `wrapCell` (GLSL ES 3.00 §5.9) with branchless add/subtract and removed the `RGBA16F` state fallback
  (`1,500`-step `massDrift`: `0.204–0.235` under unsigned-`%` reproduction -> `0.0002`);
  (2) `1440p` GPU `p95` (`7.15 ms` vs `7.00 ms` limit on the box): computed clamped Catmull-Rom `st` and its analytical
  $C^1$ thickness derivatives from a single `4x4` (`16`-texel) `uState` patch instead of 5 `cubicState` calls (`80 -> 16`
  `RGBA32F` fetches/pixel) and enabled hardware `LINEAR` + `REPEAT` filtering on `RGBA16F` `uGrowth` (`32 -> 8` fetches
  in `DRAW_FS`), cutting `2560x1440` `gl.finish()` frame time on the Mac from `p50 11.40 / p95 12.20 / p99 12.70 ms`
  down to `p50 2.80 / p95 3.00 / p99 3.00 ms` (`-75 %`, mean luminance `16.171 % -> 16.177 %`, pixel MAE `1.33 / 255`);
  (3) `g1@1080p` `fps.p05 = 15.02` (`frameMs.p95 = 66.6 ms`): removed the 8-frame synchronous `toDataURL` debug probe
  (`screenshotAtFrame: [360..465]`) that landed inside cold-compiled `g1`'s measured window while finishing during
  warm-up on `g0..intensity1` (`20 s` real-time `g1@1080p` on the Mac: `fps 60.00`, `fps.p05 59.52`, `p95 16.8 ms`,
  `massDrift 0.000163`; `g0@1080p`: `fps 60.00`, `fps.p05 59.88`, `p95 16.7 ms`, `massDrift 0.000165`).
- **What is still imperfect.** Where two or three species press tightly against one another inside a shared colony,
  Catmull-Rom membrane slopes can produce thin double-ridged inner creases at triple junctions, and on the `480x270`
  simulation grid the finest cilia tips still quantize slightly into cell-sized beads when viewed close up at `1080p`.

## Measures (30 Dec, on the Mac)

- Strip: `node tools/scene-strip.mjs 54-flow-lenia` (26 frames, 0 problems, brightest luma `224..242`), pushed to
  `clips/54-flow-lenia/strip-round1-half.jpg` and `clips/54-flow-lenia/strip-round1-quarter.jpg` on
  `mac/lenia-flow-clips`.
- Side-by-side & solo 20 s clips (seed 1, 120 bpm stepped clock): `clips/54-flow-lenia/05-vs-54.mp4`,
  `clips/54-flow-lenia/05-vs-54.jpg` and `clips/54-flow-lenia/54-flow-lenia.mp4` on `mac/lenia-flow-clips`.
- Frame time, `node tools/frame-time.mjs --seconds 20 --warmup 6 --size 1920x1080`:
  - Alone (`scene.html?s=54-flow-lenia&clock=metronome&audio=clock&capture=1`): p50 `16.70 ms`, p95 `16.70 ms`, p99
    `16.80 ms`, `0` of `1201` frames over `17.5 ms` (`0.0 %`), `60.0 fps`, `__qa.errors 0`.
  - Beside `16-hodge-kaleidoscope` (`scene.html?s=16-hodge-kaleidoscope&clock=metronome&audio=clock&capture=1`, each
    its own Chrome at `1920x1080`): `54-flow-lenia` p50 `16.70 ms`, p95 `16.80 ms`, p99 `16.80 ms`, `0` of `1200`
    frames over `17.5 ms` (`0.0 %`), `60.0 fps`; `16-hodge-kaleidoscope` p95 `16.70 ms`, `0` frames over `17.5 ms`,
    `60.0 fps`.
  - Wall-clock `gl.finish()` probe (`1920x1080`): first frame `29.6 ms`, boot warm avg `9.70 ms`, normal frames
    `7.94 ms`, frame after `reseed` (`V`) `16.4 ms` (stage avg `13.45 ms`), frame after `nextSetting` (`X`) `18.0 ms`
    (stage avg `13.37 ms`).
- Beat light, `node tools/beat-light.mjs 54-flow-lenia`: one-bar largest gap `0.002` of white at beat `1.00` (limit
  `0.030`), repeatable (`control 0.000`), display luma `Y'` one-bar gap `0.003`, folded 8-bar gap `0.001`, folded
  swing gap `0.000`, kick step `-0.000`, kick + snare step `+0.000`, mean `L` on `0.088` / off `0.089`.
- The box's light, flash and GPU rows: `qa/experiments/727.json`, run pending.

## His rulings

- 29 Dec, on 20 s clips of the old pages: "particle and flow are fine to keep. LEt's do them", "yes turn to set", "also
  shaders for the flow and particle lenia and lets rebuild it using carbon".
- 29 Dec, on Section 1 ("Glass Plankton") and the 24-setting 20 s sheet: approved the rewritten five lines, picked
  settings **#5, #9, #11, #17, #21** ("agree with your pick"), and ruled that 3–4 regional gyres for the drop is OK.

## Rig comments

- None yet.
