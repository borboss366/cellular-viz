# Experiment files: what the QA runner does for a PR

A PR that needs QA carries one file, `qa/experiments/<PR number>.json`, and gets the label **`qa-ready`**.
The runner on the box picks it up by itself: no command names the PR, so QA box never types a new command for it.

```
dev pushes the PR + qa/experiments/57.json, adds the label qa-ready
        │
runner (systemd on the box) polls the open PRs ──▶ label qa-ready + new head commit ──▶ queued
        │
        ├─ GPU gate: one GPU job at a time on the box, and only once gpu_busy_percent is idle
        ├─ validate qa/experiments/57.json (errors → a failed build that lists them, waiting on dev)
        ├─ measured runs: every variant × sweep value × resolution in headless Chromium
        ├─ check scripts named in "checks" (from CHECKS_REF, never from the PR)
        ├─ swipe recording, old vs new, for the grading page (optional)
        └─ qa/<id>/runs/<YYYY-MM-DD-HHMM>-pr57/: check.md, report.md, results.json, stills/, debug/, checks/
           + a build in qa/builds.json (failed → waiting on dev, passed → waiting on QA box, or on the user with a swipe run)
```

A new commit on a labelled PR runs again. Changing the file (a gate, a debug probe) is a new commit, so it runs again too.
Check a file before pushing: `node qa/runner/experiment.mjs qa/experiments/641.json` (57, the PR in the picture above, is in `retired/` now).

