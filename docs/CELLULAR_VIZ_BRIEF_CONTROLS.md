# cellular-viz — brief: what a scene can be told, and which control tells it

Owner, 11 Dec, on the user's design of 9 Dec and his session of
10 Dec (`notes/mac-session-2026-12-10.md`). Owner of the work: the
Mac builders under herdr-core. Each stage is its own pull request,
with the independent review.

## What the user asked for

9 Dec: "Scene has an interface that gives the control values. And
then we have a mapping of them to the controller. I also think to add
the gestures that can go to these scenes (like mouse, push at point
or drag from point 1 to point 2) and then the set has the mappings to
the knobs sliders and buttons."

10 Dec, after playing the hosted scenes: "i should never need to
click stage except when i set it up and drag on to the projector.
Everything should be handled from the controller or monitor window."
And three wishes that are mappings: Neon Lines' shape rate on a knob;
Hodge Kaleidoscope's dive on a slider and its next shape on a button.

## Finding

- **A scene's buttons cannot be reached from the controller.** They
  are keyboard keys on the stage window (Z, X, C, V). No controller
  button is wired to them. After a click on the stage, the keys stop
  reaching the scene at all.
- **A knob's meaning is an address option.** `speedKnob=2` in the
  set's entry, one made-up option per scene, read by each scene's
  adapter in its own way. A scene has at most knobs 2 to 4 beside
  the beat knob.
- **Most of the controller is idle on the stage route.** Per slot:
  one row of four knobs is used. Two more rows of knobs and three
  faders per slot only feed Resolume, which is closed.
- **Nothing shows the user what a knob does** or where it stands.
- 13 of 18 show scenes are on the scene host, so this is built once.

## The design: values, actions and gestures, and one mapping

### What a scene declares

A hosted scene says what it can be told, by name, and nothing about
hardware. The user's own list of 11 Dec, sorted by one question:
**does it have a state, or is it an event?**

| Kind | The user's words | The scene gets | Has a state |
|---|---|---|---|
| **value: range** | "some value like 0-100" | a name and a number 0 to 1 (the scene scales it) | yes |
| **value: choice** | "some fixed values like 0.5 1 2" | a name and one of the listed values | yes |
| **value: switch** | "press and something is switched on and on second press it is switched off" | a name and on or off | yes |
| **action** | "press and something happens" | a name, once | no |
| **gesture** | "click on some place in the scene and drag: those can produce multiple events" | a name and a run of events: start, move (any number), end, each with `x, y` from 0 to 1 across the picture (0, 0 top left) | no |

No sixth kind without the user's word.

Three things follow from sorting them this way:

- **A switch is a value, not a button.** The host keeps whether it is
  on, so the controller's light and the monitor always agree with the
  scene, and a reloaded scene gets its switches back. The scene is
  told "on" or "off"; it never counts presses.
- **A hold** ("on while the button is down") is a switch that the
  host turns on at the press and off at the release. No kind of its
  own.
- **Any control that fits may drive a value.** A range sits on a knob
  or a fader. A choice sits on a knob (its travel cut into as many
  parts as there are values) or on a button (each press, the next
  value). A switch sits on a button. The map says which; the scene
  does not know or care.

Gestures, since they are runs of events:

- A click is a start and an end at one point. A drag is a start,
  moves, an end.
- The host hands a scene at most one move per frame, the latest; a
  fast mouse does not flood it.
- Every start gets its end. If the source goes away mid-drag (the
  window loses the mouse, the scene is switched out), the host sends
  the end itself.

A scene keeps what it has: `MACROS` are range values, `TRIGGERS` are
actions (or switches, where a trigger today turns something on and
off), under the names they carry. A value that is today only an
address option (`thick`, `dive`, `density`) is declared by the
adapter. Gestures are new and optional. The exact export is the
builder's to shape; it must be data (a list of names, labels, kinds,
defaults), readable without running the scene.

Beat strength is the value `beat` in every scene, as now.

### What the set maps

The set's entry maps controls to those names, replacing the
`…Knob` options:

    "map": { "knob2": "speed", "knob3": "turn", "fader2": "dive",
             "button1": "next shape", "button2": "lights",
             "pad": "poke" }

- Controls are named **per slot**, as the knobs already are: slot A
  has the device's left half, slot B the right half.
- **A scene suggests its own layout** (the order it declares things
  in), so an entry needs a `map` only where the user wants it
  different. A new scene works on the controller with no entry
  edits.
