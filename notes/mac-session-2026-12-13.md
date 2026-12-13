# Mac session 13 Dec: controls stage 3 at the controller

A short run at the Launch Control XL 3 to check controls stage 3 (#501 relative knobs, faders on the channel, the
display; #502 the scene host holds the values, beat strength and the amount on the faders). No code changed. Times
are Mac time (UTC+2).

## Setup
- Show checkout at main b8961ed (Merge #497; #501 and #502 merged before it). The box's runner clone updated to
  b8961ed (`qa/update-runner.sh`), the conductor server restarted on it (`qa/runner/conductor.sh`). The tunnel was
  still up from 11 Dec; conductor, stage, monitor and `scene.html` answer 200 through it.
- Chrome already running with the show flags. The LCXL3 seen by macOS; the conductor shows "controller: on", "bridge: on".
  No projector: the stage on the laptop screen. W opened the monitor as a tab again (as on 10 Dec), in the window that
  holds the conductor; dragged out by hand.

## The steps
| Step | Result |
|---|---|
| 1 No end stop: Neon Lines on A, knob 1 (thickness) far past the old stop both ways; the value stops at its ends, moves back at once on reversing | as expected: "yes all fine" |
| 2 Scene change: knob 1 high on Neon Lines, slot A to Aurora, knob 1 up; Aurora's height rises at once from its own value | as expected: "all good" |
| 3 Beat strength on fader 2 (A) and fader 6 (B): down = no beat, up = strong; kept at a scene change in the slot | as expected: "yes it works" |
| 4 The amount on fader 3: Lattice Gas density, Crab Walk crowd | as expected: Crab Walk "crabs work"; Lattice Gas "effect is subtle yes but it reacts" (the scene is already down for a total re-review, 10 Dec) |
| 5 The wishes of 10 Dec: Neon Lines shape rate on knob 2; Hodge Kaleidoscope dive on fader 4 | as expected: "works" |
| 6 Rows 2 and 3: Hodge's trail on knob 5 (row 2, first knob); row 2-3 rings lit in the slot's colour for mapped knobs only | as expected: "yes it works" |
| 7 The display: name and value for ~1.5 s on touching a knob or a fader, then the clock | **not as expected.** Knob 1 (Hodge glint, A): the display shows "only \"0\"" on the lower line. Fader 2 (beat, A): "fader shows number from 0 to 127". See "The display" below |
| 8 The monitor: fader 2-4 and knob 5-12 rows with the right names and values; under Paint Pour the notice "beat strength on knob 1", in full | as expected: Hodge on A, fader 2, fader 4, knob 5 "true"; under Paint Pour the monitor reads, in full, "not on the scene host: beat strength on knob 1, its knobs as before" |
| 9 The feel: a full sweep at ?knobTurn=32, the default 64 and 96 | the user prefers **96**: "lets do 96", then at 96 "yes feels righ". Set on the conductor with `&knobTurn=96` (the page keeps it); the default in code stays 64, not changed here |
| 10 Reload mid-run: the conductor (Cmd+R) and slot A (away and back); the values and fader positions come back | as expected: "yes all good" |
| 11 Faders 1 and 5 still mix the slots | as expected: "yes" |

## The display (step 7)
What the user saw: on a knob, only "0" on the lower line; on a fader, a number from 0 to 127. Neither shows the
control's name or the conductor's value.

Measured: a read-only logger wrapped `MIDIOutput.send` on the conductor page for the session and logged every display
SysEx (`F0 00 20 29 02 15 06|04 …`). The conductor **does send the right words**, to the stationary target 35h:
- knob 1: field 0 "A glint", field 1 "1.00", "0.98", "0.97", …;
- fader 2: field 0 "A beat", field 1 "2.95x", "2.70x", … "0.00x" … "3.00x", one message per ~50 ms;
- each followed by `04 35 7F` (bring up the display); the clock's "111.8 BPM LOCK" / "C88%" the same way.

So what the user sees is not the conductor's text. It matches **the device's own temporary display for the touched
control** (`docs/LCXL3_RESEARCH.md` §4: targets 05h-24h, one per analog control, which auto-show on touch or change):
a fader shows its own absolute position 0-127, and a relative knob has no position, so it shows "0". That temporary
display covers the stationary one (35h) while the control moves, and the conductor's words never show. Not fixed
here. A likely way, for the builders to check on the hardware: switch off each control's own auto-show (`04 <05h-24h>
00`) on connect, or write the name and value to the overlay target 36h instead of 35h.

## For the builders
- Stage 3 (#501, #502): ten of eleven steps as expected on the hardware: no end stop, the scene change of 10 Dec
  fixed, beat strength on faders 2/6, the amount on fader 3, the user's wishes (Neon Lines' shape rate on knob 2,
  Hodge's dive on fader 4), rows 2-3 and their rings, the monitor's rows and notice, reloads, the mix.
- **The display does not show the control's name and value** (step 7, above): the device's own per-control pop-up
  covers the conductor's text.
- **The knob turn:** the user prefers 96 ("lets do 96", "yes feels righ"); set on this Mac's conductor. The code's
  default is still 64.
- W still opened the monitor as a tab (10 Dec's finding, open).
