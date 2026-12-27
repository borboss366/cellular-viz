# QA runner (systemd service on the box)

Runs the page checks by itself: no commands from chat, no approval cards, and it survives reboots.

```
GitHub (read only, anonymous)          the box
  open PRs ──poll every 2 min──▶  runner.mjs ──▶ git fetch PR head + trusted checks ref
                                       │          experiments/ from the PR, qa/ from CHECKS_REF
                                       ├──▶ node qa/check-NN.mjs --experiments <PR pages>   (headless Chromium)
                                       ├──▶ qa/builds.mjs start / set running / finish     → qa/builds.json → /builds
                                       └──▶ GET-only API: /health /api/status /api/builds /api/log
```

## The three commands QA box types

All of them run inside the runner's container, `cv-runner`. `update-runner.sh` refuses on the host (exit 2, nothing
pulled); from the host use `podman exec --env-file ~/.config/cellular-viz-runner.env cv-runner sh <RUNNER_HOME>/qa/update-runner.sh`.

Always the same strings, so each needs approval once (RUNNER_HOME is the runner's own clone of main):

```
sh <RUNNER_HOME>/qa/update-runner.sh     # pull the runner's clone + kill -TERM the runner; systemd starts the new code
sh <RUNNER_HOME>/qa/run-next.sh          # one round without the service: poll once, run the queue, exit
git -C /home/puggie/pi-durable-worker/data/scratch/c14/cellular-viz push -q     # on its own, as today
```

Two more fixed scripts exist for the rare case something is left over; the runner already does both after every build:
`sh <RUNNER_HOME>/qa/board-sync.sh` (board moves, replaces `qa/board.py`) and `sh <RUNNER_HOME>/qa/commit-reports.sh`
(commits changed .md/.json reports, never pushes).

More, each run alone, no arguments, no pipes (so the judge sees the same string every time):

```
sh <RUNNER_HOME>/qa/status.sh          # read only: runner /health + /api/status (now, queue, last 3 with each build's
                                       # current status), last 10 log lines, viewer HTTP codes for / and /builds, gpu_busy_percent
sh <RUNNER_HOME>/qa/swipe-ready.sh     # ask the runner for a swipe on every build that finished green without one (it records
                                       # them at its next poll and the builds land on the grading page; experiment builds
                                       # only, open PRs and PRs merged in the last 3 days). Experiment files
                                       # without "swipe" get a default one (first variant, new vs base, 30 s) from now on.
sh <RUNNER_HOME>/qa/emit-test-event.sh # write one "test" event into QA_EVENTS_DIR (the runner writes finished / discarded /
                                       # waiting / error events there for QA box's folder trigger)
```

Daily runs on main (no script): the runner re-runs each experiment file listed in `qa/runner/daily.json` once a UTC
day at main's head, inside its daytime window (08–20 UTC, clear of the ML jobs). They are builds of kind `daily`
(`daily-159-1`, `-2`, …): never a round of the PR, never settled to merged, no swipe. `DAILY_EXPERIMENTS`,
`DAILY_FROM_UTC` and `DAILY_TO_UTC` in the env override the file.

```
sh <RUNNER_HOME>/qa/commit-checks.sh   # in QA_HOME: commit only qa/check-*.mjs, todo.json, builds.json and the .md/.json
                                       # reports as "QA box"; never videos/screenshots, never pushes; nothing changed = no-op
sh <RUNNER_HOME>/qa/test-pr.sh         # PR from ~/.cache/cellular-viz-runner/test-pr, else the OLDEST open PR labelled
                                       # runner-test: /tmp/test-pr clone, node --check qa/runner/*.mjs + node --test; PASS/FAIL,
                                       # then one comment on the PR (result, counts, failing tests, commit) and the label off
                                       # (kept if the head moved during the run); TEST_PR_POST=0 prints it instead;
                                       # the timer (below) runs it every 5 min, one run at a time (a lock); a failing
                                       # browser test (*-smoke) runs once more, alone: PASS (1 flaky: <test>), named
                                       # and counted in ~/.cache/cellular-viz-runner/flaky.tsv (3 in a week = a finding
                                       # for the code's owner), or FAIL when it fails twice; never skipped
```

`board-sync.sh` prints at most 8 lines (failures first) and a count; `node qa/runner/board.mjs sync --verbose` prints all.
The viewer (`qa/serve.mjs`) is code like the runner: bugs go to VIZ dev as PRs, and `update-runner.sh` restarts it.

Nothing about which PR to run is on a command line: the runner finds the work itself (below). Both scripts read
`~/.config/cellular-viz-runner.env` inside the container if it is there (`RUNNER_ENV` points elsewhere). Otherwise
`run-next.sh` uses `RUNNER_STATE/runner.env`, the copy of its settings the service writes every time it starts
(the host's env file isn't visible in the container), so no copy by hand is needed. No ad-hoc probing on the box: a probe QA box needs is a field in the PR's experiment file
(`debug`, see `qa/experiments/README.md`), and a probe that doesn't exist yet is a small runner PR.

## Experiments: PRs labelled `qa-ready`

A PR labelled `qa-ready` (`RUNNER_LABEL`) carries `qa/experiments/<PR>.json`, its experiment file. Format, gates, swipe
and debug probes: [`qa/experiments/README.md`](../experiments/README.md). For every new head commit of such a PR the
runner validates the file, then runs it with its own measuring code (`exp-run.mjs`, `experiment.mjs`, `probes.mjs`,
`gpu.mjs`, copied from this clone, never from the PR or the checks ref) and the check scripts it names (from
`CHECKS_REF`). Results go to `qa/<id>/runs/<YYYY-MM-DD-HHMM>-pr<N>/` in QA box's tree (`check.md`, `report.md`,
`results.json`, `stills/`, `debug/`, `checks/`, `gpu-gate.json`), the swipe run to `qa/<id>/runs/<stamp>-pr<N>-swipe/`,
and the build to `qa/builds.json` (start → running → finish, with `--swipe` when there is one).
Pass or fail is in `state.json` (`recent`) and `/api/status`.
Unlabelled PRs keep the page checks below.