- The own layout leaves fader 4 empty, unless the scene marks one
  range `fader4: true` (#579, 26 Dec: Flow Lab's fade), so the
  layout lives in the scene and not in each entry's map.
- The mapping is resolved in the scene's page by the host, which
  already knows its slot and its entry. The conductor goes on
  sending what the controller does; it does not learn about scenes.

### Positions: a knob follows the scene, a fader is where it is

The user, 11 Dec: after a scene change, "the next scene I wanted to
increase knob I had to move it lower at first." The cause: the
device's knobs turn without end, but in the mode we use the device
keeps a position for each, 0 to 127, and stops sending at either
end. A knob left at the top by the last scene cannot go up for the
next one. The pick-up in `host/knobs.js` hides the jump and cannot
hide the stop.

- **Knobs run in relative mode.** The device then sends steps (up or
  down, faster when turned fast) and holds no position. The host
  holds each value: a step up always raises it from where the scene
  has it, and there is no end stop to run into. Row 1's relative
  mode was checked on the hardware on 15 Nov
  (`experiments/lcxl3.map.json`, "relative"); rows 2 and 3 are
  written there as unverified and are checked first.
  - A full turn of the knob covers the whole range of a value, at
    the speed the hand turns. The builder proposes the steps per
    unit; the user sets it by feel in the session.
  - With relative knobs the pick-up is not needed for them and goes.
- **Faders are where they are.** A fader cannot be moved by the
  software, so a fader's value belongs to the **slot**, not to the
  scene: when a scene is switched in, it takes each fader's present
  position as its value at once. Nothing to pick up, nothing jumps
  later, and the hand always finds the value where the fader is.
  The device reports a fader only when it moves, so the conductor
  remembers the last position of each and hands it on.
- So the layout follows from the hardware: **what should stay put
  when the scene changes goes on a fader; what belongs to one scene
  goes on a knob.**

### Strength and density on the faders

The user, 11 Dec: "For the strength and density sliders seem to be
a better choice."

- **Beat strength moves to the slot's second fader** (2 for slot A,
  6 for slot B), beside the level on the first. It then stays where
  the hand left it across scene changes, as the level does.
- **A scene's amount** (density, crowd, how many) goes on the slot's
  third fader when the scene has one; the scene marks that value as
  its amount.
- The fourth fader is the map's to give, unless the scene marks one
  range for it (`fader4: true`, #579, 26 Dec: Flow Lab's fade).
- Knob 1 of the slot's row is free again and becomes an ordinary
  value.
- The four scenes not on the host keep beat strength on knob 1
  until they are hosted. The monitor says so under their picture,
  so the user is not left guessing.

### The device's own display

The controller has a small text display the page can write to
(`lcxl3.map.json`, "display"). When a control is touched, it shows
that control's name and value for a moment ("A speed 0.62"), then
goes back to what it shows today. The user reads the name where his
hand is.

### The controls a slot has

On the stage route, per slot (slot A: columns 1 to 4; slot B:
columns 5 to 8):

| Control | Today | In this design |
|---|---|---|
| Knob row 1, four | beat, and the scene's `…Knob` options | values (beat moves to a fader) |
| Knob rows 2 and 3, four each | only bridged to Resolume | values |
| The slot's first fader (1, 5) | the slot's level on the stage | unchanged |
| The slot's second fader (2, 6) | only bridged to Resolume | beat strength |
| The slot's third fader (3, 7) | only bridged to Resolume | the scene's amount |
| The slot's fourth fader (4, 8) | only bridged to Resolume | a value |
| Four buttons (the lower row on its scene page) | none | actions, switches, a choice's "next" |
| A pad: two knobs as x and y, and a button | none | one gesture |

The bridge to Resolume keeps sending everything it sends today. A
show on the Resolume route would have to choose; that is said in the
runbook, not solved here.

### Where it shows: the monitor

Under each slot's picture, the monitor lists that scene's mapped
controls: the control, the name, and its state: a bar for a range,
the chosen value for a choice, on or off for a switch, a blink for
an action. The user asked for this on 3 Dec.
It is drawn from the declarations and the map; no scene writes
interface code.

The controller's lights say the same: a mapped knob is lit in its
slot's colour (blue A, orange B, as row 1 is today), an unmapped one
dark; a button is lit dimly when it has an action, and fully while a
switch on it is on.

### The stage is never clicked

- Everything a scene can be told reaches it from the controller or
  the monitor. Keyboard keys on the stage stay as a spare for the
  desk and are no longer needed in a show.
- The monitor can press any action and set any value with the mouse,
  for a scene with more than the controller holds.
- Fullscreen is part of setting up (the one time the stage is
  touched). After that nothing depends on the stage having the
  keyboard's focus. The faults of 10 Dec (a click leaves fullscreen;
  keys stop reaching the scene) are fixed in their own pull request,
  not here.

## The buttons: two pages for the lower row (the user, 11 Dec)

Both button rows were taken: the upper by hold, auto-hold, slot
steps and beat source; the lower by the beat's hand fixes (tap,
flip, ÷2, ×2, nudge −, nudge +, set 1, restart). The user chose
paging over holding Shift: "Page down yes."

- **Page down: the scene page.** The lower row is the scenes'
  buttons: 1 to 4 for the scene in slot A, 5 to 8 for the scene in
  slot B. A button with something mapped is lit in its slot's colour
  (blue A, orange B), dimly for an action, fully while a switch on
  it is on; one with nothing mapped is dark and does nothing.
