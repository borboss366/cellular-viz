# tools/study-bench: the GLSL Studies bench (#616, stage 2)

A tool, no scene. It draws studies from a clone of `gokayfem/glsl-studies` (commit `fbd8580`, MIT © 2026 Gökay
Aydoğan) the way the scene host would and measures each one, for the table of #616's stage 3. **Nothing of the studies
is in this repo**: no shader text, no stills. The bench reads them from the clone, whose path it is given, and writes
its results and stills under `out/`, which is not committed. A study taken later carries the MIT notice and its own
third-party credits from the clone's `credit.md` (#616, "After the choice").

| file | what it is |
|:--|:--|
| `bench.html`, `bench.js` | the page: a 1920×1080 stage at dpr 1; the study draws into a target at the host's render scale (0.5, so 960×540, `experiments/host/options.js`), scaled up to the canvas |
| `bench-lib.mjs` | the arithmetic (quantiles, brightness, the pop and the repeat tests), shared by the page and node |
| `run.mjs` | the runner: a list in, `results.json`, `table.md` and stills per study out |
| `list-616.txt` | the 28 studies left after the user's strikes of 26 Dec, numbered as stage 1's contact sheet |
| `box-run.sh` | the box's run, as one test in a scratch clone |

Tests: `qa/runner/test/study-bench.test.mjs` (the arithmetic and the list; no browser, no clone).

## What it measures, for each study

- **Compiles**, or not, with the driver's message (the fragment's info log, then the program's). The time from
  `compileShader` to `LINK_STATUS` is kept in `result.json` as `compileMs`.
- **Frame time**, p50 and p95 over 10 s (from 1 s to 11 s of the run): `EXT_disjoint_timer_query_webgl2` around the
  study's draw and the upscale, disjoint frames dropped. Without the extension: the wall time from the draw to a
  1-pixel `readPixels` after it, marked "(sync)", an upper bound. The rAF interval is kept too.
- **Time unbounded for 60 s**: `uTime` is seconds since the run began, never wrapped by the bench. A study with
  `uLoop` gets 0 (its header: continuous time); every other uniform keeps GL's zero, as the README's own host leaves
  them. Stills at 1.2 s (the gallery's still), 30 s and 60 s, drawn at exactly those times (a study is a pure
  function of `uTime`), as 1920×1080 JPEGs.
- **The pop at a 3 s boundary.** Stage 1 found every study wraps time itself (`fract(uTime/3.)`). Frames are drawn
  one 60 Hz step apart either side of 3, 30 and 60 s; the change across the boundary against the median change around
  it is the ratio. A pop is a ratio ≥ 4 with at least 2 levels of 255 on average across the boundary. 31.5 s is a
  control, between two boundaries. **Repeats every 3 s**: the frame at 10.4 s and the frames 3 s and 30 s later
  differ by under 0.5 levels on average. The bench reports both as found; it does not patch the shaders.
- **Mean L and black share**, as the comfort rows and the look loop measure them: the frame's mean relative
  luminance in linear light (the comfort row's limit is 0.60, `qa/check-shared.mjs`), and the share of pixels with
  Rec. 601 luma ≤ 8 of 255 (`tools/black-share.mjs`). Averaged over the canvas read back every 2 s from 12 s to 60 s
  (every other pixel); each still's own numbers are in `result.json`.

## On the Mac

    node tools/study-bench/run.mjs --clone ~/cv-refs/glsl-studies

Chrome of its own on ANGLE Metal (`tools/headless-lib.mjs`: muted, a temp profile, closed on every exit), the page
served from this folder on 127.0.0.1 on a free port (`--port 8791` or up to pick one). About 65 s a study, 31 min for
the list. Out: `out/study-bench/mac/` (`table.md`, `results.json`, one folder per study with `result.json` and
the three stills). `--only 3,7` runs those numbers of the list; `--keys a/01,b/02` runs keys instead of the list.
Not beside OBS, Resolume or other GPU work: the numbers would be theirs.

Nothing of the clone is run. `run.mjs` reads each study's fragment as files, the way `tools/studies.py source <key>`
picks it at `fbd8580` (`<collection>/lib/<nn>_*.glsl` when it begins with `#version`, else the same name under
`animated/`); for the 28 the text is byte for byte what `studies.py source` prints. A clone at another commit is
read the same way, with a warning, and the results name its commit.

A study whose WebGL context is lost on the way (a GPU reset on a heavy shader) gets a row with no numbers, "context
lost" and the phase, since what a lost context reads back is black; the run then exits 4. A tab that crashes is that
study's error and the list goes on. Uniforms are set by the type the study declares (`uLoop` is a float in
liquids/15).

## On the box

One test in a scratch clone, when the GPU is idle ("Working on the box", `docs/AGENT_MAC_BUILDERS.md`).
`qa/status.sh` first (from the runner's clone, in the container): no run in progress and none queued. Then, from the
Mac (the container's `/tmp` is its own, hence `podman cp`; detached, so a dropped ssh does not end it):

    scp tools/study-bench/box-run.sh puggie@<box>:/tmp/study-bench-run.sh
    ssh puggie@<box> 'podman cp /tmp/study-bench-run.sh cv-runner:/tmp/study-bench-run.sh && podman exec -d --env-file ~/.config/cellular-viz-runner.env cv-runner sh -c "sh /tmp/study-bench-run.sh mac/study-bench > /tmp/study-bench-box.log 2>&1"'
    ssh puggie@<box> 'podman exec cv-runner tail -3 /tmp/study-bench-box.log'        # when done: "packed ...", the outcome, "end, exit N"

The script clones this branch and glsl-studies at `fbd8580` into the container's `/tmp`, runs the list with
`--browser box` (the box's Chromium on ANGLE gl-egl, launched as `qa/check-shared.mjs` launches it, through
Playwright from `QA_HOME`, with `radeonsi_sync_compile=true` as every pixel-measuring Chrome on the box, #562) under
`qa/gpu-lock.sh`. With the lock held it first waits for the GPU itself to go idle, as `qa/test-pr.sh` does
(`qa/runner/gpu-idle.mjs wait`, up to `STUDY_BENCH_GPU_WAIT_MIN`, default 30; the lock does not see ollama on the
host), and reads it again after the run (`gpu-idle.mjs now`). It prints the table into its log, packs `out/` into
`/tmp/study-bench-box.tgz` (with `gpu-before.txt` and `gpu-after.txt`), and removes both clones. About 32 min.
Its last three log lines are "packed …", the outcome and `end, exit N`: 0 done; 2 the GPU stayed busy, nothing run; 3 busy again after the run, numbers
possibly shared; 4 a study lost the WebGL context. Then bring the tarball to the Mac and clean up:

    ssh puggie@<box> 'podman cp cv-runner:/tmp/study-bench-box.tgz /tmp/ && podman exec cv-runner rm -f /tmp/study-bench-box.tgz /tmp/study-bench-run.sh /tmp/study-bench-box.log'
    scp puggie@<box>:/tmp/study-bench-box.tgz out/ && ssh puggie@<box> 'rm -f /tmp/study-bench-box.tgz /tmp/study-bench-run.sh'
    tar -C out/study-bench -xzf out/study-bench-box.tgz      # out/study-bench/box/table.md
