# Conductor page: how to use it

The page is `experiments/clock-conductor.html` (#188). Since 14 Dec the show serves it from a pin on the Mac at
http://localhost:8790 (`sh tools/start-show.sh <pin>`; the start card in `docs/AGENT_CC_MAC.md`); the header names the
pin. The box's server (below, and `qa/runner/README.md`, section "Conductor page (:8790)") is the fallback. On the page, push "Help" or `?` for a short form of this guide.

## Check the Mac first
On the Mac, start the show from its pin (or, the fallback, open the tunnel: step 3 below), then run `sh tools/mac-check.sh` in the repo folder. It checks Chrome, BlackHole 2ch, the Multi-Output Device, the LCXL3, the displays, what serves 8790 ("Show server": a pin, or the box through the tunnel) and the pages, gives one fix step per problem, and opens `experiments/setup-check.html` in Chrome (push "Run checks": WebGL2, MIDI ports, BlackHole input, the shared clock, the panic channel). `--no-open` skips the page, `--json` prints JSON.
The show runs on the stage window (`experiments/stage.html`), the only route since 13 Dec (Resolume, OBS and NDI are no longer used).

## Before the sitting, the fallback (on the box)
1. Start the server:
   `podman exec -d --env-file ~/.config/cellular-viz-runner.env cv-runner sh -c 'sh "$RUNNER_HOME/qa/runner/conductor.sh"'`
2. On the laptop, open Chrome. Do not use Safari.
3. On the laptop, run `ssh -L 8790:localhost:8790 puggie@192.168.8.164`. Keep it open.
4. Go to http://localhost:8790/ . The address http://192.168.8.164:8790/ plays audio only: the clock needs localhost
   (a red banner says "Clock is off" on the LAN address). To use the mixer or mic as input, open
   http://localhost:8790/?clock=line
5. To hear the clock: add `?click=1` to the address (or `&click=1` after `?clock=line`). The page then plays a click
   on each clock beat.
6. Guest mode (a DJ plays, no playlist): open http://localhost:8790/experiments/clock-conductor.html?clock=line&in=<part of the input's name> and push "Start audio". Load no track. The clock listens to that input, the scenes follow it, all fixes, hold and the log work, and "Corrections now" shows the time since Start audio.
7. Recording in guest mode: the page records its input to the box next to the log (sessions/<session>.wav; <session>.wav.json gives startCtx, the log's time of the first sample). The Session box shows "rec: m:ss (MB)". Add `&rec=0` to the address to turn it off (with a playlist it is off; `?rec=1` turns it on).

## The parts of the page
- Header: the input ("line:page" or "line"), the track badge ("no track", "scored" or "UNSCORED (no grid)"), the
  session, the log state, "Start audio", "Download log", "Help", and on a working copy or the box (not a pin) "Stage":
  it opens this server's stage (`stage.html`, with the page's `in=`) in its own window; a second push only brings
  that window to the front, it never loads the stage again. Drag it to the projector and press F there. When the page
  has heard another stage (one opened by hand), the first push only shows "a stage is open: press again" for 3 s; a
  second push within that time opens one anyway. A blocked pop-up is named in the page's message line. On a pin start-show opens the stage, so the page has no "Stage".
- Clock (left): "output" tempo, "tracker alone (shadow)" tempo, the state, the confidence bar, the lamps (beat, kick,
  bar 1), the phase wheel and its hint line, the 8 band bars, the fix buttons, "last fix".
- Playlist (right): the track list, "Load to NEXT", "Play / pause", "Crossfade N", the fade time, the two decks.
- Marks (right, under the decks): the mark name list, "Mark M", "[ −1" and "] +1".
- Calibrate (left, lower): the white flash bar, the offset slider, the venue profiles.
- Session (right, lower): the record count and the last log lines.

## The decks
The page has two decks. A deck holds one track.
- "–" (empty): the deck has no track.
- NEXT (blue): the deck has a track. The track does not play.
- LIVE (red): the deck plays its track. The clock listens to this deck.

A track in the Playlist does not play.
After the first load, the empty deck can show LIVE. This is normal. When you push "Play / pause", the loaded deck
changes to LIVE.

## Play a track
1. In the Playlist box, click a track name.
2. Click "Load to NEXT".
3. Wait until the deck shows the track name. The deck shows "loading ..." while the track loads.
4. Push "Play / pause" or Space. The deck changes to LIVE.

"Play / pause" also starts the audio. You do not have to push "Start audio".
Push "Play / pause" or Space again to pause the LIVE deck.

## Go to the next track
1. In the Playlist box, click the next track name.
2. Click "Load to NEXT".
3. Wait until the deck shows the track name.
4. Push "Crossfade N" or N. The NEXT deck changes to LIVE. The old deck stops after the fade time.

The fade time is the "fade" box (8 s at the start). If the LIVE deck does not play, the NEXT deck starts at once,
with no fade.

## Read the clock
- output: the clock tempo, with your fixes.
- tracker alone (shadow): the same tracker, with no fixes.
- beat lamp: flashes on each clock beat.
- kick lamp: flashes on each kick that the tracker hears.
- bar 1 lamp: shows the "1" from the reference grid. It works only when the LIVE deck plays a track with a grid.
- Blue bars: the loudness of 8 frequency bands that the clock hears. The second bar is kick. The bars do not change the
  sound. The names are under the bars: sub, kick, low, lo-mid, mid, hi-mid, pres, air.
- Phase wheel (it replaces the orange dots): a round dial. The top (12 o'clock) is the clock beat.
  - Each kick is drawn at its distance from the clock beat. One full turn is one beat.
  - Clockwise (right of the top): the kick comes after the clock beat. The clock is early.
  - Anticlockwise (left of the top): the kick comes before the clock beat. The clock is late.
  - The ring shows the kicks of the last 8 bars. Older kicks fade. Extra lobes are the groove (for example a 2-step
    kick half a beat late). They are not an error.
  - The bright mark is the middle of the kicks near the top. The number in the centre is its error in ms.
  - The wheel is grey when the clock is not locked. Then the state word shows in the centre.
- The hint line next to the wheel names the key to push:
  - "on the beat": do nothing.
  - "+10 (Shift+.) about N times" or "-10 (Shift+,) about N times": push that key N times.
  - "half a beat off: flip (Shift+F)": the main lobe is at the bottom. Push "flip".
  - "tempo wrong: tap 6 to 8 times (Shift+A)": the ring turns. Tap on the beat.
- The line under the state: the lane, the beat side (0 or 1/2) and "octave hold N bpm" while ×2 or ÷2 holds the tempo.
  The octave hold turns red when it is far from the output tempo. Then push "restart" (Shift+R).
- key lamp: push K to show or hide it. It lights on each beat of the reference grid.
- Corrections now (under "last fix"): one line each for tempo, octave, side, nudge, bar 1, hold and the tracker, with
  the value now and since when (track time mm:ss). Then your last 8 fixes, newest first, each with its status: active,
  replaced by a newer fix, taken back by the tracker, released, or cleared by restart.

## Fix the clock
- Main lobe of the wheel at the bottom (off-beat): push "flip" (Shift+F).
- Tempo is half the correct tempo: push "×2" (Shift+D). Push it one time only.
- Tempo is double the correct tempo: push "÷2" (Shift+H). Push it one time only.
- ×2 and ÷2 hold the octave. Press ÷2 again to release it. After ×2, press ×2 again. The tempo goes back at the
  next bar line.
- Small offset: push "−10" or "+10" (Shift+, or Shift+.).
- Wrong "1": push "set 1" (Shift+1) on the downbeat.
- Wrong tempo: push "tap" (Shift+A) on each beat. Keep less than 2 seconds between taps.
  Tap 4 to 8 times on the beat. Small timing errors are averaged.
  The taps set the tempo and release the octave hold. One to three taps only move the beat to the tap.
  A red flash means a missed or a double tap: nothing changed, tap again.
  "last taps" shows the tapped tempo and the number of taps, or "rejected: missed tap" / "rejected: double tap".
- "reset" (Shift+0) counts the bar again. It does not clear the tempo or the octave hold.
- If the tempo or the octave hold is wrong and a tap does not fix it, push "restart" (Shift+R). The clock starts again;
  the music does not stop. The clock needs a few seconds to find the beat again.
- If that does not help: reload the page (Cmd+R). Then load and play the track again.

The page records each fix. "last fix" shows the last one.

## Confirm the bar
1. Play a track that has a grid. The track badge shows "scored".
2. Wait until the bar 1 lamp comes on.
3. Push Shift+S on the "1".

Shift+S counts only while the bar 1 lamp is on.

## Set a mark
1. In the Marks list, select the mark name (for example bar1, kickIn, transition1). The list fills when a track loads.
2. Push "Mark M" or M at that moment in the music.
3. To move bar1 by one beat, push "[ −1" or "] +1" (the keys [ and ]). Set bar1 with M first.

Marks go on the LIVE deck only, while it plays. A track with no grid cannot have marks.

## Calibrate (optional)
1. Look at the white flash bar. It flashes on each clock beat.
2. Move the offset slider (or push Alt+, and Alt+.) until the flash and the sound of the kick come together.
3. To keep the offset for a venue: type a name, then push "Save".

## After the sitting
1. Push "Download log" to keep a copy of the session.
2. Stop the server. Run the start command with "stop" after conductor.sh, without -d:
   `podman exec --env-file ~/.config/cellular-viz-runner.env cv-runner sh -c 'sh "$RUNNER_HOME/qa/runner/conductor.sh" stop'`
3. Tell Orchestrator. VIZ dev then applies the marks.

## The controller (Launch Control XL 3)
The page uses the controller's DAW port. While the page is open, the controller sends nothing on its normal MIDI port.
Every control goes to this page only: the faders and all three knob rows go to the stage and the scenes. (Until
13 Dec the page also passed the faders and knob rows 2 and 3 on to Resolume over the IAC bus; that bridge is gone.)

The lower button row: tap, flip, ÷2, ×2, −10, +10, set 1, restart (hold it 1 second).
The tap button flashes on the beat: green locked, amber finding the beat, red free-run.
The header shows the controller's lamp:
- "controller: on". "controller: degraded (press MODE)": the Mode button opened the controller's mode menu.
  Push Mode one time to close it.
If the controller looks dead after the page closed badly, unplug it and plug it in again.

## If there is a problem
- The Playlist box is empty: the server cannot find the tracks folder. Check the CONDUCTOR_TRACKS line in
  `~/.config/cellular-viz-runner.env`. Then stop and start the server again.
- A deck shows "loading ..." for more than 20 seconds: the track did not load. Select a different track.
- "load a track first": no deck has a track. Do "Play a track" again.
- "load the next track first": the NEXT deck has no track. Do steps 1 to 3 of "Go to the next track".
- A badge in the header ends with "...": the text is too long. Hold the mouse on the badge to see all of it.
- You cannot see "Start audio": push "Play / pause". It starts the audio too.
- Do not push K (answer-key lamp) in a scored run.
