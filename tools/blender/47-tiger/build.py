# 47 · the tiger's jungle made in Blender (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md): the factory, stage 1's parts
# in order. Made with Blender 5.3.1 (Homebrew cask), headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/build.py
# Starts from an empty file and runs tiger.py, stripes.py, leaves.py, watchers.py, forest.py and backdrop.py (which
# renders the far jungle's picture), saving out/47-tiger.blend (not committed: the whole jungle with the tiger in it,
# to open, turn and look at). Any part runs again alone on the saved .blend (its header says how). Then look.py
# renders stage 1's pictures. Stage 2a adds model.py (the tiger as a model, baked) and export.py (out/47-tiger/model/
# tiger.glb, tiger.json); turn.py then renders its eight sides. Stage 2b adds leaf_model.py (the leaves, one of each
# kind in two sizes, with leaf_sim.py's cloth keys) and leaf_export.py (leaves.glb, leaves.json); leaf_turn.py renders
# them. Stage 2c adds jungle_model.py (trunks, vines, ground and the owl as models, baked) and jungle_export.py
# (jungle.glb, jungle.json, backdrop.jpg); frame.py renders the whole frame standing still from the models. Stage 3
# adds rig.py (the skeleton, the mouth, the weights, the face's keys) and actions.py (the brief's table, NLA tracks),
# which export.py then writes into tiger.glb; after the build, each on the saved .blend (their headers say how):
# paws.mjs (the paws on the ground at 90, 120 and 174 bpm, paws.json), vine_sim.py (the vines' swing: the shape keys
# on the light vines and a study clip), leaf_clips.py (the leaves' keys by a kick and a gust), clips.py (the tiger's
# actions) and, from an empty file, sheets.py (the water, the mist, the breath and the spray); clips.sh makes the
# clips from their frames. Stage 4 adds the vines' keys into jungle.glb (vine_sim.py, then jungle_export.py, both run
# here) and the leaves' variants; then a second step packs the scene's files (the three models quantized, the backdrop,
# the sheets) into experiments/assets/47/, where ?jungle=glb reads them:
#   node tools/blender/47-tiger/assets.mjs
import bpy, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common, tiger, stripes, leaves, watchers, forest, backdrop, model, rig, actions, export, leaf_model, leaf_export, jungle_model, jungle_export, vine_sim

t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
for part in (tiger, stripes, leaves, watchers, forest, backdrop, model, rig, actions, leaf_model, jungle_model):
    t = time.time(); part.run(); common.log(f'{part.__name__}: {time.time() - t:.1f} s')
common.save_work()
export.run()
leaf_export.run()
# the vines' swing (stage 4, #682): vine_sim.py on the saved .blend, its keys saved into it, then jungle.glb with them
t = time.time(); vine_sim.main(render_clip=False); common.log(f'vine_sim: {time.time() - t:.1f} s')
jungle_export.run()
common.log(f'build: {time.time() - t0:.1f} s')
