# Proposal: frame time as a gate for the three.js scenes

From `docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md`, package D (25 Dec). The owner proposes that,
for three.js scenes, frame time at the default scale becomes a gate, as it is for every
other scene. **The user decides. Nothing is changed yet:** every gate's limit and every
experiment file stays as it is.

## What is gated today

- **Field scenes** gate `fps.p05 ≥ 55` ("holds 60 fps alone at 1080p") at their default
  URL: 23 experiment files in `qa/experiments/`, for scenes 13, 14, 15, 16, 18, 24, 25 and 26.
  Flow Lab (`569.json`) also gates `frameMs.p95 ≤ 16.8`.
- **The three.js scenes** (42 to 47) have the same two rows, `fps.p05 ≥ 55` and
  `frameMs.p95 ≤ 16.7`, but both are report-only, in all six files (`552`, `574`, `591`,
  `592`, `593`, `595`).

## What the box measured

Each scene's latest run on the box, from its `check.md` in the QA tree (the runner's
result comments on each pull request show the same rows). `g1` is the default URL at
1080p.

| Scene | fps p05 (≥ 55) | p95 frame ms (≤ 16.7) | shared row: frames > 17.5 ms |
|---|---|---|---|
| 42 cake | 59.88 | 16.7 | 0 of 3599 |
| 43 shape shifter | 59.52 | **16.8** | 4 of 3563 |
| 44 skate park | 59.52 | **16.8** | 0 of 3599 |
| 45 zeta canyon | 59.88 | 16.7 | 0 of 3600 |
| 46 traveller video | 59.52 | **16.8** | 0 of 3600 |
| 47 tiger leaves | 59.88 | 16.7 | 0 of 3600 |

What it shows:

- All six hold 60 fps at the default scale (p05 between 59.5 and 59.9).
- The p95 row "would fail" on 43, 44 and 46 at 16.8 ms, with no frame or almost none
  over 17.5 ms. The headless clock ticks at 60 Hz (16.67 ms), so a p95 of 16.7 or 16.8 is
  the tick's jitter, not a slow frame. A limit of 16.7 sits on the tick itself.

## The proposal

1. **Gate `fps.p05 ≥ 55` at the default URL (`g1`) for every three.js scene**, as the
   field scenes are gated. All six pass today.
2. **Leave the p95 row report-only** at 16.7, or set it to 16.8, as for Flow Lab. At
   16.7 it would fail three of six scenes that hold 60 fps.
3. Variants other than the default (the knob ends, `renderScale 1`) stay report-only, as
   for every scene (the user's rule of 1 Dec: gates bind at the middle).

Since 25 Dec the result comment lists every "would fail" row under its own heading,
with the count on its first line, so the rows that stay report-only are not missed.

## If the user says yes

That is one small pull request: in each of the six files, take `report` off the `g1`
`fps.p05` row. Nothing in the runner changes.
