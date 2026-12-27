> **History.** The page as it stood until 23 Dec, from the time of two teams
> (27 Nov to 11 Dec). The live rules are in `docs/TEAMS.md`.

# One team and a test machine (was: two teams, one repo)

## From 11 Dec

**The user stopped using Puggie's agents.** There is one team now:
Claude Code sessions on the Mac under herdr-core, steered from the
desk and from the phones, with the owner (reviewer) writing briefs.
The box stays as a test machine with no agent: `docs/BOX.md`.

What that changes on this page:

- **Every file the table below gives to "Box" is the builders'.**
  One team, so the rule "do not change the other team's file" has
  nothing left to guard. What replaces it: a change under
  `qa/runner/`, to a `qa/check-*.mjs` or to a box script is proven
  by the box's own run on that pull request, and reaches the box
  only by `update-runner` after the merge
  (`docs/AGENT_MAC_BUILDERS.md`, "Working on the box").
- **The gate does not change.** Every pull request still gets the
  box's run before the user merges it, and nobody merges their own
  work.
- **The test set's merge-by-itself still happens**; it is the
  runner's script, not an agent.
- Tasks listed below under the box's name are nobody's until the
  owner or the user names them again. None is picked up unasked.
- Where this page says "ask the Orchestrator" or "hand over to the
  box", read "do it under the rules for working on the box, or ask
  the user".

The rest of this page is kept as written on 27 Nov, for the reasons
behind the rules.

---

# Two teams, one repo (27 Nov)

Owner, 27 Nov. The user is moving the main coding to Claude Code on
his Mac (several sessions run side by side under herdr) and keeping
Puggie's agents on the box for testing and non-critical work. This
page says who owns what, so the two teams do not write over each
other. It applies from the day this file is merged.

## The one rule that makes it safe

**Every pull request gets the box's QA run before it is merged,
whoever wrote it.** The box is the gate for both teams. Nobody merges
their own work; the user merges.

## Who owns what

| Area | Owner |
|---|---|
| `beatd/` (the beat sources service and its plug-ins) | Mac builders |
| `experiments/clock.js`, `shared-link.js`, the conductor page, the controller code | Mac builders |
| Scenes, the scene kit, `experiments/slot.*`, `set.json` | Mac builders |
| `qa/conduct-serve.mjs`, `qa/beat-relay.mjs` | Mac builders |
| The QA runner, its checks and scripts (`qa/runner/`, `qa/check-*.mjs`, `qa/strip.mjs`, `qa/bakeoff*`) | Box |
| Scorers and reference tools (`qa/conduct-score.mjs`, `qa/ref-beats*`) | Box |
| The box's services (its runner, its conduct-serve, the private data folder) | Box |
| `tools/` start and check scripts | whoever the brief names |
| `docs/` briefs | the owner (reviewer) |
| Runbooks and guides in `docs/` | the team that built the thing described |
| `notes/` session notes | the show helper on the Mac |
| `experiments/clock-tracker.js` | nobody; closed |

- A file has one owner. To change a file you do not own, ask its
  owner through the user, or hand over a finding. A test for your own
  change may live under `qa/runner/test/`; that is not a change to
  the runner.
- **A task already started stays with the team that started it,**
  whatever the table says. Nothing is taken over half-done.
- Each brief names the owner of each task. A task with no owner named
  is not started; ask.

## Open work, by owner (27 Nov)

