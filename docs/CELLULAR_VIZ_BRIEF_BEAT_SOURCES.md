# cellular-viz — brief: beat sources (a service on the Mac, several trackers side by side)

Owner, 26 Nov, on the user's go. Follows the beat server brief (the
relay and its reserved `source` message) and its task 7 (the show
runs from the Mac). It contains `CELLULAR_VIZ_BRIEF_BEAT_BAKEOFF.md`
as its first task.

## Finding

The user tested the wired input (controller master out, audio
interface, 26 Nov). Our tracker does not do much better on the line
than on the microphone. So the input was not the problem; the tracker
is. It stays closed, and no more work goes into it.

## Decision

A separate process on the Mac, `beatd`, listens to the same audio
input and runs other trackers. Each one reports its beat to the
relay as a source. The conductor shows every source side by side,
steers the clock from the one the user picks, and logs them all. The
hand stays on top of whichever is picked.

The same process is where the non-audio sources will live later (the
DJ software helper, players with a link port), so the skeleton is
worth building whatever the trackers turn out to be.

**What to expect.** On steady four-on-the-floor a good live tracker
should beat ours. On syncopated, half-time tracks no live audio
tracker is reliable; a beat from the decks is still the real answer
there. This brief makes the audio route as good as it can be and
makes the choice visible; it does not promise a lock on everything.

## Rules

- `experiments/clock-tracker.js` is closed. It is one source among
  several, unchanged.
- No tuning of any tracker to a recording or a track. A tracker is
  used as its authors ship it, with its documented live settings.
- The conductor is still the only authority. A source proposes; the
  conductor's flywheel decides and publishes. Hold, tap, flip and the
  rest work the same on any source.
- No automatic switching or voting between sources in this brief.
  The user picks. The default stays ours until the numbers say
  otherwise.
- Nothing is read back from Resolume. No names of people, tracks or
  files in messages or logs.
- If a tracker does not install and run on the Mac within an hour of
  honest effort, it is dropped with one line saying why.

## Task 1: the comparison on recordings (one day, the box)

As written in `CELLULAR_VIZ_BRIEF_BEAT_BAKEOFF.md`, with two changes:
- Its inputs now include the user's wired recording of 26 Nov.
- Its result no longer decides whether the service is built. It
  decides **which trackers go live**: the best two candidates, plus
  ours.

Candidates to try: BeatNet in its online mode, madmom in its online
mode, and aubio's tempo tracker as the light baseline. VIZ research
checks first what installs today on the box and on macOS (Apple
Silicon), and may swap one candidate for a better live tracker it
finds. Three candidates at most.

## Task 2: `beatd`, the skeleton (can start at once)

A small Python program in `beatd/`, with its own pinned environment
and a one-line start (`tools/start-beatd.sh`, in the style of the
other start scripts).

- **Audio.** Opens the input by a part of its name, like `?in=` (for
  example `M-Track`). macOS lets Chrome and `beatd` read the same
  input at once. Mono mix of both channels.
- **Time.** Every beat a tracker reports is turned into wall time
  (the same clock the pages use) from the audio callback's own
  timestamps, not from when the code got round to it. Each source
  has one stated delay constant for its own look-back, measured in
  task 4, never tuned per track.
- **Out.** Connects to the relay as a client and sends, per source,
  at most 20 a second:
  `{ type: 'source', v: 1, id, t, beats, bpm, confidence, state }`.
  `id` is a short fixed name (`beatnet`, `madmom`, `aubio`). It
  reconnects by itself.
- **Plug-in shape.** One file per tracker with the same three calls
  (start, feed audio, read beats). A fake source (a metronome at a
  set tempo) ships first and is what the tests use.
- **If it dies, nothing else does.** The pages, the conductor and our
  own tracker do not depend on it.
- Tests in node for the message and the relay side; tests in Python
  for timing with the fake source (a click track in, beats out within
  a stated tolerance).

## Task 3: the conductor side

- `clock.js` gains the source `ext`: the flywheel is steered by the
  picked external source under the same authority table as `line`
  (lock, slew for small corrections, jumps booked and logged). Split
  the sources out of `clock.js` if that keeps the change small.
- The conductor page shows one row per source: a beat lamp, tempo,
  confidence, and how far its beat is from the clock that is playing.
  Ours is one of the rows.
- Picking the source: keys on the page and two free buttons on the
  controller (previous, next), with the picked row lit. A change of
  source lands on a bar line and is logged.
- A source that falls silent for 2 s is marked lost; if it was the
  picked one the clock free-runs, as with a lost shared clock.
- The session log records every source's messages (thinned to what
  the scorer needs), not only the picked one.

## Task 4: measure and score

- **Delay per source.** On the calibration page with a click track:
  each source's constant offset, written into its plug-in. Report the
  spread; a source whose delay wanders by more than 20 ms is noted.
- **Scorer.** From a session log and the recording, against the
  Beat This! reference: time inside ±35 ms per source, the wrong-side
  share, recovery after mix points, and the same for the clock as
  played (with the hand).