### Knob ends are reported, not gated (the user, 1 Dec)

**Light, flash and GPU gates bind at the middle setting only (no knob moved, beat gain 1, every knob at its default).
Knob ends are run and reported, not gated.** The runner does this itself, for every experiment:

- `experiment.mjs` `knobEnd` finds the runs at a knob end: `beatGain` other than 1, a knob param (the page's `*Knob`
  names in the PR's `experiments/set.json` and `test-set.json` and the file's `testSet`, `macro1`–`macro8`, the file's
  `knobs`) at a value the scene isn't played at, or a variant with `"knobEnd": true`.
- `evalGates`: an own gate on light or frame cost (`lum.*`, `clip`, `clip.mean`, `fps`, `fps.p05`, `frameMs.*`,
  `longFrames`) gates the middle runs only; the knob-end runs are reported in the row ("not gated: knob end, the user's
  call"), and a gate with only knob-end runs is an ℹ️ "would fail" / "would pass" row.
- `shared.mjs`: a `shared.variants` pass at a knob end turns its flash, comfort (light) and GPU-time rows into ℹ️
  rows named `… (knob end, the user's call)`; the default URL's pass always gates.
- Rows that check a value (`value.*` like "g is 3", errors, beat match, clock booking, the drop row, the plumbing rows)
  gate at every setting.

**General flash is a notice (the user, 1 Dec evening, #427):** on every page the general flash row is ⚠️
"flash notice: <share> of a window" with its numbers and evidence, never ❌ (`check-gating.mjs` `generalFlashRow`;
the per-page list of 30 Oct is gone). The result comment names it on its first lines (`**Flash notice:**`), and a
scene with a notice does not join the test set by itself. Red flash, the light and comfort rows and GPU still bind.

**Hosted scenes and no silent skips (1 Dec, #408):** an experiment with `"page": "scene"` gets its shared passes
on `scene.html` with `s=<id>` in every query (`shared.mjs` `experimentPage`, `sharedPasses`). Before this fix every
hosted scene's shared passes were skipped without a row. Now, when shared passes are expected and none can run, or
one can't start, a failing row says why (`noSharedWhy`, `appendNoShared`).

The ℹ️ rows that would fail are in the PR comment under "Report-only, would fail". The rules and the full row list:
[`qa/experiments/README.md`](../experiments/README.md), "Knob ends".

## Viewer at :8787 (a service too)

`cellular-viz-viewer.service` only starts and stops the fixed script `qa/runner/viewer.sh` from RUNNER_HOME (main's
clone) inside the container, with `Restart=always`; the unit holds no logic, so it never changes. `viewer.sh` runs
main's `qa/serve.mjs` on QA box's data in QA_HOME (`QA_HOME` tells serve.mjs and builds.mjs where the runs, grades and
builds are), so the viewer only runs merged code. It first stops a viewer started some other way (the old `nohup` one)
and a stale socket, then writes `RUNNER_STATE/viewer.pid`. The socket is `VIEWER_SOCKET`, by default `qa-viewer.sock`
next to `RUNNER_SOCKET`, so the host's existing :8787 forward keeps working. `update-runner.sh` restarts the viewer
as well, so a merged change to `serve.mjs` is live after one update.

Install once on the host (the user, no sudo), like the runner unit:

```
cp /home/puggie/pi-durable-worker/data/cellular-viz-runner/qa/runner/cellular-viz-viewer.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now cellular-viz-viewer
```

Check it took: `systemctl --user status cellular-viz-viewer` is active, http://192.168.8.164:8787/builds answers,
and `update-runner.sh` prints `stopped viewer <pid>` and the page is back within a few seconds.

## test-pr every 5 minutes (a timer)

`cellular-viz-test-pr.timer` starts `cellular-viz-test-pr.service` 2 minutes after boot, then 5 minutes after each
run ends, so two runs never overlap. The service is one run of the fixed script `qa/test-pr.sh` from RUNNER_HOME inside
the container. Each run takes the oldest open PR labelled runner-test, tests it, posts one comment on the PR and
removes the label (docs/TEAMS.md "Testing: who proves what"). With no PR waiting it prints one line and exits 2.
The unit holds no logic, so a change to `test-pr.sh` arrives with `update-runner.sh`.
- Exit 0 (PASS) and 1 (FAIL) are results, posted on the PR. Exit 2 means no PR waiting, another run holds the lock,
  the GPU lock stayed busy (below), or the guard refused the PR. None of these marks the unit failed. A failed unit
  means podman or the container is missing.
- A number in `~/.cache/cellular-viz-runner/test-pr` is used for one run, then the script deletes the file.
- The tests run on Node 26 (the user, 7 Dec: V8 12.4 and 14.6 measure allocations differently, #453): `test-pr.sh`
  puts `$HOME/node-26/bin` first on the PATH, as the container sees `$HOME`. `TEST_PR_NODE_DIR` in the env file
  points elsewhere. Every comment has a `- node: v26.x (V8 14.x)` line; a `v22` there means the container did not
  find Node 26 and the tests ran on the old node.
- A test that skips itself (`ok N - <case> # SKIP <reason>`: the browser net's "not judged" cases, #559) is named in
  the comment with its reason, one line each, cut at 300 characters with `...`, the first 30 then `and N more`
  (`qa/runner/skips.mjs`, from RUNNER_HOME like `flaky.mjs`). The skips listed are the first run's, except a browser
  test file whose retry alone decided the PASS: its skips are the retry's, and the heading says so. No skips: no list.
  Every `# SKIP` line, the retries' too, is also in the journal whole.
- A run by hand while the timer runs one exits 2: they share `/tmp/test-pr`, so `test-pr.sh` takes a lock first.
- One heavy thing at a time (docs/TEAMS.md "The gate must mean something", step 2): the test run holds the box's GPU
  lock (`GPU_LOCK`, the runner's builds and `qa/gpu-lock.sh` take the same one), so a page build and the browser
  tests never share the box. The unit tests run side by side as before; then each browser test (`*-smoke.test.mjs`)
  runs alone, one file after another, and the counts of all the runs are summed. If the lock stays busy for
  `TEST_PR_GPU_WAIT_MIN` (default 30) minutes, the run exits 2 and posts nothing; the label stays for the next run.
- The timer runs at any hour, ML job windows included: the GPU lock does not see the host's ML jobs. Stop the timer
  while the ML jobs need the box, if they must not share it.

Install once on the host (the user, no sudo), like the viewer:

```
cp /home/puggie/pi-durable-worker/data/cellular-viz-runner/qa/runner/cellular-viz-test-pr.service ~/.config/systemd/user/
cp /home/puggie/pi-durable-worker/data/cellular-viz-runner/qa/runner/cellular-viz-test-pr.timer ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now cellular-viz-test-pr.timer
```

Check it took: `systemctl --user list-timers cellular-viz-test-pr.timer` shows the next run, and
`journalctl --user -u cellular-viz-test-pr -n 30` shows the last run's lines. To pause it:
`systemctl --user stop cellular-viz-test-pr.timer` (`start` resumes it). To stop it for good:
`systemctl --user disable --now cellular-viz-test-pr.timer`.

## The test set (scene PRs merge by themselves)

The user, 29 Nov (the rules: docs/TEAMS.md "The test set", #359): agents make scenes all day, the box tests them,
and the scenes that pass land in the test set (`experiments/test-set.json`). The user auditions them in the evening
(`set.html?set=test`, and "Open slots" there for `slot.html?set=test` on the controller) and promotes the good ones
to the show set (`experiments/set.json`). The show never opens `?set=test`; nothing but a promotion changes the show
set.

### The automatic merge

A PR merges by itself after a PASS (also `PASS (n flaky: ...)`) only when all of these are true.
`qa/runner/test-set.mjs` decides, from the runner's own copy:
- Its `qa/experiments/<PR>.json` has the opt-in, the scene's entry as in set.json. A new scene runs on the scene host
  (#374) and ships no page of its own:
  `"testSet": { "name": "Neon Rain", "page": "scene.html", "query": { "s": "30-neon-rain", "speedKnob": "2" } }`.
  The module `experiments/30-neon-rain.mjs` is one of the files the PR adds, and the scene is not in set.json.
  A scene with its own page still works the old way: `"page": "30-neon-rain.html"`, the page added by the PR.
  The test set keys a hosted scene by its name (`scene.html:s=30-neon-rain`), so two hosted scenes never replace each
  other. Today the host also needs the scene's entry in `experiments/host/adapters.js`, an existing file: until the
  host runs a scene without it, a hosted scene's PR merges by hand.
- It only ADDS files, and each is a scene file `experiments/NN-*.html|.mjs|.js|.json`, its own
  `qa/experiments/<PR>.json` or a test `qa/runner/test/*.test.mjs`. Nothing that exists changes, so nothing it does
  reaches the show, shared code or another scene. A change to a scene (also one in the test set) merges by hand.
- Its author is on `TEST_SET_AUTHORS` (default borboss366).
- **The runner's qa-ready result on the same commit is a PASS with no flash notice** (the user, 1 Dec, #427;
  `qaVerdict`). The general flash row no longer fails a run, so a scene with a notice waits for the user's look. If the
  qa-ready run hasn't finished yet, the line says so: add `runner-test` again after it, or the user merges.

Then test-pr.sh merges it, pinned to the tested commit, and adds the entry to `experiments/test-set.json` on main,
with `"pr"` and `"added"` (the day). test-pr.sh is the only writer of that file, and the write is pinned to the file's
blob, so a change in between fails and is not overwritten. The result comment has a "test set:" line: merged (with
the merge commit), not merged and why, or what failed. Any other PR is as before: the result is posted and the user
merges. `TEST_SET_MERGE=0` in the environment turns the merges off; `TEST_PR_POST=0` (a dry run) never merges.

### Promotion (by hand)

A "promote X" PR is valid only when X's `qa-ready` run has passed (the light, flash and GPU gates): the automatic
merge runs the test suite only. The PR moves X's entry from test-set.json to set.json (with scene-set.test and the
runbook), links the passing run in its body, and gets runner-test. It changes set.json, so it never merges by itself:
the user merges it.

### The 7 days (by hand)

`sh qa/test-set-prune.sh` lists the test-set scenes 7 or more days old (from `"added"`). With `--open` it opens one
PR that removes them: their entries and the files their PRs added, but a file that another file still names (a module
a later scene reuses) stays, and the PR says so. The PR gets runner-test; the user merges it. A promoted scene is not
in test-set.json, so it is never listed. QA box runs it once the user approves it as a fixed script.

### A scene merged by the head (the check)

"When the head merges a scene itself" (docs/AGENT_MAC_BUILDERS.md, the user, 27 Dec) starts only when a script
says yes: `node qa/runner/scene-merge-check.mjs <PR> [--sets <dir>] [--json]`, run from an up-to-date main checkout
(it refuses unless it and the runner modules it imports are the same blobs as origin/main's). It reads the PR through `gh api` GETs
and git objects only, never checks it out or runs it, and writes nothing to GitHub. Yes, or no with every reason:

- **files**: only the scene's own (`mergeOwnFile`): its modules `experiments/<id>[-<part>].*` (tied to its name), its
  still, its QA file, its tests and the box's list above (tied to its number NN), plus a wider list for this check
  only, `tools/blender/NN-<part>.mjs` and `qa/runner/test/fixtures/<tag>NN-<part>.json`, flat. A file on the wider list
  named (`git grep -z`, main's tree and the head's, the check's own two files left out) by any file in `experiments/`,
  `qa/` or `tools/` that is not the scene's own is a no. A change to the scene's own files is fine; removed or renamed
  is not (a rename's old path is checked too), nor a symlink. A new scene's number is no other scene's on main
  (`numberTaken`, the box's rule). GitHub's file count must equal the list read, and be under its limit of 3000.
- **show**: `set.json` and `test-set.json` untouched, and no scene of the scene's number in either or in a named set.
  The named sets' folder comes from `--sets <dir>` or `CONDUCTOR_SETS`, read only; neither, or the folder, a set, its
  JSON or an entry without its scene not reading, is a no. Of a named set it prints yes or no and, on a no, the set's
  name: never its content or the files (the user, 27 Dec; docs/AGENT_MAC_BUILDERS.md names this script as the one
  exception that reads the show's sets).
- **box**: the box's newest `test-pr` comment on the full head sha says PASS (flaky counts), and its newest `qa-ready`
  comment on the head (its 7 characters, its `viz-<PR>-<k>` marker) says PASS with no flash notice in any form. A box
  comment is by the repo's owner account, has the box's exact first line, and ends with `<!-- pi -->`. The box and the
  sessions post under the same account, so the login only shuts out other accounts; the marker and the exact first
  line are what a session's comment does not have. Stricter than `qaVerdict`, which the box's own merge keeps. The
  QA file must make qa-ready open this scene: it must validate (`experiment.mjs`, main's copy), and on the scene host
  `params.s`, every run `expand()` makes (variants, sweep) and every variant as it is (its shared pass and swipe, which
  leave the sweep out) must be the scene; or its page is the scene's own and in the head.
- **sizes**: `sizeCheck` above on the scene as it will be after the merge: the PR's own files at the head's sizes,
  and every other file of its number under `experiments/assets/NN/` and `tools/blender/NN-*` at origin/main's (any
  depth and type; a symlink there does not read). A file over 6 MB is a no even when this PR does not touch it.
- **hold**: no `hold` label; open, into main, not a draft, merging cleanly; the PR read again at the end with the same
  head, state, draft, base, labels and file count, and `pull/<PR>/head` fetched to the head. An entry of set.json or
  test-set.json that names no scene is a no under show.

Anything that does not read is a no. It lists, unchecked, what the head confirms in the PR: the reviews, the user's
OK of the look with stills, and a pack's licence note. Exit 0 yes, 1 no, 2 usage. On yes it prints the commit to
merge pinned to. Tests: `qa/runner/test/scene-merge-check.test.mjs`.

### What the code enforces, what is procedure

| rule (docs/TEAMS.md "The test set") | how |
|---|---|
| only a PR that adds a new scene outside the show set merges by itself | code: test-set.mjs `classify` (the runner's copy) |
| FAIL never merges; `PASS (n flaky)` does | code: test-pr.sh (`FAIL -eq 0`) |
| the merge is the tested commit | code: the merge call's `sha` |
| the test set is not the show | code: set.html and slot.html read set.json unless `?set=test`; procedure: the show never opens `?set=test` |
| promotion needs the user's keep and a passed qa-ready run, linked | procedure: the promotion PR's body; the user merges |
| scenes not promoted in 7 days are removed | code: test-set-prune.sh finds them and opens the PR; procedure: QA box runs it, the user merges |
| a scene is built from the skill, with its five lines of the look | procedure: the builder's PR |

## After each build (the runner, not QA box)

1. **Builds log:** `qa/builds.mjs` start → running → finish `--check <dir>` [`--swipe <url>`], and merged when the PR merges.
2. **History:** `qa/history/<YYYY-MM-DD-HHMM>-runner-pr<N>-<page>.md` (build, result, report, swipe, GPU readings) and the
   same-name `.sh` with every command the runner ran for it, in order.
3. **Reports commit** (`RUNNER_COMMIT=1`, **off by default since 13 Dec**: with no agent nothing pushes them, so they only
   piled up in QA_HOME; the report files are written either way and the viewer reads them): a local commit in QA_HOME of only that build's `.md`/`.json` files, the history
   entry and `qa/builds.json` (no stills, no videos). Other staged work in QA_HOME stays staged. The message comes from
   the results: `qa: #57 25-shape-shifter-2 @e046b75 failed 13/15 (viz-57-7)`, then the failed gates and where the
   report is. It never pushes: QA box's push command sends it.
4. **Board** (`RUNNER_BOARD=1`, `board.mjs`, with the box's gh login): the latest build of each open PR moves its card
   (queued/running → QA, failed → In progress, ready → Your review, merged → Done); closed items → Done; open items not
   on the board → Ideas. Each build moves a card once (`RUNNER_STATE/board.json`), so a card moved by hand stays put
   until the PR's next build. The first sync (no board.json yet) only records the builds there are and moves no card
   for them. A failure that is only "no check script for this page" moves nothing (that is QA box's gap, not dev's),
   nor does a queued/running build older than `RUNNER_TIMEOUT_MIN` that never finished; a finished "running" build
   (every gate passed, swipe run to come) counts as Your review.
5. **PR comment** (`RUNNER_PR_COMMENT=1`, `pr-comment.mjs`, with the box's gh login): each qa-ready build posts one
   comment on its PR, as test-pr.sh does for runner-test. The comment has the verdict (PASS only when every gate
   passed), the gate count, each failed gate with its value, the report-only rows that would fail, and links to the
   report, the build and the swipe on the viewer (`RUNNER_VIEWER_URL`). If the PR's head moved since the build, it
   says so. A hidden `<!-- qa-ready <build id> -->` line keeps it to one comment per build. A daily run, a swipe-only
   job and a discarded (contended) run post nothing.

The commit uses QA_HOME's git identity, or `RUNNER_GIT_NAME` / `RUNNER_GIT_EMAIL` (default `QA box`,
`qa-box@puggie.local`) when it has none. If the commit fails, what it staged is unstaged again.

A failed step is logged and never fails the build.

## GPU gate

Before every build (both kinds) the runner takes the box's GPU lock (`GPU_LOCK`, one GPU job at a time, whoever runs it)
and waits until `gpu_busy_percent` stays at or under `GPU_IDLE_MAX` % for `GPU_IDLE_SECS` readings in a row. The readings
go with the result (`gpu-gate.json` and an ℹ️ row in `check.md`). If the GPU stays busy for `GPU_WAIT_MIN` minutes
nothing is measured: the job stays queued and is tried again after the next poll, and `/api/status` shows why (`gpu`).
Each measured run also records `gpuBusy` just before its page opens, so an experiment can gate on it.

Tests (no browser, no network): `node --test qa/runner/test/*.test.mjs` (Node 22 does not search a folder given to `--test`).

## What it does (unlabelled PRs)

1. Every `RUNNER_POLL` seconds it lists the open PRs (ETag, so an unchanged list costs nothing).
2. For a PR with a new head commit, from an allowed author and a branch in this repo, it reads which
   `experiments/NN-*.html` the PR touches and queues one build per page. A newer commit replaces a queued older one.
   A page the PR deletes starts no build. A hosted scene (one module on the scene host, `scene.html?s=NN-name`) counts
   as touched when one of the files its `qa/runner/checks.json` entry lists under `files` changes, under
   `experiments/` (one `*` for one or more characters): `"13-flow-lab": { …, "files": ["13-flow-lab.mjs",
   "13-flow-lab-*.mjs"] }`. The list is in checks.json, not taken from the catalogue, because the poll decides from
   the PR's file list alone; the catalogue is made by importing the PR's modules in a fetched tree. A hosted scene
   with no entry there (Hodge, Aurora, …) gets no page build; its experiment file checks it at qa-ready
   (`qa/runner/touched.mjs`).
3. One build at a time:
   - fetch `refs/pull/N/head` and `CHECKS_REF` into its own clone
   - take `experiments/` from the PR commit and `qa/` from `CHECKS_REF`
   - run the page's check (`qa/runner/checks.json`, else `check-NN.mjs` by page number); a hosted scene's check
     opens `scene.html?s=NN-name` itself, and the shared gates open it there when the tree has no `NN-name.html`
   - copy the result folder into QA box's tree and finish the build with `builds.mjs`:
     - failed → waiting on dev
     - all gates passed → waiting on QA box for the swipe run, then ready
4. When a PR is merged, its builds are marked merged.

QA box keeps the parts that need taste or a push: swipe runs, rulings, the one push at ready-to-merge.
QA box's own commit watcher should stop once this runs, so no commit is checked twice (the runner also skips a commit
that already has a build for that page).

## Guard rails

- **Check scripts never come from the PR.** A PR can change `qa/check-*.mjs`, so the runner takes `qa/` from
  `CHECKS_REF` (QA box's `qa/headless-runner` until #20 is merged, then `main`). Only the PR's pages run, inside
  the browser sandbox. **One exception:** the catalogue of scenes (#555). The runner makes `experiments/scenes.json`
  in each tree before a page opens, with `tools/scene-catalogue.mjs` from the same trusted ref (never the PR's).
  To read each scene's `HOST`, `CONTROLS` and `DETAIL`, that script imports the PR's `experiments/NN-*.mjs`
  modules in Node, outside the browser sandbox. For that code the runner relies on the next rail, as `test-pr.sh`
  does when it runs the PR's tests.
- **No forks, allowed authors only** (`RUNNER_AUTHORS`).
- **No token.** It reads GitHub anonymously and never pushes.
- **Read-only API** on 127.0.0.1 or a Unix socket. Nobody can send it commands.

## Install (once, on the host)

After #59 is merged, as your normal user on the box (over SSH):

```
loginctl enable-linger $USER                                           # user services start at boot and survive logout
cp qa/runner/cellular-viz-runner.service ~/.config/systemd/user/
cp qa/runner/runner.env.example ~/.config/cellular-viz-runner.env      # fill in the paths
systemctl --user daemon-reload && systemctl --user enable --now cellular-viz-runner
```

Check it took:

- `systemctl --user status cellular-viz-runner` says active (running)
- `journalctl --user -u cellular-viz-runner -f` shows `runner up: …` with no errors after it
- the next commit on an open PR appears on `/builds` as queued, then running, with nobody touching anything

Only then does QA box switch its own commit watcher off, so there is no gap where nobody checks commits.

It restarts itself: `Restart=always` every 30 s with no start limit, so a crash mid-check, a reboot or the
container restarting heals by itself instead of leaving the pipeline stopped.

Updates need no host step: inside the container, `git -C $RUNNER_HOME pull`, then
`kill -TERM "$(cat $RUNNER_STATE/runner.pid)"`; systemd starts the new code 30 s later.
A dry run next to the service needs its own state folder (`--once --state /tmp/runner-dry`); with the
service's folder `--once` refuses, so it can never stop the service's runner.

A crash exits with code 70 and shows as Failed in `systemctl --user status` (exit 1 and 143 count as a clean stop,
because that is what `podman exec` reports when systemd stops it); `runner.log` has the stack.

A change to the unit file itself (rare) is a host step: copy it again to `~/.config/systemd/user/`, then
`systemctl --user daemon-reload && systemctl --user restart cellular-viz-runner`.

Optional API from the host or the LAN: `cellular-viz-runner-api.socket` + `.service` (systemd-socket-proxyd,
as for the 8787 viewer), then `curl http://127.0.0.1:8788/api/status`.

Try one round by hand first, inside the container: `node qa/runner/runner.mjs --once` (polls once, runs the queue, exits).

## The runner's container (`cv-runner`)

Since 13 Dec the runner, the viewer, test-pr and the conductor's page server run in their own container, `cv-runner`,
not in Puggie's. Its image is [cv-runner.Containerfile](cv-runner.Containerfile): Node 26, git, gh, Chromium's
libraries and fonts, Mesa for the GPU, libatomic1, python3 (beatd's tests), and nothing of Puggie's. Its main process is `sleep infinity`; the
work arrives by `podman exec` from the host units (`CONTAINER=cv-runner` in `~/.config/cellular-viz-runner.env`).
It sees what Puggie's container saw: the one bind mount `/home/puggie/pi-durable-worker` at the same path, the same
`HOME` (`.../home`: the gh login, git identity, `~/node-26`, `~/qa-libs`, the Playwright browsers), the same user
(`--userns=keep-id`), and the GPU from the user's `~/.config/containers/containers.conf` (`/dev/dri/renderD128`, the
render group kept), which applies to every container of this user.

Build and create, on the host as the normal user (nothing else stops):

```
podman build -t localhost/cv-runner:latest -f qa/runner/cv-runner.Containerfile qa/runner
T=/home/puggie/pi-durable-worker
podman create --name cv-runner --init --userns=keep-id --restart unless-stopped -v "$T:$T" -w "$T" -e HOME="$T/home" \
  localhost/cv-runner:latest sleep infinity
cp qa/runner/cv-runner.service ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable --now cv-runner
podman exec cv-runner sh -c 'node --version; ls /dev/dri'          # v26.x, renderD128
```

A rebuild (with the queue empty, `qa/status.sh`): build the image again, then `systemctl --user stop cv-runner` (so its
unit does not start the old one again), `podman rm -f cv-runner`, the same `podman create`, `systemctl --user start
cv-runner && systemctl --user restart cellular-viz-runner cellular-viz-viewer cellular-viz-test-pr.timer`. This is how it
was done on 13 Dec when python3 was added.
The conductor's page server is started again by hand (below).

There is no other container to roll back to: Puggie's (`puggie-worker`, unit `pi-durable-worker`) was removed on
13 Dec. If cv-runner breaks, rebuild it as above; its state lives in the bind-mounted folder. If the container's name
ever changes, stop the three units before editing `CONTAINER=`: their stop commands read the env file anew.

History: until 13 Dec everything ran in Puggie's worker container `puggie-worker` (started by the host unit
`pi-durable-worker`), from Puggie's own image; [puggie-worker.Containerfile](puggie-worker.Containerfile) is the copy
kept here since 7 Dec, when the fonts and libatomic1 were added by rebuilding that image. That rebuild (and its
rollback) is in this file's git history before 13 Dec. The container and its unit were removed on 13 Dec at 21:16 UTC.

## Conductor page (:8790)

The conductor page (#188) for listening sessions from the laptop: `qa/runner/conductor.sh` runs main's
`qa/conduct-serve.mjs` inside the container on `conductor.sock` in the data folder, and two host units forward :8790
to it (the container publishes no ports). How to use the page: [qa/CONDUCTOR_GUIDE.md](../CONDUCTOR_GUIDE.md) (also the
"Help" button or `?` on the page). On the box itself (the host), as the normal user:

1. Once: add two lines to `~/.config/cellular-viz-runner.env`, with paths as the container sees them (the private
   tracks folder, and where the session logs go; both stay out of git, R9):
   ```
   CONDUCTOR_TRACKS=/path/inside/container/to/the/private/tracks
   CONDUCTOR_SESSIONS=/path/inside/container/to/conductor-sessions
   ```
2. Once: install the two units:
   ```
   cp /home/puggie/pi-durable-worker/data/cellular-viz-runner/qa/runner/cellular-viz-conductor.{socket,service} ~/.config/systemd/user/
   systemctl --user daemon-reload && systemctl --user enable --now cellular-viz-conductor.socket
   ```
3. Before each session, start the server (`$RUNNER_HOME` is expanded inside the container, from the env file; its
   log is `conductor.log` in the runner state folder):
   ```
   podman exec -d --env-file ~/.config/cellular-viz-runner.env cv-runner sh -c 'sh "$RUNNER_HOME/qa/runner/conductor.sh"'
   ```
   and afterwards, to stop it:
   ```
   podman exec --env-file ~/.config/cellular-viz-runner.env cv-runner sh -c 'sh "$RUNNER_HOME/qa/runner/conductor.sh" stop'
   ```
4. On the laptop: run `ssh -L 8790:localhost:8790 puggie@192.168.8.164`, then open http://localhost:8790/

The LAN address http://192.168.8.164:8790/ plays audio only: it is not a secure origin, so Chrome gives it no
AudioWorklet and the clock cannot listen (the page shows a red "Clock is off" banner). localhost through the tunnel is
a secure origin: the clock works there in both modes (`?clock=line` takes the mixer), and the tracks stay on the box.

## API (GET only)

| path | what |
|---|---|
| `/health` | `{ok, running, queued}` |
| `/api/status` | settings, last poll, GitHub rate left, the running build, the queue, the last 30 results |
| `/api/builds` | the latest line of every build in `qa/builds.json`, newest first |
| `/api/builds/<id>` | every line of one build |
| `/api/log?lines=200` | the runner's log tail |
