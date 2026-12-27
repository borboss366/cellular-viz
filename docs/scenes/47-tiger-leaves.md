# 47 Tiger in the Leaves (`47-tiger-leaves`)

The scene's page (docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package A). Dated; no track, artist or people's names.

## State

Merged in #595 (24 Dec). The box-only click test that came with it fails on the box because the test's own reads stall the page; fixed in #600 (the stepped clock), open. Not in set.json or the test set.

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

## His rulings

- 24 Dec, the plan: build; the look loop's first round on the tiger's outline (ears in profile, a longer and heavier head, a flatter front face, a softer tail tip, a wrist flick).
- 24 Dec, after the final stills: the look as it is is good enough for now; he judges it on the wall.

## Rig comments

- No comment on 47 in the 25 Dec Mac session record. Open from the build: does it read as a tiger from across the room, and is the face to the room too round (the head's view: the outline alone reads closer to a panther).
