# The box: a test machine

Owner, 11 Dec. From this day the box has **no agent of its own**.
The user stopped using Puggie's agents (Orchestrator, VIZ dev, QA
box, VIZ research); everything is built and steered from Claude Code
under herdr-core on the Mac and from the phones. The box goes on
doing the one thing only it can: testing every pull request on a
real GPU, unattended.

What is written here was read from the repo's own files
(`qa/runner/*.service`, `*.timer`, the scripts' headers). Where the
repo cannot say, Puggie's last task filled it in (the end of this
page, "the hand-over").

## What runs there, with nobody watching

Since 13 Dec all of it runs **inside the runner's own container,
`cv-runner`**, as the user `puggie`. Until then it ran in Puggie's
container (`puggie-worker`). The user had that container and its unit
`pi-durable-worker` removed on 13 Dec at 21:16 UTC, so there is no
container to go back to (below).

| What | How it is started | What it does |
|---|---|---|
| The runner's container | host user unit `cv-runner.service` (`podman start -a cv-runner`), enabled; the container has `--restart unless-stopped` | Holds the work. Its main process only keeps it alive (`sleep infinity`); the work arrives by `podman exec` from the units below. |
| The QA runner | `cellular-viz-runner.service`, restarts itself | Watches pull requests. For one labelled `qa-ready` it runs the page checks from the pull request's `qa/experiments/<n>.json` on the GPU, posts the result as a comment, takes the label off. Merges a passing test-set scene by itself (`qa/runner/test-set.mjs`). |
| The test run | `cellular-viz-test-pr.timer`, every 5 minutes | Takes the oldest pull request labelled `runner-test`, runs the node tests and the syntax check in a scratch clone, posts the result, takes the label off. |
| The viewer | `cellular-viz-viewer.service`; port 8787 on the home network through `qa-viewer-proxy.socket` | Reports, builds and the swipe comparison of each run. |
| The conductor's page server | by hand: `qa/runner/conductor.sh` in `cv-runner` (`--label box`), port 8790 through `cellular-viz-conductor.socket` and the tunnel | Serves the pages from the runner's clone. Since 14 Dec the show is served from a pin on the Mac (`tools/start-show.sh`, `docs/CELLULAR_VIZ_BRIEF_SETS.md` stage 2); this stays as the **fallback** and the development route, and is not removed yet. |

The three cellular-viz units name the container only through
`CONTAINER=` in `~/.config/cellular-viz-runner.env`. The ports reach
the container through Unix sockets in the bind-mounted folder, so
they do not depend on which container serves them.

The image is `qa/runner/cv-runner.Containerfile` (Node 26, git, gh,
Chromium's libraries and fonts, Mesa, libatomic1, python3 for
beatd's tests; nothing of Puggie's). Building and creating it: `qa/runner/README.md`, "The
runner's container". It sees the same things Puggie's container saw:
the one bind mount `/home/puggie/pi-durable-worker` at the same path,
the same `HOME` (the `gh` login, `~/node-26`, `~/qa-libs`, the
Playwright browsers live there), the same user (`--userns=keep-id`),
and the GPU (`/dev/dri/renderD128` with the render group) from the
user's `~/.config/containers/containers.conf`, which applies to every
container of this user.

**If cv-runner breaks** there is no other container to switch to:
Puggie's was removed on 13 Dec. Build the image again and create the
container again (`qa/runner/README.md`, "The runner's container",
the rebuild). Everything the runner keeps lives in the bind-mounted
folder, not in the container, so nothing is lost with it. If the
container's name ever changes, stop the three units before changing
`CONTAINER=` in the env file: a unit's stop command reads the file
anew.

The runner's code is the repo's own `qa/runner/`, run from **the
runner's clone** on the box. That clone moves only when
`qa/update-runner.sh` is run inside the container
(`podman exec --env-file ~/.config/cellular-viz-runner.env cv-runner sh <RUNNER_HOME>/qa/update-runner.sh`):
it pulls `main` and restarts the runner and the viewer.

