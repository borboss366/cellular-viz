# 47 Tiger in the Leaves (`47-tiger-leaves`)

The scene's page (docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package A). Dated; no track, artist or people's names.

## State

Merged in #595 (24 Dec). The box-only click test that came with it fails on the box because the test's own reads stall the page; fixed in #600 (the stepped clock), open. In set.json since 31 Dec as scene 22, with the Blender jungle (`jungle=glb`), on the user's word; not in the test set.

## The user's brief (24 Dec, in his words; names taken out)

> New scene: 47 Tiger in the Leaves, on the scene host. 44 is Skate Park Three, 45 Zeta Canyon, 46 Traveller Video; take the next free number if 47 is gone. Own branch, own worktree. PLAN FIRST: send the plan and four stills, then stop until the user OKs them.
> 
> Read first: .claude/skills/webgl-scene/SKILL.md, 41-antelope-run.mjs and its math file (animal gait, leaps, moods, tests), 42-cake-three.mjs (three.js on the host), docs/CELLULAR_VIZ_BRIEF_CONTROLS.md. My proposal is three.js: flat painted leaf cards in 5 to 7 depth layers with a slow camera, flat unlit materials. If you think raw WebGL is better, say why in the plan.
> 
> The idea: a night jungle painted like a naive picture, flat and collage-like, in the spirit of a well-known naive painting of a tiger in the jungle (not named here). Huge leaves fill the frame. Something moves behind them. Eyes open. On the drop the tiger walks out. Draw our own leaves and tiger; do not copy the painting or use its image.
> 
> The look:
> - Palette: true black gaps; deep greens #0e2a1c to #2f7a4a; a few russet leaves #8a3b1e; accent tiger orange #e8862a and amber eyes #ffc23d. Orange belongs to the tiger only, so the eye goes to it.
> - Light: cool moon from above on the leaf edges, black deeper in. Leaves cover the whole frame; no large empty black areas.
> - Leaves: 5 or 6 clear shapes (banana, fan palm, monstera, sword grass, fern, big round leaf), each with a midrib and two or three flat tones. Big shapes that read across a room, no fine texture.
> - Tiger: side view, a flat cut-out with jointed legs, shoulders, head and tail, bold black stripes. Heavy, low, slow walk with rolling shoulders. It must read as a tiger from its outline alone, not a house cat.
> - Rain: slanted, soft, semi-transparent strokes over the picture, echoing the stripes. Wide enough not to shimmer at 960x540.
> 
> What the music does:
> 1. Kick: a push goes through the leaves from one place outward, and they spring back. Movement, not brightness. The place moves from kick to kick.
> 2. Bar: a gust crosses the frame; one or two pairs of eyes open in the gaps, look, blink and close.
> 3. Verse: only parts of the tiger show, a striped flank or a tail passing behind the leaves.
> 4. Build: the leaves close in, more eyes open, the rain gets heavier.
> 5. Drop: the front leaves sweep apart and the tiger crosses in full, one paw landing per beat. On the fourth bar it stops, turns its head to the room, then walks on.
> 6. Hats: small leaf-tip trembles and drips.
> 7. No beat: leaves sway, rain falls, a tiger's flank passes now and then. Never empty.
> 
> Take care:
> - Paws do not slide: ground speed comes from the stride. Integrate the stride phase as 41 does, so a tempo change does not make the legs jump.
> - No lightning and no frame-wide flash. Eyes open over at least a quarter beat.
> - The leaves must hide and reveal the tiger by real layer order, not by fading it.
> - Transparent leaf cards cost overdraw: use cut-out edges with antialiasing, and give the layer and instance counts in the plan.
> - Seeded randomness only. Clean start after a slot switch or clock jump; dispose frees everything.
> - No known section: build and drop follow the music's energy, and the tiger still crosses in full every 32 bars.
> 
> Controls, a proposal to improve: beat, leaf density, wind, rain, eyes, tiger (hidden to often seen); buttons: tiger now, all eyes open, part the leaves. The middle of every range is the normal look.
> 
> The plan must have: the five lines of the look, the file list, how the tiger is drawn and jointed, how sections drive it, the controls with both ends, the tests, and the cost against the 7 ms GPU gate at 1440p with half render scale.
> The four stills, 960x540, true frames: jungle with no tiger; eyes and a flank in the verse; the full tiger on the drop; the tiger facing the room. Add one sheet of the tiger alone: 8 poses of one stride, black on grey.
> 
> After the OK: build, the look loop (at most three rounds), the independent review, a PR with its experiment file and strip. Leave the testSet opt-in out until the user has seen the strip. Do not touch set.json or test-set.json.

## The plan he OKed: the five lines of the look (24 Dec)


1. **Reference:** a naive night-jungle painting. Huge flat leaves fill the frame, layered like a collage. Something
   moves behind them, eyes open in the gaps, and on the drop a tiger walks out across the picture. Our own leaves and
   tiger; nothing copied from the painting.
2. **Palette:**
   - true black gaps as the background;
   - deep greens #0e2a1c, #1d5236, #2f7a4a, with a pale midrib #5f9e6e;
   - a few russet leaves #8a3b1e / #5a2412 (about 7 % of the middle layers);
   - the accent: tiger orange #e8862a with cream #e6d2a8 underneath, and amber eyes #ffc23d. Orange is used for the
     tiger only.
3. **Light:** a cool moon from above. A thin pale band #9cc7c4 lights the upper edge of each leaf, and the half of the
   leaf facing the moon is the lighter tone. Each layer is darker than the one in front (light 0.5, 0.78, 0.92, 0.58,
   0.36, 0.2, front to back). The front layer is dimmer than the second, so it frames the picture as a dark
   silhouette. Bright things are small: the eyes, the tiger, the leaf edges.
4. **Motion at three scales:**
   - beat: the kick pushes through the leaves and they spring back;
   - bar: a gust rolls across, and eyes open and close;
   - section: flanks pass in the verse, the leaves close in on the build, the tiger crosses on the drop. On the
     crossing's fourth bar it stops and looks at the room.
5. **Kick and silence:**
   - the kick is a push from one place outwards that moves from kick to kick. It is movement, never brightness;
   - with no beat, the leaves sway, the rain falls and a flank passes now and then, so the frame is never empty.


## The placeholder test he OKed (27 Dec, #639)

The Blender jungle's step before its models (#609; the brief's "Before stage 2, the placeholder test", docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md on #632). The plan was OKed on 27 Dec ("1 yes. 2. agree. 3. agree").

