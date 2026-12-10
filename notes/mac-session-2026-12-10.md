# Mac session 10 Dec: the eight scenes on the scene host

The picture went through the stage window (`stage.html`). OBS and Resolume closed. Times are Mac time (UTC+2).

## The user's rule for the stage (10 Dec)
**The user never needs to click the stage window during a show.** The only time they touch it is at setup: open it,
drag it onto the projector. Everything else (fullscreen, the monitor, scenes, triggers, panic) is handled from the
controller or the monitor window. In their words: "i should never need to click stage except when i set it up and drag
on to the projector. Everything should be handled from the controller or monitor window".

What this means for the builders, from tonight:
- Each scene's triggers (Aurora's Z ripple and X surge, Neon Tunnel's Z/X/C, Lattice Gas's Z/X/C/V, ...) are
  keyboard keys on the focused stage only; no controller button reaches them (`experiments/midi-controller.js`
  13-29). The 3 Dec notes asked for Crab Walk's Z/X on the controller; this rule makes it every scene's triggers.
- Fullscreen needs a click or F on the stage. Tonight a click on the fullscreen stage took it out of fullscreen,
  although `stage.js` 140-143 and 183 only ever enter it; the cause is not found yet.
- The 3 Dec idea "mouse clicks sent to the monitor window" belongs here too.
- After any click on the stage, scene keys stop reaching the scene (Aurora, below): the stage keeps the focus and
  does not pass keys on.