**Since #517's fix (25 Dec, the user's word) the runner runs it by
itself** (`qa/runner/self-update.mjs`): when it is idle it fetches
`main` every 10 minutes, and when `main` is ahead with a change under
`qa/`, `experiments/` or `tools/`, it runs `update-runner.sh`. Never
while a job is queued, running or waiting for the GPU, never during
a test-pr run, never over someone's GPU lock; it holds the GPU lock
itself while it updates. A failed update is logged and not tried again
until the next commit on `main`. Every result comment names the
runner commit that made it (`qa-ready`: its last line, "at runner
`abc1234`"; `test-pr`: the "- runner:" line), and `qa/status.sh` shows
the running commit and the last look at `main`.
`RUNNER_SELF_UPDATE=0` in the env file switches it off. Running it by
hand, as above, still works.

Settings and private paths are in
`~/.config/cellular-viz-runner.env` on the box, never in git.

Other things on the box that are not ours to manage from the repo:
WireGuard (the home VPN), ollama (it shares the one GPU: a busy GPU is
"GPU busy, will retry", never a FAIL, since 25 Dec (#144): the runner
and test-pr wait for an idle GPU before they start, and a run that
fails while the GPU is still busy afterwards, with its own browsers
gone, is retried, not reported as a FAIL. The container cannot see
the host's processes, so only `gpu_busy_percent` shows ollama. Before
that, time-bound tests failed while a model was loaded, as on 8 and
12 Dec).

### What still depends on Puggie

Nothing. Puggie's container and its unit were removed on 13 Dec
(the user's word). What is left of Puggie is only names, places and
images:

- the folder `/home/puggie/pi-durable-worker` (the bind mount: the
  runner's clone, the QA tree, the private data, `HOME`) and the user
  `puggie` own everything; moving them is a separate job;
- the images `localhost/puggie-worker:*` are still in podman's store
  (nothing uses them; `podman rmi` frees the space), and Puggie's app
  files (`app/slopbot`) are still in the folder.

### Housekeeping

- Old run folders: **the nightly prune is off since 29 Dec** (the
  user: "Let's not delete anything now. if it starts growing, then we
  can reintroduce"), after the box's root disk was grown from 100 GB to
  the whole internal NVMe. Nothing is deleted. `RUNNER_PRUNE=1` in the
  env file turns it back on, as it was built (the user, 25 Dec, after
  the disk filled twice that day with 9 GB of run folders;
  `qa/runner/prune.mjs`). When on: once a UTC night, between
  03:00 and 07:00 UTC, and only when the runner is idle (nothing
  queued, running or waiting at the GPU gate, no test-pr run, no
  GPU lock: the self-update's guard), it holds the GPU lock and runs
  `qa/prune-runs.sh --days 3 --cap-mb <cap> --delete` on `QA_HOME`: the runs older
  than 3 days go, each scene's newest stays however old. Then a size
  cap (#692, after 18 GB of runs filled the disk on 28 Dec): if all
  run folders together are still over `RUNNER_PRUNE_CAP_MB` (default
  8000 MB), the oldest go next, by the date and time in their names,
  until they fit (`--cap-mb`). Each scene's newest run is never
  deleted, even when that leaves them over the cap; the log then
  says "prune: still over the cap: N MB left, …". Not idle
  then: it tries at each idle tick until 07:00, else the next night,
  and the log says so once ("prune: skipped tonight (<day>), busy
  until 07:00 UTC (<the last reason>)"). A failure is logged and waits for the
  next night. The night is saved as done before the delete starts, so
  a restart in the middle never prunes twice. On a full disk, where
  `state.json` cannot be saved, the night is held by the mtime of
  `RUNNER_STATE/prune-night` (an mtime needs no free block), and it
  prunes anyway to free the space; a restarted runner reads that
  marker and does not prune again. On such a disk the GPU lock file
  cannot be written either, so it prunes without it (the runner was
  seen idle, no lock held), and prune-runs.sh's temp list goes to the
  container's `/dev/shm`. The runner's stop ends the delete's whole
  process group and waits until it is empty (SIGKILL to the group
  after 10 s) before it gives the GPU lock back; a delete ended that
  way is not logged as a failure. The runner's log
  has one line per prune ("prune: deleted N run(s), M MB: A older
  than 3 days (… MB), C oldest for the cap of 8000 MB (… MB); L MB
  left; …"), and
  `qa/status.sh` shows the last one ("prune: pruned 5h ago (N run(s),
  M MB; L MB left)", and what it waits for; while it deletes, "prune: started
  1m ago, still deleting"). It is off unless `RUNNER_PRUNE=1`
  is in the env file, and then `qa/status.sh` says "prune: off
  (RUNNER_PRUNE=1 turns it on)", with the last prune after it if there
  was one; `RUNNER_PRUNE_HOUR` / `RUNNER_PRUNE_UNTIL` move
  the hours; the 3 days are not a setting. It is in the runner's
  loop, not a systemd timer, because only the runner knows its own
  queue and the job at its GPU gate.
- By hand, the same script: `sh qa/prune-runs.sh` (from the runner's
  clone, in the container, `QA_HOME` set) lists the runs older than
  30 days (`--days <n>` for another cut), keeping each scene's
  newest; `--cap-mb <n>` then adds the oldest while all runs are over
  n MB; `--delete` deletes them. It never leaves the QA tree's run
  folders and refuses anything under `qa-audio`.
- The runner no longer commits its reports in `QA_HOME`
  (`RUNNER_COMMIT`, off by default since 13 Dec): nobody pushed them
  after the agents stopped. The report files are still written, and
  the viewer reads them.

## Who looks after it now

The Mac builders (`docs/TEAMS.md`). The
rules for touching the machine itself are in
`docs/AGENT_MAC_BUILDERS.md`, "Working on the box".

In short: the runner's code changes by pull request like any other
code; a merged change to it reaches the box when the runner updates
itself (once it is idle and `main` has moved under `qa/`, `experiments/`
or `tools/`, "What runs there" above) or when someone runs
`update-runner` by hand; and the machine is operated with a short list
of commands, never by editing files on it.

## What only Puggie knows: the hand-over

Filled by Puggie's last task on 13 Dec 2026: VIZ dev wrote it from
Orchestrator's and QA box's notes, checked against the repo. QA box
confirmed the events folder, the conductor and the state of
`QA_HOME` on the box itself.

### What the agents did by hand

No script or timer does these:

| Who | What | How often | If nobody does it |
|---|---|---|---|
| VIZ dev | Put `qa-ready` (page checks) and `runner-test` (node tests) on PRs | Every PR | The PR is not tested. Both runs start only from a label. |
| VIZ dev | Merged a PR on the user's "Merge", pinned to the head sha the box tested (`PUT pulls/N/merge` with `sha`), then read `main` | On the user's word | Nothing merges. The runner merges only passing test-set scenes (below). |
| VIZ dev | Opened "vehicle" PRs to test branches the box team did not own | Now and then | Those branches are not tested. |
| QA box | Read the build events (below) and told Orchestrator the results | Every build | Nobody is told. The result comment on the PR is still posted. |
| QA box | Ran `qa/update-runner.sh` after a runner change was merged | After each runner merge | Since 25 Dec the runner does it itself when idle ("What runs there"); by hand only once to bring that code to the box, or with `RUNNER_SELF_UPDATE=0`. |
| QA box | Pushed the report commits in `QA_HOME` with its fixed push | After builds | The commits stay on the box, not pushed (below). |
| QA box | Started `conductor.sh` before a listening session | Each session | No conductor page on :8790. |
| Orchestrator | Gave out the jobs and relayed the user's "Merge" | All the time | Nothing. The Mac builders now do this. |

### The private data folder

- Where: `/home/puggie/pi-durable-worker/data/qa-audio/` (in the
  bind-mounted folder, so the container sees the same path).
- What is in it:
  - `tracks/`: reference audio, beat grids, reference beats and votes
    (about 1.6 GB).
  - `sessions/`: conductor session recordings and logs (about 6.6 GB,
    mode 600).
  - `bakeoff/`: beat-tracker bake-off results (about 2.5 MB).
  - `corpus-map.json`.
- Never commit any of it: the music is copyrighted (R9) and the
  files are large. Its paths live only in
  `~/.config/cellular-viz-runner.env`.
- What reads it:
  - `qa/conduct-serve.mjs` through `conductor.sh` (`CONDUCTOR_TRACKS`,
    `CONDUCTOR_SESSIONS`).
  - The runner (`QA_AUDIO_DIR`, `qa/runner/audio.mjs`): audio checks
    find a track by corpus id through `corpus-map.json` beside that
    folder and serve it only on 127.0.0.1.

### The QA tree (`QA_HOME`)

- Where: `/home/puggie/pi-durable-worker/data/scratch/c14/cellular-viz/`
  (a clone of this repo, separate from the runner's clone).
- Until 13 Dec, after each build the runner committed the reports
  there ("reports of viz-N-R committed as SHA (not pushed)"). Since
  13 Dec it does not (`RUNNER_COMMIT`, off by default); the files are
  still written.
  `qa/commit-reports.sh` commits leftover reports and
  `qa/commit-checks.sh` commits check results, both by hand.
- Results reach the PR comments and the viewer (:8787) either way.
  Only the reports' history in git stopped.

### The board and the events

- Events (`qa/runner/events.mjs`): the runner writes one small JSON
  file per build event (`waiting`, `finished`, `discarded`, `error`,
  `test`) into `QA_EVENTS_DIR` from the env file. QA box's folder
  trigger read them. `qa/emit-test-event.sh` writes a test event to
  check that trigger.
  - Path: `/home/puggie/pi-durable-worker/data/scratch/c2/qa-events/`
    (`QA_EVENTS_DIR` in the env file; QA box confirmed it on 13 Dec).
  - If nobody reads them, nothing breaks. The folder keeps the newest
    500 events and none older than 14 days.
- Board (`qa/runner/board.mjs`): after every build and merge, the
  runner moves the PR's card on the GitHub project board (Project v2
  #1 of borboss366): QA, In progress, Your review, Done. Nobody has
  to read it. If the `gh` login loses its project scope, the moves
  fail but builds go on.

### The `gh` login

- Account: `borboss366` (the user's own account). The runner,
  test-pr and all the Puggie agents used it.
- The runner and test-pr may:
  - post result comments on PRs
  - take the `qa-ready` and `runner-test` labels off
  - move board cards (project scope)
  - merge a passing test-set scene PR pinned to its sha, and write
    `experiments/test-set.json` on `main` (`qa/test-pr.sh`)
- The agents also used it to add labels, open PRs and merge on the
  user's word. With the agents gone, only the scripts above use it.

### After the box reboots

- Linger is on for `puggie`, so user units start at boot.
- `cv-runner.service` starts the container `cv-runner` (and the
  container has `--restart unless-stopped`).
- Runner, viewer and test timer: their host units (`podman exec`,
  `Restart=always`) retry until the container is up, then start by
  themselves.
- The ports: `qa-viewer-proxy.socket` (8787) and
  `cellular-viz-conductor.socket` (8790) are socket units and need
  nothing else.
- The conductor's page server does **not** come back by itself.
  `conductor.sh` is started by hand before a session
  (`qa/runner/README.md`, "Conductor page"). After a reboot, start it
  before a session and check `:8790`.

### In progress on 13 Dec

- No open PR has `qa-ready` or `runner-test`, so the runner's queue
  is empty.
- `QA_HOME` has no unpushed commits, only untracked run artifacts
  (QA box, 13 Dec).

### Stopping the agents, not the container

The agents are not processes you stop on the box.

- Puggie's container's main process is Puggie's worker
  (`node app/slopbot/main.mjs serve ...`), and QA box was a bot
  session inside it. Orchestrator and VIZ dev ran on the phone.
- To stop them, delete or stop the bots in the Puggie app.
- Since 13 Dec the tests do not run in Puggie's container, and that
  container and its unit were removed the same evening. Puggie's
  worker no longer runs on the box.
- **Do not** stop or remove `cv-runner` or disable its unit: that
  stops the runner, the viewer and test-pr.
- Check that the tests still run:
  `systemctl --user status cv-runner cellular-viz-runner cellular-viz-viewer cellular-viz-test-pr.timer`.
