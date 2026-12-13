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

All of it runs **inside one container, `pi-durable-worker`**, as the
user `puggie`. The container was Puggie's home and is still the
tests' home.

> **Stopping the agents must not stop or remove that container.**
> The runner, the test timer and the viewer are started inside it
> (`podman exec …`). No container, no tests.

| What | How it is started | What it does |
|---|---|---|
| The QA runner | `cellular-viz-runner.service`, restarts itself | Watches pull requests. For one labelled `qa-ready` it runs the page checks from the pull request's `qa/experiments/<n>.json` on the GPU, posts the result as a comment, takes the label off. Merges a passing test-set scene by itself (`qa/runner/test-set.mjs`). |
| The test run | `cellular-viz-test-pr.timer`, every 5 minutes | Takes the oldest pull request labelled `runner-test`, runs the node tests and the syntax check in a scratch clone, posts the result, takes the label off. |
| The viewer | `cellular-viz-viewer.service`, port 8787 on the home network | Reports, builds and the swipe comparison of each run. |
| The conductor's page server | by hand: `qa/runner/conductor.sh`, port 8790 through the tunnel | Serves the show's pages from the runner's clone. **Goes away** when the show is served from the Mac (`docs/CELLULAR_VIZ_BRIEF_SETS.md`, stage 2). |

The runner's code is the repo's own `qa/runner/`, run from **the
runner's clone** on the box. That clone moves only when
`qa/update-runner.sh` is run inside the container: it pulls `main`
and restarts the runner and the viewer.

Settings and private paths are in
`~/.config/cellular-viz-runner.env` on the box, never in git.

Other things on the box that are not ours to manage from the repo:
WireGuard (the home VPN), ollama (it shares the one GPU: while a
model is loaded, GPU runs wait and time-bound tests fail, as on
8 Dec).

## Who looks after it now

The Mac builders. `docs/TEAMS.md` gives them the box's files; the
rules for touching the machine itself are in
`docs/AGENT_MAC_BUILDERS.md`, "Working on the box".

In short: the runner's code changes by pull request like any other
code; a merged change to it reaches the box only when someone runs
`update-runner`; and the machine is operated with a short list of
commands, never by editing files on it.

## What only Puggie knows: the hand-over

Filled by Puggie's last task on 13 Dec 2026: VIZ dev wrote it from
Orchestrator's and QA box's notes, checked against the repo. Where
the notes and the repo do not agree, the item says so and names what
to look at on the box. "Not checked" means nobody looked at the box
for that line.

### What the agents did by hand

No script or timer does these:

| Who | What | How often | If nobody does it |
|---|---|---|---|
| VIZ dev | Put `qa-ready` (page checks) and `runner-test` (node tests) on PRs | Every PR | The PR is not tested. Both runs start only from a label. |
| VIZ dev | Merged a PR on the user's "Merge", pinned to the head sha the box tested (`PUT pulls/N/merge` with `sha`), then read `main` | On the user's word | Nothing merges. The runner merges only passing test-set scenes (below). |
| VIZ dev | Opened "vehicle" PRs to test branches the box team did not own | Now and then | Those branches are not tested. |
| QA box | Read the build events (below) and told Orchestrator the results | Every build | Nobody is told. The result comment on the PR is still posted. |
| QA box | Ran `qa/update-runner.sh` after a runner change was merged | After each runner merge | The box keeps running the old runner code (see "What runs there"). |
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
    need the fixed tracks there and serve them only on 127.0.0.1.

### The QA tree (`QA_HOME`)

- Where: `/home/puggie/pi-durable-worker/data/scratch/c14/cellular-viz/`
  (a clone of this repo, separate from the runner's clone).
- After each build the runner commits the reports there. Its log says
  "reports of viz-N-R committed as SHA (not pushed)".
  `qa/commit-reports.sh` commits leftover reports and
  `qa/commit-checks.sh` commits check results, both by hand.
- With no agent: the runner still commits, but nothing pushes. The
  commits pile up in `QA_HOME`. Results still reach the PR comments
  and the viewer (:8787), so nothing breaks. Only the reports'
  history in git stops.

### The board and the events

- Events (`qa/runner/events.mjs`): the runner writes one small JSON
  file per build event (`waiting`, `finished`, `discarded`, `error`,
  `test`) into `QA_EVENTS_DIR` from the env file. QA box's folder
  trigger read them. `qa/emit-test-event.sh` writes a test event to
  check that trigger.
  - Path: the notes say `/home/puggie/pi-durable-worker/data/scratch/c2/qa-events/`,
    but the comment in `events.mjs` says `.../scratch/c14/qa-events`.
    `QA_EVENTS_DIR` in the env file decides. Not checked.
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

- The container `puggie-worker` is created with
  `--restart unless-stopped` and started by the host's user unit
  `pi-durable-worker` (linger is on, so user units start at boot).
  The command is in `qa/runner/README.md`, "The worker container".
- Runner, viewer and test timer: their host units (`podman exec`,
  `Restart=always`) retry until the container is up, then start by
  themselves.
- The conductor does **not** come back by itself. `conductor.sh` is
  started by hand before a session (`qa/runner/README.md`, "Conductor
  page"). The notes said it does come back. The repo says it does
  not, so check `:8790` after a reboot before a session.

### In progress on 13 Dec

- No open PR has `qa-ready` or `runner-test`, so the runner's queue
  is empty.
- Report commits in `QA_HOME` that were never pushed may be waiting
  there. Not checked.

### Stopping the agents, not the container

The agents are not processes you stop on the box.

- The container's main process is Puggie's worker
  (`node app/slopbot/main.mjs serve ...`), and QA box was a bot
  session inside it. Orchestrator and VIZ dev ran on the phone.
- To stop them, delete or stop the bots in the Puggie app. The
  worker and the container keep running.
- **Do not** run `systemctl --user stop pi-durable-worker`,
  `podman stop puggie-worker` or `podman rm puggie-worker`. Each of
  them stops the runner, the viewer and test-pr with it.
- Check that the tests still run:
  `systemctl --user status cellular-viz-runner cellular-viz-viewer cellular-viz-test-pr.timer`.