- **CPU.** `beatd` with all picked trackers running, on the Mac with
  the set running (OBS, Resolume, two slots). If the set drops
  frames, trackers come out until it does not.

## Mac session and the user's gate

Thirty minutes mixed by hand through the wired input, half house and
half the guest's kind of tracks, recorded, all sources running, the
user switching between them.

Gate: at least one new source keeps the beat with clearly fewer
presses than ours on the house half, and the scorer agrees. Then
that source becomes the default for the rehearsal. If none does, the
rehearsal runs on ours with the hand, and the next brief is the DJ
software helper.

## Out of scope

Changes to our tracker; an ensemble or automatic switching; the
helper and link-player bridges (they will be more plug-ins here);
running `beatd` on the box; a second machine.

## Result and decisions, 30 Nov

Three sessions on the line input, scored on each recording's own
timeline against Beat This! (the tables are on #384 and #389). On the
38 minutes of normal mixing of 30 Nov, time on the beat:

| | in % |
|---|---|
| madmom over the recording | 62 |
| madmom live on the Mac | 53 (about 60 over its own span) |
| ours with the hand | 51 |
| ours alone | 31 |
| aubio live | 22 |

- madmom alone matches or beats ours with the hand, in both scored
  sessions. Its timing is steady, 20 to 30 ms early. Its misses are
  the metrical level: double time, and the off-beat. Those are what
  ÷2, flip and hold are for.
- The first scoring (29 Nov, about 15 % for everything) compared a
  live log with a separate recording across two clocks and measured
  the misalignment. Trackers are scored on the recording itself; live
  rows are placed on it through the conductor's log.

**The user's decisions:** madmom is the only tracker. aubio and
BeatNet are dropped. madmom is the default source.

Not measured yet: madmom with the hand on top, which should be the
best combination. BeatNet was never scored on music; it is dropped
for its click results, its missed ticks and for simplicity.

## Task 5: the clean-up (Mac builders; one worker)

1. **Remove aubio and BeatNet** from `beatd/`: their sources, tests,
   pin files, reports and smoke scripts, and their entries in
   `beatd/sources/__init__.py` (`KINDS` keeps `fake` and `madmom`).
2. **Remove the child-process code**, which has no user now:
   `beatd/sources/child.py`, `beatd/test_child.py` and
   `qa/runner/test/beatd-child.test.mjs`. It is in git if a later
   tracker needs it. (The box then takes that test out of
   `SKIP_TESTS` in `qa/test-pr.sh`.)
3. **`beatd/test-mac.sh`**: one tracker, madmom. The summary keeps
   its fixed form.
4. **`tools/start-beatd.sh`**: with no `--source`, it starts madmom.
   madmom needs the live environment and an input, so:
   - the input comes from `--in`, else from the environment variable
     `BEATD_IN`;
   - with neither, it stops and prints the names of the audio inputs
     it can see and an example line. It never guesses a device;
   - `--source fake:120` still works without the live environment.
   The usage text at the top says all of this.
5. Comments that compare the three trackers
   (`experiments/clock-ext.js` line 11, the matching test,
   `beatd/audio.py`, `beatd/pins/click.py`): bring them in line. No
   change to what the code does.
6. **No behaviour change for madmom.** Its source file, its settings
   and its delay constant stay as they are. The delay is set later
   from the click sections, by measurement.

Checks: `beatd/test-mac.sh` in a clean worktree, output posted
unedited; the node tests; `start-beatd.sh --dry-run` for each of the
four cases (no arguments with and without `BEATD_IN`, `--in`, the
fake). The conductor's source rows and the two picker buttons work
with the sources that remain.

On this Mac the interface is named "USB AUDIO  CODEC", so the input
is `CODEC`, not `M-Track`.

## Next, after the clean-up

- The delay constant for madmom, from the click sections (the box's
  click-delay step), then written into its source.
- One session with madmom picked and the user conducting: the number
  for madmom with the hand.
- The tempo-range variant the box proposed is judged on a session it
  was not chosen from.

## Task 6: a steady tempo from madmom's beats (Mac builders; one worker; 1 Dec)

**Finding (the box, on the 30 Nov live log).** madmom's reported
tempo flickers: within runs of 8 beats the spread is 2.2 % at the
median and 5.6 % at the 90th percentile, in steps of about 2.5 BPM,
with spikes of 10 BPM or more in 6 % of windows. The cause is
arithmetic, not the tracker: the source takes the tempo from the gap
between the last two beats, and madmom places beats on a 10 ms grid,
so one step is about 2 % at 128 BPM. The conductor takes a source's
tempo at once, so the flicker reaches the scenes.

**The change.** The tempo a source reports is fitted over its recent
beats. One small module, `beatd/tempo.py`, used by the madmom source
and by any later one:

- Keep the times of the last **8** beats. The period is the span
  from the oldest to the newest divided by the number of gaps: the
  average gap, which cancels the 10 ms steps.
- **One odd gap is ignored.** A gap more than 12 % away from the
  current period (a beat madmom dropped or added) does not enter the
  fit.
- **Two odd gaps in a row that agree with each other are a tempo
  change.** The window restarts from them, so a real change is
  followed within three beats.
- Until there are 3 beats, the tempo is the plain gap, as now.
- Only the tempo changes. A beat's time, the beat count, the state,
  the confidence and the delay constant stay exactly as they are.

The three numbers (8 beats, 12 %, two in a row) are stated here and
are not tuned to any recording. madmom's own settings are untouched.

**Checks**
- Unit tests on `tempo.py` with made-up beat times on a 10 ms grid:
  at 128 BPM the reported tempo stays within 0.3 % after 8 beats; a
  single doubled gap and a single halved gap change nothing; a step
  from 120 to 128 is followed within 3 beats; a 2 % ramp over 16
  beats is followed with less than 1 % lag.
- The smoke test's tempo line: the 128 BPM click track reads 128.0
  within 0.3 % (it reads 127.7 today).
- `beatd/test-mac.sh` in a clean worktree, output posted unedited.
- The box replays the 30 Nov live log's beats through `tempo.py` and
  reports the same spread table as before (target: the median under
  0.5 %), and re-scores the session to show the time on the beat did
  not fall.

### Task 6, corrected (1 Dec): "odd" is measured in milliseconds

The head found that the rule above cannot meet its own check. A step
from 120 to 128 BPM is 6.7 % of the old tempo (6.25 % of the new
one), under the 12 % threshold, so it is not
seen as a change: the average reads 123 after three beats and reaches
128 on the seventh. The owner wrote a check the rule could not pass.

The correction replaces the percentage with a time, taken from the
only thing the threshold is there for, madmom's 10 ms grid:

- A gap is **odd** when it differs from the current period by more
  than **15 ms** (one and a half grid steps).
- One odd gap is ignored, as before.
- Two odd gaps in a row that agree with each other **within 15 ms**
  are a tempo change, and the window restarts from them.
- A long gap followed by a short one (a beat placed late, then the
  next on time) is not a change; both are left out of the fit.
- **An added beat is not a change either.** A beat dropped into the
  middle of a gap gives two short gaps of about half a period each;
  both are odd and they agree, so the rule above alone would restart
  at double tempo. So: two odd gaps in a row whose **sum** is within
  15 ms of the period are one split period. Neither enters the fit
  and nothing restarts. If the two halves also agree with each other,
  the next gap decides: a third that agrees with them is a real
  change to double tempo; anything else drops them. `beatd/tempo.py`
  already does this since #410 (the Mac head's review of this
  correction, 1 Dec).

