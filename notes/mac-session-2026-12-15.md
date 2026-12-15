# Mac session 15 Dec: sets stage 3 (sets by name, #536) and a short demo

A check of sets by name (#536) in a working copy on 8791, then a pin of one of the user's sets played through. Show
checkout `~/WebstormProjects/cellular-viz`. No code changed. Times are Mac time (UTC+2).

## The steps
| Step | Result |
|---|---|
| 0 Setup | PASS: `git status` "## main...origin/main", clean; pulled to cbea820 (Merge #538), which holds c02215f "Merge pull request #536 from borboss366/mac/sets-by-name"; `experiments/sets.mjs` exists. Nothing listens on 8790 or 8791, no ssh tunnel process |
| 1 Server on 8791 | PASS: `node qa/conduct-serve.mjs --guest --port 8791 --host 127.0.0.1 --label mac --sets ~/cv-shows/sets --sessions ~/cv-shows/sessions` → "conductor on http://127.0.0.1:8791/ (not pinned; guest, no tracks; logs → /Users/borboss366/cv-shows/sessions)". `GET /api/sets` → `{"version":1,"inUse":"show","pinned":false,"sets":[{"name":"show","readOnly":true,"scenes":18}]}`. `~/cv-shows/sets` did not exist yet |
| 2 Two sets | PASS. "home": 28-aurora, 06-lenia-effects `{"lights": true}`, 32-crab-walk, 29-neon-tunnel, 28-aurora (Aurora twice). "kids": 34-octopus-boots, 32-crab-walk, 33-sushi-factory, 37-melt-parade, 38-singing-garden. Shown to the user, then `PUT /api/sets/home` → `{"ok":true,"name":"home","scenes":5}` [200]; kids the same. `GET /api/sets` → show (readOnly, 18), home (5), kids (5); `~/cv-shows/sets` made by the server, `home.json` and `kids.json` |
| 3 Refusals | PASS, nothing changed (the sets folder's listing, both files' md5 and `GET /api/sets` the same before and after; no `x` anywhere; `git status` only these notes). Unknown scene: `{"error":"set","problems":["scenes[0].s: \"99-no-such-scene\" is not a scene in experiments/scenes.json"]}` [400]. Unknown option: `"scenes[0] (28-aurora).options.glow: not an option of this scene (it lists seed, renderScale)"` [400]. Map on 13-flow-lab: `"scenes[0] (13-flow-lab).map: a fixed scene takes no map (it is not on the scene host; its knobs are its own)"` [400]. Name show: `{"error":"show is experiments/set.json: it changes by pull request, never here"}` [403]. `../x` sent as is (`curl --path-as-is`): `not found` [404]; as `..%2Fx`: `{"error":"name \"../x\": lowercase letters, digits and dashes, 1 to 40, like \"home\""}` [400] |
| 4 Slots with ?set=home | PASS by the user: "yes monitor says home 1/5 all work" (both slots step through home in its order on the controller). The windows, opened by the user: `clock-conductor.html?clock=line&in=CODEC&rec=0&set=home`, `stage.html?set=home`, `stage-monitor.html`, all on 8791. The server meanwhile: `/api/pin` `{"pinned":false,"commit":"cbea820","label":"mac","setInUse":"show"}` (the slots take the set from their address; "use it now" not yet used) |
- Before step 5, on the user's word ("run beatd"): beatd from the show checkout, `sh tools/start-beatd.sh --in CODEC --relay 'ws://127.0.0.1:8791/relay?v=1'` (its default relay is 8790) → "audio 'USB AUDIO  CODEC', 2 ch -> mono, 44100 Hz", "relay ws://127.0.0.1:8791/relay?v=1: connected" (pid 54694, log in the session's scratch folder)
| 5 Use it now: kids | PASS. With madmom locked and a scene playing: `POST /api/sets/kids/use` → `{"ok":true,"inUse":"kids"}` [200]; `/api/pin` "setInUse":"kids"; no error in the server's output. The user: "yes all good" (the scene kept playing with no reload or black frame, the next step went into kids, the monitor and the pin line said "set kids") |
| 5 Use it now: show again | PASS. `POST /api/sets/show/use` → `{"ok":true,"inUse":"show"}` [200]; `/api/pin` "setInUse":"show". The user: "yes" (both slots back on the show set, the monitor too, the stage kept playing) |
| 6 Change home | PASS. Crab Walk and Neon Tunnel swapped, shown to the user, `PUT /api/sets/home` → `{"ok":true,"name":"home","scenes":5}` [200]; the file: 28-aurora → 06-lenia-effects → 29-neon-tunnel → 32-crab-walk → 28-aurora; `POST /api/sets/home/use` → `{"ok":true,"inUse":"home"}` [200]. The user: "yes all good" (the new order in both slots, the monitor "home") |
| 7 Stop 8791 | PASS. On the user's word: the server (pid 54181) and beatd (pid 54694) stopped with a plain `kill`; no beatd or conduct-serve process left; `lsof` on 8791 LISTEN: nothing |
| 8 Pin home | PASS. `sh tools/pin-set.sh home demo-dec15 --profile madmom` → "pin demo-dec15: set home (/Users/borboss366/cv-shows/sets/home.json) at cbea820, 2026-12-15", "pushing tag pin-demo-dec15 to origin", "pushed pin-demo-dec15". `pin.json`: "set": "home", "commit": "cbea82035ed2...", "offsetProfile": "madmom", "files": "2d08ea716f1d...", "setSha256": "8f392bf71809..." (= `shasum -a 256` of `~/cv-shows/sets/home.json` and of the pin's `set.json`: Aurora → Lenia Effects → Neon Tunnel → Crab Walk → Aurora). `--verify demo-dec15` → "OK: pin demo-dec15 equals cbea820 byte for byte (2d08ea716f1d)". The tag on origin peels to cbea820 |
| 9 Start from the pin | PASS. Tunnel closed, 8790 free; `git diff --stat pin-demo-dec15 -- beatd tools/start-beatd.sh` empty. The user ran `start-beatd.sh --in CODEC` and `start-show.sh demo-dec15 --in CODEC`. `/api/pin` `{"pinned":true,"name":"demo-dec15","set":"home","commit":"cbea8203...","offsetProfile":"madmom","label":"mac","setInUse":"home"}`. `mac-check.sh` "PASS Show server: pin demo-dec15 (cbea820) on port 8790", 10 PASS, 1 WARN (default output DDJ-FLX4), 0 FAIL; "PASS Chrome occlusion" (no headless Chrome now). The conductor first ran in a tab the user had opened by hand, `http://127.0.0.1:8790/experiments/clock-conductor.html` (another origin than the stage's `localhost`, no `?clock=line`); moved to `http://localhost:8790/experiments/clock-conductor.html?clock=line&in=CODEC&rec=0`. Its header: "demo-dec15, pinned 15 Dec, cbea820, set home"; madmom 117.0 "locked" |
| 10 Under the pin | PASS. `GET /api/sets` → `{"version":1,"inUse":"home","pinned":true,"sets":[{"name":"show","readOnly":true,"scenes":18},{"name":"home","readOnly":true,"scenes":5}]}` (no kids). `PUT /api/sets/kids` and `PUT /api/sets/home` → `{"error":"this server serves the pin demo-dec15: a pin never changes, so nothing is saved here (save in a working copy, then pin again)"}` [403]. `~/cv-shows/sets/home.json` changed (Crab Walk first, sha256 8f392bf7... → 3253c62d...): `GET /api/sets/home` still the pin's order, Aurora → Lenia Effects → Neon Tunnel → Crab Walk → Aurora. The file put back from a copy, sha256 8f392bf7... again |
- A slip of the helper's in step 10: a `POST /api/sets/show/use` was sent with the refusals, unasked. Under the pin it
  is **accepted**: `{"ok":true,"inUse":"show"}` [200], so the slots' next step went to the show set for about a minute.
  Put back with `POST /api/sets/home/use` → `{"ok":true,"inUse":"home"}`. For the builders: under a pin, "use it now"
  can still move a pinned set's show onto the show set (and back); whether that is wanted is the user's call.
| 11 Play the set | PASS by the user: "beat locked"; every scene of home reached: "yes"; the controller: "yes all works" (knobs, faders, buttons, stepping, the crossfade). About the show set appearing by mistake, in their words: "show set has 5 scenes". `/api/pin` "setInUse":"home" during the play |
| 12 After | PASS. The user stopped the show and beatd; no beatd or conduct-serve process, nothing listens on 8790. `--verify demo-dec15` → "OK: pin demo-dec15 equals cbea820 byte for byte (2d08ea716f1d)"; the pin's `set.json` still 8f392bf71809... |

## After the check: the pin is kept, and a set to play
- `demo-dec15` kept on the user's word ("yes keep it").
- The user asked for "a set to play for me right now with all scenes except the equaliser". Set "all", 22 entries:
  the show set's 17 without EQ Calibrate, in its order, with its maps (Hodge fader4 dive, Neon Lines knob2
  shapeRate, Lattice Gas knob1 splash and knob2 mix), Lenia lights on, Paint Pour's and Riemann's options, the three
  Flow Lab presets; then the five catalogue scenes not in the show set yet (35-strawberry-cake, 36-paw-walk,
  37-melt-parade, 38-singing-garden, 39-psy-pulse). `checkSet` → `[]`. Saved through a short 8791 run:
  `{"ok":true,"name":"all","scenes":22}` [200]; 8791 stopped again.
- Pinned on the user's choice: `pin-set.sh all all-dec15 --profile madmom` → "pushed pin-all-dec15"; `--verify` →
  "OK: pin all-dec15 equals cbea820 byte for byte (780a013b934b)"; beatd at the tag the same as the show checkout's.

## For the builders
1. Under a pin, `POST /api/sets/show/use` is accepted (`{"ok":true,"inUse":"show"}`), so a pinned set's show can be
   moved onto the show set and back while it plays. Whether a pin should allow that is the user's call.
2. The conductor the user opened by hand was `http://127.0.0.1:8790/...`, another origin than the stage's
   `localhost:8790` (other stored settings; the page-to-page clock and panic channel do not cross). The pages could say
   so in their header when their origin is not the show's.
3. `start-beatd.sh` takes its relay from `BEATD_RELAY` (default 8790); a working copy on 8791 needs
   `--relay 'ws://127.0.0.1:8791/relay?v=1'`. The start card or the sets page could say it.
4. The user's words "show set has 5 scenes" (step 11) were not clarified; read as "only home's five scenes appeared".