- **Page up: the beat page.** The lower row is the hand fixes,
  exactly as today, lights included.
- **Which page is on is always visible:** the page-down button is lit
  on the scene page, the page-up button on the beat page, and the
  device's display names the page for a moment when it changes.
- **The controller starts on the beat page**, as it behaves today,
  so nothing changes for a show until page down is pressed. The
  conductor remembers the page across its own reload.
- **Nothing is held across a page change.** If the page changes
  while a button is down, the host releases what that button held (a
  hold switch goes off; a restart being held is dropped), so no
  press is ever stuck on a page that is no longer shown.
- The upper row does not page. Hold, auto-hold, the slot steps and
  the beat source are reachable on both pages.
- Shift stays unused.

## Stages

1. **Names and the map, nothing new on the hardware.** The
   declarations; `map` in the set replacing the `…Knob` options for
   every hosted scene; the scene's own suggested layout; the
   monitor's list with names and live values. **Proof: nothing
   changes.** The frozen records of every hosted scene pass
   untouched, and each scene's knobs do what they did.
2. **Actions and switches on the controller:** the lower row's two
   pages, with press and release, the lights, and the monitor's
   marks.
   Every hosted scene's actions are reachable with the stage never
   focused.
3. **The rest of the controller as values:** relative knobs, rows 2
   and 3, the three faders per slot with beat strength and the
   amount on them, the device's display. Then the user's three wishes, as map
   lines and declarations: Neon Lines' shape rate on a knob; Hodge's
   dive on a fader and next shape on a button.
4. **Gestures.** The host delivers them; one scene takes one as the
   proof (a push that does something where it lands). Two sources:
   the mouse on a slot's picture in the monitor, and the pad (two
   knobs and a button). Coordinates as above, clipped to the
   picture.
   Built for the monitor's mouse (#514, 27 Dec, PR 2 of 52 Falling
   Leaves; how, on `docs/scenes/52-falling-leaves.md`): a scene that
   exports `GESTURES` (data: `[{ name, label }]`) and has
   `gesture(name, ev)` gets the host's inbox, `host/gestures.js`. The
   inbox enforces the rules above, and the monitor's mouse goes to the
   scene's first declared gesture.
   The pad (#653, 30 Dec; the user tries it at the rig): a map line
   `"pad": "<gesture>"` puts two knobs (x, y) and a button on that
   gesture, by `createPad` in `host/gestures.js`. The press is a start
   at the knobs' point (the mouse's coordinates, clipped; it starts in
   the middle; x turned right goes right, y turned right goes up), a
   turn while held is a move, the release an end; a switch away or a
   reload while held ends it. It takes the last two knobs and the last
   button the scene's layout leaves free (knob11, knob12 and button4
   for every gesture scene but Flow Lab, whose four buttons are full:
   its button4, recipe, goes to no control while a pad line is in its
   map: only its key Z on the stage, or a map line, reaches it). A name the scene does not declare as a gesture is reported and
   ignored. No pad line, nothing changes (`qa/runner/test/pad.test.mjs`).

## Checks

- Node tests for the kinds: a choice on a knob lands on a listed
  value at every position; a choice on a button steps and wraps; a
  switch survives a scene reload; a hold turns off at the release
  and when the scene is switched away while held; a gesture always
  ends.
- Node tests for the pages: the beat page behaves as today, byte
  for byte to the device; the scene page sends no hand fix; a page
  change releases a held button; the page survives a reload.
- Node tests for the mapping: a declared layout with no `map`; a
  `map` that overrides it; an unknown name in a `map` is reported
  once and ignored; slot B's half; a relative knob's steps (up from
  any value, clamped at the ends, fast turns); a fader's remembered
  position taken at a scene switch; a
  held action gets its release even when the scene is switched away
  while it is held.
- A test that walks the set: every hosted entry's map names only
  things its scene declares.
- Stage 1's proof as stated. From stage 2 on, each pull request says
  what a control did before and does now.
- With the user at the controller, one short run per stage: the
  show helper asks yes or no per scene (the diagnosing-bugs skill's
  human-in-the-loop script).

## Limits

- The five kinds in the table. A sixth needs the user's word.
- A scene never reads the controller, MIDI, the mouse or the
  keyboard for these; only what the host hands it.
- No change to how any scene looks. The retuning asked for on 10 Dec
  (stronger beats, longer surges) is separate work, after the level
  check noted in that session's review.
- Scenes not on the host (Paint Pour, Riemann Ribbon, Flow Lab, EQ
  Calibrate) keep their `…Knob` options until they are.
- The host stays small: if this adds more than one file of about
  200 lines to `host/`, stop and say so.

## Later, on the same kinds

A phone as a touch pad; the depth camera's bodies as gestures (a
hand is a point, a movement a drag); overlays, whose box on the
picture is a drag. None is built here. Each is one more source of
the same gestures, which is the point of having them.
