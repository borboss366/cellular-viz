# 26 Lattice Gas (`26-lattice-gas`)

The scene's page (docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package A: an older scene gets one the next time it is
touched; started 2 Jan with #598's rework). Dated; no track, artist or people's names.

## State

In the show set (`experiments/set.json`: "Lattice Gas", knob 1 splash, knob 2 mix). A hosted scene,
`scene.html?s=26-lattice-gas`; the FHP engine is `experiments/26-fhp.mjs`.

## Where its brief and rulings are

Not copied here yet. The build spec is #71 (the FHP lattice gas, scenes F1 to F6; mock-ups in `docs/proposals/fhp`,
#51). The rulings given on its pull requests are named at the lines they set, in `experiments/26-lattice-gas.mjs`:
#155 (engine and F1 on the shared clock; ruling 1 the kick's light and the persistence, ruling 2 the 1024 lattice as
the fallback), #165 ("mix faster", the stirring force), #171 (faster mixing and the splash contrast), #172 (random
starts: 5 flows × 4 dyes, a new dye each section; shear and dipoles kept as named starts).

## Beat light (#598, 2 Jan)

- The user's word of 2 Jan (on #736's table): rework 26 for the beat-light rule (the beat never drives the whole
  screen's brightness). Its kick envelope lifted the bloom ×1.5 and the gain ×1.25 over the whole picture.
- Built in #747, **on hold for his look at the clips**: those lifts now act only in a flare round the newest kick's
  site (1.25 × the burst's or stir's radius), at 1 and 0.5 there. The saturation lift, the sparks and the kick's
  bursts and stirs are unchanged. One bar, beat on against off (`node tools/beat-light.mjs 26-lattice-gas`):
  0.078 → 0.034 of white; the kick's step +0.030 → +0.005.
- Still over 0.03: a level made by the bursts and stirs themselves (the micro view's hot rings are most of its light
  with the beat on). Taking the rings' light from the dots round them cannot hold the mean (tried in #747, numbers
  there). Whether to change the bursts is his to decide.
