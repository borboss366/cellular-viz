# Mac session 14 Dec: sets stage 2, the show from a pin

The stage 2 gate of `docs/CELLULAR_VIZ_BRIEF_SETS.md` ("A pinned set"): the show served from a pin on the Mac, the
tunnel closed, off the home network. Run from `~/cv-phone/cellular-viz` (main, c8df7ed, Merge #532) by the test
manual for builder t10; the user chose to work it the usual way (a notes file and a docs-only PR). No code changed.
Times are Mac time (UTC+2).

## Setup
- Pin `test-dec14`, set `show`, offset profile `madmom` (a label in `pin.json`; the profile itself stays in Chrome).
- Tracks: the user's music folder, copied to `~/cv-shows/tracks` (beside the pin, not in it); see step 3.
- At the play: the M-Track (`USB AUDIO  CODEC`), the DDJ-FLX4, the LCXL3; the conductor on
  `clock-conductor.html?clock=line&in=CODEC&rec=0`; beatd madmom on CODEC.

## The steps
| Step | Result |
|---|---|
| 1 Pin (Wi-Fi on) | PASS: "pin test-dec14: set show (experiments/set.json) at c8df7ed, 2026-12-14", "pushing tag pin-test-dec14 to origin", "pushed pin-test-dec14". `pin.json`: name, set "show", full commit c8df7ed4eed6..., date 2026-12-14, offsetProfile "madmom", files 87f4edfe81b1.... `git ls-remote` one line (the annotated tag; it peels to c8df7ed). `touch` in the folder: "Permission denied" |
| 2 Go offline | PASS, with a change: the tunnel (pid 99057) closed on the user's word; nothing listens on 8790. Instead of Wi-Fi off (this session would be offline too), the Mac joined the **phone's hotspot** (en0 10.179.217.159); the box unreachable (`ping 192.168.8.164`: 100.0% packet loss). So this tests the show without the box and the home network, not without the internet |
| 3 Start | PASS after detours (below, "Start"): beatd from the show checkout, the tracks copied out of `~/Documents`. Then "show: test-dec14, pinned 14 Dec, c8df7ed", "conductor on http://127.0.0.1:8790/ (pin test-dec14, c8df7ed; 37 track(s)", Chrome "already runs with" the flags |
| 4 Checks | PASS. `/api/pin` `{"pinned":true,"name":"test-dec14","set":"show","commit":"c8df7ed4...","date":"2026-12-14","offsetProfile":"madmom","label":"mac"}`. `cache-control: no-store` on `/` and `/api/pin`. `mac-check.sh` "PASS Show server: pin test-dec14 (c8df7ed) on port 8790", "PASS Pages: 21 pages answer HTTP 200" (7 PASS, 4 WARN, 0 FAIL; one WARN false, below). setup-check all PASS after the headless Chrome was stopped and beatd moved to CODEC, "Beat server" on the mac. The conductor's header and the stage monitor: "test-dec14, pinned 14 Dec, c8df7ed" |
| 5 Refusals | PASS. A second `start-show.sh test-dec14 --no-chrome`: "start-show: pin test-dec14 holds 8790 (test-dec14, pinned 14 Dec, c8df7ed): stop it first (Ctrl-C where it runs); one pin at a time", exit 2. `node qa/conduct-serve.mjs --port 8790`: "conductor: 8790 is the show's port, for a pin only: serve a pin with tools/start-show.sh, or use --port 8791 (or higher) for a working copy", exit 2. The pin's server kept 8790 |
| 6 Stored settings | PASS. knobTurn was 96. `localStorage.setItem('cellular-viz.conductor.knobTurn', '99999'); location.reload()` → one console line: "stored setting cellular-viz.conductor.knobTurn (the knob turn (steps for a full turn)): not a whole number from 8 to 512; dropped to the default". The default at c8df7ed is 96 (`experiments/conductor.mjs` 283): the 13 Dec wish is in the code. The bad value stays in storage (dropped on each load); put back to "96". The reload stopped the music on the page, as expected |
| 7 Play | PASS by the user: "beat locked. controller answered. stage is fine so far"; no freeze, black frame or wrong scene, nothing that needed the network ("nope") |
| 8 After | PASS. Wi-Fi back on (gateway 192.168.8.1, the box answers). The user stopped the show and beatd; 8790 free. `git pull` already up to date; `pin-set.sh --verify test-dec14`: "OK: pin test-dec14 equals c8df7ed byte for byte (87f4edfe81b1)" |

## Start: the detours
- **beatd input.** `start-beatd.sh` with no `--in` refuses and lists the inputs; at that moment no M-Track (only
  BlackHole and the microphone). It was then started with `--in BlackHole`, which hears nothing when the music comes
  in on the M-Track ("only exact zeros for 2 s"), and with the conductor playing, "madmom is lost". Restarted with
  `--in CODEC`: "now it is locked".
- **beatd's environment.** From `~/cv-phone/cellular-viz` it refused: "madmom needs the live env beatd/.venv; build
  it ...". That checkout never had it built. Run from the show checkout instead (`beatd/` and `tools/start-beatd.sh`
  the same as at c8df7ed); nothing installed.
- **Tracks.** The folder the user named first did not exist ("--dir ...: no such folder"). With the right one,
  `~/Documents/music`, the server started with **0 track(s)** and no word why: macOS does not let the user's terminal
  read `~/Documents` (`ls`: "Operation not permitted"). The user copied the files in Finder to `~/cv-shows/tracks`:
  37 tracks.

## The headless Chrome on the show's relay
setup-check's "Beat server" said "48 page(s) on the socket" with three tabs open. `lsof` on 8790: 40 connections
from the orphaned headless Chrome (pid 73396, `--headless=new`, `melt-stills` profile, up 5 days 22 h, 32 renderers),
7 from the user's Chrome. Its pages had been opened on `localhost:8790` through the tunnel and reconnected to the pin
when it took the port. Stopped on the user's word (plain `kill`); then 8 connections. The same process caused the false
`mac-check.sh` WARN "Chrome runs without --disable-backgrounding-occluded-windows": it counts the headless one as a
main process, the bug #487 fixed in `start-chrome.sh`.

## For the builders (t10)
1. `start-show.sh` / `conduct-serve.mjs`: a `--dir` the process cannot read (macOS privacy) starts with 0 tracks and
   no message. It should refuse, or say "cannot read <dir>: Operation not permitted", and point at Files and Folders
   or a folder outside Documents/Downloads/Desktop.
2. `tools/mac-check.sh` 100: leave `--headless` lines out of the Chrome main processes, as #487 did.
3. A leftover headless Chrome on 8790 joins the show's relay as soon as a pin takes the port. The tool that starts one
   should close it; `start-show.sh` or `mac-check.sh` could warn about pages on 8790 from a headless Chrome.
4. `start-show.sh` opens `http://localhost:8790/` (302 to the conductor with no `?clock=line` or `?in=`). The user
   plays from the DJ controller into the M-Track, `clock-conductor.html?clock=line&in=CODEC&rec=0`: the show should
   open that, or the pin should carry it.
5. setup-check "Audio input" passes on BlackHole being installed. The user asked "why it is blackhole when i connected
   throuhg codec?". For a line-in show it should name the input the conductor and beatd use, or say what it checks.
6. `start-beatd.sh` needs `beatd/.venv` in the checkout it runs from; the pin has none. Say in the start card which
   checkout runs beatd for a pin show.
7. A HEAD request on `/` answers 404 while GET answers 302; the manual's `curl -sI localhost:8790/` check passes on the
   404's no-store.
