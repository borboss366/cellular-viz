# Mac session 29-30 Nov: tracker test with beatd (madmom, aubio, BeatNet)

A tracker test session on the line input, for the box to score. No projector, OBS or Resolume. No code changed.
The session ran from 29 Nov 23:24 to 30 Nov 00:19 (Mac time, UTC+2; the box's files are stamped in UTC).

## Versions
- Show checkout at main 81a8d17. macOS 14.3, Chrome 158.0.8127.37, rekordbox 7.2.20.
- beatd environments, built today from the `# build:` lines of `beatd/pins/*.txt` (all Python 3.10.22, conda):
  `beatd/.venv` (beatd.txt: madmom 0.17.dev0, sounddevice 0.5.6), `beatd/.venv-aubio` (aubio.txt: aubio
  0.5.0a0), `beatd/.venv-beatnet` (beatnet.txt: BeatNet 1.2.0, torch 2.14.1). All three built without errors and
  import cleanly.

## The chain
rekordbox (Mac) -> DDJ-FLX4 (USB) -> master out (RCA) -> M-Track inputs 1/2 -> M-Track (USB, the Mac's own port) ->
the conductor (`?clock=line&in=CODEC`) and beatd (`--in CODEC`). The user listened on the DDJ-FLX4's headphones.

## Gates
| Step | Result |
|---|---|
| 1 Tunnel | PASS: ssh holds :8790, the conductor page answers 200, `/api/relay` answers |
| 1 M-Track | FAIL, then PASS. Not seen on the new powered hub ("Generic" USB 3.2 hub: the hub enumerated, nothing behind it). Seen when plugged into the Mac directly, as **"USB AUDIO  CODEC"** (BurrBrown), 2 in |
| 1 Environments | All three missing; built with the user's OK (about 10 minutes); PASS |
| Level (ffmpeg volumedetect, 4-5 s) | Peak 0.0 dB / mean -6.0 at first (clipping); -2.0 / -11.9; **-4.1 / -13.3** after the M-Track gain down. Test 2: -10.7 / -28.2 |
| 2 Conductor | PASS: `rec: 0:21 (3.8 MB)`; locked at 130.05 BPM, confidence 0.91 |
| 3 beatd, three sources | All three wrote ~20 messages/s each and locked. Stopped after ~40 s: the Mac was overloaded (see CPU) |
| 3 beatd, madmom + aubio | PASS: 20.1 messages/s each, both locked |
| 4 Test 1 | 23:27-23:49. The M-Track dropped off USB at **23:42:29**; both trackers went "lost" in the same second. The usable part is 23:27-23:42 (about 15 min) |
| 4 Test 2 | 23:52:49 - 00:19:10 (about 26 min), madmom + aubio, no dropouts |
| 6 Copy to the box | PASS: sha256 equal on both ends for all three files (below) |

## Sessions and files on the box
All in `/home/puggie/pi-durable-worker/data/qa-audio/sessions/`, mode 600.

| Test | Conductor session | beatd file | sha256 |
|---|---|---|---|
| 1, three sources (~40 s) | `conductor-20261129-230202` | `beatd-1129-2326.jsonl` (3,566 messages) | `4c705989b058ddd5050dc880f6e6f9672115749c49e9f318a29cedf4fe662d3a` |
| 1, madmom + aubio | `conductor-20261129-230202` | `beatd-1129-2327.jsonl` (53,910 messages; the last line is cut by the stop) | `9f0a1d7732a007f7bc0c93bef0c797e8ad5251ad96ff3e4f1b4e3943f663ca3f` |
| 2, madmom + aubio | `conductor-20261129-235357` | `beatd-1129-2352.jsonl` (63,227 messages) | `2a2d026dc393807e850c7bdca4ed1ac1edd3a8905119a9b7119d8dfc1689308f` |

- `conductor-20261129-230202`: its recording has silence (or the default input) after the M-Track dropped at 23:42:29,
  and the `.wav` stopped growing at 23:52:55 (cause not found; a reload started test 2's session).
- `conductor-20261129-235357` was still recording when these notes were written (the tab still open).
- `conductor-20261129-230118`: a stray page load without `?clock=line&in=...` (292 bytes, no recording). Ignore it.

## CPU per tracker (ps %CPU; 100% = one core)
| Run | beatd main + madmom | aubio child | BeatNet child | Mac |
|---|---|---|---|---|
| Three sources | 15-16% | 1.2% | **937-943%** | load 11.2, 0% idle (top, one sample) |
| Test 1, two sources | 24.6-25.2% | 2.8% | - | load ~4-6 |
| Test 2, two sources | 17-27% | not sampled | - | load ~5-6.5 |

BeatNet's own report at the stop: "per 20 ms hop of BeatNet: median 3.94 ms (797 hops); 6 torch threads", worst block
117.10 ms; 109 ticks with no answer from its child within 20 ms. Its work per hop is small, so the load looks like torch's
6 threads busy-waiting, not the model. Not tried: `OMP_NUM_THREADS=1` in the environment (no code change) for the next
BeatNet run.

## Problems
- **`in=M-Track` does not match on this Mac:** the M-Track's device name is "USB AUDIO  CODEC". The session used
  `in=CODEC` (conductor) and `--in CODEC` (beatd). A brief or runbook that says `in=M-Track` needs `in=CODEC`.
- **The powered hub does not work with the M-Track** (nothing enumerated behind it). Direct to the Mac works.
- **The M-Track dropped off USB at 23:42:29** while on the Mac's own port (the cable or the plug moved). Neither beatd
  nor the conductor recovers by itself: beatd was restarted, the conductor reloaded (a new session).
- The first watch checked only that the files grow, so the dropout showed up only when the user saw "lost" on the
  conductor. Test 2's watch also checked the M-Track on USB and the trackers' locked share.
- The conductor page does not show which input device it picked (only "line"); the device can be read from the log
  only when nothing matches.

## The user's words (track and artist names left out)
- madmom, test 1: "doing well so far".
- A jazz track and a track with an uneven, non-four-on-the-floor rhythm: "they had different locked beat - madmom and
  others. With [the uneven-rhythm track] they were mostly lost."
- A hip-hop track with beat switches: "also different beat between madmom and others".
- At the end: "On breakout they all were lost. madmom looked more or less ok. But i trust only the data. Visually
  overrall madmon seem to perform better".

## For the box
- Score the three beatd files against the two conductor sessions (test 1: 23:27-23:42 only; test 2: all of it).
- Change `in=M-Track` to `in=CODEC` in the tracker session brief.
- BeatNet on the Mac: try it with `OMP_NUM_THREADS=1` (or `torch.set_num_threads`) before it is judged too heavy.
