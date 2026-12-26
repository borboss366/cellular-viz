# 42 · Cake Three

35's strawberry cake built again with three.js (#551), on the scene host:
`scene.html?s=42-cake-three`. Its look, controls and choreography are
35's (`experiments/42-cake-three.mjs`'s header).

## The cake made in Blender (#609, 26 Dec: a test)

The owner's plan in #609 (its 26 Dec comment, the user: "how about if we
test cake on it? and i can compare honest different variants"): Blender
as a factory that runs before the show, tested on 42's cake first,
because 35 and 42 already share one look, one set of controls and one
choreography. A third cake whose model comes from Blender changes one
thing only: where the cake's shape and surface come from.

- **The factory:** `tools/blender/42-cake.py`, run headless
  (`blender --background --factory-startup --python tools/blender/42-cake.py`;
  made with Blender 5.3.1). It makes 35's cake from 42's measures:
  beige buttercream, 16 rosettes, four strawberries, two fillings of jam
  between cream, the plate. Everything in the file comes from the script:
  no outside model, texture or motion.
- **The file:** `experiments/assets/42/cake.glb` (under 2 MB), with
  `cake.json` beside it (the script's hash, Blender's version, the vertex
  count, the nodes, the texture sizes).
  `qa/runner/test/cake42-glb.test.mjs` checks the json against the file;
  no test compares the `.glb` to a hash (Blender's output is not promised
  to be byte-identical between versions). After a change to the script,
  run it again: the test checks the json's script hash.
- **Sixteen wedges, not one cake:** nodes `wedge00` to `wedge15` (wedge j
  on 42's 16th j), each a closed mesh whose two cut faces show the layers;
  each rosette and strawberry a child of the wedge it sits on; the plate
  its own node. No animation in the file: 42's maths moves the wedges, as
  it moves its own pieces.
- **What Blender adds:** a rounded top edge and a slightly uneven
  frosting (one smooth field over the cake, so the wedges meet without a
  step), rosettes with sharp piped ridges, strawberries with seeds in
  dimples and a leaf cap, the jam bulging a little out of each cut face,
  the plate's edges bevelled, and soft occlusion baked by Cycles into one
  1024 px texture (each wedge baked alone with its own decorations, so a
  cut face is not dark when the pieces part).
- **In the scene:** `scene.html?s=42-cake-three&cake=glb`. The default
  is 42's own cake, and the default loads no file. The lights, camera,
  room, bokeh, controls, choreography and final pass are the same code;
  only the meshes and their materials differ (42's materials, matched by
  the file's material names, each with the baked texture as its map). The
  frozen record of the default run (`frozen-three.test.mjs`, cake42) is
  unchanged.
- **Loading:** the frame is black until the file has loaded and three
  has compiled, as it is while 42's own cake compiles. A file that does
  not load: 42's own cake stands in, and `__qa.cake.model.state` says
  `stand-in` (the box's `glb` variants gate on `ready`).
- **The loader:** three's `GLTFLoader` and the two utils it imports,
  vendored flat in `experiments/vendor/` at r187 beside three; in each,
  the import of the bare name `three` became `./three.module.js`, and
  GLTFLoader's two `../utils/` paths became `./`. Nothing from the
  internet at show time. The stage's page server
  (`qa/conduct-serve.mjs`) does not serve `.glb` files or
  `experiments/assets/`, so `?cake=glb` shows the stand-in there until it
  does; the box's runner and the tools serve the folder whole.
- **The comparison:** `node tools/blender/42-cake-compare.mjs` writes
  `out/cake-compare/`: the three cakes (35 ray-marched, 42 built in code,
  42 made in Blender) at the same beats and knob settings in one strip
  (whole, halves apart, 16ths apart, a close frame of a cut face and of a
  strawberry), and a 10 s clip of each. The load on a scene switch:
  `node tools/blender/42-cake-load.mjs`. 48 Carousel Cake is not part of
  it.

The user judges the three cakes; the badger (#609's first text) follows
only if the cake says yes.
