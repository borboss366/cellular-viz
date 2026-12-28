# The tiger's jungle made in Blender: the third Blender test

Owner, 27 Dec. The user, 26 Dec: "let's make another test for blender.
Make a description for the blender of the tiger scene. Try to use as
much of possibilities of this approach for all details of the scene as
possible." **Status: live, stage 1 first.** Issue #609. Owner of the
work: the Mac builders, one worker.

## What is new in this test

| Test | What came from Blender | What we learned |
|---|---|---|
| 1, 42's cake (#617) | One object, its vertices placed by Python | "A little bit better": Blender was used as a file writer |
| 2, 44's badger (#626, #629, #631) | One character: skin, skeleton, movement | It works and loads fast, but the rider is small in the frame, so much of the work is not seen |
| 3, this one | **A whole scene**: animal, plants, air, light and backdrop | To find out |

47 suits this for two reasons. The tiger is **big**: about half the
width of the frame on the drop. And 47's camera **stands still**, so
Blender's own renderer can paint what is far away, which neither
earlier test could use.

The badger's rule holds: **nothing organic is placed vertex by vertex.
The script drives Blender's tools, and Blender makes the shape, the
surface and the movement.**

## The picture we want

Today 47 is flat: leaves and tiger are cut-outs with two or three
tones, turning stiffly round their stems. The Blender version is the
same painting built as a **stage set**: leaves with thickness that curl
and droop, a tiger with weight, moonlight falling between the layers,
mist behind. It stays a naive painting, with big clear shapes, clean
outlines and few colours. It is not a nature film.

- **The same composition.** Huge leaves fill the frame, black gaps
  between them, the tiger the only orange thing.
- **The same palette** as 47's page (`docs/scenes/47-tiger-leaves.md`).
- **Our own shapes.** No painting is copied and none is named in the
  repo.

## What stays the scene's

- **The switch.** `scene.html?s=47-tiger-leaves&jungle=glb`. The
  default is today's scene and loads no file. Its frozen record
  (`fixtures/frozen/tiger47.json`) does not change.
- **The choreography.** `47-tiger-leaves-math.mjs` decides everything
  that happens and when: sections, crossings, kick places, springs,
  gusts, eyes, the gait's phase. The Blender path reads the same values.
- **The places.** `layoutOf` places the leaves, `LAYERS` gives the
  depths, `TIGER_Z` and `CROSS` the tiger's. A leaf keeps its place,
  length and rank, so the density knob works as today.
- **The controls.** The same six ranges and three buttons.
- **The rain is drawn live**, in the final pass, as now.
- **Hiding is real.** Leaves cover the tiger by depth, never by fading.
- **The beat never changes the frame's brightness** (scene skill,
  section 4). The kick moves leaves.

The Blender path goes in its own module, `47-tiger-leaves-glb.mjs`,
imported only with `?jungle=glb`. A file that fails to load: today's
scene stands in and `__qa` says `stand-in`, as in 42 and 44.

## What Blender is asked to do

Each part names its tools. The builder checks the calls in Blender
5.3's own manual, and reads the logs of mistakes in #626 and #629 first.

### 1. The tiger

**Body.** Metaballs melted into one skin, then mirror, voxel remesh
and smoothing. (The badger tried the skin modifier first; it left a
crease.) Heavy forequarters, a low head, shoulder blades standing above
the spine, a deep belly, broad paws, a long thick tail. A detailed copy
gets the folds, the muscles, the toes and the lie of the fur by
displacement, and is baked onto the light copy that the scene draws.

**It must read as a tiger, not a panther.** That was the open doubt on
the code-built one. What says tiger: the white cheek ruff, small round
ears with a white spot behind, a broad square muzzle, the pale belly,
and the stripes.

**Stripes.** Node material: wave and noise textures that follow the
body, so the stripes wrap round it, break on the flanks, close into
rings on the tail and legs, and thin out on the face. Bold: few and
wide. Baked to the colour map.

**Fur where the outline needs it.** Hair curves or geometry nodes,
turned into mesh: ruff, chin, belly, elbows, the tail's tip. A 960x540
frame shows about 140 pixels to one of the tiger's body units, so **a
tuft is at least 0.03 units wide** (4 pixels). Thinner ones turn into
speckle, which is what the badger's edges do in the stage 3 strip. The
rest of the fur is in the normal map.

