# Mac session 30 Nov: tracker session 2 (madmom, aubio; BeatNet alone with one thread)

The second tracker session on the line input, for the box to score. Same job as `notes/mac-session-2026-11-29.md`,
with click-track sections at the start and the end, and a separate short BeatNet run. No projector, OBS or Resolume.
No code changed. All times are Mac time (UTC+2); the box's files are stamped in UTC.

## Versions
- Show checkout at main 0faf6f6. macOS 14.3, Chrome 158.0.8127.37, rekordbox 7.2.20.
- beatd environments as built on 29 Nov (`beatd/.venv`, `.venv-aubio`, `.venv-beatnet`; Python 3.10.22, conda).
- Click track: `python3 beatd/pins/click.py 120 ~/click-120.wav` (120 BPM, 60 s, 119 clicks, the first at 0.5 s,
  -6 dBFS peak in the file), played from rekordbox like the music.

## The chain
rekordbox (Mac) -> DDJ-FLX4 (USB) -> master out (RCA) -> M-Track inputs 1/2 -> M-Track (USB, the Mac's own port) ->
the conductor (`?clock=line&in=CODEC`) and beatd (`--in CODEC`). The user listened on the DDJ-FLX4's headphones.

## Gates
| Step | Result |
|---|---|
| Tunnel | PASS: ssh holds :8790, the conductor page answers 200 |
| M-Track | PASS: on USB as "USB AUDIO  CODEC" all session (checked every 2 min) |
| Environments | PASS: all three present |
| Conductor | PASS: session `conductor-20261130-151649`; recording on the box from 15:18:01.6 to 16:00:22 |
| beatd, madmom + aubio | PASS: 15:19:07 to 15:55:10, both sources 20 messages/s, connected to the relay |
| Level | First click run **clipped** (peak 0.0 dB, ~4,300 clipped samples in 20 s). The user lowered the M-Track gain twice while the click played; from 15:21:52 to the end, clicks peak at **-3.9 dB**, music at -9 to -15 dB, nothing clipped. The gain was not touched after that |
| 2-minute checks (18, 15:20 to 15:54) | All OK: M-Track on USB, beatd growing, box recording growing and not near silence. Locked share per 2 min: aubio 99-100%; madmom 77% (the first window, with the click track), then 92-100% |
| Copy to the box | PASS: sha256 equal on both ends (below) |

## The session's wall times
From the recording on the box (0.5 s windows: clicks by their crest, silence below -55 dB RMS), with the user's calls.
"Rec s" is seconds from the start of `conductor-20261130-151649.wav` (its first sample is 15:18:01.6 Mac time, from
`startedAt` 13:16:49.034Z + `startCtx` 72.55 s); the box's scorer works on that timeline. The click tempo was measured
from the click onsets in the recording.

| Section | Start (Mac) | End (Mac) | Rec s | Notes |
|---|---|---|---|---|
| Silence before the clicks | 15:18:01.6 | 15:19:35.1 | 0-93.5 | the page recording, nothing played yet |
| Click run A (clipped) | 15:19:35.1 | 15:20:34.6 | 93.5-153.0 | the whole 60 s file, 120.00 BPM, peaks 0.0 dB. Not a level reference |
| Click run B | 15:21:07.1 | 15:23:01.1 | 185.5-299.5 | 120.00 BPM, continuous: peaks -1.9 dB until the gain change at ~15:21:51, -3.9 dB after it; the file restarted from the top with no gap at about 15:22:07 |
| **Click section 1** (constant gain) | 15:21:52 | 15:23:01.1 | 230.4-299.5 | ~69 s, **120.00 BPM**, -3.9 dB peaks |
| Mix | 15:23:01 | 15:53:58 | 299.5-2156.4 | about 31 min |
| Silence (the planned 10 s) | 15:36:49.6 | 15:37:07.1 | 1128.0-1145.5 | 17.5 s below -55 dB RMS (the fades in and out included) |
| **Click section 2** | 15:54:01.6 | 15:54:51.1 | 2160.0-2209.5 | ~49.5 s, -3.9 dB peaks, same gain as section 1, but **112.80 BPM**: the deck's tempo was not at 0 (about -6%), so the same file played slower |
| beatd (madmom + aubio) running | 15:19:07 | 15:55:10 | 65.1-2230.4 | the live log ends here, at about minute 37 |
| Silence | 15:54:55.1 | 15:56:14.1 | 2213.5-2292.5 | between the click and the BeatNet run |
| BeatNet alone | 15:56:24 | 15:58:46 | 2302.4-2444.4 | one steady house track; a separate file (`beatd-beatnet-1130-1556.jsonl`) |
| The same track, no tracker | 15:58:46 | 16:00:22 | 2444.4-2540.4 | until the conductor tab was closed |

- The mix: tracks changed several times, with real overlaps (two tracks at once in the transitions). The user did
  not call out the breakdown's time; it is somewhere in the mix.
- beatd's locked share over the whole file: aubio 99.9% locked (45 lost, 8 waiting of 43,291 messages); madmom 96.5%
  (1,502 lost, 22 waiting of 43,305). **aubio stayed "locked" through the 17.5 s of silence.**

## BeatNet alone, `OMP_NUM_THREADS=1` (no code change)
`OMP_NUM_THREADS=1 sh tools/start-beatd.sh --in CODEC --source beatnet --print`, 15:56:24 to 15:58:46.

| | 29 Nov (default threads, with madmom + aubio) | 30 Nov (one thread, alone) |
|---|---|---|
| BeatNet child, ps %CPU | 937-943% | **median 18.9%, max 23.5%** (22 samples, 5 s apart) |
| beatd main | 15-16% | 4.2% |
| Mac | 0% idle, load 11.2 | **~68% idle** (top) |
| torch threads | 6 | 1 |
| Per 20 ms hop | median 3.94 ms | median 2.19-3.19 ms |
| Worst block | 117.10 ms | 51.6-57.2 ms |
| Ticks with no answer within 20 ms | 109 (in ~40 s) | **76 (in ~2.4 min)** |
| Locked | - | 2,212 of 2,574 messages (86%); 353 lost, 9 waiting |

With one thread the load is gone. The missed ticks are not: about one in 40 ticks still gets no answer within 20 ms.

## Sessions and files on the box
All in `/home/puggie/pi-durable-worker/data/qa-audio/sessions/`, mode 600.

| Run | Conductor session | beatd file | sha256 |
|---|---|---|---|
| Session 2, madmom + aubio | `conductor-20261130-151649` | `beatd-1130-1518.jsonl` (86,596 messages) | `4c4bc71f658454e7a266597b901219401bcd526b2dda8262db915975381fbd04` |
| BeatNet alone | `conductor-20261130-151649` (its last minutes) | `beatd-beatnet-1130-1556.jsonl` (2,574 messages) | `e69ffca60370756d9abed1e3ad2cfdaab50b750e28459a3279a1bea488a05f0b` |

The conductor session's `.wav` is 448,128,044 bytes (s16le, 44.1 kHz, 2 channels), `startCtx` 72.55 s; it starts at
15:18:01.6 and ends at 16:00:22.

## Problems
- `tools/start-beatd.sh` is not executable in the checkout (`Permission denied`); run it with `sh`.
- beatd started with `nohup ... &` ignores SIGINT; it stopped cleanly on SIGTERM.
- Gain staging took three click runs (see Level). Next time: check the level on the click track before beatd
  starts, and aim for click peaks near -8 dB.

## The user's words (track and artist names left out)
- "I changed tracks multiple times. Also mixing them, so there were two tracks at the same time. For me - the trackers
  were good enough. Will get the feedback from dj friday"

## Decided (the user, 30 Nov, after the box's scores on #389)
- **madmom is the only tracker:** aubio and BeatNet are dropped.
- **madmom is beatd's default:** `tools/start-beatd.sh` starts madmom, not the fake.
- The code change is the Mac builders' (`beatd/`, `tools/start-beatd.sh`), with the Mac run; the list of places is the
  hand-over comment on #389. Nothing changed in this session.

## For the box (answers to the mac-3 bakeoff comment on #389)
- **The click sections are in the recording.** Click section 1 is rec 230.4-299.5 s (120.00 BPM; the whole of click
  run B, 185.5-299.5 s, is 120.00 BPM too), click section 2 is rec 2160.0-2209.5 s (112.80 BPM, see the table). The
  reference's first beat at 93.7 s is click run A's first click (rec 93.5 s plus the file's 0.5 s lead, within a
  window). The silence in minute 37 is rec 2213.5-2292.5 s, after click section 2, which is in minute 36.
- Click run A (rec 93.5-153.0 s) clipped at 0 dB: use it for timing only, not level.
- **Minutes 37-42 are not the live session:** the live log covers rec 65.1-2230.4 s. After it come the silence, the
  BeatNet-alone run (rec 2302.4-2444.4 s, its own file `beatd-beatnet-1130-1556.jsonl`) and the same track with no
  tracker running (rec 2444.4-2540.4 s). Score the live rows over 65.1-2230.4 s.
- Click section 2 is at 112.80 BPM, not 120: compare each tracker with the measured tempo, not with the file's.
- The silence at rec 1128.0-1145.5 s: aubio did not leave "locked" (agrees with item 4 of the comment).
- BeatNet with `OMP_NUM_THREADS=1` used about 19% of one core; its missed ticks remained. It is dropped (above), so
  its file is only for the record.
