# 56 The Night Shift (`56-night-shift`): Photo Factory, version A

Owner, 29 Dec, on the user's word. **Status: first look built (PR 1); it waits for the user's look (`hold`).**
The brief is `docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md` (#515); the seams it reads are `docs/PHOTO_FACTORY_SEAMS.md`.
This page wins over the brief on this scene where they differ.

## The user's words

- 29 Dec, on the mock-ups (`mac/factory-looks-stills`, `factory-looks/README.md`, version A): "yes night shift is good".
  Built as shown, one station a pull request.

## The look: five lines (the skill's section 1, as approved)

1. **Reference.** 33 Sushi Factory's night shift, the same side-on view, dark steel and neon strips, now a photo lab:
   a "how it's made" film of a print works with two lines.
2. **Palette.** True black; machines steel `#1b2a3a`; the photo belt's neon amber `#ffb030`, the video belt's cyan
   `#4fd3e8`; the joiner's glue red `#e8423a` on small things. All other colour comes from the pictures.
3. **Light.** Thin neon strips under the belts light the pieces from below. A soft, dim spot behind the finished print.
   The machines stay dark mid. Highlights only on the lamps, the blade and the eyes.
4. **Motion.** Beat: the photo belt steps on beats 1 and 3, the video belt on 2 and 4. Bar: a machine does its bit.
   Section (16 bars): one picture's trip, then the press opens, the picture flies to the centre and holds 4 bars with
   its line while the belts slow and every eye turns to it. Then it goes to the wall of prints.
5. **Kick and silence.** The machines strike on the kick (the blade, the nozzle, the ram) with dust; the neon stays
   level. No beat: the belts crawl.

## What PR 1 has (the ideas' "first look")

Both belts, the slicer, the joiner, the press, the centre and the wall of prints. Three.js r187 through the kit, an
orthographic side-on camera, toon shading (three tones).

| part | what it does |
|---|---|
| the list | read only through `experiments/photo-factory-list.mjs` (the seam), from `experiments/assets/photo-factory/list.json`; `?list=<name>.json` another list in that folder (a name only). A list that fails leaves an empty factory working |
| the jobs | a section of 16 bars finishes one item; the press takes the list in its order (the approval order): job k is item k mod n, so never the same one twice in a row with two or more. Each belt carries its next item of its kind as soon as the one before it on that belt has left the press, so both belts are busy: the item whose turn is later waits in its mouth of the press with its lamp lit (the look: "the other one waits in its mouth with its lamp lit while its belt goes on working"). A list of one kind leaves the other belt to its load |
| photo belt | a print of the picture rides 22 steps to the press's mouth and waits there with its amber lamp lit (at least 3 steps; 5 when the photo before it was the last job) |
| video belt | a film strip with the clip's first frame in its four windows, the same way, cyan lamp |
| stations | `experiments/56-night-shift-stations.mjs` lists them in order; each is its own module with the seam's four entries (`name`, `bars`, `start(piece)`, `draw(piece, beat)`): `56-station-slicer.mjs` (a comb of four knives, one on each line between two strips, drops through the print on the beat after it stopped under it: five strips that ride apart), `56-station-joiner.mjs` (the strips close up in the wrong order, everybody stops a beat, "!" then "?", it shakes, then right). Everybody: while the joiner stops, no machine taps the kick (blade, nozzle, ram, dust), the strips stop bobbing and the press's eyes turn to the joiner; the belts stand then anyway (the video belt's step comes after that beat) |
| the press | its ram slams at bar 11 of the section, the print flies to the centre in that bar |
| the centre | the picture as sent: drawn last, at the canvas's own resolution (not the render scale), no tone mapping, vignette or dither, at a fixed 0.88 of its light; at most 0.54 of the height plus a 0.012 border (under 0.6); its line under it in letters drawn into a picture. A clip plays there once, muted, at most 10 s, its time following the clock; only one plays at a time |
| the wall | two wires on the left, 8 cells; job j hangs in cell j mod 8; a list shorter than 8 shows each item once. Full from the first second |
| the belts' load | the amount knob: empty trays on the photo belt, one-frame film offcuts on the video belt, between the jobs |

Not in PR 1, and next: a belt goes on working the next piece while its item waits in the press (the look: "the
other one waits in its mouth of the press with its lamp lit while its belt goes on working the next piece"). PR 1
carries one job a belt, so while a job waits in its mouth its belt has no piece behind it for the stations; more than
one job a belt comes with the next machines (#724, round 3).

Not in PR 1, each a pull request of its own, shown to the user: the bath, the inspector, the mangle, the hamster, the
scissors, the test lamp, the foreman (34's octopus).

## Knobs

| range | what it does | at 0 | at 1 | hardware knob |
|---|---|---|---|---|
| beat | the belts' overshoot and the machines' strike (gain capped at 2) | belts step without overshoot, no strike | the most bounce | 1 |
| load (amount) | how full the belts are between the jobs | empty belts but the jobs | a tray or offcut every other step where free | 2 |
| neon | the neon strips and their light on the pieces | 0.6 | 1.4 | 3 |
| intensity | the factory's lights (never a picture) | 0.6 | 1.4 | |

No buttons yet. The brief's `approve`, `reject`, `qr` and `next` come with steps 9 to 13.

## Differences from the brief, and why

- **The amount is the belts' load, not the pace.** A pace that changed a trip's length would jump the pictures along
  the belt when the knob moves; every place here is a function of the beat, so a seek and a still show the same
  factory. A pace that changes at a section's start is possible later.
- **The centre is right of the frame's middle** (x 0.95 of 1.78), so the widest print clears the wall of prints and
  the press. The look's mock-up put it the same way.
- **The finished picture is at 0.88 of its light**, the mock-ups' uniform scale: no colour change. **A very bright one
  is capped** (the user's pick, 30 Dec, after the box's 10-degree window row failed on the bright card at 0.822): when a
  picture loads, the scene reads its brightest 10-degree window (a third of the height by 4/9 of it, as the box's), and
  a picture whose window would pass 0.78 at 0.88 gets one lower uniform scale, `0.78 / that window`. Every other
  picture keeps 0.88 exactly. The cap holds wherever the picture is drawn (belt, centre, wall). A picture the page cannot
  read back counts as white. A clip is measured on its first frame; a clip that brightens later is for the box's video
  run to catch. Of the made test pictures only the bright card is capped, at 0.832.

## Tests and QA

- `qa/runner/test/night-shift56.test.mjs`: the steps' beats, one job a belt, the waiting at the mouth, both belts busy, the belts
  standing through the joiner's stop, the line clear of the press, the press's
  order, the 4-bar hold, the centre's size and room, the wall, the slicer and the joiner through the station seam, the
  scene on 47's GL stand-in (the list through the seam, the centre in order, one video at most, a failed list, dispose
  frees everything; a clip that has not played shows its first-frame still, never a black texture, and each round of
  it starts from its start; `beat.g` is the knob's gain, 0..3, while the scene's terms cap at 2; the bright card held
  at its capped light, every other picture at 0.88 exactly), the print light's cap and its window, the conventions.
- `qa/experiments/724.json`: the gates at the defaults, the hold of the colour card, the bright, tall and wide cards
  and the clip (each run's `firstHeld`, and its light `firstScale`: the bright card's under 0.88, the others' 0.88), the slicer's cut (from bar 10) and the joiner's stop (from bar 18), a missing list, the knob ends (reported), and the test-set opt-in.
- Clips, on the made test pictures only: branch `mac/factory-nightshift-clips`, `clips/724/`.
