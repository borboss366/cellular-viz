# 47 · stage 2b's leaves rendered in Blender (#609), beside which leaf_turntable.mjs draws the file in three.js. Made with
# Blender 5.3.1, headless, on the .blend that build.py made (stage 1's leaves.py, for stage1-<kind>), after leaf_model.py:
#   blender --background --factory-startup --python tools/blender/47-tiger/leaf_turn.py
# For each kind, 240x320 pictures in out/47-tiger/leafturn/, all from one camera on the leaf's own frame (its stem at the
# origin, 1 long): from the room's side, turned 35 degrees round and 15 degrees above it, so a bend away from the room
# shows; under turn.py's moon and night:
#   stage1-<kind>       stage 1's leaf (leaves.py's variant 0, its real material leaf_paint) as the user accepted it
#   rest-<kind>         the file's front-size leaf, baked (the sheet), at rest
#   push/gust/droop/curl-<kind>   the same with one shape key at 1
#   light-<kind>        the deep layers' size at rest
# The leaf's own values (leaf_paint's object colour) are those the sheet was baked with: a middle tone, full light,
# green, its moon side up. leafviews.json: the camera and the moon in three's axes, for the three.js side.
import bpy, json, math, os, sys, time
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OUT_DIR, BLEND, KIND, log, cycles
from look import moon_and_night
from turn import to_three
from leaf_sim import KEYS

W, H, FOV, AZ, ELEV, DIST, SAMPLES = 240, 320, 30.0, 35.0, 15.0, 3.3, 32
LOOK = Vector((0, 0, 0.5))
LEAFTURN = os.path.join(OUT_DIR, 'leafturn')


def run():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    moon_and_night(sc); moon = bpy.data.objects['moon']
    bpy.context.view_layer.update()   # the moon's matrix as rotated (#655 review 1)
    cycles(sc, SAMPLES, W, H)
    sc.render.dither_intensity = 0.0; sc.render.film_transparent = False
    for c in bpy.data.collections: c.hide_render = False
    for o in sc.objects: o.hide_render = o.type not in ('LIGHT', 'CAMERA')
    cam = bpy.data.objects.get('leaf_cam') or bpy.data.objects.new('leaf_cam', bpy.data.cameras.new('leaf_cam'))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam; cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(FOV); cam.data.clip_start = 0.05
    a, e = math.radians(AZ), math.radians(ELEV)
    eye = LOOK + DIST * Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    cam.location = eye; cam.rotation_euler = (LOOK - eye).to_track_quat('-Z', 'Y').to_euler()
    os.makedirs(LEAFTURN, exist_ok=True)
    n, t0 = 0, time.time()
    def shot(ob, name, key=None):
        nonlocal n
        keep = ob.matrix_world.copy(); ob.matrix_world = ob.matrix_world.Identity(4)
        ob.hide_render = False; ob.hide_viewport = False
        if ob.data.shape_keys:
            for k in ob.data.shape_keys.key_blocks[1:]: k.value = 1.0 if k.name == key else 0.0
        sc.render.filepath = os.path.join(LEAFTURN, name); bpy.ops.render.render(write_still=True); n += 1
        ob.hide_render = True; ob.matrix_world = keep
        if ob.data.shape_keys:
            for k in ob.data.shape_keys.key_blocks[1:]: k.value = 0.0
    for kind in KIND:
        s1 = bpy.data.objects[f'leaf_{kind}_0']; s1.color = (0.5, 0.0, 1.0, 1.0)
        shot(s1, f'stage1-{kind}')
        full, light = bpy.data.objects[f'leaf_{kind}'], bpy.data.objects[f'leaf_{kind}_light']
        shot(full, f'rest-{kind}')
        for key in KEYS: shot(full, f'{key}-{kind}', key)
        shot(light, f'light-{kind}')
    mdir = moon.matrix_world.to_quaternion() @ Vector((0, 0, -1))
    with open(os.path.join(LEAFTURN, 'leafviews.json'), 'w') as f:
        json.dump({'size': [W, H], 'fov': FOV, 'eye': to_three(eye), 'look': to_three(LOOK), 'keys': KEYS, 'kinds': KIND,
                   'moon': {'dir': to_three(mdir), 'colour': list(moon.data.color), 'energy': moon.data.energy},
                   'emission': 0.85, 'samples': SAMPLES}, f, indent=1)
    log(f'leaf turn: {n} renders, {time.time() - t0:.0f} s')


if __name__ == '__main__':
    run()