- **The switch:** `?placeholder=all`, or a comma list of `leaves,skin,set,shadow,backdrop` (experiments/47-tiger-placeholder.mjs).
  - With it on, plain shapes of the budget's size are drawn in 47's own frame: its target, camera and render scale 0.5, before its final pass. 47's leaf cards are hidden while it is on, since the models will replace them.
  - They are made once 47's own programs are ready, in small tasks while the picture stays black, as 44's badger file is (#631): each part, the backdrop's pixels in bands of 128 rows, the programs (compileAsync), the textures, then one frame drawn out of sight. From the first frame it shows, nothing more is compiled or uploaded.
  - With it off, nothing is built, and 47's frozen record of GL calls is unchanged.
- **The sizes:** 299,570 triangles in 12 draws.
  - leaves: 246 at 47's own layout (the density knob at its top). The front three layers' 60 have 1,500 triangles each and the deep 186 have 400, which is 164,400.
    - Each leaf is two single-sided shells a thickness apart, half its triangles a shell: stage 1's solidified blade, whose dark underside shows where a tip rolls over. This is choice (b) of the review of 27 Dec, made by t10: the same budget, faithful to stage 1.
    - Four shape keys each, every leaf its own mix each frame.
  - skin: the tiger, one skinned mesh, 45,056 triangles, 48 bones.
  - set: 8 trunks, 90,112 triangles.
  - shadow: one 2048 shadow map from the moon.
  - backdrop: a 2048x1152 texture.
- **The box:** qa/experiments/639.json. The shared GPU row (qa/check-shared.mjs, timer round each rAF callback at 2560x1440, p95 ≤ 7 ms and p99 ≤ 9 ms) runs on 47 today, on `ph-all` and on `ph-noshadow`.
  - The two placeholder variants are knobEnd, so their GPU rows only report (his answer 3).
  - One box run first. Part-alone runs only if needed, with no runner change (his answer 2).
  - 47 today on the box (24 Dec): GPU p95 1.59 ms.
- **The Mac:** `node experiments/47-tiger-leaves-check.mjs --gpu --placeholder`. Its timer reads differently from the box's, so only its differences count.
- **After the box run:** the brief's budgets are corrected from the box's numbers, and the live shadow map is dropped if `ph-all` does not fit.
- **The box run, 27 Dec** (viz-639-1 on bf30e5e, qa/check-shared.mjs at 2560x1440): GPU p50 / p95 / p99 47 today 1.46 / 1.51 / 1.53 ms, all 2.37 / 2.46 / 2.50, all but the shadow map 1.92 / 2.02 / 2.05. All of it fits the 7 ms gate; he keeps the live shadow map ("do all", 27 Dec).
  - It failed one row: the clock booked a click late in both placeholder variants (a 375 ms frame in `ph-all`, 300 ms in `ph-noshadow`). The placeholder was built and uploaded on its first drawn frame. Fixed by the warm above.
  - On the Mac (`node experiments/47-tiger-leaves-check.mjs --hitch`, 2 rounds): the clock's longest gap was 123–140 ms before the fix and 24–32 ms after, with no click late either way. The warm takes 20 tasks, about 200 ms in all, the longest 14–27 ms.
  - Guarded by qa/runner/test/tiger47.test.mjs: no frame draws while it warms; its first shown frame compiles nothing, allocates no texture storage and makes no mipmaps, and sends no more buffer data and makes no more GL objects than 47's own first frame (with the hidden frame taken out, it compiles 6 shaders there and the test fails); the backdrop, each morph texture and the bone texture are uploaded in their own tasks (review 4: in r187 the last two had fallen through to the hidden frame).

## The Blender jungle, stage 2a: the tiger as a model (27 Dec, #609)

The brief's "Stage 2" (docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md on #632): the tiger from eight sides, drawn by three.js beside Blender's render, with its own numbers against the budget. It is stage 1's tiger as the user accepted it (the eyes 1.5x, the brow spots raised), in one standing pose.

- **Assumed:** the budgets proposed on #609 (5 ms p95 on the box for the real models, warm tasks of 50 ms at most); #649.
- **Assumed:** 2a is the still model, standing in the drop's pose with every paw down. The rig, the face's shape keys, the mouth's inside, the whiskers and the eyes' wet clear coat come in stage 3, with the movement.
- **The factory** (tools/blender/47-tiger/, Blender 5.3.1 headless):
  - `model.py` builds tiger.py's body in that pose, with stripes.py's coat: the detail, 255,288 triangles.
  - It makes a light copy by Blender's collapse decimation, about 44,000 triangles. The head and the tufts keep more of theirs: the first decimation left the muzzle in flat facets and the belly tufts as spikes thinner than the brief's 0.03 units.
  - It unwraps the light copy, shrinking the tufts' islands so the body gets the map, and bakes two maps from the detail. The colour map is the coat's painted colour darkened in its folds; the normal map holds the detail's surface and the fur bump.
  - The fold shade in the bake sees the detail alone. Without that, the light copy darkened every fold, and the orange share came out a third under Blender's render.
  - `export.py` writes tiger.glb and tiger.json. Base colour and emission come from the colour map, the emission at 0.78 as stage 1's coat. It is single-sided and carries tangents: the light copy is all triangles, since one n-gon left makes the exporter drop them.
  - `turn.py` renders the eight sides and writes the cameras and the moon to views.json.
  - `node tools/blender/47-tiger/turntable.mjs [--gpu]` draws the file in three.js from the same cameras, makes the sheets and prints every number below.
- **The loader** (`experiments/47-tiger-leaves-glb.mjs`, stage 4's module, not imported by the scene yet):
  - It fetches and parses the file, then warms it one step a task as #639 warms the placeholder: add, each texture's upload, compile, one hidden frame.
  - A load the caller has left is dropped at every step.
- **The file lives on the side branch**, as the brief keeps stage 2's files off main: [tiger.glb and tiger.json](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/models/47-tiger-s2a/).

Each row: Blender with stage 1's coat (the accepted look), the baked file in Blender, the file in three.js. Sides 0 to 3: the near side (the room's view), then round past the front:

![sides 0-3](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/strips/47-tiger-s2a-sides-0-3.png?raw=true)

Sides 4 to 7: the far side, the back:

![sides 4-7](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/strips/47-tiger-s2a-sides-4-7.png?raw=true)

**Its numbers** (turntable.mjs, 27 Dec, after review 1):

| | The tiger | The budget |
|---|---|---|
| Triangles | 43,876 | 45,000 |
| Bones | 0 (the rig is stage 3) | 48 |
| Textures | colour 2048 px (1,007 KB JPEG), normal 1024 px (224 KB) | 2048 px at most |
| tiger.glb | 2.95 MB (with tangents) | 5 MB |
| Load | fetch and parse 21-22 ms; warm 5 tasks, the longest 25.7-30.2 ms (the colour map's upload); the whole load 67-69 ms (median), 191 ms at most (a cold first page) | each task 50 ms at most; the whole load under the slot test's 1,000 ms |
| GPU, this Mac, 1280x720 from 47's camera at the drop place | p50 0.519 / p95 0.599 ms with it, 0.179 / 0.208 without | 5 ms p95 on the box for the real models (the box cannot time the file until stage 4 brings it to main) |

- three.js against the baked file in Blender: 1,766 to 4,035 pixels of 256,000 differ by more than 24 of 255 per side.
  - About half lie on the outline (each renderer smooths its edges in its own way; the tufts are thin).
  - Inside, three.js is mostly the darker: its light (MeshStandardMaterial) is not Cycles' Principled. The turntable has no shadows and Cycles has, which would make Blender the darker, so shadows are not the cause.
- The bake against the accepted look: 1,525 to 3,518 pixels.
- The tiger's orange share, Blender / baked / three.js:
  - near side 8.88 / 8.80 / 8.67 %
  - front 5.35 / 5.32 / 5.27 %
  - back 4.86 / 4.80 / 4.75 %
- Review 1 moved the pictures a little:
  - three.js's moon now comes from where Blender's does. Before, views.json had it straight down.
  - The tiger is single-sided, and carries the tangents its normal map was baked with.
  - Blender's renders of the accepted look did not change.

## The Blender jungle, stage 2b: the leaves as models (27 Dec, #609)

The brief's "Stage 2", second part: the leaves, one of each kind, with their shape keys from the cloth, drawn by three.js beside Blender's render, with their own numbers against the budget. Each is stage 1's leaf as the user accepted it (variant 0).

- **Assumed:** the budgets proposed on #609 (a front leaf 1,500 triangles, a deep one 400, two shells, four keys; warm tasks of 50 ms at most); #649.
- **Assumed:** Blender's cloth, as the brief says, but held and pushed differently from its words:
  - The midrib is held as a soft spring to its rest shape, firm at the stem and weaker towards the tip and the edges. Pinned at the stem alone, the blade hung like a rag.
  - Each key's push is the same on every point (the scene's gravity turned that way). Blender's wind field pushed by facing and area, so the narrow kinds hardly moved and the round one flapped.
- **Assumed:** no fold shade baked into the leaves. The keys move the folds, so a baked one would sit wrong once a leaf bends; the moon's live shadow map draws it.
- **Not in the file yet** (#656): the second and third variants, the spots and dry edges, the water beads, the moon through the leaves.
- **The factory** (tools/blender/47-tiger/, Blender 5.3.1 headless):
  - `leaf_model.py` grows each blade with leaves.py's geometry nodes. It makes two sizes by Blender's collapse decimation, 1,500 and 400 triangles with the thickness, and paints them onto one 2048 px sheet. Green is in the image's bottom half and its russet copy in the top half; the undersides, darker, are in the right half. leaves.json's `sheet` gives the layout in glTF's UVs (a russet leaf reads its colour at v − 0.5), and the turntable checks it against the file's own UVs and picture.
  - `leaf_sim.py` runs the cloth four times on the front size, from rest:
    - `push`: bent back from the room;
    - `gust`: rolled to one side;
    - `droop`: heavy, the tip down;
    - `curl`: the edges shrink, so the blade cups and the tip rolls.
  - The settled frame of each run becomes a shape key. The deep size moves as the front one does: its keys are read off the front blade's surface.
  - The thickness follows every key. Each point carries how far it is from the stem (`_STEM`), for the tip's lag.
  - `leaf_export.py` writes leaves.glb and leaves.json; `leaf_turn.py` renders each leaf in Blender.
  - `node tools/blender/47-tiger/leaf_turntable.mjs [--gpu]` draws the file in three.js from the same camera, makes the sheets and prints every number below.
- **Two Blender traps** found on the way:
  - A blade with a zero-length edge (the decimation left 14 on the banana) does not move in the cloth at all, and Blender says nothing. The points are merged first.
  - The angular bending model, Blender's default, does not keep a curved blade's rest shape: with no force, the cupped round leaf moved 0.17 of its length. The linear model moved it by nothing.
- **The file lives on the side branch**: [leaves.glb, leaves.json and the sheet](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/models/47-tiger-s2b/).

The look: each row a kind. The columns: stage 1's leaf in Blender (the accepted look), the file's front size in Blender, in three.js, then the deep size in Blender, in three.js.

![the leaves, the look](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/strips/47-tiger-s2b-leaves-look.png?raw=true)

The keys: each row a kind. Push, gust, droop and curl at full strength, each in Blender and then in three.js:

![the leaves, the keys](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/strips/47-tiger-s2b-leaves-keys.png?raw=true)

**Their numbers** (leaf_turntable.mjs --gpu, 27 Dec):

| | The leaves | The budget |
|---|---|---|
| A front leaf | 1,500 triangles each kind, with both shells and the rim | 1,500 |
| A deep leaf | 400 triangles each kind | 400 |
| Shape keys | 4 a leaf: push, gust, droop, curl | 4 |
| The sheet | 2048 px (406 KB JPEG), one for every kind and both sizes | 2048 px at most |
| leaves.glb | 1.46 MB (11,400 triangles in 12 meshes); with tiger.glb the scene's files are 4.42 MB | 6 MB a file, 12 MB a scene (#638) |
| Load | fetch and parse 16 ms; warm 4 tasks, the longest 25.3-30.3 ms over the runs (the sheet's upload); the whole load 64-66 ms (median), 168 ms at most | each task 50 ms at most; the whole load under 1,000 ms |
| GPU, this Mac, 1280x720 from 47's camera: 47's 246 leaves at the density's most (60 front size, 164,400 triangles), one InstancedMesh a kind and size (12 draws), the tiger at the drop, the moon's 2048 shadow map | p50 1.872 / p95 2.596 ms; as 246 separate meshes 2.127 / 2.795; without the leaves 0.986 / 1.115; without the shadow map 1.181 / 1.409 | 5 ms p95 on the box for the real models (the box times the file in stage 4) |

- How far each key moves the tip, a share of the leaf's length (front size; the deep size within 0.03 of it):
  - banana: push 0.31, gust 0.32, droop 0.28, curl 0.11
  - fan: push 0.24, gust 0.25, droop 0.28, curl 0.10
  - monstera: push 0.32, gust 0.34, droop 0.33, curl 0.24
  - sword: push 0.29, gust 0.28, droop 0.25, curl 0.10
  - fern: push 0.27, gust 0.34, droop 0.30, curl 0.27
  - round: push 0.42, gust 0.43, droop 0.40, curl 0.14
- three.js against Blender: 134 to 640 pixels of 76,800 differ per picture, nearly all on the outline (at most 77 inside).
- The bake against stage 1's leaf (the accepted look): 32 to 465 pixels per kind.
- Drawn as one InstancedMesh a kind and size, the field looks the same as with 246 separate meshes, and costs less.
- The round leaf crumples most under push and gust; the user's look decides whether the hold needs changing.

## The Blender jungle, stage 2c: the jungle's still parts, and the whole frame standing still (27 Dec, #609)

The brief's "Stage 2", third part: the backdrop, the trunks, the vines, the ground and the first watcher as models, then the whole frame standing still, drawn by three.js beside Blender's render, with its numbers against the budget. Each part is stage 1's as the user accepted it.

- **Assumed:** the budgets proposed on #609 (the whole frame at density 1 under 300,000 triangles; 2048 px textures; warm tasks of 50 ms at most; 5 ms p95 on the box for the real models); #649.
- **Assumed:** the first watcher is the owl (stage 1's first pair of eyes). The frog and the cat wait until the user has seen the owl in the frame, as the brief says.
- **Assumed:** the frame keeps 2b's leaf files as they are (variant 0, #656). Each leaf takes its own tone, russet copy and depth darkening in the shader, as frame.json gives them. The side facing the moon is the baked one on every leaf.
- **The factory** (tools/blender/47-tiger/, Blender 5.3.1 headless):
  - `jungle_model.py` turns stage 1's parts into light copies by Blender's collapse decimation and bakes the detail onto them. The three trunks are 13,592, 13,650 and 13,644 triangles, the vines 4,978, the ground 11,842 and the owl 5,694.
    - The trunks, vines and ground share one 2048 px atlas: colour and a normal map. On the ground, the fallen leaves and the roots are baked into the strip.
    - The owl keeps its eyeballs and gets four lids, hidden in the skin at rest. Its keys are `blink_half` and `blink` (the lids turned 45° and 90° over the eye), `look_l` and `look_r`. Its eyes are painted, amber with the round pupil, onto a square of the map that each eyeball maps onto by its direction. Baked, a turned eye showed a dark arc where the skin cuts the eyeball.
    - The lids come in two keys because a key moves each vertex in a straight line. With one 90° key, half-way the lids sank to 0.79 of their radius, inside the eyeball, and the eye snapped from open to shut near the end (review 1). The scene goes through the two in turn with `lid_weights(1 − eyeOpen)`: `blink_half` up to half shut, then over to `blink`. jungle.json's `lids` measures it from the keys: the lids stay at least 1.038 eyeball radii out, and seen from the front the eye shows 1.0, 0.99, 0.95, 0.89, 0.80, 0.71, 0.59, 0.46, 0.31, 0.15 and 0 at each tenth shut.
  - `jungle_export.py` writes jungle.glb and jungle.json, and the backdrop's Cycles picture as backdrop.jpg. jungle.json gives the card it is drawn on: z −6, 1.25 times the view, unlit at gain 0.22. It also gives each material's own reads and each mesh's attributes (every mesh with a normal map carries its tangents).
  - `frame.py` renders the whole frame from the models in Blender: the jungle with the owl, and the drop with the tiger. It writes frame.json, so three.js draws every leaf, the tiger and the owl from the same numbers. For the differences it also renders each phase with no bounce light (`direct`), with no specular (`nospec`), and with each part in a flat colour (`parts`).
  - `node tools/blender/47-tiger/frame.mjs [--gpu]` draws the frame in three.js, makes the sheets and prints every number below.
  - The load is timed over the whole frame. The shadow map is on before the files load, and after them the frame warms in timed tasks of its own: the leaf instances, their key textures, the frame compiled, and a hidden frame with the shadow map. Every page counts: both stills and the 246-leaf GPU frame.
- **The files live on the side branch**: [jungle.glb, jungle.json and backdrop.jpg](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/models/47-tiger-s2c/).

The jungle, held, with the owl. Top: Blender from the models, three.js. Bottom: stage 1's still (the accepted look), today's frame (47 built in code).

![the frame, the jungle](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/strips/47-tiger-s2c-frame-jungle.png?raw=true)

The drop, with the tiger, laid out the same way:

![the frame, the drop](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/strips/47-tiger-s2c-frame-drop.png?raw=true)

The owl's keys (rest, blink_half, blink, look_l, look_r). Top: Blender. Bottom: three.js.

![the owl's keys](https://github.com/borboss366/cellular-viz/blob/mac/blender-tiger-stills/strips/47-tiger-s2c-owl.png?raw=true)

**Their numbers** (frame.mjs --gpu, 27 Dec):

| | The frame | The budget |
|---|---|---|
| The whole frame at density 1 | 271,678 triangles in 20 draws: the leaves 164,400 (246 in 12 draws), the tiger 43,876, the trunks 40,886, the ground 11,842, the owl 5,694, the vines 4,978, the backdrop's card 2 | 300,000 |
| Textures | the forest's atlas 2048 px (colour 243 KB, normal 417 KB), the owl's two maps 512 px, the backdrop 2048x1152 (67 KB) | 2048 px at most |
| jungle.glb | 3.01 MB (63,400 triangles in 6 meshes; three's count agrees with jungle.json). The scene's files (tiger, leaves, jungle, backdrop): 7.49 MB | 6 MB a file, 12 MB a scene (#638) |
| Load | the files, the backdrop and the frame's own warm-up, on the two stills and the 246-leaf frame: the longest task 22.0 ms (the last strip of the leaves' colour map), the whole load 444 ms at most. Over 20 loads each (`frame.mjs --loads 20`, 60 pages a run), see below | each task 50 ms at most; the whole load under 1,000 ms |
| GPU, this Mac, 1280x720 from 47's camera: the whole frame at density 1, the moon's 2048 shadow map; medians of 3 rounds | p50 2.817 / p95 3.232 ms; without the backdrop and the jungle's models (2b's frame) 2.237 / 2.612; without the shadow map 1.757 / 2.149 | 5 ms p95 on the box for the real models (the box times the file in stage 4) |

- **The 50 ms mark, load after load** (`frame.mjs --loads 20`: 20 rounds, each in a fresh Chrome, the jungle, the drop and the 246-leaf frame loaded; the longest task per page):
  - **The finding.** One run of review 1 read 62.9 ms. The loop found its cause: a 2048 px picture's upload, one texSubImage2D into sRGB storage. It takes 27–33 ms with the Mac alone, and stretches when Blender's Cycles shares the GPU. Under frame.py's renders, the same loop with the old loader read 98.3 and 86.9 ms in 8 rounds, and 1 page over 50 ms in 20 rounds (52.6 ms, the leaves' colour map). So it is the Mac's other load, but on our task. The mark is kept.
  - **The fix** (`experiments/47-tiger-leaves-glb.mjs`, `loadTiger`): a picture over 1,024 px goes in strips of 256 rows, a task each. Each strip's rows are read on the CPU through a small 2D canvas and uploaded from those bytes into a copy that takes the picture's place; the mip levels are made with the last strip. A flipped picture (flipY) has each strip's rows reversed and placed from the bottom. The picture's bitmap is closed once its strips are up, on a drop or a throw, and by `freeTiger` (review 3); a tool that reads the picture's pixels asks for `keepPictures`. Uploading a sub-rectangle of the bitmap itself looked cheaper still, but behind the stills' antialiased canvas it stalled the GPU about 1.2 s a file, so the CPU read is the price (the whole load is about 100 ms longer). The pictures are unchanged: three.js against Blender reads the same counts as before.
  - **After, longest task per page, min / median / p90 / max:**

    | 20 loads, 60 pages | the jungle | the drop | the 246-leaf frame | over 50 ms |
    |---|---|---|---|---|
    | the Mac alone (load 3.9–5.2) | 12.6 / 16.5 / 22.0 / 22.0 ms | 10.4 / 21.1 / 21.5 / 21.9 | 8.0 / 9.8 / 14.4 / 14.9 | 0 of 60 |
    | a long Cycles render on the GPU (load 13.6–25.9) | 16.4 / 23.0 / 30.2 / 40.4 | 15.3 / 22.6 / 26.7 / 30.4 | 8.9 / 15.1 / 20.3 / 22.7 | 0 of 60 |
    | frame.py's renders on the GPU (load 9.6–13.2) | 9.5 / 22.3 / 28.5 / 34.3 | 9.5 / 22.9 / 27.0 / 28.9 | 8.9 / 15.4 / 18.7 / 22.1 | 0 of 60 |
    | before, frame.py's renders (load 13.2–17.1) | 30.8 / 33.1 / 41.9 / 52.6 | 29.3 / 31.3 / 35.9 / 42.3 | 28.5 / 31.8 / 37.2 / 38.2 | 1 of 60 |

  - The longest task is now the last strip of a 2048 px map (it makes the mip levels too) or the hidden frame.
- **The brief's darkness rules** on the held jungle, against today's (black at luma ≤ 8 not under today's 6.5 %; the darkest tenth not brighter than today's 5.59):
  - Blender from the models: black 7.7 %, darkest tenth 4.48;
  - three.js: black 8.2 %, darkest tenth 3.41;
  - (stage 1's still: black 9.4 %, darkest tenth 2.09.)
- **The orange on the drop:** Blender from the models 5.3 %, three.js 5.2 %, stage 1's still 5.1 %, today 5.2 %.
- **three.js against Blender** (pixels of 518,400 that differ by more than 24 levels; frame.mjs's `why` lines split them by part and take Blender's lights away one at a time):
  - **The drop: 11,148.**
    - 4,484 are on an outline against the night, where Cycles' pixel filter and three's edge smoothing differ.
    - 6,664 are inside: the tiger 3,125, the leaves 3,406, the backdrop 118, the rest 15.
    - **The tiger** (on its belly tufts and underside): 1,847 of its 3,125 go when Blender renders without bounce light. That light is what the glowing leaves and the lit ground throw back onto it, and three.js has none. Without bounce, Blender's frame moves by no more than 24 levels anywhere, but on the tiger that is enough to push these pixels over the line. Of the 1,278 left, 51 go with three's shadow map turned off; the rest come from the two shading models and the tufts' texture filtering.
    - **The leaves** (three.js the darker in 3,354 of 3,406): 2,357 lie on a contrast edge between leaves, where each renderer's edge smoothing puts the edge a little differently. The outline counts only edges against the night, so these count as inside (review 2). The other 1,049 lie on smooth leaf surfaces, three.js darker in 1,030. With Blender's specular off, only 73 smooth leaf pixels stay with three.js darker, so about 960 are the sheen of leaves facing the moon: Blender's Principled gives more of it than three's MeshStandardMaterial with the same values (roughness 0.55, F0 0.04). Bounce light accounts for 46 of the smooth ones. The shadow map is not the cause: without it three.js differs on more leaves (4,535).
  - **The jungle: 3,882.** 1,989 are on an outline. Of the 1,893 inside, 1,820 are leaves: 1,244 on a contrast edge between leaves, and 445 smooth with three.js darker, of which 38 stay so with Blender's specular off (the sheen again).
  - **Not the port:** on both sides the leaf's gain and russet copy reach colour and glow alike, every material's values are the file's, and no leaf's matrix shears (three's instancing cannot turn a sheared normal). So the look is as it was. Closing the gap would take a fill light or a stronger sheen in three.js; that changes the look, and it is the user's call.
  - **The owl's keys:** 356–454 of 76,800 each (1 on the full blink).
  - The first version counted 3,847 and 11,084: its split skipped a 2 px border (review 1).
- **What turning the parts into models moved:** Blender's frame from the models against stage 1's still: 78,656 pixels on the jungle, 71,140 on the drop. Most of it is the leaves: each kind's one variant stands in for its three, and every leaf faces the moon the baked way.

## The Blender jungle, stage 3: the movement (28 Dec, #609)

The brief's "Stage 3": clips from Blender at 120 bpm with a click. They show each of the tiger's actions, the leaves' shape keys driven by a kick and a gust, the sheets, and the vines' swing (parked in #666 at stage 2c, taken here). **The user picks the actions.** Nothing is in the scene's code yet: that is stage 4.

- **Assumed:** the mouth is new in the model. The 2a tiger had no lips to open, so `growl` stretched its chin. rig.py now cuts the lips along a plane round the muzzle (nothing opens at rest) and puts a dark cavity, a tongue and four canines inside. They are three flat, single-sided materials, glowing at the coat's 0.78.
- **Assumed:** the walk reaches. 47's gait puts a paw up to 0.99 from its hip at the ends of a stance, but the legs reach 0.93. So the shoulder blade slides (fore) and the hip shifts (hind) by what is missing. Without this, a paw slid 0.07. `shake_off` does the same, with its paws pinned where they stand; standing, a leg's reach is never shorter than its reach at rest, so the rest pose stays rest.
- **Assumed:** the turn tolerance is 1.5° (paws.mjs, `TOL`): the angle at which a paw's toe (0.17 long) moves as far as the slide tolerance, 0.0045 units, which is a pixel at 960x540. At 174 bpm the hind paw turns 0.96° at lift-off. That turn comes from the file's sampling (24 frames a beat), not from the rig.
- **Assumed:** the swing is on the two nearer vines (`SWING` 0 and 1; the far one stays still). Their gust is 47's at the wind knob's top.
- **Assumed:** how the leaves' keys are driven (below) is this clip's proposal for stage 4.
- **Assumed:** the vines' clip is a study. In the frame's own light the vines are near black on black, so their swing is drawn in plain grey.
- `growl` and `shake_off` are the brief's proposals, marked so in tiger.json.

**The clips** (mp4, 960x540, 48 frames a second, the click on the beats, the bar's first higher. Every clip is a whole number of beats: n frames a pass, not n + 1, so a repeat stays on the click, and clips.sh refuses any other count. A loop plays twice, a one-beat action four times, a two-beat one twice):

| Clip | What it shows |
|---|---|
| [tiger-walk](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-walk.mp4?raw=true) | `walk`, 4 beats, a loop: the crossing, from the room, over a floor ruled every 0.25 |
| [tiger-walk_flat](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-walk_flat.mp4?raw=true) | `walk_flat`: the same steps, the paws not lifted |
| [tiger-prowl](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-prowl.mp4?raw=true) | `prowl`: lower, the head down, the blades high, the same steps |
| [tiger-look](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-look.mp4?raw=true) | `look`, 4 beats: the head to the room and back, the ears forward, a slow blink (the neck, the head, the ears and the face's keys only) |
| [tiger-breathe](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-breathe.mp4?raw=true) | `breathe`, 4 beats, a loop: the flanks and the chest |
| [tiger-ear](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-ear.mp4?raw=true) | `ear`, 1 beat |
| [tiger-tail_flick](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-tail_flick.mp4?raw=true) | `tail_flick`, 1 beat |
| [tiger-growl](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-growl.mp4?raw=true) | `growl`, 2 beats, a proposal: the jaw opens, the lips lift, the ears back, a squint, no lunge |
| [tiger-shake_off](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/tiger-shake_off.mp4?raw=true) | `shake_off`, 2 beats, a proposal: a roll from the head to the tail |
| [leaves-kick-gust](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/leaves-kick-gust.mp4?raw=true) | the six kinds at the front size (banana, fan palm, monstera above; sword grass, fern, round leaf below), kicks on beats 1 and 3, the bar's gust crossing from the left |
| [vines-gust](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/vines-gust.mp4?raw=true) | the vines' swing in the bar's gust, from 47's camera (the grey study) |
| [sheet-drop](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/sheet-drop.mp4?raw=true) | a drop hitting a leaf: the sheet played once a bar, scaled up |
| [sheet-mist](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/sheet-mist.mp4?raw=true) | low mist, the sheet's loop |
| [sheet-breath](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/sheet-breath.mp4?raw=true) | the tiger's breath, once a bar |
| [sheet-spray](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage3-clips/clips/sheet-spray.mp4?raw=true) | spray off the fur, once a bar |

- **The factory** (tools/blender/47-tiger/, Blender 5.3.1 headless; build.py runs rig.py and actions.py before export.py):
  - `rig.py`: 30 deforming bones (hips, spine 1–3, chest, neck, head, jaw, two ears, six tail bones, two shoulder blades, and an upper, a lower and a paw on each leg, through 47's hip, knee and paw points) and 9 controls (the root, an IK target and a pole per leg). The weights come from Blender's bone heat on a voxel copy, transferred onto the mesh. Each loose part of the coat (the tufts, the eyes, the spots) takes the weights of the nearest body vertex, so it moves rigidly. The mouth's parts are placed by the head's own axes: the cavity is wide and flat, its roof on the head and its floor on the jaw. The tongue lies on the floor below the lips' plane, wholly on the jaw. The upper canines hang tip down, wholly on the head; the lower stand tip up, wholly on the jaw. No face key moves the mouth's parts; `snarl` and `sniff` leave the jaw's side of the lips. paws.mjs reads each key's offsets from the file, and the test asks zero there. The face's keys are `blink`, `squint`, `snarl`, `ears_back` and `sniff`.
  - `actions.py`: the brief's table, keyed at 24 frames a beat, one NLA track an action. The walk is 47's `gaitStep` and `pawOf`: the paws are pinned by IK. The weight rolls through the hips and the chest, and the spine sways. The neck and the head undo the body's nod, so the head stays level. The tail lags (`TAIL_LAG`). A whole-body action keys a whole pose on every frame: every bone's turn, place and size, and every IK target. The other actions' tracks are muted while it is keyed. Without this, prowl's low hips played under `shake_off`, and its paw lifted 0.0155 in the file.
  - `export.py` writes tiger.glb with the actions. Then it keeps in each action only its own bones (a standing action never holds the legs). It sets each channel's first sample to its last, because Blender samples a track's first frame before the IK has caught up. It checks that an action that is not a loop ends at rest. tiger.json lists the actions: beats, loop, proposal, bones.
  - `paws.mjs` (node) plays the file's own skeleton as three's mixer would, the clip's time set from 47's gait phase, at 60 frames a second. It measures every paw while it is on the ground (its slide, its turn, its height off the ground) and writes paws.json. It also measures the mouth's parts in the head's frame (from tiger.json) and the coat's loose parts: 352 of 352 move rigidly. It refuses a file three could not read (`glbFaults`).
  - `leaf_clips.py`, `vine_sim.py`, `sheets.py` and `clips.py` render the frames; `clips.sh` makes the clips.
- **The paws on the ground** (paws.mjs, paws.json; tiger47-stage3.test.mjs checks every stance against 47's maths and every number against the tolerance: slide 0.005 units, turn 1.5°):

  | Run | Slide at most (units) | Turn at most (°) |
  |---|---|---|
  | `walk` at 90 / 120 / 174 bpm | 0.00053 / 0.00037 / 0.00417 | 0.018 / 0.018 / 0.959 |
  | `prowl` at 90 / 120 / 174 bpm | 0.00082 / 0.00055 / 0.00406 | 0.018 / 0.018 / 0.959 |
  | `walk_flat` at 120 bpm | 0.00057 | 0.000 |
  | a stop at 120 bpm: `walk` and `walk_flat` mixed by `go` at the same phase, `go` 1 → 0 over two beats, still, and back. At `go` 0 every paw is 0.00039 off the ground at most | 0.00346 | 0.184 |
  | `shake_off` at 120 bpm, standing | 0.00148 | 0.054 |

  At 174 bpm the largest slide is the hind paw at lift-off, the same 24-frames-a-beat sampling as the turn. A paw on the ground stands 0.0028 off it at most (the walk at 174 bpm, and the stop), 0.0007 at most in the walks at 120 bpm and below, 0.0013 in `shake_off`. `shake_off`'s 0.0015 is the same sampling of a shake at three cycles a beat.
- **The file** (export.py, tiger.json; turntable.mjs draws it in three.js from eight sides): see "Their numbers" below.
- **The leaves' keys** (leaf_clips.py, leaves-kick-gust.json, every key at every frame), from 47's own maths:
  - `push` is 47's leaf spring (K 60, C 7) kicked on beats 1 and 3 at the kick's full size: the spring's give over the largest give one kick makes on a still spring (0.0388).
  - `gust` is the bar's gust at the wind knob's top (47's `gustX` from off the left edge to off the right). Each leaf feels it as it passes, in a bell 0.45 wide, 0.15 s late.
  - `curl` is 0.35 of the gust; `droop` is 0, since it belongs to the rain.
- **The vines' swing** (vine_sim.py, vines.json):
  - Blender's cloth on ropes of points along the two nearer vines and their strands: 110 points, 8 of them pinned where the vines leave the frame.
  - The bar's gust is a wind field that crosses the frame as 47's `gustX` does. Six bars are baked; the last, settled one is made a loop (the seam left 0.0000).
  - The light vines' 2,717 points: 1,648 follow the ropes. The bar's 96 frames are cut to 7 shape keys (`swing_0` …) with weights per frame. The worst error is 0.0115 units (0.99 px at 960x540), the mean 0.0006.
  - The swing is 0.374 units at most (32 px). Toward the room: 0.000. The ropes settle 0.414 units below stage 1's curve, since a real rope hangs lower than the drawn one.
  - The keys are on the light vines in the .blend. jungle.glb gets them in stage 4.
- **The sheets** (sheets.py, sheets.json: one picture each, its frames left to right and top to bottom on a transparent film, under 47's moon. Each is lossless WebP, a type the stage serves; read back it is the render to the bit. sheets.json gives each file's bytes, Blender's version and the script's sha256, which the test compares with today's sheets.py. Mantaflow and the particles are not bit-identical between runs: a rerun moved the mist by 0.1 % of its bytes):

  | Sheet | Made with | Frames | Plays | Adds to the frame at most (luma of 255) | Covered | File |
  |---|---|---|---|---|---|---|
  | a drop hitting a leaf | Mantaflow liquid, the blade held out (the scene draws its own leaf) | 24 of 128x128 (768x512) | once, 1 beat | 79.5 | 10.2 % | drop.webp, 84,566 bytes |
  | low mist | Mantaflow smoke drifting in on a wind, churned by turbulence; two bars crossfaded into a loop | 48 of 256x128 (2048x768) | a loop, 4 beats (12 frames a beat) | 28.8 | 36.3 % | mist.webp, 1,372,116 bytes |
  | the tiger's breath | Mantaflow smoke, a sixth of a second, out to the room and a little down | 32 of 128x128 (1024x512) | once, 32 frames | 34.0 | 14.8 % | breath.webp, 195,750 bytes |
  | spray off the fur | a particle system, 500 droplets from a body shape in its first 6 frames | 24 of 256x128 (1536x512) | once, 1 beat | 63.5 | 6.5 % | spray.webp, 151,552 bytes |

  The drop's and the spray's highest values are the moon's glint on a few pixels. Stage 4 sets each sheet's gain against the frame. EEVEE drew nothing of the smoke here (its grids held it), so the mist and the breath are rendered with Cycles.
- **The badger's table** (the brief's "What the builder reports") for this stage. The last column is the user's to fill from the clips.

  | Part | Blender tools used | Left out, and why | Seen at 960x540 from across a room? |
  |---|---|---|---|
  | Movement | an armature, IK with poles, NLA tracks, shape keys for the face, bone heat weights | a belly lag: the 2a body has no belly bone, and the spine's sway and the hips' roll carry it | |
  | Leaves and their simulation | 2b's cloth keys, driven here by 47's spring and gust | `droop`: it belongs to the rain, which this clip has not | |
  | Trunks, vines, ground | cloth on edge-only ropes, a wind field, the bake cut to shape keys (SVD) | the far vine's swing (still, as the brief allows one or two) | |
  | Water, mist, breath | Mantaflow liquid and smoke, a particle system, EEVEE and Cycles | the drop's leaf (the scene draws its own) | |

**Their numbers** (export.py's log and turntable.mjs, 28 Dec):

| | The file | The budget |
|---|---|---|
| tiger.glb | 4.23 MB with the 9 actions, as turntable.mjs counts (2a's: 2.95 MB) | 5 MB |
| The scene, as the test set counts it (scene_size.mjs: MB as 10^6 bytes; the three models and their .json, the backdrop, the four sheets with sheets.json, and tools/blender/47-tiger/ in git) | 11,436,132 bytes, 11.44 MB; the sheets with sheets.json 1.81 MB of it. **Headroom 563,868 bytes (0.56 MB)**, for stage 4's additions (the vines' keys in jungle.glb among them) | 12 MB a scene, 6 MB a file (docs/BLENDER_FILES.md; the largest, tiger.glb, 4.44 MB) |
| Triangles, bones | 44,592 (the mouth's inside included), 30 bones | 45,000; 48 |
| three.js | three's count agrees with tiger.json: 4 meshes (one a material: three splits them), 4 materials, 30 bones. Warm: the longest task 14.6 ms, the whole load 130 ms | 50 ms; 1,000 ms |

- **Left out**, as the stretch says: stage 4, `?jungle=glb`, the frog and the cat, the leaves' variants (#656).
- **Parked** (#682): a belly lag; the vines' keys into jungle.glb; turn.py's renders. Also the face's details stage 2a put off to stage 3 and still not made: the whiskers, the eyes' wet clear coat and the gums.

## The Blender jungle, stage 4: the tiger in the scene (28 Dec, #609)

The brief's "Stage 4": `?jungle=glb` draws the Blender tiger, the leaves, the backdrop, the trunks, the vines and the owl in 47, driven by 47's clock, gait and knobs (experiments/47-tiger-leaves-glb.mjs, `makeJungle`; 47 imports it only with the switch on, so the default path and its frozen record are unchanged). With it, from #682 the vines' swing keys in jungle.glb, and from #656 the second and third variant of each leaf kind, the spots and dry edges, the water beads as a normal map, and the moon through the leaves. **Waits for the user's look at the clips.**

- **Assumed (t10, 28 Dec): the quantizing.** The three models go into experiments/assets/47/ through tools/blender/47-tiger/quantize.mjs (glTF's KHR_mesh_quantization: normals, tangents, UVs, skin weights and morph offsets to 16 bits, positions as they were; a constant animation channel to one key; rotations to 16 bits). The leaves' normals are stored at half length, since a curling leaf turns its normal by up to 2 (three normalizes them; a strict glTF validator would complain). Every value read back is within 2.1e-5. quantize_stills.mjs draws the tiger and a leaf from both files at 960x540: the tiger differs by more than 4 levels on 273 of 518,400 pixels (single pixels on the outline and the stripes' edges), the leaf on 35. Nothing shows without the difference multiplied by 16. The stills are on the clips branch.
- **The leaf sheet: the user picked (b), 28 Dec, without a second look.** The three variants' fronts lie over the sheet's whole left half (leaf_model.py's FRONTS 'half', now the default), no russet copy is baked, and 47's scene tints the russet leaf itself (47-tiger-leaves-glb.mjs, RUSSET_TINT: the russet base at tone 0.5 times the texel's luminance over the green base it was baked from, so its veins, spots and moon side stay as light and dark; leafGain takes it to the leaf's tone as before). The question as it stood: the texture budget's top is 2048 px, so the 18 front islands shared the quarter where 6 were. In the frame as drawn (1080p at render scale 0.5, 540 rows), a front leaf now has fewer of the sheet's pixels than it covers (leaf_texels.mjs, the front two layers' 21 leaves; review 1 of #691 corrected my first count, which halved the rows twice):

  | Sheet | Front leaves with fewer sheet pixels than they cover | The least (sheet px over screen px) | Bytes |
  |---|---|---|---|
  | today (one of each kind) | 5 of 21 | 0.76 | |
  | 3 variants in the quarter (built before the pick) | 20 of 21 | 0.46 | the scene 11,921,750 |
  | (a) 2 variants | 14 of 21 | 0.63 | the leaves' file about a third smaller |
  | **(b), picked and built:** 3 variants over the sheet's left half, the russet leaf tinted by the scene | 11 of 21 | 0.63 | the scene 11,888,839 |
  | (c) a second 2048 sheet for the variants | as today | 0.76 | about 650,000 more (leaf_col's JPEG): the 12 MB is passed, the user's call |

  [The four side by side](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/sheet-options.png?raw=true) (960x540 crops at the projector's pixels, 47-tiger-leaves-check.mjs --jungle --full, the held jungle: top today and as built, bottom (a) and (b)). The variants change which shape grows where, so the crops differ in content as well as in sharpness. In that study (b)'s russet leaf was green, its tint not built yet; [with the tint](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/sheet-b-tinted.png?raw=true) it reads russet again ([the three side by side](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/russet-tint.png?raw=true): the baked russet copy, (b) untinted, (b) tinted). Nothing gets back to today's sharpness without (c).
- **Assumed:** shake_off plays at the crossing's stop once the rain has stopped (over 0.15, then under 0.02), with the head left to the look. The feet may slide a little in its quarter-beat ease.
- **The warm's longest task (the box's light rows on #691).** The jungle's hidden frame took 250 to 320 ms on the box (OpenGL on its own GPU), up to 118.7 ms on this Mac through ANGLE's OpenGL (10 loads, median 115.9 ms, warm_tasks.mjs), 23.4 to 26.4 ms on Metal. A CPU profile put 77 of 127 ms in three's first use of each program, which reads its uniforms back and waits there for the link (compileAsync's answer only says the compile ended); the rest was the shadow pass compiling its depth programs in the frame, which compileAsync does not see. The warm-up now compiles those depth programs beside the frames (stand-ins of the depth material three would use, kept until the shadow pass has drawn) and first-uses every program, a few a task, before the hidden frame. Either alone was not enough on the OpenGL (first uses alone: 22 to 25 ms; the shadow programs alone: 116 ms). Drawing each mesh alone first was tried and dropped: it queued seconds of GPU work. Nothing drawn changed: every mesh keeps its material, and the hidden frame and the first shown frame compile nothing (tiger47-stage4.test.mjs).
- **Assumed:** a leaf's keys are push (its spring), gust (a lagged bell), curl (0.35 of the gust) and droop (0.4 of the rain). The tip follows the gust 0.25 s behind the stem (the file's _STEM mixes the two in the shader; review 1 of #691). The breath comes once a crossing, half way through the look. The vines' weights scale with the gust over the knob's top. The owl's lids follow the most open of 47's eye pairs, and 47's eye cards stay. The drop sheet replaces the code-built drips. The mist is two loops, low.
- **Assumed:** the moon through a leaf is the moon from behind at leaves.json's 0.15, Lambert, after its shadow (one line in three's light loop).

**The clips** (tools/tiger-strip-47.mjs --clips: one song played on both pages from the start, 120 bpm, seed 1, 960x540, 30 frames a second, 8 beats round each shot; the code-built jungle and the Blender one. The strip: [strip.jpg](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/strip.jpg?raw=true)):

| Shot | What it shows | Code-built | Blender-made |
|---|---|---|---|
| verse | the verse: the flank in the middle of the frame (prowl) | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/verse-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/verse-glb.mp4?raw=true) |
| build | the build at its height, before the drop | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/build-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/build-glb.mp4?raw=true) |
| drop | the drop's first bar: the crossing's growl, on the first beat its head is in the frame | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/drop-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/drop-glb.mp4?raw=true) |
| look | the stop: the head to the room | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/look-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/look-glb.mp4?raw=true) |
| shake | the stop after the rain stopped: shake_off (the code-built tiger stands) | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/shake-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/shake-glb.mp4?raw=true) |
| nobeat | no beat: the music's own onsets push | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/nobeat-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/nobeat-glb.mp4?raw=true) |
| density0 | density 0 | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/density0-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/density0-glb.mp4?raw=true) |
| density1 | density 1 | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/density1-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/density1-glb.mp4?raw=true) |
| wind0 | wind 0 | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/wind0-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/wind0-glb.mp4?raw=true) |
| wind1 | wind 1 | [code](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/wind1-code.mp4?raw=true) | [Blender](https://github.com/borboss366/cellular-viz/blob/mac/tiger-stage4-clips/clips/stage4/wind1-glb.mp4?raw=true) |

**The badger's table** for 47's two versions (the brief's "What the builder reports"; the last column is the user's, from the clips):

| Part of the scene | Code-built (today's 47) | Blender-made (`?jungle=glb`): tools used | Left out, and why | Seen at 960x540 from across a room? |
|---|---|---|---|---|
| Tiger, stripes, fur, face | SDF cards, IK legs | metaballs melted into one skin, a voxel remesh, fur tufts scattered by geometry nodes, stripes painted then baked, a normal map, the face's shape keys; the finish: the wet coat on the eyes, the gums | whiskers: his pick of three options (the finish, #682) | |
| Movement | 2-bone IK on 47's gait | an armature with IK and poles, NLA actions mixed by three's AnimationMixer on 47's gait, the paws checked on the ground; the finish: the belly lagging | | |
| Leaves and their simulation | SDF leaf cards, springs | cloth sims baked to four keys, three variants a kind, spots and dry edges, beads baked to a normal map, the tip lagging the stem | the leaves' tangents: 319,160 bytes more and the scene 237,979 over 12 MB (scene_size.mjs; three draws the beads from the screen's derivatives without them); the variants' fronts over the sheet's left half with the russet leaf tinted by the scene: the user's pick (b), 28 Dec, 11 of 21 front leaves short of sheet pixels (0.63 at the least), above | |
| Backdrop | black | a far jungle scattered by geometry nodes, volumetric mist and moon shafts, rendered, the Kuwahara filter, on a card | the second, nearer picture: only if one looks flat, his look decides (#666) | |
| Trunks, vines, ground | none | curves with a bevel and buttress roots, a voxel remesh, a displacement for the bark, baked; the vines' cloth bake as seven keys, played by the gust | the far vine's swing | |
| Watchers | eye cards | an owl from metaballs, with lid and look keys; 47's eye cards kept | the frog and the cat: only if he can see the owl in the frame (#666) | |
| Water, mist, breath | drip cards | Mantaflow liquid and smoke, a particle spray, drawn as sheet cards | | |
| Light | the final pass's moon tint | a moon with a 2048 shadow map, the moon through the leaves (0.15) | | |

**Their numbers** (28 Dec):

| | Measured | The budget |
|---|---|---|
| The scene's files (scene_size.mjs, as the test set counts: experiments/assets/47/ and tools/blender/47-tiger/ in git) | 11,888,839 bytes (the leaf sheet as picked, b; tools/blender/47-tiger/warm_tasks.mjs counted too); tiger.glb 3,478,728 (4,437,808 before quantizing), leaves.glb 3,177,932 (4,092,628), jungle.glb 2,855,268 (3,772,804) | 12,000,000; 6,000,000 a file |
| Triangles drawn at the most (the jungle's counts) | 272,394 | 300,000 |
| The held jungle's dark (47-tiger-leaves-check.mjs, both paths) | luma 8 or below: 12.2 % (code-built 7.0 %); the darkest tenth's mean luma 0.28 (code-built 4.67); the sheet as picked | not under today's; not higher than today's |
| The tiger's orange (the same) | the drop 5.2 % (code-built 5.2 %), the look 5.2 % (code-built 6.0 %) | reported beside the code-built |
| The load (tools/blender/47-tiger/warm_tasks.mjs, 10 fresh pages at 1080p as the box's g1, this Mac on Metal) | 670 to 714 ms; the longest task 14.9 to 18.3 ms | 1,000 ms; 50 ms |
| The same through ANGLE's OpenGL, as the box draws (`--angle gl`) | 2,296 to 2,453 ms; the longest task 14.3 to 14.9 ms (before the warm's fix, in the notes above, one run of the same tool: 6.3 to 118.7 ms, the jungle's hidden frame the longest in 8 of 10 loads; the box measured 250 to 320 ms) | 50 ms |

## The Blender jungle, the finish (29 Dec, #682, #666)

The user, 29 Dec: "let's finish the tiger". He saw the clips and approved the look ("i like it lets go": the wet eyes, the gums, the belly lag) and took t10's picks on the rest: the belly lag's size kept, the whiskers as GL lines, the glow dropped, the breathing belly's axes fixed. The whiskers and the breathing belly go back to him before the merge.

- **The eyes' wet coat**, the tiger's and the owl's: the eyeballs on their own material (`tiger_eye`, `watcher_eye`), the coat's or the owl's with Blender's coat layer on top (weight 1, roughness 0.05), which the glTF exporter writes as KHR_materials_clearcoat and three reads as a MeshPhysicalMaterial. No mask: the eyes are their own primitive. The owl is now two primitives, so three loads it as a group; the scene drives the lids and the look on both (47-tiger-leaves-glb.mjs). At the look, a small highlight on each eye ([look-zoom.png](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/look-zoom.png?raw=true), [build-zoom.png](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/build-zoom.png?raw=true): the owl).
- **The gums**: two flat arcs in their own colour along the canines' roots, the upper on the head and the lower on the jaw, hidden at rest and shown with the teeth when the mouth opens (rig.py GUMS; 144 triangles). Blender's growl, stage 4 above and now below: [blender-growl.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/blender-growl.mp4?raw=true).
- **The belly lag** (the brief's section 2): a 31st bone, `belly`, hanging from spine2, with a share of the spine's weights under the flanks (rig.py BELLY; by rule, not by heat). In the walks it follows the body 0.08 of the stride late (the hips' bob as it was then, and the sway as a 5 degree swing about the body's length); in breathe it swells 4 % sideways and 2 % down, on its own axes (it hangs: ahead, down, to the side; review 1 found it had the spine's and stretched front to back); in shake_off the roll reaches it 0.15 beats after spine2 (actions.py). Small on purpose, and kept so: [blender-walk.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/blender-walk.mp4?raw=true), [blender-shake_off.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/blender-shake_off.mp4?raw=true), [blender-breathe.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/blender-breathe.mp4?raw=true).
- **The fallen leaves' glow** (#666): baked, then dropped (the user's pick, 29 Dec): it moved no pixel at the show's size and cost 17,244 bytes. Why stage 2c's first bake was "black to the last bit" (diagnosing-bugs): the loop baked the same glow (a probe on the saved .blend, kept out of the repo) and was never black: on today's file and on stage 2a's and stage 3's saved files, the 2048 atlas held 3,865 lit texels on today's file and 2,830 on the older two, the brightest 42 of 255 in sRGB, the middle one 3. The hypotheses, with what each predicted: (1) the rays miss the leaves (a longer cage and ray would light more texels: 0.15/0.4 and 0.3/0.8 lit 1,261 and 1,276 against 1,001 at 1024 px, the brightest no higher: not it); (2) the bake reads the object's colour from the light copy, not the detail (not tested, the copy carries the same colour); (3) the glow stored in an 8-bit map read as linear (Non-Color) rounds to black (max 6 of 255 and 841 lit texels before the JPEG, max 3 and 231 after it). (3) is the one that matches; the first bake's code was never committed, so it cannot be proved. Stored sRGB the glow keeps, but the paint glows at only 0.85 x the layer light 0.1. The forest has no emission map (jungle_model.py forest_material).
- **turn.py again** (#682), so turntable.mjs compares against this model: sides 0 to 7, three.js against Blender's baked render, 2,446 to 6,189 of 256,000 pixels differ by more than 24; the tiger's orange in three.js 4.75 to 8.68 % (turntable.mjs, on 46b3c15f's model with the whiskers).
- **The whiskers, GL lines** (the user's pick of the three stills, [whiskers-sheet.png](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/whiskers-sheet.png?raw=true)): five a side, four segments each, from the muzzle's pad out to the side, fanned and drooping (rig.py WHISKERS). They are loose edges in their own object on the head bone. The file writes them as glTF LINES on a node under the head's joint (three skins no lines), and three draws them as LineSegments, one pixel of the render target at any distance. 40 segments, no triangles, 1,640 bytes in tiger.glb (scene_size.mjs: 3,512,380 before them, 3,514,020 with them). Moving at the show's 960x540, three times larger, main above and this below: [look-head.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/look-head.mp4?raw=true), [shake-head.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/shake-head.mp4?raw=true), [drop-head.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/drop-head.mp4?raw=true). They stay unbroken from frame to frame; I see no shimmer. In the box (finish_clips.mjs --head), the pixels that differ by more than 24 between the two at the look: 84 to 4,331 a frame (middle 939), changing by a middle 38 from one frame to the next.

Before (main) and after, the Blender jungle at the strip's shots, with the whiskers and the fixed breath (tools/tiger-strip-47.mjs --clips in both checkouts, then tools/blender/47-tiger/finish_clips.mjs: main above, this below): [verse.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/verse.mp4?raw=true), [build.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/build.mp4?raw=true), [drop.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/drop.mp4?raw=true), [shake.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/shake.mp4?raw=true), [look.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/look.mp4?raw=true), [nobeat.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/nobeat.mp4?raw=true), [density0.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/density0.mp4?raw=true), [density1.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/density1.mp4?raw=true), [wind0.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/wind0.mp4?raw=true), [wind1.mp4](https://github.com/borboss366/cellular-viz/blob/mac/tiger-finish-clips/clips/finish/wind1.mp4?raw=true).

| | Measured (29 Dec) | The budget |
|---|---|---|
| The scene's files (scene_size.mjs) | 11,961,749 bytes, headroom 38,251 (was 11,888,839): tiger.glb 3,478,728 -> 3,514,020 (gums, the eyes' material, the belly's weights and channels, the whiskers 1,640), jungle.glb 2,855,268 -> 2,858,736 (the owl's eyes' material; no glow map), tools/blender/47-tiger/ 471,372 -> 504,177 (whiskers.mjs, finish_clips.mjs, the scripts' additions), the .json files the rest | 12,000,000 |
| The tiger (tiger.json) | 44,736 triangles (264 left), 31 bones, 40 line segments | 45,000; 48 |
| The strip's pictures before -> after (finish_clips.mjs) | at most 7,113 pixels of 518,400 moved by more than 4 (the look: the whiskers and the breath); black and the darkest tenth within 0.15 % and 0.03 luma at every shot; orange 5.07 -> 4.75 % at the look and 5.09 -> 4.78 % at the shake (the whiskers over the coat), within 0.01 elsewhere | |
| The load (warm_tasks.mjs, 10 fresh pages at 1080p, Metal) | the load median 741 ms (main 732), the longest task median 18.3 ms (main 16.1) | 1,000 ms; 50 ms |
| The same through ANGLE's OpenGL (`--angle gl`, 5 loads) | the load median 2,811 ms (main 2,392: three more programs to compile, the coats and the lines), the longest task median 15.3 ms (main 14.3) | 50 ms |

## His rulings

- 24 Dec, the plan: build; the look loop's first round on the tiger's outline (ears in profile, a longer and heavier head, a flatter front face, a softer tail tip, a wrist flick).
- 24 Dec, after the final stills: the look as it is is good enough for now; he judges it on the wall.

## Rig comments

- No comment on 47 in the 25 Dec Mac session record. Open from the build: does it read as a tiger from across the room, and is the face to the room too round (the head's view: the outline alone reads closer to a panther).
