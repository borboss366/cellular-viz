# Mac session 11 Dec: controls stage 2 at the controller

A short run at the Launch Control XL 3 to check controls stage 2 (#495, `docs/CELLULAR_VIZ_BRIEF_CONTROLS.md`), and
the stage 3 extra check of knob rows 2 and 3 in relative mode. No code changed. Times are Mac time (UTC+2).

## Setup
- Show checkout at main 013ba76 (Merge #495). The box's runner clone updated to 013ba76 (`qa/update-runner.sh`), the
  conductor server restarted on it (`qa/runner/conductor.sh`), the tunnel opened again; conductor, stage, monitor and
  `scene.html` answer 200 through it.
- Chrome already running with the show flags. The conductor, the stage and the monitor each in a window of its own.
- The LCXL3 on USB, seen by macOS; the conductor shows "controller: on", "bridge: on". No projector, M-Track or DJ
  controller connected: the stage on the laptop screen.

## The steps
| Step | Result |
|---|---|
| 1 Start-up: beat page, page up white, page down dark, lower row = the hand fixes as before | as expected ("all word") |
| 2 Page down: display "SCENE PAGE / A 1-4  B 5-8", page down lit and page up dark, tap not stuck green | as expected: the page lights switch ("yes they switch"), the display text "yes", lower 1 blue (slot A) |
| 3 Scene-page lights, Lattice Gas on A and Neon Lines on B: 1-4 dim blue, 5-8 dim orange, unmapped dark | as expected: "yes four blue and four orange". The lower-row colours are now seen on the hardware. Both scenes map all four buttons, so "unmapped = dark" was not seen here (step 10 covers it) |
| 4 Actions: lower 5-8 on Neon Lines (B) fire once per press, the monitor's "*" blinks beside the right name | as expected: "neon also react", "* blinked". Lattice Gas's 1-4 (A) were pressed first: "for lattice all buttons react". No double fire reported |
| 5 Hold switches: Lattice Gas freeze (frozen while held, runs at release, full blue while held); Hodge Kaleidoscope diveIn (dives while held, burst at release) | as expected: freeze "a yes", diveIn "yes works" |
| 6 Toggle: Lenia Effects lights, one press on, one off, the button light and the monitor's on/off follow at once; the state kept after a reload of the slot | as expected: "yes they work", after the reload "yes they stayed". About the scene, not the controls: "the lights are almost unnoticeble" (the same as 10 Dec: "beat lights should be more dense") |
| 7 Nothing stays held: freeze held, then page up; a button held, then the slot's scene changed | as expected: page up while holding freeze "unfreeses"; freeze held while slot A moved back and forth, "moved back and forth - unfrezes" |
| 8 Back on the beat page: the hand fixes and their lights as before, the scene lights out; after a reload of the conductor the same page | as expected: "yes" |
| 9 Both slots at once: lower 1 (Lattice Gas burst, A) and lower 7 (Neon Lines mirror, B) in the same moment, a few times | as expected: "both reACT PROPERLY" |
| 10 The other hosted scenes on A (Aurora, Little Bang Tunnel, Neon Tunnel, Glyph Rain, Crab Walk, Gauge Lattice, Octopus in Boots, Sushi Factory): lit buttons match the monitor's names, unmapped dark, each button visible | as expected: "yes all good". This also saw "unmapped = dark" (scenes with 2 or 3 buttons) |

## Extra check for stage 3: knob rows 2 and 3 in relative mode
How: a read-only raw MIDI logger added to the conductor page for the session (`requestMIDIAccess`, a second listener
on each input; gone on a reload), then `B6 48 7F` and `B6 49 7F` sent to "LCXL3 1 DAW In", as row 1 was switched on
15 Nov. Rows 2 and 3 switched back with `B6 48 00` / `B6 49 00` at the end.

- A first attempt logged only the top row (ch16 CC 13 and 14, absolute 0-127): the wrong row was turned. Row 1 was
  never switched and stayed absolute.
- **Row 2 and row 3 in relative mode: verified on the hardware.** With the left knobs of each row (and a few messages
  from the second knob of each), slowly, fast and well past the old end stop, the device sent on **ch16, row 2 CC 85-86,
  row 3 CC 93-94** (row 2 = 85-92 and row 3 = 93-100, the absolute CCs + 64, as `docs/LCXL3_RESEARCH.md` says). 461
  messages; the values seen:

  | Direction | Values | As steps (value - 64) |
  |---|---|---|
  | up | 65, 66, 68 | +1, +2, +4 |
  | down | 63, 62, 60 | -1, -2, -4 |

  Never 64, 61, 67, or anything beyond 60-68: the same as row 1 (pivot 64, +-4 at most when turned fast). Slow turns
  gave mostly +-1 and +-2, fast ones +-4. No end stop: the steps kept coming past where the absolute end used to be.
- **The stage route:** "saw noting". Nothing jumped or went wrong. This is expected: the bridge passes on only rows 2
  and 3's absolute CCs (ch16 CC 21-36, `experiments/midi-controller.js` 8-9), so in relative mode those knobs reach
  nothing on the stage yet. Stage 3 has to decode CC 85-100 (value - 64) itself.
- For `experiments/lcxl3.map.json` "relative" "rows2and3" (not changed here): on `B6 48 7F` / `B6 49 7F`, verified
  on the hardware 11 Dec; row 2 CC 85-92, row 3 CC 93-100, the same steps as row 1.
- **Put back:** after `B6 48 00` / `B6 49 00`, row 2's left knob sent absolute ch16 CC 21 again (1, 2, 4, 5), and the
  bridge passed it on to the IAC bus as before.

## For the builders
- Controls stage 2 (#495): all ten steps as expected on the hardware, including the lower-row colours (dim blue for
  A, dim orange for B, unmapped dark), the page lights and the display text. The note in `lcxl3.map.json` "pageDown"
  ("Lower-row RGB SysEx and palette 3 on 106 / 107 unverified on the hardware") can say verified 11 Dec.
- Stage 3: rows 2 and 3 relative, verified (above). Relative knobs need the bridge or the stage to read CC 85-100.
- Lenia Effects' beat lights "almost unnoticeble" (a look, not the controls; with 10 Dec's "more dense").
