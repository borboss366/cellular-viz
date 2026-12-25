# Proposal: frame time as a gate for the three.js scenes

From `docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md`, package D (25 Dec). The owner proposes that,
for three.js scenes, frame time at the default scale becomes a gate, as it is for every
other scene. **The user decides. Nothing is changed yet:** every gate's limit and every
experiment file stays as it is.

## What is gated today

- **Field scenes** gate `fps.p05 ≥ 55` ("holds 60 fps alone at 1080p") at their default
  URL: 22 experiment files in `qa/experiments/` (and the template `example.json`), for
  scenes 13, 14, 15, 16, 18, 24, 25 and 26.
  Flow Lab (`569.json`) also gates `frameMs.p95 ≤ 16.8`.
- **The three.js scenes** (42 to 47) have the same two rows, `fps.p05 ≥ 55` and
  `frameMs.p95 ≤ 16.7`, but both are report-only, in all six files (`552`, `574`, `591`,
  `592`, `593`, `595`). In five of them the `fps.p05` row names one variant, `g1`. In
  46's file (`593.json`) one `fps.p05` row and one `frameMs.p95` row each name 21
  variants: `g1`, `g0`, `g3`, `nobeat`, `scan`, `feedback`, `drop` and the two ends of
  seven knobs (`cities`, `streak`, `bend`, `depth`, `colour`, `camera`, `edges`).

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
- 46's `fps.p05` row "would pass" on all 21 of its variants (59.5 to 59.9, run of 25 Dec
  for #593); its p95 row "would fail" on 16 of them, all at 16.8 ms.
- The p95 row "would fail" on 43, 44 and 46 at 16.8 ms, with no frame or almost none
  over 17.5 ms. The headless clock ticks at 60 Hz (16.67 ms), so a p95 of 16.7 or 16.8 is
  the tick's jitter, not a slow frame. A limit of 16.7 sits on the tick itself.

## The proposal

1. **Gate `fps.p05 ≥ 55` at the default URL (`g1`) for every three.js scene**, as the
   field scenes are gated. All six pass today.
2. **Leave the p95 row report-only** at 16.7, or set it to 16.8, as for Flow Lab. At
   16.7 it would fail three of six scenes that hold 60 fps.
3. Variants other than the default (the knob ends, `renderScale 1`, and 46's `nobeat`,
   `scan`, `feedback` and `drop`) stay report-only, as for every scene (the user's rule
   of 1 Dec: gates bind at the middle). Gating all 21 of 46's variants instead would also
   pass today; that is a second choice for the user, not part of this proposal.

Since 25 Dec the result comment lists every "would fail" row under its own heading,
with the count on its first line, so the rows that stay report-only are not missed.

## If the user says yes

That is one small pull request. Nothing in the runner changes.

- In five files (`552`, `574`, `591`, `592`, `595`), take `report` off the `fps.p05` row;
  it names only `g1`.
- In `593.json` (46), the row names 21 variants, and taking `report` off it would gate all
  21. Split it instead: a gated `fps.p05` row for `g1`, and the same row, still
  `report: true`, for the other 20. The `frameMs.p95` row stays as it is.
