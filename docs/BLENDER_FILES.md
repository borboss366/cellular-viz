# Where Blender files live

Approved by the user on 27 Dec. It writes down what 42, 44 and 51
already do and adds a rule for bought and downloaded packs. The repo is
public: a file committed here is handed to everyone, and git's history
keeps it for good.

**Blender stays the tool (the user, 29 Dec).** The test of #609 (a
model made in Blender, loaded by a three.js scene: 42's cake, 44's
badger, 47's tiger and jungle) is answered: "Fine. I would say lets
keep blender as the tool. With note that it takes quite some time."
So a model or a bake made in Blender is a normal way to build a scene.
The note: it takes quite some time (47's tiger took four stages and
several review rounds each), so a brief that picks Blender plans for
that. No scene moves to Blender because of this rule alone.

| What | Where |
|---|---|
| The scripts, which are the source (Python, and any node helper) | `tools/blender/<scene>-<name>.py`, or a folder `tools/blender/<scene>-<name>/` when there are several; in git |
| The baked files a scene loads (`.glb`, `.jpg`, `.webp`) | `experiments/assets/<scene>/`, in git, each described by a `.json` there |
| The working `.blend` a script saves | `out/`, never committed; the script makes it again |
| A `.blend` the user edited by hand | beside its script, in git, within the sizes below and with no bought material in it |
| Bought or downloaded packs | `~/cv-assets/<pack>/` on the user's Mac, with the licence and the receipt; never in git |
| Stills to look at, and bakes that are not final | a side branch; main gets the final files once |

No Git LFS: the files are small enough for plain git, and every clone
(the Mac, the box, a cloud session) would need it set up.

## Size

- At most 6 MB a file and 12 MB a scene. A brief may set less. Within
  these limits nothing needs asking; over them the user decides (27 Dec:
  "let's ask me if it goes over the limit - otherwise - fine").
- Every version stays in history. On 27 Dec, 16 versions of three
  models came to 49 MB across all branches. Rebake in as few commits
  as you can, and never bring a bake that is not final to main.

## Making a bake again

- One headless command, written at the top of the script:
  `blender --background --factory-startup --python <script>`. If a
  second step packs the file, its command is there too.
- Blender 5.3.1, fixed seeds. Another version is a change of its own,
  with old and new side by side for the user.
- The `.json` says: the script and its sha256, Blender's version, the
  file's size and counts, and for anything not made here the source and
  its licence (`experiments/assets/51/face.json` is the example).
- Blender's output is not promised byte-identical, so no test compares
  a new bake to a hash. Tests check the committed file against its
  `.json` and its budget.

## Bought and downloaded packs

- Read the licence before anything made with the pack goes in. If it
  does not clearly allow it, ask the user.
- Only finished pictures or bakes made with the pack go into the repo.
  The pack's `.blend` files, node setups and textures do not, whatever
  the licence says.
- The script finds the pack through the environment variable
  `CV_ASSETS` (default `~/cv-assets`). If the pack is missing it stops
  and names the pack and where to get it. It never bakes without it
  silently.
- Only a Mac with the pack can make that bake again. The show and the
  box need just the committed files.
- A free source that may be passed on (CC0, like 51's MakeHuman mesh)
  is not copied in either: the script names its address and commit.

## Merging with the test set

The user, 27 Dec: a scene's own Blender files may go through the test
set's auto-merge (`docs/TEAMS.md`; the runner takes them from #640 on).
That covers new files only:

- `experiments/assets/<NN>/`: `.glb`, `.json`, `.jpg`, `.webp`;
- `docs/scenes/<NN-name>.md`;
- `tools/blender/<NN>-*.py`, or a folder `tools/blender/<NN>-<name>/`.
  A node helper goes in the folder; beside it, it is refused.

Not through the auto-merge: files over the sizes above, a `.blend`, a
change to a file already on main, and anything made with a bought or
downloaded pack whose licence nobody has read.

## Pictures on the stage

`qa/conduct-serve.mjs` serves only the types in `ASSET_FILE` from
`experiments/assets/`: `.glb` and `.json`, and from #640 on `.jpg` and
`.webp`. Anything else is a 404 on the stage.