**Face.** Eyeballs with a wet highlight, set under real lids; nose,
whiskers as thin tapered cards, and a mouth **with an inside**: tongue,
teeth, gums. The badger had no mouth cavity. Shape keys: `blink`,
`squint`, `snarl`, `ears_back`, `sniff`.

**Skeleton.** A real armature: hips, three spine bones, chest, two
shoulder blades that slide, neck, head, jaw, ears, a tail of six, four
legs with paws. Automatic weights, four bones to a vertex at most.
Blender's corrective smooth and helper shapes keep the elbows and the
belly from collapsing.

### 2. The tiger's movement

Made with the rig: paws pinned by inverse kinematics, the weight
rolling from shoulder to shoulder, the spine swaying, the head almost
level while the body moves under it, tail and belly lagging. Baked on
export at 24 frames a beat.

| Action | Length | What it is |
|---|---|---|
| `walk` | 4 beats, loop | The crossing on the drop: slow, heavy, one paw landing a beat |
| `walk_flat` | 4 beats, loop | The same steps with the paws not lifted; see "Stopping" |
| `prowl` | 4 beats, loop | The verse: lower, the head down, the shoulder blades high; the same steps |
| `look` | 4 beats | One beat to turn the head to the room, two to hold, one to turn back. Ears forward, a slow blink. **No leg bones in it** |
| `breathe` | 4 beats, loop | Flanks and chest, added while it stands |
| `ear`, `tail_flick` | 1 beat each | Small life, added now and then from the seed |
| `growl` | 2 beats | New: the mouth opens, the lips lift, no lunge |
| `shake_off` | 2 beats | New: shakes the rain off, from head to tail |

`growl` and `shake_off` are proposals. The user gives them a place, or
drops them, after stage 3.

**The steps are 47's.** The walk copies `GAIT`: the order of the paws,
a stride of 1.5 body units in four beats, a paw on the ground for 0.68
of its cycle. The scene sets the clip's time from the gait's phase, so
a tempo change never makes the legs jump. A paw on the ground does not
slide: test it on the file's own skeleton at 90, 120 and 174 bpm.

**Stopping.** The tiger stops wherever its stride is, which can be with
a paw in the air. `poseOf` handles this today by lowering the lift with
`go`. The clips do the same: the scene mixes `walk` and `walk_flat` at
the same phase, by `go`. Then `look` plays on the upper body only.

The scene's mixer never runs on its own clock, as in 44.

### 3. The leaves

**Six kinds**, those of 47: banana, fan palm, monstera, sword grass,
fern, round leaf. Each is real mesh with a real outline, not a cut-out
card. Curves and geometry nodes grow the midrib, the side veins and the
blade between them. The banana leaf has torn edges, the monstera real
holes, the fern real leaflets. Two or three variants of a kind, so that
the frame stops looking like one leaf copied many times.

**Surface.** Node materials baked for each kind: two or three flat
greens, paler veins, a dark underside, a few spots and dry edges, water
beads as a normal map. Some leaves are russet, as today.

**Movement from a cloth simulation.** This is the part code does worst:

- Pin the leaf at its stem, let Blender's cloth and wind push it, and
  keep the best moments as shape keys: `push` (bent back by a kick),
  `gust` (rolled to one side), `droop` (heavy with rain), `curl` (the
  tip).
- The scene sets each leaf's keys from its spring, the gust and the
  rain. The vendored three.js can give every instance its own mix
  (`InstancedMesh.setMorphAt`), so one kind stays one draw.
- A tip follows its stem a little late: bake how far each point is from
  the stem into a vertex attribute, and delay by it in the shader.

**Two sizes of each**: full for the two or three front layers, light
for the deep ones.

### 4. The backdrop, painted by Blender's renderer

The camera stands still, so the far jungle can be a **picture rendered
in Cycles**: hundreds of plants scattered by geometry nodes, trunks,
hanging vines, moon shafts through real volumetric mist, more light
bounces than any live scene can have. It sits behind the deepest live
layer and shows in the gaps.

