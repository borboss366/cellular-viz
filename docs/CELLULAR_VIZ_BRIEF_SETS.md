# cellular-viz — brief: sets the user builds himself (a catalogue of scenes, and a page to pick from it)

Owner, 11 Dec, on the user's word. **For the near future, not now:**
it starts after stage 3 of `docs/CELLULAR_VIZ_BRIEF_CONTROLS.md`,
when a scene's whole layout is a map. Owner of the work: the Mac
builders under herdr-core.

## What the user asked for

"I want to make the set easier. Have some easy interface to pick up
scenes. Scenes will be mode independent. In this setup there will be
the list of scenes, mapping of knobs. So I can easier set up the set
for home stuff."

## Finding

- **A set is a file edited by hand or by an agent.** `set.json` for
  the show, `test-set.json` for scenes waiting for a look. To play a
  different selection at home, the user asks an agent for a pull
  request.
- **A scene exists for the user only through a set.** Four scenes
  merged by hand on 9 Dec were in neither file and could not be
  opened without typing an address.
- **"Show" and "test" are modes, and a scene belongs to one.** The
  slots open one or the other (`?set=test`), never a mix.
- **The order in the file is the order on the controller**, and the
  runbook's table of button presses is worked out from it by hand.
- Since the controls work, a hosted scene says what it can be told
  (`CONTROLS`) and suggests its own layout, so a set entry needs
  almost nothing: the scene's name, and a map only where the user
  wants it different.

## The design

### One catalogue of scenes

Every scene that can be played is in one list, whatever set it is
in: `experiments/scenes.json`, **made by a script, not by hand**,
from the scene modules themselves. **Made when it is needed, not
committed** (#555, 21 Dec: a made file that every scene changed put
every two scene pull requests in conflict): the page server makes it
at start and serves it at that address, a pin holds it in its
folder, the box's runner makes it in its checkout. Per scene: its name for the
address (`s=…`), its title, one line of what it is, its declared
controls, the options it takes with their defaults, and a small
still.

- A test holds that the script runs clean on the tree: every scene
  on disk is listed, every listed scene and still exists, every
  scene is in a set or marked not seen. A new scene is in it the
  moment its module is on disk. That closes the hole of 9 Dec.
- The four scenes not on the host are listed too, marked "fixed
  layout": they can be picked and ordered, not remapped, until they
  are hosted.
- The stills come from the box's capture of each scene (one frame,
  320 pixels wide), made when a scene merges; the builder proposes
  where they live.

**A scene has no mode.** It is in the catalogue once. What used to be
"the test set" is one fact about a scene: whether the user has looked
at it and kept it. The catalogue carries that as `seen: true | false`,
and the page shows it.

### A set is a list with a name

    { "name": "home", "scenes": [
        { "s": "32-crab-walk" },
        { "s": "16-hodge-kaleidoscope", "map": { "fader4": "dive" } },
        { "s": "06-lenia-effects", "options": { "lights": "1" } } ] }

- The order is the order on the controller.
- An entry is a scene, a map where it differs from the scene's own
  layout, and options where they differ from the defaults. Nothing
  else. The audio and clock defaults stay with the rig, not the set.
- **Two kinds of set, told apart by where they live:**
  - **The show set** stays `experiments/set.json` in the repo. It is
    what a public show runs from, it changes by pull request, and a
    scene enters it only with the user's look and the box's run, as
    now.
  - **The user's own sets** ("home", "friday", "kids") are files he
    saves from the page. They live beside the session logs, outside
    the repo, and need no pull request. Any scene in the catalogue
    may be in them, seen or not: at home the look is the point.
- The slots take a set by name: the show set when nothing is said, as
  today.

### The page: `sets.html`

A page for preparing, opened from the conductor or the monitor. Not
used during a show.

- **Left: the catalogue.** Every scene as a card: still, title, one
  line, a mark when it is not yet seen. A search box; a filter for
  "not seen". A click plays the scene live in a small preview with
  the metronome, so the user picks by looking.
- **Right: the set being built.** The cards he has chosen, in order.
  Drag to reorder, a cross to take one out. The same scene may be in
  a set twice with different maps.