Why a time and not a lower percentage: the grid's error is 10 ms at
every tempo, so a fixed time keeps the same margin at 90 BPM and at
180. Grid noise alone cannot reach 15 ms; a dropped or added beat is
far beyond it; and 120 to 128 moves the gap by 31 ms, so it is
followed within three beats. A change smaller than 15 ms per beat
(about 3 % at 128) is taken up by the average over a few beats, where
the error it leaves is small.

Checks, replacing the two affected lines above:
- a step from 120 to 128 reads within 0.5 % of 128 by the third beat
  after the step, and so does a step from 128 to 120;
- a 2 % ramp over 16 beats is followed with less than 1 % lag, with no
  window restart during it;
- on a 10 ms grid at 90, 128 and 180 BPM, no restart ever happens at a
  steady tempo (1000 beats each).
- a single beat added in the middle of a gap changes nothing: no
  restart, and the tempo stays within 0.3 %;
- **on real data:** the box's replay of the 30 Nov live log counts
  window restarts during the steady sections; the target is 0. The
  grid cannot reach 15 ms, but madmom itself can: that log has gaps
  about 34 ms off in 6 % of windows. One such gap is ignored; two
  that agree would be a false restart, which is the flicker this task
  removes. If the count is not 0, report where they fall before
  anything is changed.

The numbers are now 8 beats, 15 ms and two in a row. They come from
the grid, not from a recording. This is a short follow-up to the
merged change; it is not needed for the session of 1 Dec.

### Task 6: result and decision (1 Dec)

- **Built:** #410 (the fit over 8 beats) and #412 (odd gaps in
  milliseconds). Both pass the box's tests and the Mac run. The
  smoke's 128 BPM click track reads 128.0 (it read 127.7 before).
  Every unit check in "Task 6, corrected" passes on the 10 ms grid,
  including 120 to 128 within 0.5 % by the third beat (0.446 %) and
  no restart in 1000 steady beats at 90, 128 and 180 BPM.
- **On real data:** the box replayed the 30 Nov live log through
  #412's `tempo.py`. The median spread within 8-beat runs is
  **0.61 %**, against the target of under 0.5 % (2.2 % before
  task 6).
- **Decision (the user, 1 Dec):** 0.61 % is good enough for now.
  The rule stays as it is, with 8 beats, 15 ms and two in a row. No
  further tuning toward 0.5 %. The question can be reopened if the
  tempo is seen to flicker on the wall.