| Work | Owner |
|---|---|
| Beat sources, task 1: the comparison on recordings (#322) | Box |
| Beat sources, task 2: `beatd` skeleton and tracker plug-ins | Mac builders |
| Beat sources, task 3: the `ext` source and the conductor rows | Mac builders |
| Beat sources, task 4: scorer | Box |
| Beat sources, task 4: delay per source, CPU on the Mac | Mac session |
| Beat server, task 7: the show runs from the Mac | the team that has started it; else Mac builders |
| The beat and level row (check-pulse as a gate) | Box |
| The strip script for the look loop | Box |
| Automatic calibration | Mac builders, tests on the box |
| Filling the empty scenes, a backdrop layer | Mac builders, with the scene skill |
| Owner's brief: scene kit | Mac builders |
| Owner's brief: click tests, run files off main, truth in docs | Box |

## The test set: the one case that merges by itself (29 Nov)

Nobody merges their own work, with one exception the user asked for:
a pull request that only adds a **new scene outside the show set**
is merged by the box after its PASS, and listed in
`experiments/test-set.json` (#358). The rules that keep it safe:

- The box decides with its own copy of the classifier, never the
  pull request's. A pull request that touches the show set, a shared
  file, the conductor, the clock, `beatd`, the runner or the docs is
  never merged this way.
- FAIL never merges. `PASS (n flaky: ...)` does.
- **The test set is not the show.** The show's slots read `set.json`.
  `set.html?set=test` and `slot.html?set=test` open the test set for
  the user's audition only; the show never uses that option. Nothing
  in the test set is shown to guests.
- **Promotion is by hand and has two conditions:** the user has kept
  the scene on the projector, and its `qa-ready` run has passed (the
  light, flash and GPU gates). The automatic merge runs the test
  suite only, so a scene can be in the test set without those gates.
  A promotion changes `set.json` and is merged by the user.
- **The test set is emptied, not left to grow.** A scene that is not
  promoted within 7 days is removed, files and entry, by a pull
  request the user merges. The repo keeps what was kept.
- A scene is still built from the skill, with its five lines of the
  look in the pull request. Volume does not replace that.

## Branches and pull requests

- Mac builders' branches start with `mac/`. The box keeps its names.
- A PR says at the top which team wrote it and which brief task it
  serves.
- Either team asks for the box's test by putting the label on its own
  pull request (`runner-test`, or `qa-ready` with an experiment
  file). That is the only way the Mac team touches the box. Nobody
  removes another team's label.

## Testing: who proves what (added 28 Nov)

Three layers. A pull request needs every layer that applies to it.

1. **Quick tests, where the code was written.** The node unit tests
   before every pull request. They keep plain failures out of the
   box's queue. They are not a gate.
2. **The box: the gate for everything.** The full run. Nothing merges
   without it, from either team.
3. **The Mac: the gate for what only a Mac can show.** The tracker
   libraries, audio devices and `beatd` on macOS cannot be tested on
   the box. A pull request that touches `beatd/` or a tracker plug-in
   needs the Mac run as well as the box's.

**The Mac run** is one fixed script, `beatd/test-mac.sh` (Mac
builders, to be written):
- it builds each tracker's environment fresh from its pin file, runs
  each smoke script, and runs `beatd`'s own tests;
- with the audio interface plugged in it also runs the timing test
  against the real input; without it, it says "not run", never PASS;
- it prints one summary in a fixed form and exits non-zero on any
  failure.

Rules for the Mac run:
- It runs in a clean worktree at the pull request's head commit, by
  the head or by a worker that did not write the change.
- The head posts the script's output, unedited, as a comment on the
  pull request, with the commit hash.
- It never runs during a set or a session with the show helper.
- It is weaker than the box's gate, because the team that wrote the
  code also runs it. The fixed script and the unedited output are
  what make it checkable; the user can run the same one command.

**Keep as much as possible on the box.** `beatd`'s core, the fake
source and the message checks use only the standard library and are
tested on the box like any other code. Only what truly needs macOS
goes to the Mac run.

**Two changes to the box's runner** (Box; small):
- Work through labelled pull requests oldest first. Today the newest
  wins, which starves the rest when several workers open pull
  requests together.
- Post the result on the pull request as a comment (PASS or FAIL,
  the counts, the commit) and remove the label, so the other team
  reads the outcome there and the user is not the messenger.

**The gate must mean something (added 29 Nov; Box).** On 28 and 29
Nov four of five box runs said FAIL, each on a different browser
test (the relay in two browser processes, the shared clock in
Chromium, once a Hodge check), and all four pull requests were merged
anyway. A gate that fails at random is ignored, and then it guards
nothing. These tests cover the show path, so they are fixed, not
skipped:

1. **Measure first.** Run the suite on main five times with the box
   otherwise idle, and five times while it is busy as on a normal
   day. Report each browser test's pass count in both. That says
   whether the failures come from load or from the code.
2. **One heavy thing at a time.** The test run takes the same GPU
   lock as the scene runs and the tracker comparison. Browser tests
   run one after another, not side by side.
3. **Fix the waiting, not the deadline.** Where a test sleeps for a
   fixed time or races a timeout, make it wait for the thing it
   needs. Do not just raise the timeouts.
4. **An honest retry.** A browser test that fails is run once more,
   alone. If it then passes, the result says so by name:
   `PASS (1 flaky: <test>)`. If it fails twice, the result is FAIL.
   Nothing is retried silently, and no test is skipped or deleted.
5. **A flake is a finding.** The runner keeps a count per test. A
   test that needs its retry three times in a week goes to the owner
   of the code it tests, as a finding with the numbers. A jump that
   lands twice or a panic that does not arrive is a real fault until
   shown otherwise.
6. If step 1 shows a test failing on idle main every time, that is a
   regression, not a flake: stop and report it at once.

With that in place the rule is kept without exceptions: **FAIL means
no merge**, for both teams and for the user.

**Test signals.** A click on digital silence is not a fair signal:
one tracker's silence gate drops most beats on it (28 Nov, the aubio
pin). The shared click track gets a low noise floor, the same for
every tracker. No tracker's settings are changed to suit a signal.

## What does not change for the box

Its agents, its runner, its services and its rules
(`docs/done/AGENT_PUGGIE.md`) stay as they are. It loses no access. It
gains pull requests it did not write, to test like any other.

## The first step, and when to widen

The Mac builders start with one job: the `beatd` skeleton and its
plug-ins (a new folder, nothing shared). After it, the user compares
the two ways of working on three points: did it stay up, how long did
it take, how much of his attention did it need. The table above is
the plan if that goes well; if it does not, work goes back to the box
task by task.
