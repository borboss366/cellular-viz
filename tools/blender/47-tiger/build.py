# 47 · the tiger's jungle made in Blender (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md): the factory, stage 1's parts
# in order. Made with Blender 5.3.1 (Homebrew cask), headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/build.py
# Starts from an empty file and runs tiger.py, stripes.py, leaves.py, watchers.py, forest.py and backdrop.py (which
# renders the far jungle's picture), saving out/47-tiger.blend (not committed: the whole jungle with the tiger in it,
# to open, turn and look at). Any part runs again alone on the saved .blend (its header says how). Then look.py
# renders stage 1's pictures. Stage 2a adds model.py (the tiger as a model, baked) and export.py (out/47-tiger/model/
# tiger.glb, tiger.json); turn.py then renders its eight sides. No rig, actions, leaf simulation or sprite sheets yet.
import bpy, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common, tiger, stripes, leaves, watchers, forest, backdrop, model, export

t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
for part in (tiger, stripes, leaves, watchers, forest, backdrop, model):
    t = time.time(); part.run(); common.log(f'{part.__name__}: {time.time() - t:.1f} s')
common.save_work()
export.run()
common.log(f'build: {time.time() - t0:.1f} s')
