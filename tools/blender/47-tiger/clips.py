# 47 · stage 3, the clips for the user's look (#609, the brief's "Stage 3": clips from Blender at 120 bpm with a click).
# Made with Blender 5.3.1, headless (after actions.py; leaf_clips.py and vine_sim.py make the others):
#   blender --background --factory-startup --python tools/blender/47-tiger/clips.py [-- --only walk,look [--frames 0,40]]
# Opens out/47-tiger.blend and renders every frame of each tiger action, 24 a beat (48 a second at 120 bpm), 960x540,
# with EEVEE (Cycles is too slow for some 1,400 frames), into out/47-tiger/clips/tiger-<action>/NNNN.png (never
# committed); clips.sh turns them into H.264 clips with a click on each beat.
# The tiger is stage 2a's model with its baked maps (what the file holds), on a grey floor ruled every quarter of a
# body unit, so a paw that slid would show against the lines. The light: a black night, one cool moon from above and
# in front (look.py's moon_and_night), the coat's own glow (the material's emission, 0.78), as in the turntable.
#   walk, walk_flat, prowl   from the room's side, the camera still; the tiger moves on by the stride (GAIT's 1.5 body
#                            units in four beats, the scene's speed), so each loop plays twice across the frame
#   look, growl              from the room's side and ahead, closer, so the face shows
#   breathe, ear,
#   tail_flick, shake_off    from the room's side, three quarters from behind (the ear and the tail turned to it)
import bpy, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OUT_DIR, BLEND, GAIT, log
from look import moon_and_night
import actions

W, H = 960, 540
CLIPS = os.path.join(OUT_DIR, 'clips')
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ONLY = args[args.index('--only') + 1].split(',') if '--only' in args else list(actions.ACTIONS)
FRAMES = [int(x) for x in args[args.index('--frames') + 1].split(',')] if '--frames' in args else None
WALKS = ('walk', 'walk_flat', 'prowl')
REPS = {n: (2 if loop else 1) for n, (b, loop, *_r) in actions.ACTIONS.items()}
# camera: (eye, look at, horizontal field in degrees), tiger units in Blender's axes
CAMS = {
    'walk': ((0.1, -8.6, 1.2), (0.1, 0.0, 0.95), 47),
    'side': ((0.4, -6.6, 1.2), (0.1, 0.0, 0.85), 44),
    'face': ((2.9, -4.6, 1.35), (0.9, 0.0, 0.95), 38),
    'back': ((-3.8, -4.4, 1.6), (-0.2, 0.0, 0.85), 44),
}
VIEW = {'walk': 'walk', 'walk_flat': 'walk', 'prowl': 'walk', 'look': 'face', 'growl': 'face',
        'breathe': 'side', 'ear': 'back', 'tail_flick': 'back', 'shake_off': 'side'}