- **One scene open at a time, below:** its controls from the
  catalogue, each with what it is mapped to. A control is changed by
  choosing from a short list (only controls that fit its kind are
  offered: a range takes a knob or a fader, a switch a button). The
  page shows the slot's half of the controller as a picture with the
  names written on it, so a clash is seen before it is saved. "Back
  to the scene's own layout" clears the map.
- **Above: the set's name,** save, save as, and "use it now", which
  tells the two slots to load this set without restarting anything.
- **Kept seen:** a button on a card marks a scene as looked at and
  kept. For the show set that still goes through the pull request;
  the page writes the line for it.
- The page writes no file itself. It asks the page server: list the
  sets, read one, save one. Three small calls beside the ones the
  server already has for logs. A set's name is letters, digits and
  dashes; the server writes only into its own sets folder.

### A pinned set: the party is prepared once, and work goes on

The user, 11 Dec: "I can prepare the party scene and then work on
the new stuff without locking the code."

A set alone does not give that. A set is a list of names, and the
scenes behind the names keep changing on `main`. For the party of
4 Dec the answer was a freeze: a tag, nothing merged, nobody
allowed to update the box, for three days. The reason was not the
tag; it was that the show's pages were served from the same clone
the box tests and updates.

**A pinned set is a set together with the code it was prepared
on, in a folder of its own.**

- "Pin" on the page (or `tools/pin-set.sh <set> <name>`) makes a
  folder outside the builders' clones, `~/cv-shows/<name>/`: the
  repo's files at one commit, and the set's file beside them. The
  commit is the one the user has just played the set on. It gets a
  tag of the same name, so the pin can be made again from nothing.
- **The show is served from that folder**, by the page server on the
  Mac, on its own port. Development goes on in the other clones and
  on `main`; merges, pulls, the box's runs and its updates never
  touch the folder. There is no freeze and nothing to remember not
  to do.
- **A pin never updates by itself.** To take a fix into it, the user
  pins again under a new name and plays it; the old pin stays as
  the way back until he deletes it.
- The conductor and the stage open from the pin's address. The
  runbook's start card names the pin.
- The pin records what it is: the set's name, the commit, the date,
  and the offset profile in use, in one small file the monitor shows
  ("party-dec, pinned 11 Dec, a1b2c3d").
- beatd, the controller and the audio are the rig's, not the pin's,
  and are the same for every pin.

This needs the page server to run on the Mac, from a folder it is
pointed at. That is the still-open task "the show runs from the Mac"
(`docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md`, task 7), and it becomes
stage 2 here.

### What follows from a set

- **The runbook's press table is made, not written.** "Print" on the
  page gives the table for the set in hand: for each scene, the
  presses to reach it from either slot.
- The controller's display names the scene when a slot steps to it.
- The monitor's scene list is the set in use.

## Stages

1. **The catalogue**: the script, the file, the test that keeps it
   true, the stills. Nothing the user sees changes; the four orphaned
   scenes of 9 Dec could not happen again.
2. **The show from the Mac, and the pin**: the page server runs on
   the Mac from a folder it is pointed at; `tools/pin-set.sh`; the
   pin's own file. With the show set as the only set, this alone
   gives "prepare the party, then go on working". **Built 14 Dec**
   (`tools/pin-set.sh`, `tools/start-show.sh`, `/api/pin`, the pin
   line, stored settings checked on load; the user's rulings: one
   pin at a time on 8790, every answer no-store, working copies on
   8791+). Open: the user's session gate (Wi-Fi off, tunnel closed).
3. **Sets by name**: the server's three calls, the slots loading a
   named set, "use it now". Sets are still written by hand, but one
   can be saved, loaded and pinned. **Built 15 Dec**
   (`experiments/sets.mjs`: the file and its checks, one way from an
   entry to a scene's address for the show set and a named set; on
   `qa/conduct-serve.mjs` `GET /api/sets`, `GET|PUT /api/sets/<name>`,
   `POST /api/sets/<name>/use`; the sets folder `~/cv-shows/sets`;
   `slot.html?set=<name>`; `tools/pin-set.sh <set> <pin>` for a
   named set). The user's rulings: the scene on stage keeps playing
   after "use it now" until the slot's next step; a fixed page in a
   named set takes its knobs from the show set's line for it.