- 2048 px wide, drawn wider than the frame, so that slow drift never
  shows an edge. A second, nearer picture with holes (alpha) if one
  looks flat.
- Blender's compositor gives it brush marks (the Kuwahara filter), so it
  reads as paint and not as a photograph.
- **It stays dark.** Black gaps are part of the look: the share of
  pixels at luma 8 or below in the held jungle frame is not under
  today's 6.6 %, and **the blacks are not lifted**: the mean luma of the
  frame's darkest tenth is no higher than today's. Mist and moon shafts
  tend to turn black into grey, and a second scene is faded over this
  one.
- At density 0, where today's frame opens to plain black, it is what
  fills the wall.

### 5. Trunks, vines and the ground

New to 47, kept behind the tiger's path so nothing covers it on the
drop.

- Two or three trunks with buttress roots: curves with a skin, remesh,
  bark by displacement, baked.
- Vines hanging across the top, from curves. One or two swing: a cloth
  or rope simulation baked to a loop that the gust drives.
- A strip of forest floor under the paws: roots, moss, fallen leaves
  scattered by geometry nodes. Today the tiger walks on nothing.

### 6. The eyes in the gaps

Today they are pairs of flat almonds. Make **three small animals**, each
a dark head that is almost lost in the black: an owl, a tree frog and a
small wild cat. Build one first; the other two only if the user can see
the first one in the frame. Real eyeballs behind real lids, and `blink` and
`look_l` / `look_r` as shape keys. The scene opens them with today's
`eyeOpen`. Amber eyes, no orange fur.

### 7. Water, mist and breath

Simulated in Blender, rendered to **sprite sheets** (one image with many
small frames) that the scene plays:

| Sheet | Made with | When it shows |
|---|---|---|
| A drop hitting a leaf | Fluid simulation | On the hats, in place of today's drips; more on the build |
| Low mist drifting | Smoke simulation, a loop | Always, slow, behind the tiger |
| The tiger's breath | Smoke simulation | Once, while it looks at the room |
| Spray off the fur | Particles | With `shake_off`, if it stays |

All dim and small. Nothing here may brighten the frame.

### 8. The light

- **Baked:** the soft shadow in every fold, on the tiger and on each
  kind of leaf.
- **Live:** one cool moon from above with one shadow map, so leaf
  shadows slide over the tiger's back as it walks. If that costs too
  much, render the leaf shadows in Blender as one picture and let the
  moon shine through it. The placeholder test before stage 2 decides.
- **Leaves let a little moon through** when it is behind them.
- **The tiger must not go dull.** A real night light turns orange into
  brown. The badger had the same trouble: its band read tan until it
  got a faint glow. So the tiger's colour is mostly its own painted
  colour, shaded by the baked shadow, with the moon as a rim. Read the
  orange back from the held frames with `47-tiger-leaves-check.mjs`
  (today 5.2 % of the frame on the drop, 6.0 % on the look) and report
  it beside the code-built one.

## The factory

- `tools/blender/47-tiger/`, one script per part: `tiger.py`,
  `stripes.py`, `rig.py`, `actions.py`, `leaves.py`, `leaf_sim.py`,
  `watchers.py`, `forest.py`, `backdrop.py`, `sheets.py`, `export.py`,
  and `build.py` that runs them in order. Any part runs again alone.
  Take what fits from `44-badger/`.
- Fixed seeds, Blender 5.3.1, headless. Simulations are baked before
  anything reads them.
- It saves `out/47-tiger.blend` (not committed): the whole jungle with
  the tiger in it, for the user to open, turn and play.
- Assets in `experiments/assets/47/`: `tiger.glb`, `jungle.glb` (leaves,
  trunks, vines, ground, watchers), the backdrop, the sheets, and one
  `tiger.json` with hashes, counts, bones, keys and action lengths. A
  test checks the json against the files.
- Binary files stay in git's history for good. The files of stages 2 and
  3 go on a side branch, as the stills do; main gets them once, with
  stage 4.

