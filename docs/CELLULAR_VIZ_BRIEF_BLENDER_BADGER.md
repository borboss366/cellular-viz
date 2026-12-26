# The honey badger made in Blender: the second Blender test

Owner, 26 Dec. The user the same day: "I wanna give it a second try
… the skater, with honeybadger on a rocket, but … use more of
blender potential." **Status: live, stage 0 and stage 1 first.**
Issue #609. Owner of the work: the Mac builders, one worker.

## Why a second test

The first test was 42's cake (#617). The user's look: "a little bit
better". The reason is in the factory script, `tools/blender/42-cake.py`:
it places vertices in Python loops, as the scene's own code does, and
then uses Blender for one bevel modifier and one baked shadow texture.
That is Blender as a file writer. A cake built that way can only come
out a little better than a cake built in code.

A character is where Blender does what our code cannot: one skin
over a skeleton, movement with weight and follow-through, fur, and
surfaces painted by its material nodes. So the second test is 44's
rider, and its rule is the opposite of the cake's:

**Nothing organic is placed vertex by vertex. The script drives
Blender's tools, and Blender makes the shape, the surface and the
movement.**

## What stays the scene's (#601 is the reference)

The rider was tuned over six rounds for the camera and the light
rows. The Blender rider goes into the same place and changes none of
it.

- **The switch.** `scene.html?s=44-skate-park-three&rider=glb`. The
  default is today's code-built rider and loads no file. The default
  run's frozen record does not change.
- **The nodes.** The scene keeps `rider` → `tilt` → `roll`. The file's
  root goes under `roll`, at build size; `RIDER_SCALE` (1.4) scales it.
- **The rocket's measures.** `ROCKET` in the maths module: the axis,
  the length, the radius, the tilt. `nozzleOf` gives the flame and the
  trail their start; `riderSeg` and `RIDER_CLEAR` keep the camera off
  the rider. The Blender rocket has the same axis, the same length and
  its nozzle at the same point.
- **The head's place.** `HEAD_AT` and `headOf`: the camera keeps the
  head in the frame from them. The head bone at rest sits there, within
  0.01 at build size. A test checks it, as one checks `riderParts`
  today.
- **The flame, the lamp and the trail are not in the file.** They are
  drawn live, the kick and the hats move them, and the light rows were
  tuned on them. They stay as they are.
- **The schedule.** `actionOf` and `badgerPose` decide what the badger
  does and when: the slots, never two waves in a row, the grip in the
  air and in a knot switch, the jam only on a locked beat. Only the
  source of the pose changes.
- **The palette.** The rocket's nose, band and fins take the rail
  colour at run time (amber, ice, magenta). In the file they are one
  material named `accent`; the portholes are `port`. The scene sets
  their colour, as it does now.
- **The light.** Nothing on the badger glows. The grey band was made
  narrower and greyer (#b4b0a6) because it glared close up: the baked
  colour of the band is no lighter than that. The hull is not a
  mirror. The default camera's worst rise is 0.229 against 0.25, so
  there is little room, and nothing is dimmed afterwards to pass.

## What the scene sees most

Design for these two views first; the turntable in stage 1 shows both.

1. **From behind and a little above**, most of the time: the back, the
   band from the crown to the tail, the tail, the ears, the fins. #601
   says what is wrong today: close up "the badger … reads as a grey
   back with legs; its head is hidden by its body".
2. **Small.** At the dolly's peak the rider is about 60 px. The outline
   has to say "an animal on a rocket" at that size.

So: a head big enough to show over the shoulders from behind, ears
and a tail that break the outline, and a band with a ragged edge that
reads as fur and not as paint.

## What Blender is asked to do

Each line names the tool to use. The builder reads Blender 5.3's own
manual and Python reference for the calls: names have changed between
versions, and the cake's log has seven mistakes of that kind. The
`hummingbird` skill's notes on materials and on comparing a render
with a reference may be read; it is not installed.

### The body

- **One skin.** The body starts from Blender's own shape tools: a
  skin modifier over a skeleton of edges, or metaballs turned into a
  mesh. Then mirror, subdivision and a voxel remesh, so the head, the
  neck, the legs and the tail are one closed surface with no seams.
- **A detailed copy and a light copy.** The detailed copy gets the
  folds, the nose, the claws, the toes and the lie of the fur by
  displacement. The light copy is what the scene draws. The detail is
  baked from the first onto the second as a normal map and a shadow
  map.
- **Fur that breaks the outline.** Tufts as real geometry where the
  outline needs them: the band's edge, the cheeks, the ears, the tail,
  the elbows. Made from hair curves or scattered with geometry nodes
  and turned into mesh. The rest of the fur is in the baked maps.
- **A face.** Eyes with a highlight, a wet nose, a mouth that opens,
  teeth. Shape keys: `blink`, `grin`, `shout`, `ears_back`.

### The rocket

- The shape may come from `ROCKET.HULL` on a lathe, as now; it is a
  turned shape. What Blender adds: panel seams, rivets scattered along
  the seams with geometry nodes, a rim on the nozzle, bevels that catch
  the light, handles where the paws grip.
- Its surface from material nodes, baked: worn paint, scuffs on the
  nose, soot round the nozzle. No company's emoji art, no lettering.

### The surfaces

- Every surface is a node material (noise, voronoi, wave, colour
  ramps), baked to the maps glTF carries: colour, roughness and metal,
  normal, shadow. Nothing is painted by hand and nothing comes from
  outside.

### The skeleton

- A real armature: spine, neck, head, jaw, two ears, a tail of four,
  four legs of three with paws. Weights by Blender's automatic
  weights, then limited to four bones a vertex, which glTF needs.
- The rocket is one rigid node, not skinned. The badger sits on it.

### The movement

- **Made with Blender's rig tools, baked on export.** The paws are
  pinned to the handles by inverse kinematics in the grip; the hips
  are pinned to the seat. The curves have ease and overshoot. The tail
  and the ears lag the body; the belly squashes on a nod.
- **Measured in beats.** Every action is made at 24 frames a beat. A
  loop's last frame meets its first.

| Action | Length | What it is |
|---|---|---|
| `ride` | 8 beats, loop | Leaning forward, breathing, ears and tail in the wind |
| `grip` | 4 beats, loop | Crouched and flat, all four paws on the rocket (the air, a knot switch) |
| `jam` | 4 beats, loop | A nod on each beat, a sway across the bar |
| `pump` | 1 beat | A fist pump |
| `wave_l`, `wave_r` | 6.5 beats | One paw up beside the head, back and forth once a bar, the head over that shoulder (`ACT.WAVE`, `ACT.WAVE_RATE`) |
| `shake` | 3 beats | Both paws out ahead, shaken four times a beat (`ACT.SHAKE`) |
| `hang` | 4 beats, loop | New: holding on by the forepaws, the body streaming behind like a flag, mouth open. For the trick's rise |
| `look_back` | 2 beats | New: a look over the shoulder at the camera and a grin |

- **In the scene.** `badgerPose` already gives the kind, its ease and
  its phase. The scene sets each action's time and weight from them
  every frame; the mixer never runs on its own clock, so a run repeats
  and a seek lands on the right pose. `hang` and `look_back` get their
  place from the user after he has seen them in stage 2.

### Blender's renderer

- **For the bakes** (above).
- **For the builder's eyes.** Before anything is exported, the builder
  renders the model in Blender under the scene's light (a dark sky, a
  rim in the rail colour, a lamp behind the nozzle) and looks at it.
  This is the scene skill's look loop, done in Blender. The log says
  what each round changed.
