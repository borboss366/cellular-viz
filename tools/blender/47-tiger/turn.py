# 47 · stage 2a's eight sides, rendered by Blender (#609, the brief's "Stage 2": each model shown in three.js beside the
# Blender render). Made with Blender 5.3.1:
#   blender --background --factory-startup --python tools/blender/47-tiger/turn.py     (model.py first)
# Opens out/47-tiger.blend and renders into out/47-tiger/turn/ (never committed), 640x400 each:
#   blender-<k>.png   tiger_detail with stripes.py's coat, as stage 1 rendered it: the look the user accepted
#   baked-<k>.png     the light copy `tiger` with its baked maps (what the file holds), in Blender: the bake's loss alone
# k = 0..7, the camera stepping 45 degrees round the tiger from its near side (the room's view, 0) past its front (2)
# and its far side (4) to its back (6), 12 degrees above it, a 30 degree field, all looking at the middle of its box.
# The light is stage 1's: a black night and one cool moon (look.py's moon_and_night, copied: look.py renders on
# import). Cycles on the GPU (Metal), the fixed seed. It writes views.json beside the pictures: the cameras and the
# moon in three's axes (x, z, -y of Blender's), so turntable.mjs draws the file from the very same places under the
# same moon.
import bpy, json, math, os, sys, time
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OUT_DIR, BLEND, PAL, log, cycles

W, H, FOV, ELEV, SAMPLES = 640, 400, 30.0, 12.0, 64
TURN = os.path.join(OUT_DIR, 'turn')


def moon_and_night(sc):
    """look.py's: true black, one cool moon from above and a little behind, the colours as painted (Standard view)"""
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'; sc.view_settings.exposure = 0.0
    w = bpy.data.worlds.get('night') or bpy.data.worlds.new('night'); sc.world = w
    w.use_nodes = True; nt = w.node_tree; nt.nodes.clear()
    bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Color'].default_value = (0, 0, 0, 1); bg.inputs['Strength'].default_value = 0.0
    out = nt.nodes.new('ShaderNodeOutputWorld'); nt.links.new(bg.outputs[0], out.inputs[0])
    sun = bpy.data.objects.get('moon')
    if not sun:
        sun = bpy.data.objects.new('moon', bpy.data.lights.new('moon', 'SUN')); sc.collection.objects.link(sun)
    sun.data.color = PAL['moon'][:3]; sun.data.energy = 2.2; sun.data.angle = math.radians(3)
    sun.rotation_euler = Vector((0.15, -0.35, -1.0)).to_track_quat('-Z', 'Y').to_euler()
    return sun


def to_three(v):
    return [round(v[0], 5), round(v[2], 5), round(-v[1], 5)]


def views(ob):
    box = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    lo = Vector([min(c[i] for c in box) for i in range(3)]); hi = Vector([max(c[i] for c in box) for i in range(3)])
    centre, size = (lo + hi) / 2, hi - lo
    # far enough that the whole length fits the frame's width from the side, with a margin
    half_w = math.atan(math.tan(math.radians(FOV / 2)) * W / H)
    dist = 1.15 * (max(size.x, size.y) / 2) / math.tan(half_w) + max(size.x, size.y) / 2
    out = []
    for k in range(8):
        a, e = math.radians(45 * k), math.radians(ELEV)
        d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
        out.append({'k': k, 'eye': centre + dist * d, 'look': centre})
    return centre, size, out


def run():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    det, lo = bpy.data.objects['tiger_detail'], bpy.data.objects['tiger']
    for o in sc.objects: o.hide_render = o not in (det, lo) and o.type != 'LIGHT' and o.type != 'CAMERA'
    moon = moon_and_night(sc)
    cycles(sc, SAMPLES, W, H)
    sc.render.dither_intensity = 0.0; sc.render.film_transparent = False
    cam = bpy.data.objects.get('turn_cam') or bpy.data.objects.new('turn_cam', bpy.data.cameras.new('turn_cam'))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam; cam.data.type = 'PERSP'
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(FOV); cam.data.clip_start = 0.05; cam.data.clip_end = 100
    det.location = lo.location   # the copy is made where the detail is; both at the tiger's own origin
    centre, size, vs = views(det)
    mdir = moon.matrix_world.to_quaternion() @ Vector((0, 0, -1))   # where the moon's light goes
    os.makedirs(TURN, exist_ok=True)
    times = []
    for which, show in (('blender', det), ('baked', lo)):
        det.hide_render, lo.hide_render = show is not det, show is not lo
        for v in vs:
            cam.location = v['eye']
            cam.rotation_euler = (v['look'] - v['eye']).to_track_quat('-Z', 'Y').to_euler()
            t = time.time(); sc.render.filepath = os.path.join(TURN, f'{which}-{v["k"]}')
            bpy.ops.render.render(write_still=True); times.append(time.time() - t)
    with open(os.path.join(TURN, 'views.json'), 'w') as f:
        json.dump({'size': [W, H], 'fov': FOV, 'elevation': ELEV, 'centre': to_three(centre), 'box': to_three(size),
                   'views': [{'k': v['k'], 'eye': to_three(v['eye']), 'look': to_three(v['look'])} for v in vs],
                   'moon': {'dir': to_three(mdir), 'colour': list(moon.data.color), 'energy': moon.data.energy},
                   'emission': 0.78, 'samples': SAMPLES}, f, indent=1)
    log(f'turn: 16 renders, {sum(times):.0f} s ({min(times):.1f}-{max(times):.1f} s each)')


if __name__ == '__main__':
    run()