**Budgets.** First numbers, corrected by the placeholder test (#639;
the user's answer on the decision page #662, 28 Dec): on the box, the
placeholder at this budget took 2.46 ms p95 of the 7 ms gate, the live
shadow map 0.44 ms of that, and the shadow map stays.

| | Limit |
|---|---|
| All files together | 12 MB (`tiger.glb` 5 MB) |
| Tiger | 45,000 triangles, 48 bones |
| A leaf | 1,500 triangles in front, 400 in the deep layers |
| The whole frame at density 1 | 300,000 triangles |
| Textures | 2048 px at most; the leaves share one sheet |
| Load on a scene switch | under the slot test's one second (the badger: 112 ms on the Mac) |
| Frame time | the box's 7 ms gate at 1440p, half render scale; the real models with their materials at most 5 ms p95, so 2 ms stay for the mist sheets and the backdrop |
| Load tasks | in tasks while the picture is black, none over 50 ms; nothing compiled or uploaded on a frame that shows |

No compression add-ons: each needs a decoder vendored. WebP is allowed,
since the vendored loader reads it.

**If it is over budget**, cut in this order: spray, vine movement, the
second backdrop picture, leaf variants, the live shadow map. The
tiger's movement and the leaves' shape keys go last.

## Stages

The user looks after each. A stage's pull request carries `hold` until
he has.

**Before:** the stage must serve model files. That is #624, open today.
Stages 1 to 3 do not need it.

**Stage 1. The picture.** Three stills rendered in Blender at 960x540:
the jungle with eyes, the tiger on the drop, the tiger looking at the
room. Under each, today's frame. Plus the tiger alone, black on grey,
from the side and from the front. No export, no scene code, no
movement. This stage settles the look while changing it is cheap. At
most three rounds. Beside each still, a marked copy says which parts
will be this very picture (the backdrop) and which three.js will draw
live and less richly (tiger, leaves, light), so that the look the user
approves is one the scene can reach.

**Before stage 2, the placeholder test.** Plain shapes of the budget's
size in 47: 300,000 triangles, a skinned mesh, leaves with their own
shape-key mixes, one shadow map, the backdrop's texture. Run it on the
box and read the **GPU time**, not the frame time: a p95 of 16.7 or
16.8 ms is the 60 Hz tick (`docs/PROPOSAL_THREE_FRAME_GATE.md`). Correct
the budgets from it, and drop the live shadow map here if it does not
fit.

**Stage 2. The models**, in three pull requests, each shown in three.js
beside the Blender render and with its own numbers against the budget:
- 2a: the tiger, from eight sides.
- 2b: the leaves, one of each kind, with their shape keys from the cloth.
- 2c: the backdrop, trunks, vines, ground and the first watcher; then
  the full frame standing still.

**Stage 3. The movement.** Clips from Blender at 120 bpm with a click:
each tiger action, each leaf's shape keys driven by a kick and a gust,
the sheets. The user picks the actions.

**Stage 4. In the scene.** `?jungle=glb`. A strip and clips, code-built
above and Blender-made below, at the same beats and knobs: verse,
build, the drop's first bar, the look, no beat, both ends of density and
wind. The box's run, with the light rows.

## What the builder reports

The badger's table, for 47's two versions, and this one, filled in
honestly:

| Part of the scene | Blender tools used | Left out, and why | Seen at 960x540 from across a room? |
|---|---|---|---|
| Tiger, stripes, fur, face | | | |
| Movement | | | |
| Leaves and their simulation | | | |
| Backdrop | | | |
| Trunks, vines, ground | | | |
| Watchers | | | |
| Water, mist, breath | | | |
| Light | | | |

The last column matters most. It says which of Blender's tools are
worth using in the next scene.

## Rules

- No outside models, textures, motion files or fonts. Everything comes
  from the scripts.
- 47's maths module changes only where the Blender path needs a number;
  the default path stays bit-identical.
- Seeded randomness only; a seek lands on the right pose; dispose frees
  everything, and a load still running at teardown is dropped.
- Before the Blender scene is shown, every texture is uploaded (the bone
  and shape-key ones too) and one hidden frame is drawn. Without it the
  badger's first frame took about 350 ms and failed the box (#631).
- Frozen records are kept per platform: the Mac and the box differ in
  the last bit of some maths (#625).
- A code pull request gets the independent review, as always.

## Done when

The user has seen stage 4 and says which jungle is 47's default, and
which parts of it he wants made in Blender from now on.
