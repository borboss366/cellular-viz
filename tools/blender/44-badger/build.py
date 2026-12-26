# 44 · the Blender-made badger (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md): the factory, every part in order.
# Made with Blender 5.3.1 (Homebrew cask), headless:
#   blender --background --factory-startup --python tools/blender/44-badger/build.py
# Starts from an empty file and runs body.py, rocket.py, surfaces.py, rig.py, actions.py, export.py, saving out/44-badger.blend (not
# committed: open it in Blender to turn the model) and writing experiments/assets/44/badger.glb and badger.json.
# Any part runs again alone on the saved .blend (its header says how).
import bpy, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common, body, rocket, surfaces, rig, actions, export

bpy.ops.wm.read_factory_settings(use_empty=True)
for part in (body, rocket, surfaces, rig, actions):
    t = time.time(); part.run(); common.log(f'{part.__name__}: {time.time() - t:.0f} s')
common.save_work()
export.run()
common.save_work()
