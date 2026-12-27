# Test set runbook: audition and promotion (an evening at home)

Moved here from `docs/done/MVP_RUNBOOK.md` on 13 Dec, when the Resolume route was removed (that runbook is in `docs/done/`).

This is not for a show night. Do not use `?set=test` at a show.

The test set (`experiments/test-set.json`) has the new scenes. A new scene goes into the test set when its pull request passes the box tests. A scene goes into the show set (`set.json`) only when you keep it. The rules are in `docs/TEAMS.md`, "The test set".

## Open the test set (5 min)
1. Connect the projector to HDMI. Connect the LCXL3 to USB.
2. In Terminal, run `ssh -L 8790:localhost:8790 puggie@192.168.8.164`. Keep this window open.
3. In Terminal, in the repo folder, run `sh tools/start-chrome.sh`. If it says Chrome runs without the flags, run `sh tools/start-chrome.sh --restart`.
4. In Chrome, open http://localhost:8790/experiments/clock-conductor.html. Load a track with a clear kick. Push Play.
5. In a new tab, open http://localhost:8790/experiments/set.html?set=test
6. Make sure that the title is "Set launcher: the test set (audition, not the show)". The list shows the test-set scenes.
7. Push "Open slots". Two slot windows open. Each window shows one test-set scene.
8. Push upper buttons 3 / 4 to step slot A. Push upper buttons 7 / 8 to step slot B. In a slot window, the left and right arrow keys also step.
9. Knobs 1 to 4 go to the scene in slot A. Knobs 5 to 8 go to the scene in slot B.
Gate: each slot shows a test-set scene and moves with the beat.

If the list is empty, there are no new scenes. If a slot shows "test-set.json has problems", the test set is empty. Stop here.

## Look at each scene (10 min each)
Play at least one breakdown and one track change for each scene. Look at these items:
1. Beat: the scene pulses on the kick. The pulse is not late. In a breakdown, the scene stays calm.
2. Track change: the scene keeps the beat, or finds it again in a few bars.
3. Colour: the colours look good on the projector. The colours fit with the show scenes.
4. Light: there is no hard flash and no strobe. The scene is not too bright for a dark room.
5. Motion: the motion is smooth. There is no stutter and no jump.
6. Knobs: turn each knob of the scene from end to end. Each knob does one clear thing. No knob position makes the scene bad.
7. Time: after 10 minutes, the scene is still interesting.

Write one line for each scene: its number, its name and what you saw.

## Say keep, change or drop
Send one line for each scene to Orchestrator. Use one of these words:
- `keep <number> <name>`: the scene can go into the show set.
- `change <number> <name>: <what to change>`: the scene can stay, but it needs a change. Write the change in one sentence.
- `drop <number> <name>`: the scene does not stay.

Example: `keep 30 Neon Rain`, `change 31 Ice Grid: slower at knob 2 minimum`, `drop 32 Sparks`.

What happens next:
- Keep: the promotion starts (below).
- Change: the scene's builder opens a new pull request for it. The box tests it. You merge it. It stays in the test set.
- Drop: the scene stays in the test set until its 7 days end. Then the box removes it (`qa/test-set-prune.sh`). To remove it sooner, say so in the same line.
- No word for 7 days: the box removes the scene. A scene that you do not keep does not stay.

## How a keep becomes a promotion
1. VIZ dev finds the scene's `qa-ready` run on the scene's pull request. The run must show PASS on the light, flash and GPU gates.
2. If there is no `qa-ready` run, or the run failed, VIZ dev does not open a promotion. VIZ dev starts a `qa-ready` run, or tells you why the scene cannot go into the show set.
3. VIZ dev opens one promotion pull request. It moves the scene from `test-set.json` to `set.json`. It also adds the scene to `scene-set.test`.
4. The promotion pull request links the passing `qa-ready` run. A promotion without this link is not valid.
5. The box tests the promotion pull request (label `runner-test`).
6. You merge the promotion pull request. Nothing merges it automatically, because it changes `set.json`.
Gate: after the merge, the scene shows in set.html without `?set=test`, and in the slots of the show.
