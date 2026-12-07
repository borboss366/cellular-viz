# Mac session 3 Dec (evening): the last one before the party, on the stage window

The picture went through the stage window (`stage.html`), not OBS or Resolume. Times are Mac time (UTC+2); the box's
files are stamped in UTC. No code changed.

## Versions, commit and tag
- Show checkout pulled at main 434c968 (Merge #448: the monitor copies each scene on the GPU; with #447: panic on the
  controller's Record / Play, the monitor key W). The box's conductor server updated to 434c968 (`qa/update-runner.sh`,
  the runner idle; then `qa/runner/conductor.sh`). Stage, monitor and conductor pages 200 through the tunnel.
- **Tag `party-2026-12-04` = 4021904** (Merge #449), pushed. Between 434c968 and 4021904 only a doc changed
  (`docs/CELLULAR_VIZ_BRIEF_CRAB_WALK.md`, +56 lines), so the tag's show code is what was tested tonight. The show
  checkout is on the tag.
- **The pages come from the box, not from the Mac's checkout.** The box's conductor serves its runner clone, at 434c968
  (the same code). Nobody should run `qa/update-runner.sh` or restart the conductor from a newer main before the party.
- macOS 14.3, Chrome 158.0.8127.89, rekordbox 7.2.20 (buffer 512), the MacBook display at 60 Hz.

## A. Setup
| Step | Result |
|---|---|
| 1 Pull, box | PASS (above) |
| 2 OBS, Resolume | closed all evening |
| 2 rekordbox first, then beatd | PASS: `~/beatd-1203-2057-eve.jsonl`, madmom locked. Input peaks -18.8 dB |
| 2 Conductor, madmom | PASS: Shift+P, then /2 (madmom read 191.8, the track at ~95.5); session `conductor-20261203-205727` |
| 2 Offset | +90, saved as a profile |
| 3 Stage, F, W, faders 1 and 5 | PASS: the stage, the monitor and the conductor open |

## B. The new things (the user's answers)
| Check | Answer |
|---|---|
| 4 Panic on the controller: Record = blackout and clear, Play = calm and clear, the LEDs | **yes** ("yes they work") |
| 5 Flow Lab ink on A, kh on B, monitor open, both faders slowly up and down | **the picture fine, the fading a bit sluggish**: "the visualisation is fine, but the fading is a bit sluggish. monitor reacts with some delay". With the monitor closed: "it is better now. smoother" |
| 6 Slot B through all 17 scenes, fader 5 down | **all good**: every preview moving with the right name, the projector only A |
| 7 Both faders up, slot A stepped | **yes**: the monitor follows with "like 400 ms of delay"; its mix picture **matches** the projector |

### Measured: the stage's frame times (live, through Chrome's Apple Events JavaScript, read only)
20 s with the monitor open while the user faded, 1,200 frames per layer:

| Layer | fps | p50 | p99 | max | > 17.5 ms | > 33 ms (a skipped frame) |
|---|---|---|---|---|---|---|
| stage | 60.0 | 16.70 | 17.60 | 17.7 | 27 (2.3%) | 0 |
| slot A | 60.0 | 16.70 | 17.60 | 17.7 | 20 (1.7%) | 0 |
| slot B | 60.0 | 16.70 | 17.60 | 17.7 | 28 (2.3%) | 0 |

Chrome drew every frame. The 17.6 ms frames are timing jitter, not skips. The monitor's own numbers
(`__qa.monitor`) came back empty from the monitor tab.

### Finding: Flow Lab's picture hitches with the tempo (the user saw it only on the Flow Lab scenes)
- `experiments/13-flow-lab.html` line 649 (`simRate` = BPM/120, vortex /1.2081) and lines 1048-1055: the fluid
  advances in fixed 1/60 s steps on a clock that runs at simRate, so a 60 Hz frame gets BPM/120 steps, and nothing
  blends between steps. Away from 120 BPM (about 145 for vortex) some frames repeat (below) or jump two steps (above).
- Checked by eye: at 150 BPM (kh 1.25 steps a frame: a jump about every 4th frame) and at 112 BPM (kh 0.93: a frame
  standing still about every 13th). The user at 112: "this one is smoother, but small hitches exist".
- A fix for the builders: draw a blend of the last two steps, or size the step to the frame. Also: the scene's `__qa`
  was empty inside the stage (both slots), so its steps per frame could not be read live.
- For tomorrow (120-140 BPM): ink and kh are smoothest near 120, vortex near 145.

## C. Audition (five minutes each on slot A alone; the user's verdicts)
| Scene | Same look at the end | Verdict, the user's words |
|---|---|---|
| Flow Lab vortex | - | **STAYS**. "we can add more vortexes and somehow add something in the black spaces. for after friday" |
| Flow Lab ink | - | **STAYS**. "all good" |
| Flow Lab kh | yes | **STAYS** |
| Gauge Lattice | yes (on for more than 5 minutes) | **STAYS** |
| Crab Walk | - | **STAYS**. Z (everyone turn round) and X (the wave) work on the stage: "cool effect". **Map Z and X to controller buttons** (free: Page Up/Down, Track Left/Right) |
| Paint Pour | - | **STAYS**: "I can just not select them. it is fine" |
| Riemann Ribbon | - | **STAYS** (the same words) |

Nothing is OUT, so no set.json change (step 9 not needed).

## E. The hour (from the tag; ended early, 21:50 to 22:13)
- Started 21:50 on the stage with the monitor open, madmom steering, offset +90. The conductor reloaded **without
  recording** (`?rec=0`): session `conductor-20261203-214851`, no `.wav`. The earlier session
  `conductor-20261203-205727` (54 min, 541 MB) ended with that reload.
- The last ten minutes with a broken or half-time beat (step 12): **skipped** by the user ("i need to prepare the
  tracks for that and tomorrow will be around 120-140").
- Readings (JS heap used/total of each tab; Chrome's total resident memory; the hand fixes from the conductor's log):

| Time | Conductor | Stage | Monitor | Chrome total | Clock | Hand fixes |
|---|---|---|---|---|---|---|
| 21:50 | 10/18 MB | 23/40 MB | 24/40 MB | 3,507 MB | locked 111.4 | none (21:49:07 the source pick) |
| 22:00 | 5/6 MB | 31/77 MB | 35/77 MB | 3,917 MB | locked 111.4 | none |
| 22:10 | 7/9 MB | 34/78 MB | 37/78 MB | 3,952 MB | locked 111.4 | none |
| 22:13 | 6/8 MB | 31/80 MB | 34/80 MB | 4,074 MB | locked 111.4 | none |

- The user left the stage running on one scene and stopped at 22:13: "lets finish for today ... all seems to be good,
  yesterday I was running for almost two hours all was good". No lines per ten minutes were given; no hand fixes in
  the conductor's log. The clock stayed locked at 111.4 BPM throughout.
- Memory: the tabs' JavaScript heaps stayed small and flat (conductor 5-10 MB, stage and monitor about 31-37 MB used);
  Chrome's total resident memory rose from 3.5 to 4.1 GB in 23 minutes (the GPU and renderer processes). Too short to
  call a leak; worth watching tomorrow.
- **Offset at the end: +90** (unchanged; the conductor's log).

## Findings for the builders
- Flow Lab's step hitches (above).
- The monitor slows the stage's fades (step 5): smoother with it closed, even after #448.
- Crab Walk's Z / X on controller buttons (the user's request).
- The box's conductor serves its runner clone, not the tag: the show is frozen only while nobody updates it.
- Chrome's total memory grew 0.57 GB in 23 minutes with the stage and monitor open: a reading for tomorrow's run.

## Card for tomorrow (one screen)
**Start, in this order**
1. Tunnel: `ssh -L 8790:localhost:8790 puggie@192.168.8.164`.
2. **rekordbox first**, a track playing (out through the DDJ-FLX4 into the M-Track).
3. beatd: `sh tools/start-beatd.sh --in CODEC --print > ~/beatd-1204-<time>.jsonl`.
4. Chrome: `sh tools/start-chrome.sh`. Conductor: `http://localhost:8790/experiments/clock-conductor.html?clock=line&in=CODEC&rec=0`.
   Start, Shift+P (madmom), load the **+90** profile.
5. Stage: `http://localhost:8790/experiments/stage.html?in=CODEC`, drag it to the projector, **F**. Click the stage,
   **W** for the monitor. Move **faders 1 and 5** once.

**Offset:** +90 ms (EQ Calibrate's beat square against the kick; fine-tune with the DJ).

**Panic:** controller **Record** = blackout, **Play** = calm, the same button again = clear. On the conductor:
B, `, Clear. Never Esc on the stage (it leaves fullscreen).

**The M-Track's USB came out and went back in**
1. Restart beatd (Ctrl-C, then the line in 3). madmom locks within ~4 s.
2. Step each slot one scene away and back (upper 3 then 4, 7 then 8).
3. Reload the conductor: Cmd+R, Start, Shift+P, the +90 profile. **Then move faders 1 and 5.**

**rekordbox restarted:** beatd goes deaf without an error: restart beatd. No sound after a restart: restart rekordbox
once more.