- **Not for the flame.** See "What stays the scene's".

## The factory

- `tools/blender/44-badger/`: one script per part (`body.py`,
  `rocket.py`, `surfaces.py`, `rig.py`, `actions.py`, `export.py`) and
  one that runs them in order. Any part can be run again alone. Seeds
  are fixed. Blender 5.3.1, headless, as the cake.
- **It also saves `out/44-badger.blend`** (not committed). The user can
  open it in Blender, turn the model, play an action and say what to
  change. That file is the one thing the code-built rider can never
  give him.
- The asset: `experiments/assets/44/badger.glb` and `badger.json`
  beside it (the script hashes, Blender's version, the counts, the
  bones, the shape keys, each action's length in beats). A test checks
  the json against the file. No hash test on the `.glb`.

**Budgets** (the file is drawn live on the box):

| | Limit |
|---|---|
| File | 4 MB |
| Triangles | 30,000 |
| Bones | 48, four to a vertex |
| Textures | three, 2048 px at most |
| Load on a scene switch | under the slot test's one second (the cake: 240 ms) |
| Frame time | 44's own gate, on the box |

No compressed-geometry or compressed-texture add-ons: each needs a
decoder vendored, and that is not this test.

## Stages

The user looks after each. A stage's pull request carries `hold`
until he has.

**Stage 0. The stage can show a model file.** Today
`qa/conduct-serve.mjs` serves neither `.glb` nor `experiments/assets/`,
so on the stage the Blender cake shows its stand-in. Serve the folder,
and check that a pin made by `tools/pin-set` carries it. Proof:
`?cake=glb` on the stage and from a pin. A small pull request of its
own; it changes a shared file.

**Stage 1. The model, no movement, no scene code.** The body, the
rocket, the surfaces, the bakes. For the user, on #609:
- a turntable of eight views rendered in Blender, and the same eight
  in three.js from the `.glb` (they should agree; where they do not,
  say why);
- the view from behind and above at the scene's size, and at 60 px;
- the code-built rider beside it in each;
- the `.blend`'s path.

**Stage 2. The skeleton and the actions.** A clip of each action
rendered in Blender at 120 BPM with a click, and the shape keys as
stills. The user says which actions stay, and where `hang` and
`look_back` go.

**Stage 3. In the scene.** `?rider=glb`. For the user, one strip and
clips, code-built above and Blender-made below, at the same beats and
knob settings: the glide from behind, a wave, a shake, the jam, a
take-off, a trick's peak, the dolly's peak. The box's run with the
light rows at all three cameras, beside #601's numbers.

**Later, each only if the user asks after stage 3:**
- Smoke at a take-off and a landing: a puff simulated and rendered in
  Blender to a sprite sheet. Grey, never bright.
- A scarf: cloth simulated in a steady wind and baked to a loop. The
  riskiest item here, so it is last.
- The same brief given to Gemini 4 Carbon, for a second badger.

## What the builder reports

The cake's table, with these rows added:

| | Code-built (#601) | Blender-made |
|---|---|---|
| Rounds and time to a green box run | | |
| Lines: the scene's own, the factory | | |
| Mistakes with Blender's Python or the loader (the log) | n/a | |
| File size, load on a switch | n/a | |
| p95 frame time, the Mac and the box | | |
| Light rows, cameras 0, 0.5 and 1 | #601's | |
| Each tool under "What Blender is asked to do": used, or not and why | n/a | |

The last row is the point of this test. A tool left out is said
plainly, not worked round in Python.

## Rules

- No outside models, textures, motion files or fonts. Everything in
  the file comes from the scripts.
- The builder's first step: Blender runs headless, and the version.
- A code pull request gets the independent review, as always.
- 44's maths module changes only where the Blender path needs a
  number; the default path stays bit-identical.

## Done when

The user has seen stage 3 and says which rider is 44's default, and
whether a character made in Blender becomes a normal way to build a
scene.