def floor(sc):
    """a dark grey floor ruled every 0.25 units (lines along x and y, a little lighter), at the paws' z = 0"""
    if bpy.data.objects.get('clip_floor'): bpy.data.objects.remove(bpy.data.objects['clip_floor'])
    me = bpy.data.meshes.new('clip_floor')
    me.from_pydata([(-8, -6, 0), (10, -6, 0), (10, 6, 0), (-8, 6, 0)], [], [(0, 1, 2, 3)])
    ob = bpy.data.objects.new('clip_floor', me); sc.collection.objects.link(ob)
    m = bpy.data.materials.get('clip_floor') or bpy.data.materials.new('clip_floor'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Object'], sep.inputs[0])
    lines = []
    for ax in ('X', 'Y'):
        mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = 4.0
        nt.links.new(sep.outputs[ax], mul.inputs[0])
        fr = nt.nodes.new('ShaderNodeMath'); fr.operation = 'PINGPONG'; fr.inputs[1].default_value = 0.5
        nt.links.new(mul.outputs[0], fr.inputs[0])
        lt = nt.nodes.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = 0.03
        nt.links.new(fr.outputs[0], lt.inputs[0]); lines.append(lt)
    mx = nt.nodes.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'
    nt.links.new(lines[0].outputs[0], mx.inputs[0]); nt.links.new(lines[1].outputs[0], mx.inputs[1])
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    mix.inputs['A'].default_value = (0.05, 0.05, 0.055, 1); mix.inputs['B'].default_value = (0.2, 0.2, 0.21, 1)
    nt.links.new(mx.outputs[0], mix.inputs['Factor'])
    bs = nt.nodes.new('ShaderNodeBsdfPrincipled'); bs.inputs['Roughness'].default_value = 0.9
    nt.links.new(mix.outputs['Result'], bs.inputs['Base Color'])
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Strength'].default_value = 0.35
    nt.links.new(mix.outputs['Result'], em.inputs['Color'])
    add = nt.nodes.new('ShaderNodeAddShader'); nt.links.new(bs.outputs[0], add.inputs[0]); nt.links.new(em.outputs[0], add.inputs[1])
    out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(add.outputs[0], out.inputs['Surface'])
    me.materials.append(m)
    return ob


def camera(sc, view):
    eye, at, fov = CAMS[view]
    cam = bpy.data.objects.get('clip_cam') or bpy.data.objects.new('clip_cam', bpy.data.cameras.new('clip_cam'))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.angle = math.radians(fov)
    cam.data.clip_start = 0.05; cam.data.clip_end = 100
    cam.location = Vector(eye); cam.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()


def play(rig, key, name):
    """one action on the rig and the shape keys, every NLA track muted"""
    act = bpy.data.actions[name]
    actions.rest(rig, key)
    for idb, kind in ((rig, 'OB'), (key, 'KE')):
        for tr in idb.animation_data.nla_tracks: tr.mute = True
        slots = [s for s in act.slots if s.identifier.startswith(kind)]
        idb.animation_data.action = act if slots else None
        if slots: idb.animation_data.action_slot = slots[0]


def setup():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    rig, ob = bpy.data.objects['tiger_rig'], bpy.data.objects['tiger']
    for o in sc.objects: o.hide_render = o not in (rig, ob) and o.type not in ('LIGHT', 'CAMERA')
    moon_and_night(sc)
    floor(sc)
    sc.render.engine = 'BLENDER_EEVEE'; sc.eevee.taa_render_samples = 16
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
    sc.render.image_settings.file_format = 'PNG'; sc.render.film_transparent = False
    sc.render.fps = actions.FPB
    return sc, rig, ob


def main():
    sc, rig, ob = setup()
    key = ob.data.shape_keys
    for name in ONLY:
        beats, loop, *_r = actions.ACTIONS[name]
        play(rig, key, name); camera(sc, VIEW[name])
        # n frames a pass, not n + 1: the last frame is the next pass's first, so a clip repeated stays on the click
        # (review 1 of #683: the non-loops had one more and drifted a frame off the beat each repeat)
        n = round(beats * actions.FPB); total = n * REPS[name]
        out = os.path.join(CLIPS, f'tiger-{name}'); os.makedirs(out, exist_ok=True)
        if not FRAMES:   # a whole render: the frames of an earlier one go first, so none is left over
            for old in os.listdir(out):
                if old.endswith('.png'): os.remove(os.path.join(out, old))
        for f in (FRAMES or range(total)):
            sc.frame_set(f)
            # the walks go on over the floor at the gait's speed (the stride's phase is f / n)
            rig.location.x = (GAIT['STRIDE'] * f / n - 1.5) if name in WALKS else 0.0
            sc.render.filepath = os.path.join(out, f'{f:04d}.png'); bpy.ops.render.render(write_still=True)
        rig.location.x = 0.0
        log(f'clips: tiger-{name} {total} frames')


if __name__ == '__main__':
    main()
