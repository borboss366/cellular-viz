# The beat-light audit, 31 Dec (#598)

Report only: nothing here changes a scene. **Mark** is the user's, per scene: leave, or rework (each rework its own
pull request with a before and after, none started unasked; #598, part 3).

How it was made: `node tools/beat-light.mjs --sets --extra` (#608's tool, the box's arithmetic in
`qa/beat-light.mjs`) on the Mac at main `a363a334`, ANGLE on Metal, 960x540, seed 1, the stepped metronome clock at
120 bpm; every entry of `experiments/set.json` and `experiments/test-set.json`, and the hosted scenes in neither. 41
rows, all measured. **gap** is the largest gap over one bar between the frame's mean light with the beat on and with
it off, in units of white (linear L); the limit is 0.03 (report-only). **kick / kick + snare** are the mean step in
the 100 ms after the hit, on minus off. **range** is how far the frame's light moves within the bar with the beat
on. **25 Dec** is the gap in #608's table (the first audit). "What drives it" is from the code; for the rows over
the limit and the new ones near it.

## Changed since 25 Dec

- **13 Flow Lab kh: 0.066 → 0.005**, after its rework (#599). Ink 0.004 → 0.002, vortex 0.008 → 0.004.
- **44 Skate Park Three: 0.030 → 0.032**, a hair further over.
- **New, over the limit: 52 Falling Leaves, 0.042.** A level, not a pulse (see its row): the scene's own words are
  "the frame does not flash", and within a bar it does not; with the beat on, more leaves are turned to the sun.
- New, under it: 48 (0.002), 49 (0.004), 50 Paint Water (0.022), 51 (0.000), 53 Cyber Leaves (0.021),
  54 (0.002), 55 (0.003), 56 (0.000), 57 (0.000).
- Every other scene measured the same as on 25 Dec.

**The user's marks (2 Jan):** rework 26 and 45, leave 52 and 44. Both reworks merged in #747; their new numbers are in the mark column, the measured columns stay as measured on 31 Dec.

Still open from 25 Dec: none of the first table's rows has a mark yet; 26 Lattice Gas (0.078) and 45 Zeta Canyon
(0.036) are over the limit as then; 06 Lenia Effects is still inconclusive.

## The table

| scene | set | gap | at beat | kick | kick + snare | range | mean L on / off | 25 Dec | what drives it | mark |
|---|---|---|---|---|---|---|---|---|---|---|
| 16-hodge-kaleidoscope | set | 0.016 | 3.17 | +0.008 | +0.002 | 0.025 | 0.099 / 0.088 | 0.006 |  |  |
| 06-lenia-effects | set | **0.082** | 4.03 (folded 8 bars, inconclusive) | +0.030 | +0.072 | 0.142 | 0.085 / 0.013 | inconclusive | the snare multiplies the whole frame (`col *= 1 + 0.5·uSnare`) and the kick pumps the bloom; two beat-on loads differ (control 0.046), so the measure cannot settle it (#588) |  |
| 24-paint-pour | set | 0.009 | 1.00 | +0.001 | +0.001 | 0.009 | 0.084 / 0.082 | 0.009 |  |  |
| 11-riemann-show | set | 0.010 | 2.17 | +0.003 | +0.015 | 0.032 | 0.014 / 0.011 | 0.010 |  |  |
| 27-eq-calibrate | set | 0.000 | – | +0.000 | +0.000 | 0.102 | 0.058 / 0.058 | 0.000 |  |  |
| 16-neon-lines | set | 0.006 | 4.20 | +0.002 | +0.008 | 0.011 | 0.026 / 0.025 | 0.006 |  |  |
| 28-aurora | set | 0.010 | 2.13 | +0.008 | +0.009 | 0.013 | 0.042 / 0.038 | 0.010 |  |  |
| 18-little-bang-2 | set | 0.010 | 3.07 | +0.009 | +0.009 | 0.014 | 0.032 / 0.029 | 0.010 |  |  |
| 29-neon-tunnel | set | 0.003 | 1.17 | +0.001 | +0.000 | 0.007 | 0.029 / 0.029 | 0.003 |  |  |
| 26-lattice-gas | set | **0.078** | 1.03 | +0.030 | +0.025 | 0.068 | 0.216 / 0.186 | 0.078 | the kick lifts the final pass's bloom gain ×1.5 and gain ×1.25 over the whole picture: a pumped bloom (25 Dec) | rework, the user 2 Jan: done in #747 (0.034 on the Mac, 0.031 on the box; kick step +0.005; what is left is the bursts' own level) |
| 30-glyph-rain | set | 0.005 | 1.23 | +0.004 | +0.002 | 0.006 | 0.032 / 0.029 | 0.005 |  |  |
| 32-crab-walk | set | 0.005 | 1.00 | +0.003 | +0.002 | 0.006 | 0.036 / 0.035 | 0.005 |  |  |
| 31-gauge-lattice | set | 0.012 | 2.00 | +0.007 | +0.003 | 0.010 | 0.041 / 0.034 | 0.012 |  |  |
| 13-flow-lab ink | set | 0.002 | 1.00 | +0.000 | -0.000 | 0.005 | 0.011 / 0.012 | 0.004 |  |  |
| 13-flow-lab vortex | set | 0.004 | 1.07 | +0.000 | +0.000 | 0.001 | 0.007 / 0.004 | 0.008 |  |  |
| 13-flow-lab kh | set | 0.005 | 4.43 | -0.000 | -0.000 | 0.031 | 0.323 / 0.321 | 0.066 |  |  |
| 34-octopus-boots | set | 0.000 | 4.30 | -0.000 | -0.000 | 0.001 | 0.024 / 0.025 | 0.000 |  |  |
| 33-sushi-factory | set | 0.013 | 2.67 | +0.002 | +0.003 | 0.019 | 0.061 / 0.061 | 0.013 |  |  |
| 42-cake-three | test-set | 0.006 | 2.07 | +0.005 | +0.005 | 0.009 | 0.083 / 0.080 | 0.006 |  |  |
| 35-strawberry-cake | test-set | 0.005 | 2.07 | +0.006 | +0.006 | 0.008 | 0.155 / 0.153 | 0.005 |  |  |
| 36-paw-walk | test-set | 0.002 | 2.57 | +0.001 | +0.001 | 0.008 | 0.434 / 0.435 | 0.002 |  |  |
| 37-melt-parade | test-set | 0.005 | 3.03 | +0.004 | +0.005 | 0.013 | 0.096 / 0.096 | 0.005 |  |  |
| 38-singing-garden | test-set | 0.005 | 4.13 | -0.001 | -0.001 | 0.006 | 0.129 / 0.129 | 0.005 |  |  |
| 40-hoop-masks | test-set | 0.000 | 2.13 | +0.000 | -0.000 | 0.004 | 0.021 / 0.021 | 0.000 |  |  |
| 41-antelope-run | test-set | 0.009 | 1.30 | -0.000 | -0.000 | 0.010 | 0.047 / 0.049 | 0.009 |  |  |
| 49-cake-three-carbon | test-set | 0.004 | 2.00 | +0.004 | +0.004 | 0.006 | 0.122 / 0.121 | new |  |  |
| 56-night-shift | test-set | 0.000 | 3.27 | +0.000 | +0.000 | 0.000 | 0.024 / 0.024 | new |  |  |
| 57-darkroom | test-set | 0.000 | 4.13 | +0.000 | +0.000 | 0.000 | 0.050 / 0.050 | new |  |  |
| 54-flow-lenia | test-set | 0.002 | 1.00 | -0.000 | +0.000 | 0.004 | 0.088 / 0.089 | new |  |  |
| 55-particle-lenia | test-set | 0.003 | 1.93 | +0.001 | +0.001 | 0.004 | 0.061 / 0.062 | new |  |  |
| 39-psy-pulse | neither | 0.003 | 3.13 | +0.003 | +0.002 | 0.004 | 0.053 / 0.051 | 0.003 |  |  |
| 43-shape-shifter-three | neither | 0.009 | 2.00 | +0.003 | +0.003 | 0.009 | 0.051 / 0.046 | 0.009 |  |  |
| 44-skate-park-three | neither | **0.032** | 1.40 | +0.008 | +0.009 | 0.032 | 0.045 / 0.034 | 0.030 | a light packet runs along the rail every beat, so the rail is always lit: a level about 0.01 higher, small swing (25 Dec) | leave (the user, 2 Jan) |
| 45-zeta-canyon | neither | **0.036** | 3.97 | -0.006 | -0.008 | 0.125 | 0.312 / 0.299 | 0.036 | the kick lifts the ground and lights every crest, and the crests cover much of the frame (25 Dec) | rework, the user 2 Jan: done in #747 (0.023, under the limit; the kick lights only this beat's ring crest) |
| 46-traveller-video | neither | 0.013 | 2.00 | +0.008 | +0.008 | 0.015 | 0.041 / 0.036 | 0.013 |  |  |
| 47-tiger-leaves | neither | 0.002 | 4.20 | +0.000 | +0.000 | 0.005 | 0.046 / 0.046 | 0.002 |  |  |
| 48-carousel-cake | neither | 0.002 | 1.20 | +0.000 | +0.000 | 0.003 | 0.029 / 0.028 | new |  |  |
| 50-paint-water | neither | 0.022 | 1.63 | +0.001 | -0.000 | 0.018 | 0.169 / 0.155 | new | under the limit |  |
| 51-liquid-face | neither | 0.000 | 4.97 | -0.000 | -0.000 | 0.002 | 0.008 / 0.008 | new |  |  |
| 52-falling-leaves | neither | **0.042** | 3.67 | +0.001 | +0.002 | 0.010 | 0.162 / 0.125 | new | the kick turns leaves face-on to the sun, so more light comes through them; a level, not a pulse: the frame stays about 0.04 brighter all bar (range in the bar 0.010, kick step +0.001) | leave (the user, 2 Jan) |
| 53-cyber-leaves | neither | 0.021 | 2.50 | +0.002 | +0.002 | 0.006 | 0.079 / 0.060 | new | under the limit; 52's leaf turning, in 53's look |  |

The unit question of 25 Dec stands: in display luma (Y′) instead of linear L, the dark scenes' numbers are larger
(the run's full columns are in its `--table` output, not here).

