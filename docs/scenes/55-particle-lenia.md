# 55 Particle Lenia (`55-particle-lenia`, "Living Rosette")

The scene's page (habit 1, `docs/AGENT_MAC_BUILDERS.md`). Dated 29 Dec; no track, artist, people's or device names.

## State

Branch `mac/lenia-particle` for #716 (29 Dec): `experiments/07-particle-lenia.html` rebuilt on the scene host as `scene.html?s=55-particle-lenia`, in raw WebGL2 GPU shaders under the approved "Living Rosette" direction, with a `testSet` opt-in in its experiment file. `experiments/07-particle-lenia.html` is untouched.

## Where it came from

- 29 Dec, after 20 s clips of the five Lenia pages (`clips/703/` on `mac/703-stills`, #703 item 3): "particle and flow are fine to keep. LEt's do them", "yes turn to set", and "also shaders for the flow and particle lenia and lets rebuild it using carbon".
- 29 Dec, project ideas (`docs/IDEAS_LENIA_PHOTO_FACTORY.md`, section 2, "Living Rosette"): keeping Flow Lenia ("soft cold glass") and Particle Lenia ("hard warm jewels: Living Rosette") visually distinct, using the user's four October swipe-run figures (`small-ring`, `hard-rep`, `dense`, `loose`). The user accepted the direction ("Both yes") and approved the 1080p look still ("particle also").

## The look: five lines (`.claude/skills/webgl-scene/SKILL.md`, section 1)

1. **Reference.** A living cathedral rose window of 3D glass beads and spun gold wire, self-organised by Particle Lenia's four October figures (`small-ring`, `hard-rep`, `dense`, `loose`)—one grand central 16-spoked rosette flanked by smaller 7-spoked satellite medallions across the 16:9 wall.
2. **Palette.** True black `#000000` ground (deep warm obsidian `#060305` strictly inside active rosette basins); spun gold wire `#D9A441`, deep stained-glass ruby `#C2183C` and warm amber `#FF9D2E` across settled glass beads; electric turquoise `#38E0D0` accent strictly on fast-moving beads.
3. **Light.** Upper-left key light giving each bead a 3D glass sphere normal with a lit hemisphere, lower-right internal refracted caustic crescent, gold Fresnel bezel and a pinpoint linear-HDR specular glint fed into a soft-knee Dual-Kawase bloom chain; `fwidth`-antialiased metallic gold-wire leading between beads, and faint concentric golden stone-ripples reaching the 16:9 edges.
4. **Motion at three scales.** Beat: a repulsion wave opens the rosette rings outward and back. Bar: the view turns smoothly in place by one spoke (view transform on `cameraClock`, zero force, zero clock-jump snap). Section (16 bars): parameters morph smoothly over 2 bars (`8` beats) to the next October figure and the glass beads walk organically into the new shape.
5. **Kick and silence.** Kick starts a radial repulsion wave from the heart (each ring of beads steps outward and back while inner beads surge turquoise `#38E0D0`), and snare runs a highlight outward along one spoke—keeping whole-frame mean luminance flat. In silence and no-beat mode (fading to audio energy envelopes below confidence 0.4), the rosettes breathe slowly and turn.

## What was taken from "Living Rosette" and what was bounded

- **Taken:**
  - Warm-jewel rose-window palette (`#000000`, gold wire `#D9A441`, ruby `#C2183C`, amber `#FF9D2E`, turquoise `#38E0D0` accent on fast beads), mixed in Oklab in linear light.
  - 3D glass-ball optics per bead (upper-left diffuse hemisphere, internal lower-right caustic focus, gold Fresnel rim, sharp HDR specular glint) + metallic gold-wire leading threads + concentric outer stone-ripples reaching the 16:9 edges.
  - Company: 1 grand central rosette (`200` beads) flanked by 4 smaller satellite rosettes (`4 × 64` beads, `N = 456` total) by default (`rosettes = 0.5`), adjustable from 1 solo central rosette (`N = 200` at `rosettes = 0`) up to 1 + 6 rosettes (`N = 584` at `rosettes = 1`).
  - The user's four October figures (`small-ring`, `hard-rep`, `dense`, `loose`), density-matched to a fixed bead pool so every 16 bars the existing beads walk smoothly into the next figure without respawning.
  - One-spoke-per-bar turn implemented purely in view coordinates (zero artificial physics torque) around each rosette's live 4-pass compact quartic `(1 - d² / cut²)⁴` consensus cluster axle (`PIVOT_FS`, packed 2 bead pivots per `RGBA32F` texel, pipelined 1 pass per stepped frame on GPU, and writing each bead's incrementally slewed view offset as its second WebGL2 MRT attachment with a `4 s` relaxation toward `(I - R(ang)) · piv_i` and zero extra render pass; isolated 4-satellite spread `<= 1.7e-3` on `small-ring` and `< 5e-5` on `hard-rep` / `dense` / `loose`, 6-satellite `<= 1.9e-3` and `<= 0.75` on `loose`, joined rosettes `< 1e-6`), so steady spoke turns keep their rate (trailing slow pivot drift over `4 s`), wing medallions stay framed on 16:9, joined rosettes turn together as one unified wheel without sliding on merge, and `burst` (`Z`) scatters smoothly without flipping near bar 8 (`ang = π`).
  - Physical kick radial repulsion wave starting in each rosette's heart and propagating outward ring by ring (`SIM_FS`), snare single-spoke travelling glint, zero-mean Hoskins hi-hat twinkle, `RGBA32F` GPU pair pass, additive `RGBA16F` potential splatting, seeded `WARM_STEPS = 240` GPU warm-up at `init`, and per-rosette scatter, swirl and outer-halo gather-and-reform on the `burst` (`Z`) button.