Old files that open deleted pages are kept in [`retired/`](retired/README.md) (#703); nothing runs them.

## The format (version 1)

| field | default | what |
|---|---|---|
| `version` | required | `1` |
| `id` | required | the `qa/<id>/` folder the results go to, like `"18-little-bang"` |
| `page` | `id` | `experiments/<page>.html` |
| `note` | | one line for the report |
| `params` | `{}` | URL settings for every run: `{"scene": "collide"}` → `?scene=collide` |
| `resolutions` | `["1080p"]` | `720p`, `1080p`, `1440p`, `4k` or `[width, height]` |
| `warmup` | `4` | seconds after load and Play before measuring |
| `seconds` | `12` | measured seconds per run; `0` = no measured runs (checks and swipe only) |
| `play` | `true` | press `#play` after load |
| `variants` | one `default` | `[{"name": "quench", "params": {"scene": "quench"}}]`, params on top of `params`; `"knobEnd": true` marks a knob end the params don't show ("Knob ends", below) |
| `sweep` | | `{"n": [150000, 1000000]}`: every value becomes a variant of every variant (`collide_n-150000`) |
| `values` | `{}` | page expressions read at the end of each run: `{"crossings": "__qa.crossings"}` → metric `value.crossings` |
| `gates` | `[]` | pass/fail bars, below |
| `checks` | `[]` | check scripts to run: `["check-18"]` or `[{"script": "check-18", "args": ["--fast"]}]` |
| `record` | `{"stills": 1}` | stills per run (0–4), taken after the measured window |
| `swipe` | off | `{"vs": "<older sha>" or "base", "seconds": 40, "warmup": 4, "variants": [names]}` |
| `debug` | `{}` | debug probes, below |
| `timeoutMin` | runner's | stop the whole experiment after this many minutes |
| `kind` | `"both"` | what the run checks (#141): `"render"` (CPU: SwiftShader), `"perf"` (GPU: the 780M), `"audio"` (a real track as the page's line input, below), `"both"` (today's runs) |
| `audio` | none | kind `"audio"` only: `{"track": "<name>", "from": s, "len": s, "noloop": true, "via": "fake"}`, or a list of named excerpts that variants pick with `"audio": "<name>"` (one browser per excerpt). Truths (clock PR 3c, `qa/runner/truth.mjs`): `"truth": true` (marker lead + references from `<track>.ref.beats`), `"step": 1.067` (the cut resampled after it), or `{"name", "synth": "metronome", "bpm", "len"}` for truth (a) |
| `shared` | default URL | where the shared gates run: `{"variants": ["fast"], "default": true}`, below |
| `knobs` | `[]` | page params that set a knob's position, beyond the page's `*Knob` names in the set files and `macro1`–`macro8`: a run that sets one is at a knob end ("Knob ends", below) |
| `testSet` | none | the test set's opt-in (29 Nov): the scene's entry as in set.json. A hosted scene (the scene host, #374): `{"name": "Neon Rain", "page": "scene.html", "query": {"s": "30-neon-rain", "speedKnob": "2"}}`, with `experiments/30-neon-rain.mjs` added by the PR; a scene with its own page: `{"name": "Neon Rain", "page": "30-neon-rain.html", "query": {"speedKnob": "2"}}`. A PR with it that only adds new files (the scene's own) merges by itself after the box's test-pr.sh PASS, and its scene goes into `experiments/test-set.json` (`qa/runner/README.md`, "The test set"). The QA run ignores it |

Unknown fields are errors, so a typo never passes silently. At most 64 runs (variants × sweep × resolutions).

### Gates

`{"metric": "<metric>", "min": n, "max": n, "equals": x, "variant": name(s), "resolution": r(s), "name": "own label", "track": name, "report": true}`
(`track`: a real track, below; the gate is skipped when it's missing. `report: true`: an ℹ️ row that says whether it
would pass, never a fail, for a gate in its first week).
A gate holds on every run it applies to (all runs, or only the `variant` / `resolution` named; a sweep variant also
answers to its parent's name). The report shows the value of every run and which ones failed.

### Knob ends: run and reported, not gated (the user, 1 Dec)

**Light, flash and GPU gates bind at the middle setting only: no knob moved, beat gain 1, every knob at its default.
Knob ends are run and reported, not gated.** A scene is judged at its defaults; the ends of a knob are the VJ's call
(`.claude/skills/webgl-scene/SKILL.md`, "Gates are not met by dimming"). So never dim a scene, or shrink a knob's
range, to keep a knob end inside a gate.

The runner decides which runs are at a knob end. A run is, when its params (the file's `params` + the variant's):

- set `beatGain` to anything but 1 (`?beatGain=1` is the middle);
- set a knob param to a value the scene isn't played at. Knob params are the page's `*Knob` names in
  `experiments/set.json`, `experiments/test-set.json` and the file's own `testSet` (`speedKnob` → `speed`;
  `beatKnob` is the beat gain), the #85 macros `macro1` … `macro8`, and the file's `"knobs": ["speed", "turn"]` for
  any the set files don't name. "Played at": the value that scene's entry gives the param (Paint Pour's `tilt: "0"`);
  with none, any value counts as moved. To run a knob at its middle, leave its param out.
- or the variant says `"knobEnd": true`, for a knob the params don't show (a stored clock knob, a `qa…` override that
  moves a knob). There is no `false`: a run the rules call a knob end can't be gated by hand.

On a run at a knob end:

| row | what happens |
|---|---|
| own gates on light and frame cost: `lum.mean`, `lum.min`, `lum.max`, `clip`, `clip.mean`, `fps`, `fps.p05`, `frameMs.p95`, `frameMs.max`, `longFrames` | the middle runs gate as before; the knob-end runs are reported after "not gated: knob end, the user's call (run: why): would fail on … / would pass". A gate that matches only knob-end runs is an ℹ️ row named `… (knob end, the user's call)` that says "would fail" or "would pass" |
| shared gates on a knob-end variant (`shared.variants`, below): general and red flash, frame mean L, 10° window mean L, window rise, L ≥ 0.9, GPU p95/p99, scaled solo rAF frames | ℹ️ `[name] … (knob end, the user's call)` rows, "would fail" or "would pass", the heading says why (`beatGain=3`) |
| rows that check a value: `value.*` ("g is 3", "rate is 2"), `errors`, `audio.*`, `truth.*`, `gpuBusy`, beat match, clock booking, page errors, the drop row, "GPU time measured", the capture and mash rows | gate as before |

The PR comment lists the knob-end rows that would fail under "Report-only, would fail", so the user sees them and
makes the call. The shared gates on the page's default URL are the middle setting by definition and always gate.

| metric | what |
|---|---|
| `fps` | average frames per second over the window |
| `fps.p05` | 1000 / 95th-percentile frame time: the slow end |
| `frameMs.p95`, `frameMs.max` | frame times, ms |
| `longFrames` | % of frames over 20 ms |
| `clip` | % of pixels with any channel ≥ 254, worst sampled frame (canvas copied right after the page draws, up to 16 s) |
| `clip.mean` | the same, mean over the sampled frames |
| `lum.mean`, `lum.min`, `lum.max` | mean luminance of the sampled frames (same frames as `clip`), and the darkest and brightest frame, % of white |
| `errors` | page errors + `__qa.errors` |
| `gpuBusy` | GPU busy % before the run's page opens: the lowest of 6 readings over 3 s, so the previous run's tail doesn't count |
| `value.<name>` | a number or value from `values` |
| `audio.deviceOk` | kind `"audio"`: 1 when the page opened the route's input ("fake" / "blackhole" in its label) |
| `audio.banner` | 1 when the page shows the no-match device banner |
| `audio.levelDuringDb` | median RMS of the captured waveform while the excerpt plays, dBFS (from 0.5 s after the input opens) |
| `audio.levelAfterEndDb` | the loudest frame from 0.5 s after a `noloop` excerpt ends, dBFS (silence: below −60) |
| `audio.bandDiffDb.max` | the largest difference of a live band median from the offline analysis of the same excerpt, dB |
| `audio.rowCorr.min` | the lowest Pearson of a page row with its band lane (best lag within ±100 ms), over the counted rows |
| `audio.rowsCounted` | rows with ≥ 3 s of non-null samples (the page logs `null` while a row is empty or morphing); `audio.rowCorr.min` is taken over these only |
| `audio.frames` | frames logged while the excerpt played |
| `truth.anchored` | 1 when the page saw the excerpt's marker (the first rise), so references map onto the AudioContext clock |
| `truth.lockS` | seconds from the music's start to the tracker's first locked sample |
| `truth.matched` | share of reference beats after lock with a kick hit within half a period |
| `truth.phaseP50Ms` | median signed hit − reference from lock + 4 beats to one beat before the clip end, ±1 s around jumps left out, ms (raw audio time); against the fitted grid when `truth.fitResMs` ≤ 10, else Beat This! |
| `truth.phaseP90Ms` | 90th percentile of abs(hit − reference), same beats and basis as `truth.phaseP50Ms`, ms |
| `truth.phaseP50AllMs` | the same median from the lock itself, nothing left out, ms |
| `truth.phaseP90AllMs` | the same p90 from the lock itself, nothing left out, ms |
| `truth.fitResMs` | RMS residual r of a straight line through the references over the measured span (beats indexed gap by gap), ms; ≤ 10: basis 'fit' |
| `truth.jumpCount` | clock jumps (tracker and hand) up to one beat before the clip end |
| `truth.latencyP90Ms` | 90th percentile of the signed hit − reference (late positive), ms: the ≤ 40 ms rule in audio time |
| `truth.biasP50Ms` | median of detected − true onset after ANALYSIS_DELAY_MS, ms (R3) |
| `truth.absBiasP50Ms` | abs(`truth.biasP50Ms`), ms (R3 gate) |
| `truth.rawDelayMs` | truth.biasP50Ms + the delay the page subtracted: what ANALYSIS_DELAY_MS should be, ms |
| `truth.bpm` | the tracker's median bpm after lock |
| `truth.refBpm` | the references' tempo (median beat period) |
| `truth.octave` | round(log2(bpm / refBpm)): 0 right, 1 doubled, −1 halved |
| `truth.relockBeats` | after the tempo step: reference beats until 4 in a row sit within 25 ms |
| `truth.confMinStep` | the tracker's lowest confidence within 8 s after the step |
| `truth.confAfterStep` | the tracker's median confidence over the last 4 s |
| `truth.r4DiffMs` | R4: abs(latency p90 at `?offset=60` − at offset 0) on the same excerpt, ms |

Each check script's own ✅/❌ rows become gates too, named `check-18: <its gate>`. A script that doesn't finish,
or isn't on the checks ref, is a failed gate.

### Real tracks (clock truth (b), #95)

The copyrighted tracks live only on the QA box, in `QA_AUDIO_DIR` (default
`/home/puggie/pi-durable-worker/data/qa-audio/tracks`), never in git, a run folder or a report. An experiment names
a track by its corpus id (`qa/corpus.json`, e.g. `tr-01`); the box's `corpus-map.json` beside the tracks folder
gives its file stem, and the file is that stem as `.flac`, `.wav`, `.m4a` or `.mp3` (looked up in that order).

- The page loads one from `/qa-audio/<corpus id>` on the run's 127.0.0.1 server (nothing else serves them). Pass
  the id as `params.track` (or in a variant or sweep), so the runner knows which runs need it.
- A run whose track is missing isn't run, and its gates are skipped by name, never failed and never silently: an ℹ️
  row and a note "track tr-01 not in corpus-map.json: skipped" (the map has no key for it) or "track tr-01 has no
  file in the tracks folder: skipped". A gate can name its track itself with `"track": "<corpus id>"`.
- `results.json` lists each used track as its corpus id (never its file name), sha256, format, sample rate and, for `.m4a`/`.mp3`, the
  encoder delay read from the file (LAME tag, iTunSMPB or the edit list), because a decoder offset matters against
  40 ms gates. Never the audio or the folder.

### Audio jobs (kind `"audio"`, #141)

The page hears a real track as its line input. Step 1 is `"via": "fake"`; `"loop"` (a PulseAudio sink called
BlackHole-QA, `qa/audio-loop.sh`) comes next.

- **The excerpt:** `len` seconds from `from` of `track`, cut once by Chromium's own decoder into
  `QA_AUDIO_DIR/<track>.<from>-<len>.wav` (16-bit PCM). It's never committed or served.
- **`via: "fake"`:** Chromium runs with `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream
  --use-file-for-fake-audio-capture=<wav>%noloop`, and every run gets `?audio=line&device=fake` (a run's own params
  win). Capture starts when the page opens the input (after Play), so `warmup + seconds` must reach 1.5 s past `len`
  with `noloop`, to check the silence after the end.
- **The page logs** one entry per frame in `__qa.audioIn.log`: `{t, rmsDb, bands[8]}` from audio-in (the raw
  waveform's RMS and its 8 bands), plus what the page adds with `audio.logFrame({rows, lanes})` (16b: each row's glow
  and the band envelope it follows; `__qa.rowBands` says which band).
- **The runner** analyses the same WAV offline the way an AnalyserNode does (Blackman window, fftSize 2048, the
  page's smoothing) with audio-in's band maths, and compares. Per run, `debug/audio-<run>.json` keeps the page's
  log and the numbers; `results.json` has them under `runs[].audio`.
- **Gates** are report-only to start (`"report": true`); 1–2 (device, level) become hard after a stable week.
- **Lanes:** audio jobs run on the GPU lane under its lock, like every job today (real time, so they wait at the GPU
  idle check like perf jobs).

### Check scripts: who writes what

QA box writes `qa/check-NN.mjs` on its QA branch (today `qa/headless-runner`, the runner's `CHECKS_REF`); they ride its
one push. The runner fetches `CHECKS_REF` at the start of **every** build, so a new or changed check script is used by
the next run without updating the runner. The experiment file only names it. A PR can never bring its own check
script: the PR's `qa/` folder is never run.

### Swipe

`"swipe": {"vs": "2ed06a0"}` records the old commit's pages and the PR head's pages through `qa/run.mjs`
(`old-<variant>` and `new-<variant>`, `seconds` each) into one run folder, `qa/<id>/runs/<stamp>-pr<N>-swipe/`, which
the grading page at :8787 opens as `/run/<id>/<stamp>-pr<N>-swipe/compare`. `vs` is any commit in the PR's history or
on main (7–40 hex), or `"base"` for where the PR left main. Without `vs` only the new pages are recorded.
With a swipe run and every gate passed, the build waits on the user.

### Shared gates on a variant

After the experiment, the runner runs `qa/check-shared.mjs` (flash, comfort, GPU, beat match) on the page's default URL.
`"shared": {"variants": ["fast"]}` adds a pass at the `fast` variant's URL (the file's `params` plus the variant's
`params`, as the runs load it), for worst cases the default URL never reaches. Up to 2 variant names. Their rows land
under `## shared gates (qa/check-shared.mjs) · variant fast (?…)` with each gate named `[fast] …`, and they gate the
build like the default pass, unless the variant is at a knob end: then its light, flash and GPU rows are report-only
("Knob ends", above). `"default": false` skips the default pass. Each pass is a full check-shared run, so
each variant adds several minutes to the build (bounded by `SHARED_TIMEOUT_MIN` per pass).

**A hosted scene** (`"page": "scene"`, the scene host, #374) gets its passes on `scene.html`. Every pass's query
carries `s=<id>`: the default pass is `?s=<id>` (from `params.s`), a variant pass the file's `params` plus the
variant's, as the runs load it. A pass without `s` can't load a scene and is a failing row.

**Never silent (1 Dec, #408).** Shared passes are expected on every experiment of a scene (a numbered page, a
hosted scene, or a file with `shared`). When none can run (no page in the PR's tree, no pass named, the shared
gates switched off on the runner) or one can't start, the report gets a failing row, `shared gates ran (light,
flash, GPU, beat match)`, with the reason. A run without a shared section is never a PASS.

### Debug probes

When QA box needs to see more, it adds a probe to the PR's experiment file (a commit, so a new run), never a command
on the box. Each probe writes into the run folder's `debug/`.

| probe | setting | writes |
|---|---|---|
| `console` | `true` | `<run>-console.log`: console messages, page errors, failed requests |
| `screenshotAt` | `[2, 8]` seconds into the window | `<run>-t2.png` |
| `screenshotAtFrame` | `[120]` frames since load | `<run>-f120.png`, the canvas right after the page drew that frame |
| `gpu` | `true` | `gpu.json`: WebGL vendor, renderer, limits, extensions, Chromium version (headless can't open `chrome://gpu`) |
| `frameTimes` | `true` | `<run>-frames.json`: every frame time of the window |
| `qaDump` | `{"every": 0.5, "read": {"cam": "__qa.camera(__qa.bars)"}}` | `<run>-qa.jsonl` |
| `gpuBusy` | `{"every": 1}` | `<run>-gpu-busy.jsonl` |
| `trace` | `true` | `<run>-trace.json`, a Chromium performance trace (Perfetto) |

A probe that isn't here yet is one new entry in `qa/runner/probes.mjs` (with `check` for its setting and the hooks it
needs: `init`, `start`, `tick`, `end`, `done`), one row in this table and a test: a small runner PR. Nothing else changes.

## Example

[`example.json`](example.json): 18 Little Bang's white-blob fix (#49) as an experiment: three variants at 1080p and 4K,
a clip gate on collide and quench, a speed gate on collide and quench at 1080p (1M tracks really runs at ~16 fps), no errors, an idle GPU, `check-18`, and a 40 s swipe run
against the old collide commit.
