# One team and a test machine

One team writes to this repo: Claude Code sessions on the Mac under
herdr-core, steered from the desk and from the phones, and the cloud
sessions the user starts (branches `claude/`). The owner
(reviewer) writes briefs; the user holds taste and merges. The box is
a test machine with no agent (`docs/BOX.md`).

Until 11 Dec there were two teams, and this page said which files
belonged to which. That page, with its reasons, is
`docs/done/TEAMS_TWO_TEAMS.md`. Where a rule below says "Box" or "the
other team", it is the builders' job now.

## The one rule that makes it safe

(One kind of pull request skips the box's run: "A docs-only pull
request", below. The user still merges it.)

**Every pull request gets the box's QA run before it is merged,
whoever wrote it.** Nobody merges their own work; the user merges.
Two exceptions: the test set, below, where the runner's script merges
a passing new scene; and a scene pull request that meets every point of
"When the head merges a scene itself" in `docs/AGENT_MAC_BUILDERS.md`.

## Who writes what

| Area | Who |
|---|---|
| Code, scenes, the runner and its checks | the builders |
| Runbooks and guides in `docs/` | the builders, for what they built |
| Briefs in `docs/` | the owner (reviewer) |
| Session notes in `notes/` | the show helper on the Mac |
| `experiments/clock-tracker.js` | nobody; closed |

- A file has one owner, as in the table. To change a file you do not
  own, ask its owner through the user, or hand over a finding.
- Two sessions never work on the same file at the same time. Look at
  the open pull requests first.
- A change under `qa/runner/`, to a `qa/check-*.mjs` or to a box
  script is proven by the box's own run on that pull request. It
  reaches the box only by `update-runner` after the merge
  (`docs/AGENT_MAC_BUILDERS.md`, "Working on the box").
- Old briefs give tasks to "the box" or to an agent by name. None of
  those is picked up unasked; the open list is the repo's issues.

## The test set: the one case that merges by itself (29 Nov)

At the user's wish, a pull request that only adds a **new scene outside the show set**
is merged by the box after its PASS, and listed in
`experiments/test-set.json` (#358). The rules that keep it safe:

- The box decides with its own copy of the classifier, never the
  pull request's. A pull request that touches the show set, a shared
  file, the conductor, the clock, `beatd`, the runner or other docs is
  never merged this way.
- FAIL never merges. `PASS (n flaky: ...)` does.
- **A pull request on `hold` never merges by itself** (the user,
  29 Dec): it waits for him even after a PASS (`test-set.mjs`
  `holdVerdict`, asked by `qa/test-pr.sh` before the merge). Found on
  #724, a new scene on hold for his look that the box would have
  merged.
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

**A scene's own files beyond `experiments/` (the user, 27 Dec, option a).**
A test-set pull request may also add, under the scene's own number NN
and name: its models and pictures in `experiments/assets/NN/` (`.glb`,
`.json`, `.jpg`, `.webp`), its page `docs/scenes/NN-name.md`, and the
Blender scripts that made its files, `tools/blender/NN-*.py` or a
folder `tools/blender/NN-<name>/` (a node helper goes in the folder).
Only when NN is no other
scene's number on main (no scene, assets or Blender files of that
number), and only plain files (no symlink, no submodule). New files only, as for the rest; any
other doc or tool still merges by hand. The 7-day removal takes them
with the scene, unless another scene loads an asset by its path (or
loads a file that does).
Within the sizes of `docs/BLENDER_FILES.md` (the user, 27 Dec): at
most 6 MB a file and 12 MB a scene across its files in
`experiments/assets/` and `tools/blender/`, read from the tested
commit in git; a file over, a total over, or a size that cannot be read
and the user decides. The same check for a merge by the head, on a PR
number: `node qa/runner/test-set.mjs check-size <PR>` (prints each file,
its size, the total, and PASS or the reason; exit code non-zero when it
refuses). It counts the scene's files already on main toward the 12 MB
too, so a later PR that adds to a scene is held to the scene's total.

## Branches and pull requests

- Branches start with `mac/`; a cloud session's start with `claude/`.
- A pull request says at the top who built it and which brief or
  issue it serves.
- The box's test is asked for with a label on the pull request:
  `runner-test`, or `qa-ready` with an experiment file. Nobody takes
  a label off another session's pull request.

## Testing: who proves what (added 28 Nov)

Three layers. A pull request needs every layer that applies to it.

1. **Quick tests, where the code was written.** The node unit tests
   before every pull request. They keep plain failures out of the
   box's queue. They are not a gate.
2. **The box: the gate for everything.** The full run. Nothing merges
   without it, from either team, except a docs-only pull request
   (below).
3. **The Mac: the gate for what only a Mac can show.** The tracker
   libraries, audio devices and `beatd` on macOS cannot be tested on
   the box. A pull request that touches `beatd/` or a tracker plug-in
   needs the Mac run as well as the box's.

**A docs-only pull request** (the user, 27 Dec) changes only `.md`
files. It skips the box: no `runner-test` label, and `ready-to-merge`
does not wait for a run. The exception is one that changes, moves or
deletes a page the box's tests read. That one gets the run:
- `docs/BOX.md`, `docs/AGENT_MAC_BUILDERS.md`, `docs/TEAMS.md`,
  `docs/BEAT_RELAY_PROTOCOL.md`, `docs/BEAT_RELAY_DELAY.md`
- `qa/CONDUCTOR_GUIDE.md`, `qa/CLOCK_CORPUS.md`,
  `qa/runner/README.md`, `qa/experiments/README.md`, `lidar/README.md`
- `.claude/skills/webgl-scene/SKILL.md`

A pull request that makes a test read another `.md` file adds it here;
`qa/runner/test/docs-list.test.mjs` fails when this list and the tests
disagree. Whoever opens a docs-only pull request runs
`node tools/docs-check.mjs` by hand first: it fails on a rule page that
names a repo file that is not in git. One that changes no rule page and no brief the head makes ready and
lists for the user, who merges it or says "merge PR <number>" (the
user, 28 Dec: `docs/AGENT_MAC_BUILDERS.md`, "A docs-only pull request
the head gets ready").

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
