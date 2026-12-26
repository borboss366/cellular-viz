# 44 · the badger's actions rendered by Blender for the user's look (#609 stage 2). Made with Blender 5.3.1:
#   blender --background --factory-startup --python tools/blender/44-badger/clips.py [-- --only ride,grip [--stills]]
# Opens out/44-badger.blend (build.py first), under look.py's light (the scene's: dark sky, amber rim, the nozzle's
# lamp), with EEVEE (Cycles is too slow for 936 frames), into out/44-badger/clips/ (never committed):
#   <action>/NNNN.png     every frame, 24 a beat (48 a second at 120 BPM), from the front left a little above
#                         (wave_r from the front right, so its paw shows), the rider at build size and tilt
#   keys-<key>.png        the face close up at rest and with each shape key at 1 (Cycles)
#   small-<action>-N.png  ride and grip from 44's camera behind and above, pulled back to about 60 px, at four
#                         phases (Cycles)
# clips.sh turns the frames into the H.264 clips with a click on each beat.
import bpy, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, OUT_DIR, log
import look, actions

CLIPS = os.path.join(OUT_DIR, 'clips')
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ONLY = args[args.index('--only') + 1].split(',') if '--only' in args else list(actions.ACTIONS)
STILLS = '--only' not in args or '--stills' in args   # with --only, the stills only when asked


def play(rig, key, name):
    """one action on the rig and the shape keys, every NLA track muted (the tracks are export.py's)"""
    act = bpy.data.actions[name]
    actions.rest(rig, key)
    for idb, kind in ((rig, 'OB'), (key, 'KE')):
        for tr in idb.animation_data.nla_tracks: tr.mute = True
        idb.animation_data.action = act
        idb.animation_data.action_slot = next(s for s in act.slots if s.identifier.startswith(kind))


def still(sc, path):
    sc.render.filepath = path; bpy.ops.render.render(write_still=True)


def main():
    sc, root = look.setup()
    sc.render.engine = 'BLENDER_EEVEE'; sc.eevee.taa_render_samples = 24
    rig, ob = bpy.data.objects['badger_rig'], bpy.data.objects['badger']
    key = ob.data.shape_keys
    centre = root.matrix_world @ V(0, 0.05, 0.0)
    for name in ONLY:
        beats, loop, _ = actions.ACTIONS[name]
        play(rig, key, name)
        side = -1 if name == 'wave_r' else 1
        a = math.radians(115) * side; d = 0.9
        look.camera(sc, centre + Vector((d * math.sin(a), d * math.cos(a), 0.30)), centre, fov=30, w=640, h=400)
        out = os.path.join(CLIPS, name); os.makedirs(out, exist_ok=True)
        n = round(beats * actions.FPB)
        frames = n if loop else n + 1   # a loop's last frame is its first
        for f in range(frames):
            sc.frame_set(f); still(sc, os.path.join(out, f'{f:04d}.png'))
        log(f'clips: {name} {frames} frames')
    if not STILLS:
        log('clips in', os.path.relpath(CLIPS)); return
    # the stills in Cycles, as look.py's (the 60 px view is judged against the stage-1 look the user approved)
    sc.render.engine = 'CYCLES'
    # the shape keys, the face close up from the front left
    for idb in (rig, key):
        idb.animation_data.action = None
        for tr in idb.animation_data.nla_tracks: tr.mute = True
    actions.rest(rig, key); sc.frame_set(0)
    head = root.matrix_world @ V(0, 0.096, 0.14)
    look.camera(sc, head + Vector((0.18, -0.34, 0.05)), head, fov=26, w=480, h=360)
    for k in ['rest'] + [kb.name for kb in key.key_blocks[1:]]:
        for kb in key.key_blocks: kb.value = 1.0 if kb.name == k else 0.0
        still(sc, os.path.join(CLIPS, f'keys-{k}.png'))
    for kb in key.key_blocks: kb.value = 0.0
    # ride and grip at about 60 px from 44's camera behind and above, four phases each
    eye = Vector((0, 1.1, 0.63)); at = root.matrix_world @ V(0, 0.05, 0.03)
    dist = 540 * 0.63 / (2 * math.tan(math.radians(31)) * 60)
    look.camera(sc, at + (eye - at).normalized() * dist, at)
    for name in ('ride', 'grip'):
        play(rig, key, name); n = round(actions.ACTIONS[name][0] * actions.FPB)
        for i in range(4):
            sc.frame_set(i * n // 4); still(sc, os.path.join(CLIPS, f'small-{name}-{i}.png'))
    log('clips in', os.path.relpath(CLIPS))


main()
