# Mac session 2 Dec: setup, beat and offset (the audition, the tag and the hour not reached)

The brief for tonight had steps A to G (setup, beat, the audition of five scenes, the tag party-2026-12-04, an hour-long
run, a panic test, these notes). Done: A (setup, the 17 scenes), B (madmom steering, the offset). Not done: C (the
audition), D (the tag), E (the hour), F (the panic test): the user stopped for the day after the setup problems below.
**No tag was made; main is not frozen.** Times are Mac time (UTC+2); the box's files are stamped in UTC.

## Versions
- Show checkout at main 4f24189 (Merge #440, promote-flow-gauge). macOS 14.3, Chrome 158.0.8127.89, OBS 33.0.3,
  Resolume Arena 7.29.0, rekordbox 7.2.20.
- Conductor server on the box restarted on main 4f24189 (its runner clone was 47 commits behind, at 6505efc, and
  answered 404 for `experiments/host/`). Updated with `qa/update-runner.sh` (the runner was idle), then
  `qa/runner/conductor.sh`. After it: `experiments/host/loop.js` 200, `set.json` 17 scenes.

## A. Setup
| Step | Result |
|---|---|
| 1 git pull | PASS: main 4f24189 |
| 2 Conductor server | PASS after the restart (above) |
| 2 Tunnel | PASS: :8790 |
| 2 Chrome | PASS: runs with both flags (`tools/start-chrome.sh`) |
| 2 mac-check | 13 PASS, 2 WARN, 0 FAIL after the plugging below. WARN: default output (not the Multi-Output Device; not used tonight), Wi-Fi on (kept on for the tunnel) |
| 2 M-Track | PASS: "USB AUDIO  CODEC" |
| 2 LCXL3 | not on USB at first; PASS after re-plugging ("LCXL3 1") |
| 2 Projector | not seen at first (the USB-C adapter showed only "Billboard"); PASS after re-plugging, 1920 x 1080 |
| 2 OBS, Resolume | running; OBS sources set up by the user |

## B. Beat
| Step | Result |
|---|---|
| 4 beatd | `sh tools/start-beatd.sh --in CODEC --print` (madmom, the default now), log `~/beatd-1202-1904.jsonl` (outside the repo). Connected to the relay |
| 4 Input level | Silent at first (-70 dB: nothing reached the M-Track); then peaks -14.5 dB, mean -27 dB. madmom locked |
| 4 madmom steering | PASS: picked with Shift+P; the clock locked at 140.9 BPM (madmom 141.6) |
| 4 rekordbox buffer | Raised by the user from 128 to 512 samples (confirmed in its settings file: `AudioBufferSize 512`), against the dropouts (Problems) |
| 5 Offset, madmom steering | **+78 ms** (the conductor's `visualOffsetMs`, read from its log), set by eye on the projector: EQ Calibrate's white "BEAT (clock)" square against the kick on the speaker. Clock locked at 120 BPM, phase wheel "on" (6 ms). The old +250 / +350 were for the conductor's own tracker on Chrome's line input |

## Problems
- **The M-Track heard nothing at first** (-70 dB). Fixed by the user's cabling; the input then had music.
- **A "reverb" heard on the speaker.** The M-Track feed itself was clean (6 s recorded: no echo, no clipping, L/R in
  step, correlation 0.81; the left channel 5.6 dB quieter than the right). BEAT FX was off (steady light; it blinks
  when on). Cause not found during setup.
- **rekordbox at ~70-77% CPU** in Activity Monitor: less than one core of 11; the Mac was 56% idle (Resolume 64%,
  OBS 60%, WindowServer 42%, beatd with madmom 21%). Not a problem.
- **Finding for the box: the sound breaks for a moment when a slot changes scene, also with rekordbox (rare).**
  - First seen with the conductor playing its own playlist (`clock-conductor.html?rec=1`): its recording of its own
    mix (`conductor-20261202-193459`, 657 s) has no gap of 3 ms or more, so the break was at Chrome's output (its
    output latency 14 ms: `outputLatency 0.014`).
  - Then also with the music from rekordbox, out through the DDJ-FLX4 to the M-Track: the line-input recording
    `conductor-20261202-202123` has one abrupt 14 ms cut at rec 899.5 s (~20:38:06), while the user stepped through
    the scenes (rec 55-955 s checked; a cut = loud to below -60 dB and back within 1 ms edges). So rekordbox's own output
    dropped too: the whole Mac stalls for a moment, not only Chrome's audio.
  - rekordbox runs with `AudioBufferSize 128` (2.9 ms, in its settings file). Likely cause (not proven): a scene load
    (shader compile, GPU) holds the Mac long enough for a 2.9 ms buffer to run dry. To try: a larger rekordbox buffer.
  - No code changed.
- **After a rekordbox restart, beatd went deaf without an error:** it kept running and sending "lost" (CPU 21% -> 1%)
  while the M-Track had music. A beatd restart fixed it (new log `~/beatd-1202-2027.jsonl`, locked at 128 BPM).
- **rekordbox gave no sound after its first restart** (the controller's buttons worked; a system sound to the
  DDJ-FLX4 reached the M-Track at -16 dB). A second restart of rekordbox fixed it; the user:
  "now it works and the sound is better".
- **set.html's help text is out of date:** it says upper buttons 5/6 step slot A; the controller map
  (`experiments/lcxl3.map.json`, CC 39/40) and `slot.js` say 3/4 (slot A) and 7/8 (slot B); 5/6 pick the beat source.
  File: `experiments/set.html`, the "Steps" list (line 46-47).
- **Paint Pour disappeared from its slot once** during step 3. The user checks it separately.

## A3. The 17 scenes from the controller
All 17 reached from the controller (upper 3/4 on slot A) and drawing ("all good so far"); see Paint Pour above.

## Not done tonight
- C. The audition of Flow Lab vortex, Flow Lab ink, Flow Lab kh, Gauge Lattice, Crab Walk (ten minutes each): not run.
- D. The tag `party-2026-12-04`: not made.
- E. The hour-long run and F. the panic test: not run. The recovery steps learnt tonight are below.

## The user's words (no names)
- Paint Pour: "need to be reworked. Does not show it's potential."
- Riemann Ribbon: "was good at the beginning but need to be reworked too."
- The picture route: "just making fullscreen of one chrome window and drawing two scenes there altogether and mixing
  seems to be a better option. I can have a second chrome window where I can see the next scene and blending with the
  controller."

## The picture chain: a stutter on the projector
- Seen: the projector (Resolume) is behind the Chrome windows and stutters a little; Chrome itself is smooth.
- Measured, step by step:
  - OBS ran at 30 fps (`FPSCommon=30`, scaled output 1280x720) into a 60 Hz projector. Set to 60 fps by the user: the
    stutter stayed.
  - The OBS preview stutters too, so the cause is before NDI and Resolume.
  - OBS's own stats at 60 fps: 4.5 ms per frame, 23 of 18,997 frames missed for rendering lag (0.1%), no encoding
    lag, 9.5% CPU. OBS's rendering is not the cause.
  - The MacBook's display (ProMotion, up to 120 Hz, variable) set to a fixed 60 Hz by the user: "a bit better but
    still stutters".
  - Left: the window capture (macOS hands Chrome's window frames to OBS unevenly). Not proven further.
- Not tried: the OBS route (a Browser Source on `slot.html?slot=A&obs=1`, beat server task 5), which draws the page
  on OBS's own frame clock, without a window capture.
- OBS also has six sources not used in the show (the Browser source "CV-TEST", which renders a whole scene in OBS at
  60 fps, and the window captures CV-16, CV-11, CV-06, CV-24, calibrate).
- Settings changed tonight by the user: OBS 60 fps; the MacBook display at 60 Hz; rekordbox's buffer 512.

## The conductor page died after 97 minutes
- Session `conductor-20261202-202123` stopped at ~21:58:42 (log 14.8 MB, recording 1.0 GB, 95 min); the tab was grey
  and empty. The server on the box was fine (the page answered 200, no error in `conductor.log`, no size limit on the
  recording); Chrome wrote no crash report. Cause not found. Reloaded: session `conductor-20261202-221559`; the offset
  came back as 0 and had to be set again (+78).
- This matters for the hour-long run (step E): it is about as long as this page lived.

## Recovery steps learnt tonight
1. **rekordbox restarted:** beatd goes deaf without an error (keeps running, "lost", CPU near 1%). Restart beatd:
   stop it, then `sh tools/start-beatd.sh --in CODEC --print > ~/beatd-<date>.jsonl`.
2. **rekordbox gives no sound after a restart** while the controller's buttons work: restart rekordbox once more.
3. **The conductor tab goes grey:** Cmd+R, Start, Shift+P to madmom, set the offset again (+78; save it as a
   profile so a reload keeps it).

## Files (outside the repo)
- On the box, `/home/puggie/pi-durable-worker/data/qa-audio/sessions/`: `conductor-20261202-190048`,
  `-190427`, `-193459` (the conductor's own playlist), `-202123` (line input, 97 min), `-221559` (line input, after
  the reload).
- On the Mac: `~/beatd-1202-1904.jsonl` (until rekordbox's restart), `~/beatd-1202-2027.jsonl`.

## For the box and the builders
- Paint Pour and Riemann Ribbon: rework (the user's words above).
- The stutter: a finding on the window-capture route; the OBS route is the next thing to try.
- The user's idea of one fullscreen Chrome window that draws and mixes two scenes, with a second window to preview
  the next one: for the Orchestrator to decide and brief.
- The dropouts on a scene switch, the conductor dying after 97 min, set.html's out-of-date help: findings (Problems).

## 3 Dec, quick test of the stage
Main 71134b8 (with #443, the stage window, and #444, the stage monitor); the box's conductor server updated to the
same commit (`qa/update-runner.sh`, the runner idle; then `qa/runner/conductor.sh`). OBS and Resolume closed. beatd
with madmom steering (`~/beatd-1203-0005.jsonl`), conductor session `conductor-20261203-000548`.

1. Smooth: slot A alone fullscreen on the projector, without OBS or Resolume: **yes** (the user: "watched all scenes -
   no stutter!"). The stage with Flow Lab ink on A and Flow Lab kh on B, both faders up, 30 s: **yes**.
2. Stage checks a) to e): **all yes**: faders 1 and 5 fade A and B; upper 3/4 and 7/8 step the slots; the monitor
   shows A and B with names and levels, B visible at fader 0; the stage stays fullscreen and smooth with the monitor
   open; the conductor's "mix" line follows the faders.
3. Frame time (`tools/frame-time.mjs`, Flow Lab ink as A beside Flow Lab kh as B, 1920x1080, dpr 1, 30 s after 10 s
   warm-up, headless Chrome, metronome clock, run next to the live stage): p99 16.80 ms on both, 0 of 1,800 frames
   over 17.5 ms per layer, 60 fps. The tool cannot attach to the stage window itself.
4. Offset on the stage route: **+90 ms** (EQ Calibrate's beat square against the kick; `visualOffsetMs` 90 in the
   conductor's log), to be fine-tuned with the DJ. The +78 of 2 Dec was through the old chain and does not count.
5. Changed: mouse clicks no longer reach the scenes on the stage, so Paint Pour and Flow Lab do not pour where the
   user clicks. By design: `experiments/stage.html` line 25 (`pointer-events: none` on the layers), and a click on the
   stage means fullscreen (`experiments/stage.js` line 180). Whether clicks should go to a layer is the builders' call.

### 3 Dec, the panic test (the stage on the projector, music playing, madmom steering)
| Test | What happened | Right again |
|---|---|---|
| a) The controller's USB out 00:23:45, back 00:24:10 | Knobs and buttons worked again by themselves | at once on plug-in, nothing to do |
| b) beatd restarted mid-track at 00:24:59 | The user: "the beat carried on". madmom locked within 0.5 s (122.4, then 124.6 BPM by 00:25:08); the conductor kept madmom without a new pick | ~2 s, nothing visible |
| c) The M-Track's USB out 00:25:53, back 00:26:02 | beatd and the conductor both went deaf with the M-Track back and playing (-18.9 dB): beatd "lost" at ~1% CPU, the conductor's recording silent (-90 dB), its own tracker in free-run | the beat right at ~00:26:33 after the beatd restart (about 40 s after the pull); everything back at ~00:28:10 after steps 2 and 3 below |

Files: beatd `~/beatd-1203-0024b.jsonl` (after b), `~/beatd-1203-0026c.jsonl` (after c); conductor sessions
`conductor-20261203-000548` (until c) and `conductor-20261203-002808` (after the reload).

**Recovery card: the M-Track's USB came out and went back in**
1. Restart beatd: Ctrl-C, then `sh tools/start-beatd.sh --in CODEC --print > ~/beatd-<date>.jsonl`. madmom locks
   within ~4 s and the beat on the picture is right again (the conductor keeps madmom as its source).
2. Step each slot one scene away and back (upper 3 then 4 for slot A, 7 then 8 for slot B): the scenes open the
   input again.
3. Reload the conductor: Cmd+R, Start, Shift+P (madmom), the offset +90 (or the saved profile). Its recording and its
   own tracker hear the input again. This starts a new session.

### 3 Dec, the panic buttons
- Tested from the conductor with the stage on the projector: B (blackout), Clear, ` (calm), Clear, and a slot step
  during a blackout (stays black). The user: "yes works fine".
- The controller has no panic button today: no LCXL3 button maps to panic (`experiments/lcxl3.map.json`,
  `experiments/midi-controller.js`); both button rows are in use (upper: hold, auto-hold, slot A, beat source, slot B;
  lower: tap, flip, /2, x2, -10, +10, set 1, restart).
- **The user asks for panic on the controller.** For the Mac builders (the controller code is theirs, docs/TEAMS.md).
  A proposal: Record (CC 118) = blackout, Play (CC 116) = calm, each pressed again = clear, the LED lit while that mode
  is on; both are verified on the hardware (15 Nov) and stand apart from the rows. Not changed tonight.

### 3 Dec, the stage monitor
- The monitor was not open at first (Chrome had only the conductor and the stage). The user's M went to the
  conductor, which has the keyboard focus after any click there, and the conductor's M is "Mark" (it answered "Marks
  go on the LIVE deck only, while it plays"; nothing was marked in line mode). With the stage window in front, M opened
  the monitor. **The key M means two things** (conductor: Mark; stage: Monitor), and which one runs depends on the
  focus: a finding for the builders.
- Closed and reopened with M on the stage: **it comes back**.
- **With the monitor open, the fading gets a bit sluggish and stutters** (the user, 3 Dec). Earlier in the same evening
  (step 3 d) the stage looked smooth with the monitor open; this was seen while fading. The monitor's own frame rate
  (30, or 15 when it slows down for the stage) was not read. For the builders: the frame-time table with the monitor
  open, during a fade.
- The user's ideas for the monitor (for the builders):
  - **Mouse clicks through the monitor:** a click on a layer's picture in the monitor goes to that scene on the stage
    (Paint Pour, Flow Lab pour where clicked), so the cursor never has to be over the projected window. Clicking on
    the stage itself should still be possible too (today the stage's layers take no mouse, see the stage test above).
  - **The knob values on the monitor:** per layer, each of its knobs with its value and what it does (the scene's
    names are already sent with each switch: the slot's `controls` message, `{ knob, name }`).
- **For the next session (4 Dec), the monitor checks not run tonight**, together with the improvements above once they
  are built:
  1. Preview: fader 5 down, step slot B (upper 8): the monitor shows B's new scene and its name, the projector only A.
  2. Fade in: fader 5 up slowly: B's level follows, B gets LIVE.
  3. The monitor's mix view matches the projector.
  4. A switch during a mix (both faders up, upper 4): the monitor follows within a second or two.
  5. The monitor's frame rate: 30, or 15 (it slowed down for the stage).
  6. The fading with the monitor open: smooth or sluggish (the finding above), with the frame-time table.
