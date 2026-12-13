# The box: a test machine

Owner, 11 Dec. From this day the box has **no agent of its own**.
The user stopped using Puggie's agents (Orchestrator, VIZ dev, QA
box, VIZ research); everything is built and steered from Claude Code
under herdr-core on the Mac and from the phones. The box goes on
doing the one thing only it can: testing every pull request on a
real GPU, unattended.

What is written here was read from the repo's own files
(`qa/runner/*.service`, `*.timer`, the scripts' headers). Where the
repo cannot say, the line ends "**hand-over**": Puggie's last task
fills those in (the end of this page).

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

To be filled by Puggie's last task, as facts:

- What the agents did **by hand** that no script or timer does
  (for each: how often, and what happens if nobody does it).
  **hand-over**
- The private data folder: where it is, what is in it (recordings,
  session logs, reference beats), what must never be committed, and
  what in the repo reads from it. **hand-over**
- The QA tree (`QA_HOME`): what is committed from it and by which
  script (`commit-reports.sh`, `commit-checks.sh`), and whether that
  still happens with no agent. **hand-over**
- The board and the events (`board.mjs`, `events.mjs`,
  `emit-test-event.sh`): who read them; whether anything breaks if
  nobody does. **hand-over**
- The `gh` login the runner posts and merges with, and what it may
  do. **hand-over**
- How the container is started after the box reboots, and whether
  the conductor comes back by itself. **hand-over**
- Anything in progress or half-done on the box today. **hand-over**
- How to stop the agents without stopping the container, as exact
  commands. **hand-over**