## Versions
- Show checkout at main 4d300b6 (Merge #486). The box's runner clone was at 146b668: `qa/update-runner.sh` brought it to
  4d300b6, then `qa/runner/conductor.sh` restarted the conductor server on the new code. The tunnel was down (the Mac
  had restarted) and was opened again. `scene.html`, `stage.html`, the conductor and all hosted scenes in `set.json`
  answer 200 through the tunnel.

## A. Setup
| Step | Result |
|---|---|
| 1 Pull | PASS: 4d300b6 |
| 2 Box conductor on 4d300b6 | PASS (above) |
| 3 Chrome | **FAIL, then fixed by hand**: see "start-chrome.sh and a headless Chrome" |
| 3 Devices | M-Track (`USB AUDIO CODEC`), DDJ-FLX4, LCXL3, the projector (BenQ, 1920x1080, extended) |
| 3 beatd | PASS: `~/beatd-2026-12-10.jsonl`, madmom on CODEC, locked ~117 BPM |
| 3 Conductor | madmom steering, offset +90 |
| 3 Stage, F, W | the stage fullscreen on the projector. W first opened nothing; then the monitor opened **as a tab in the conductor's window**, which hides the conductor's tab; the user dragged it out into its own window |

### start-chrome.sh and a headless Chrome
A headless Chrome (`--headless=new`, a `melt-stills` temp profile, a builder tool's, orphaned for two days with
launchd as its parent) matched `start-chrome.sh`'s main-process pattern without the show's flags. The plain run
refused; `--restart` quit the user's Chrome, waited 15 s for the headless one, which ignores a quit, and exited
without starting Chrome. Chrome was started by hand with the flags. **Fixed on the user's word ("make this small
change"): PR #487**, `tools/start-chrome.sh` leaves `--headless` lines out, with a test (5 of 5 pass). The tool
that left the headless Chrome running should close it when done.

### Reading a hosted scene's values live
Chrome's Apple Events JavaScript runs in an isolated world: it sees the DOM of the stage and its frames but not
`window.__qa`. A script element injected into the scene's frame runs in the page's world and can copy `__qa` rows into
a data attribute. (This is why the 3 Dec Flow Lab check found `__qa` empty.)

## B. The eight (the user's answers)
| Scene | a opens and moves | b on the beat | c knobs | d buttons | e looks the same | The user's words |
|---|---|---|---|---|---|---|
| Aurora | yes | yes | yes ("knobs worked fine") | **yes, but weak**: "The effect is rather minor though. Let's make it stronger and longer in time" | yes | a, b, e: "all positive" |
| Neon Tunnel | yes | yes | yes | yes | yes | "yes all works." **To change:** "the beat strengh should react more like twice, also the vibrations that form around the ring should also be thicker with beat strength" |
| Little Bang Tunnel | yes | yes | yes | yes | yes | "yes all work". **To change:** "beat strength is almost unnoticeable. On maximum the bang should cover like 2\\3 of the screen in the end" |
| Neon Lines | yes | yes | yes | yes | yes | "all good otherwise". **To change:** "shape rate should go on knob" (today only the [ ] keys and a slider; knobs 3 and 4 are free) |
| Lattice Gas | — | — | — | — | — | **Left for a total re-review**: "here all the effects are quite unnoticeble. let's leave this scene for total rereview" (a-e not asked one by one) |
| Little Bang Beamline | — | — | — | — | — | **Remove**: "this one - let's just remove it. Move it to some trash folder in git hub". For the builders: out of `set.json`, its files into a trash folder in the repo; it shares `18-little-bang.mjs` with the old Little Bang page (`?scene=beamline`), Little Bang Tunnel is `18-little-bang-2` and stays |
| Hodge Kaleidoscope | yes | yes | yes | yes | yes | "all good". **To change:** "note that dive better will go on slider and next shape on button" (a controller fader for dive, a controller button for next shape) |
| Lenia Effects | yes | yes | yes | yes | yes | "everything else - okk". **To change:** "beat lights should be more dense". The brush and Copy setup were not asked about, on the user's word ("here we check the looks and functionality") |

Neon Lines, the two changes on purpose:
- The old Detail panel (gone on the host): "old detail panel - i missed it", then: "no i do not want panel back - i ll prepare how i will handle and map the knobs in the next refactoring pr. here we check the looks and functionality".
- The text labels: "i did not see any text labels". By the code they should be on: `16-neon-lines.mjs` 797-810 draws
  "16c · 27 Neon Lines" and the line counts on an overlay canvas unless `?labels=0`, and `set.json` does not pass
  it. Why they did not show on the stage is not checked.

Aurora's Z/X, step by step:
- First try, after they had clicked the stage: "z and x - werid behaviour at first nothing happened but then
  brightness got up and now not coming back". Measured: the keys reached the stage's own page, not the scene (a
  logger on the stage saw ~30 Z/X keydowns on its BODY; Aurora's surge stayed at 0). The click moves the focus to the
  stage's outer page, and `stage.js` handles only F and W there; it does not pass keys on to the scene's frame. Only
  `slot.js` 174 gives a scene the focus, when it is loaded. The brightness was the music: light 0.98-1.00 with act
  ~1.0, intensity at its default (1.2 from 0.75).
- Upper 4 then 3 (Aurora reloaded, focused), no click, X then Z: "yes now i see".
- **To change (their words): "The effect is rather minor though. Let's make it stronger and longer in time."** Today:
  ripple attack 25 ms, decay 450 ms; surge attack 250 ms, decay 2500 ms (`experiments/28-aurora.mjs` 321-322).

## C. Switching and panic
| Check | Answer |
|---|---|
| 6 Slot B through all eight, fader 5 down: each moving on the monitor with the right name, the projector only A | **yes**: "yes all good" |
| 7 Lattice Gas on A, Lenia Effects on B, crossfaded for a minute | **yes, smooth**: "all good smooth" (by eye; frame times not measured, the fade was done before the logger started) |
| 8 Record = blackout, Play = calm, each once and cleared, on a hosted scene | **yes**: "all good" |

## D. Verdict
**Not all eight fine.** Six pass (Aurora, Neon Tunnel, Little Bang Tunnel, Neon Lines, Hodge Kaleidoscope, Lenia
Effects), each with the changes in the table. Not fine: **Lattice Gas** (a total re-review) and **Little Bang Beamline**
(remove it, into a trash folder in the repo). The old pages of the six may go; Lattice Gas's old page stays until its
re-review.

## For the builders, in one list
1. The stage rule (top): no click on the stage after setup. Scene triggers on controller buttons; keys must reach the
   scene even after a click on the stage; find why a click took the stage out of fullscreen.
2. W opened the monitor as a tab in the conductor's window, not a window of its own (`stage.js` 32 says it should be
   a window): the conductor's tab is then hidden.
3. Aurora: Z and X stronger and longer. Neon Tunnel: beat strength about twice, the ring's vibrations thicker with it.
   Little Bang Tunnel: beat strength much stronger, at maximum the bang ends covering about 2/3 of the screen.
   Lenia Effects: denser beat lights.
4. Mappings, for the user's own refactoring PR: Neon Lines' shape rate on a knob; Hodge's dive on a fader and next
   shape on a button. The Detail panels do not come back.
5. Lattice Gas: a total re-review. Little Bang Beamline: out of the set, into a trash folder.
6. Neon Lines' labels did not show on the stage although the code draws them; check.
7. `tools/start-chrome.sh` and a tool's headless Chrome: PR #487. The tool that left it running should close it.