- **Bounded / left out, and why:**
  1. **Bead count bounded to `N = 456` default (`1 + 4` rosettes) / `N = 584` max (`1 + 6` rosettes) instead of `2,000`:** WebGL2 `TIME_ELAPSED_EXT` measurements on the Mac showed `N = 2,000` takes `2.18 ms` p50 / `2.55 ms` p95 in the pair loop alone and `4.37 ms` p50 / `5.20 ms` p95 with wide splats before field, beads and bloom—leaving too little headroom under the box's `7.0 ms` p95 1440p solo GPU gate (and two-scene stage playback). At `N = 456` (`1 + 4` rosettes, `renderScale = 0.75`), the entire pipeline runs in `2.63 ms` p50 / `4.41 ms` p95 at `1920×1080` and `3.28 ms` p50 / `5.30 ms` p95 at `2560×1440` (3-run median), and every bead remains `16–34 px` wide at 1080p so its 3D glass hemisphere, caustic crescent and specular glint read across a room rather than shrinking to dots.
  2. **Burst scatter kept on the `burst` action button rather than automatic clock drops:** automatic 16-bar transitions walk smoothly between the four October figures over 2 bars so no automatic transition sweeps bright beads fast enough to spike a 10° window's 100 ms luminance rise (`<= 0.25`), while the VJ triggers each rosette's scatter, swirl and outer-halo gather-and-reform at will with `burst` (`Z`).
  3. **Differences from `07-particle-lenia.html`:** native isotropic 16:9 multi-rosette framing (`07` was built for a `1:1` square without `uAspect`), warm jewel glass + gold wire aesthetic in linear HDR with Dual-Kawase soft-knee bloom and `±0.5/255` dithering (`07` used an `RGBA8` `256×256` field and flat `gl.POINTS`), deterministic seeding + warm-up at `init` (`07` seeded via `Math.random()`, so in `clips/55/side-by-side.mp4` `07`'s half is unseeded while `55` runs `seed = 1` on the shared 120 bpm stepped clock), and localised beat/snare responses replacing `07`'s `col *= 1.0 + 0.5 * uFlash` whole-frame multiplier (per the 25 Dec whole-screen brightness rule).

## Knobs, buttons, gesture and options

Every range has `0.5` as the default look.

| range | 0 | 1 |
|---|---|---|
| `beat` | `beatGain = 0`: no kick repulsion wave, snare spoke glint or hat twinkle; rosettes turn and walk calmly | `beatGain = 3`: strong radial ring breathing, turquoise inner surges and vivid spoke glints (capped) |
| `open` | tight jewel medallion (`rep × 0.62`, `muG × 1.15`: compact multi-layered ruby-gold arches) | wide cathedral tracery (`rep × 1.50`, `muG × 0.90`: airy open lancet windows) |
| `rosettes` | `1` grand solo central rosette (`N = 200` beads, framed large in the centre) | `7` rosettes: `1` central + `6` wing medallions (`N = 584` beads across the 16:9 wall) |
| `pace` | `0.45×` walk & turn rate: poised, meditative jewel turn | `2.0×` walk & turn rate: lively bead flow with richer turquoise `#38E0D0` fast accents |
| `wire` | `0.45×` gold wire & ripples: dark velvet ground, emphasis on pure 3D glass marbles | `1.65×` gold wire & ripples: gleaming gilded leading, ruby stained glass and outer stone-ripples |
| `zoom` | `1.28×` half-height: wide cathedral view with concentric gold ripples | `0.78×` half-height: close-up into the central rosette's glass beads and gold wire |
| `intensity` | exposure `0.6`: subdued dark-room jewel glow, true blacks preserved | exposure `1.4`: luminous beads and rich gold filigree, rolled off smoothly below clip |

Buttons (`TRIGGERS`): **`burst`** (`Z`, scatters each rosette's beads into a swirling cloud with outer-halo gather and steps to the next October figure so they reform into it), **`figure`** (`X`, walks smoothly to the next of `small-ring`, `hard-rep`, `dense`, `loose`), **`reseed`** (`C`, fresh deterministic constellation warmed at once).

Gesture (`GESTURES`): **`stir`** — dragging on the stage monitor stirs glass beads under the cursor and can push neighbouring rosettes close enough to join.

Options (`DETAIL` / `HOST.detail`): `renderScale` (`0.25..1`, default `0.75`), `figure` (`auto` default — walks all four every 16 bars — or pinned `small-ring`, `hard-rep`, `dense`, `loose`), `seed` (`1..1e6`, default `1`).

## Look loop and change log (`.claude/skills/webgl-scene/SKILL.md`, section 5)

- **Prototype still rounds** (`own` + `sheet`): built initial Living Rosette GPU shaders (`RGBA32F` pair sim, `480×270` `RGBA16F` potential splat, `160×90` far-ripple field, 3D glass sphere beads, metallic gold-wire `fwidth` contours, 5-level bloom, shoulder tone map, Hoskins dither). First 1080p capture showed warming inactive satellites `[4..5]` overlapped `[0..3]` and full-screen view rotation swung 16:9 wing satellites off top/bottom; fixed by warming active satellites only, rotating each wing medallion in place around its 16:9 anchor, replacing oscillating far splats with a smooth monotonic distance potential `D(x) = sum exp(-r / 4.4)`, and raising the turquoise speed threshold so `#38E0D0` stays a ~15% fast-bead accent while ~85% of beads gleam ruby, gold and amber. Still approved by the user ("particle also").
- **Strip round 1** (`loop`): `node tools/scene-strip.mjs 55-particle-lenia` — all 26 frames lit (`brightest luma 233..250`), `beat-light` one-bar gap `0.006`. Strip inspection of the knob ends spotted two geometric crowding issues: at `rosettes = 1` (`6` satellites), equatorial anchors `(±22.6, 0)` sat within `2.4` units gap (`< cut 5.8`) of `(±17.8, ±7.1)` and merged into left/right bands; at `open = 1` (`repScale = 1.72`), the expanded central wheel grazed the upper-left satellite.
- **Strip round 2** (`loop`): separated the 6-satellite crown to `(±14.4, ±9.9)` and `(±24.0, 0.0)` (`>= 7.5` units clear gap between every pair, `> cut 5.8`), widened 4-satellite wing anchors to `(±19.2, ±7.4)` / `(±18.4, ∓7.6)`, and set `open = 1` to `repScale = 1.50` with a gentle `stageHalfHeight` growth factor so both `rosettes = 1` and `open = 1` keep crisp, well-framed rosettes.
- **What still looks imperfect in stills:** stills cannot show the clockwork spoke rotation of each rosette around its live consensus axle (or two joined rosettes turning as one), the physical outward ring-by-ring propagation of the kick repulsion wave, the outward travel of the snare's single-spoke glint, or the 2-bar walk from one October figure into the next at bar 16.

## Measures (29 Dec, on the Mac)

- GPU cost (`node qa/runner/test/particle-lenia55-values.test.mjs --gpu-timers`, `EXT_disjoint_timer_query_webgl2` one query per `requestAnimationFrame` callback on an isolated 1:1 viewport, `renderScale = 0.75`, 4 substeps/frame + 1 pipelined packed consensus-pivot & 4 s view-offset MRT pass/frame in `PIVOT_FS`, 3 runs):
  - `1920×1080` (`1440×810` internal): `N = 200` (`rosettes = 0`) median full frame p50 `2.00 ms` / p95 `3.09 ms` / p99 `3.60 ms` (3 runs p95: `3.81, 3.07, 3.09 ms`; stages p50/p95: `sim` `1.20/2.41`, `piv` `0.11/0.97`, `pot` `0.18/0.35`, `shade` `0.42/0.78`, `bloomFinal` `1.07/1.54 ms`); `N = 456` (`rosettes = 0.5`, default `1 + 4` rosettes) median full frame p50 `2.63 ms` / p95 `4.41 ms` / p99 `4.55 ms` (3 runs p95: `4.49, 4.41, 4.16 ms`; stages p50/p95: `sim` `1.42/2.42`, `piv` `1.06/2.33`, `pot` `0.24/0.46`, `shade` `0.49/0.91`, `bloomFinal` `1.11/1.67 ms`); `N = 584` (`rosettes = 1.0`, `1 + 6` rosettes) median full frame p50 `2.99 ms` / p95 `5.07 ms` / p99 `5.15 ms` (3 runs p95: `5.48, 5.07, 4.91 ms`; stages p50/p95: `sim` `1.67/2.94`, `piv` `1.25/2.93`, `pot` `0.28/0.57`, `shade` `0.53/1.02`, `bloomFinal` `1.14/1.79 ms`).
  - `2560×1440` (`1920×1080` internal; box solo GPU gate: p95 `<= 7.0 ms`, p99 `<= 9.0 ms`): `N = 200` median full frame p50 `2.70 ms` / p95 `3.97 ms` / p99 `4.04 ms` (3 runs p95: `4.25, 3.97, 3.90 ms`; stages p50/p95: `sim` `0.96/1.57`, `piv` `0.51/1.25`, `pot` `0.18/0.33`, `shade` `0.53/1.12`, `bloomFinal` `1.56/2.33 ms`); `N = 456` (default) median full frame p50 `3.28 ms` / p95 `5.30 ms` / p99 `5.54 ms` (3 runs p95: `5.51, 5.30, 4.82 ms`; stages p50/p95: `sim` `1.37/2.65`, `piv` `1.07/2.36`, `pot` `0.22/0.47`, `shade` `0.67/1.26`, `bloomFinal` `1.61/2.40 ms`); `N = 584` (max) median full frame p50 `3.72 ms` / p95 `5.92 ms` / p99 `6.11 ms` (3 runs p95: `6.84, 5.92, 5.41 ms`; stages p50/p95: `sim` `1.90/3.15`, `piv` `1.34/2.80`, `pot` `0.28/0.56`, `shade` `0.74/1.37`, `bloomFinal` `1.51/2.44 ms`).
  - The earlier `6.78 ms` p95 at `N = 456` was real: review 3 of #723 ran this same method on `7612d14c` (one query per `requestAnimationFrame`, `t = f/60`, so no catch-up ticks) and read `6.85` / `6.78 ms` at 1080p (`7.88..8.08 ms` at 1440p, over the gate). The gain came from the pipelined packed pivot pass, the Oklab hoist to `BEAD_VS` and the smaller bloom chain, not from capping catch-up ticks; the cap was taken out again in review 3, so the sim keeps wall-clock speed at any display rate. The same review read `3.97` / `4.04 ms` (1080p) and `4.70` / `4.87 ms` (1440p) on `5994be31`; the figures above are the higher ones. The bench runs `renderScale = 0.75`, above the host's default of `0.5`, so it overstates the show's cost.
  - A rosettes-knob crossing that adds satellites (`3→4`, `4→5`, `5→4`) warms them in `SIM_FS` on the GPU: under `0.1 ms` of JS, but `43..49 ms` of GPU on that frame at 1080p (review 3, `TIME_ELAPSED`), about 3 dropped frames, as before in JS (`24..38 ms` JS + `4..7 ms` GPU on `7612d14c`). Spreading the warm over frames is a leftover.
- Strip: `node tools/scene-strip.mjs 55-particle-lenia` — 26 frames, 0 errors, brightest luma `237..249`, lit in `0.03–0.05 s` real at beat `0.100`, settled at beat `0.600`, pushed to `mac/lenia-particle-clips`.
- Catalogue still: `node tools/scene-stills.mjs 55-particle-lenia` → `experiments/stills/55-particle-lenia.jpg` (320 px wide).
- Beat light: `node tools/beat-light.mjs 55-particle-lenia` — one-bar largest gap `0.002` of white at beat `1.03` (limit `0.030`), repeatable (`control 0.000`); display luma `Y'` gap `0.007`; folded 8-bar gap `0.002` at beat `2.13`, swing gap `0.001`; 100 ms kick step `+0.001`, kick + snare step `+0.002`; mean `L` on `0.062` / off `0.062`.
- Frame time, `node tools/frame-time.mjs --seconds 15 --warmup 5 --size 1920x1080`: alone p50 `16.70 ms`, p95 `16.80 ms`, p99 `16.80 ms`, `0` of `900` frames over `17.5 ms` (`60.0 fps`, `0` errors); beside `16-hodge-kaleidoscope` (each in its own headless Chrome) both scenes p50 `16.70 ms`, p95 `16.70 ms`, p99 `16.80 ms`, `0` of `900` frames over `17.5 ms` (`60.0 fps`, `0` errors).
- Box gates: `qa/experiments/<PR>.json` (`20` runs, `46` gates, validated with `node qa/runner/experiment.mjs`).

## His rulings

- 29 Dec, on `07-particle-lenia.html`'s 20 s clip (#703 item 3): "particle and flow are fine to keep. LEt's do them", "yes turn to set", rebuilt with shaders on Carbon (#716).
- 29 Dec, on the "Living Rosette" direction (`docs/IDEAS_LENIA_PHOTO_FACTORY.md`, section 2): "Both yes".
- 29 Dec, on the 1080p Living Rosette look still (`clips/55/living-rosette-1080p.jpg` on `mac/lenia-particle-clips`): "particle also" (approved, colours included).
- 29 Dec, on #723 review round 1 look items (2, 5, 7): approved fixing all three (`open = 1` steady framing, joined rosettes turning as one, physical kick repulsion wave starting in the middle and running outward).
- 30 Dec, on #723 review round 2 look items (1, 2): approved evolving each bead's view offset incrementally with a `4 s` relaxation (steady turn unchanged, eliminating bar-8 `burst` and join pivot snaps).

## Rig comments

- None yet.