4. **The page**: pick, order, save, pin. No mapping yet. **Built 15
   Dec** (`experiments/sets.html` and `sets-page.mjs`, the "Sets" link
   on the conductor and the monitor; the catalogue's stills served at
   `experiments/stills/<id>.jpg`). The user's rulings: the preview is
   the scene on the metronome, muted, with no audio input and no
   relay, one at a time; "use it now" saves first, and a refused save
   uses nothing; under a pin the page only shows (and "use it now"
   stays, as the server allows); the pin is a command to copy, the
   server runs no git from a click; options are picked only from a
   fixed page's listed values (Flow Lab's preset); "kept seen" gives
   the line for the show set's pull request. From #538's reviews
   (17 Dec): a Clear button; with no page server the set is read-only
   too; the pin line names `show` as well.
5. **The mapping on the page**, with the picture of the controller.
   **Built 17 Dec** (`experiments/sets-map.mjs`: the picture and the
   short lists from host/map.js `layoutOf` and sets.mjs `checkMap`,
   nothing written again; the entry opens under its own row in the
   set). The map keeps only the differences from the scene's own
   layout; "back" removes it. The picture is the same for slot A and
   slot B (the map names the slot's own places); an A | B switch shows
   the device's column numbers. The catalogue now carries a control's
   `amount` mark, without which the page and the server placed the
   amount range on a knob where the scene host puts it on fader3.
6. The made press table and the display. **Built 20 Dec**
   (`experiments/set-guide.mjs`: the presses worked out from slot.js's
   own steps; "Print" on the page shows the set as a sheet to play
   from: the steps in its order, odd scenes on slot A and even on B,
   the jump table from each slot's start, and each scene's controls as
   written on the device; the slot says its place in the set, and the
   conductor names the scene on the display, `A 3/5` and the title,
   when a slot steps to it). The user's rulings: the sheet is a page
   printed with Cmd+P, not a file; the conductor does not lead through
   the steps (the display and the printout do).

Each stage is its own pull request, with the independent review.

## Checks

- The script that makes the catalogue runs clean on the tree (it is
  not committed, #555): every scene on disk is listed, every listed
  scene and still exists, and every entry of every set in the repo
  names a scene in it.
- A set file that names an unknown scene, an unknown control or a
  control of the wrong kind is refused on save, with the reason in
  words, and never half-saved.
- The server's save cannot write outside its sets folder (the name
  check, tested with paths that try).
- The slots on a named set step through it in order; "use it now"
  changes both slots within a second and leaves the clock alone.
- A pin is unchanged, byte for byte, after `main` has moved on,
  after a pull in every builders' clone, and after the box has
  updated itself. A second pin of the same commit and set equals the
  first.
- With the user at the Mac: he builds a set of five scenes, remaps
  one control, saves it, pins it, and plays it from the pin, without
  an agent and without a file being opened by hand; then a scene in
  that set is changed on `main` and merged, and the pin still plays
  the old one. That is the acceptance test.

## Limits

- The show set's rules do not loosen: promotion by the user's look
  and the box's run, through a pull request.
- The page changes no scene and no code.
- A user's set is his own data: it is not committed, and an agent
  does not edit one unless he asks.
- No accounts, no sharing, no cloud. Files beside the logs.
- `set.html`, `?set=test` and `test-set.json` keep working until
  stage 3 is in use; then the test set becomes the catalogue's
  "not seen" filter and the box's merge-by-itself writes `seen:
  false` there instead of a second file. That change touches the
  box's files and is the box's to make, on a hand-over.

## Depends on

- Controls stage 3 (a layout is a map over knobs, faders and
  buttons), for stage 5 here. Stages 1 to 4 do not need it and may
  start earlier.
- Nothing on the box. From stage 2 the show's pages and the user's
  sets are served and saved on the Mac. The box goes on testing from
  its own clone.

## Later

A set per evening with notes ("what worked"); a set that carries its
overlays; a phone view of the set in use; sets handed to a friend as
one file.
