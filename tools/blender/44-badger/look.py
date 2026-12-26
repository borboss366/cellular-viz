# 44 · the badger under the scene's light, rendered by Blender (#609 stage 1, the look loop). Made with Blender 5.3.1:
#   blender --background --factory-startup --python tools/blender/44-badger/look.py [-- --rail amber|ice|magenta]
# Opens out/44-badger.blend (build.py first), renders with Cycles into out/44-badger/look/ (never committed):
#   turn-0..7.png   eight views round the rider, 45 degrees apart, a little above (0 = from behind)
#   behind.png      44's default camera: 1.1 behind and 0.63 above the rail point (camDistOf/camHeightOf at 0.5),
#                   62 degree field, 960x540, the rider at RIDER_SCALE with its rocket tilted 8 degrees nose up
#   small.png       the same view pulled back until the rider is about 60 px long, cropped round it
# The light, after 44's: a dark sky, a rim in the rail's colour from behind and above, the lamp behind the nozzle in
# the flame's colour (44's riderLight), a dim white key and the sky's faint fill. The accent takes the rail colour, as
# 44 sets it at run time. Nothing here is saved into the .blend.
import bpy, math, os, sys
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, ROCKET, OUT_DIR, BLEND, log

RIDER_SCALE, TILT = 1.4, math.radians(8)
RAILS = {'amber': (1.0, 0.5, 0.15), 'ice': (0.45, 0.75, 1.0), 'magenta': (1.0, 0.25, 0.7)}
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
RAIL = RAILS[args[args.index('--rail') + 1] if '--rail' in args else 'amber']   # clips.py imports this module
LOOK = os.path.join(OUT_DIR, 'look')


def setup():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 48; sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = 0.0
    w = sc.world; w.use_nodes = True
    bg = w.node_tree.nodes.get('Background'); bg.inputs['Color'].default_value = (0.006, 0.007, 0.014, 1); bg.inputs['Strength'].default_value = 1.0
    root = bpy.data.objects['badger_rider']
    # under 44's nodes: rider (on the rail point), tilt (up AXIS_H, nose up), roll; at RIDER_SCALE
    root.matrix_world = Matrix.Scale(RIDER_SCALE, 4) @ Matrix.Translation(V(0, ROCKET['AXIS_H'], 0)) @ Matrix.Rotation(-TILT, 4, 'X')
    for n in ('badger_base', 'badger_detail'):
        if n in bpy.data.objects: bpy.data.objects[n].hide_render = True
    # the accent in the rail's colour (44 sets it at run time)
    acc = bpy.data.materials['accent'].node_tree
    p = next(n for n in acc.nodes if n.type == 'BSDF_PRINCIPLED'); tex = p.inputs['Base Color'].links[0].from_socket
    mul = acc.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
    A, B = [s for s in mul.inputs if s.type == 'RGBA']
    acc.links.new(tex, A); B.default_value = RAIL + (1,); acc.links.new(next(s for s in mul.outputs if s.type == 'RGBA'), p.inputs['Base Color'])
    S = RIDER_SCALE
    def light(name, kind, pos, colour, power, size=0.05):
        d = bpy.data.lights.new(name, kind); d.color = colour; d.energy = power
        if kind == 'AREA': d.size = size
        if kind == 'POINT': d.shadow_soft_size = size
        o = bpy.data.objects.new(name, d); sc.collection.objects.link(o); o.location = pos
        o.rotation_euler = (Vector((0, 0, 0.1)) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        return o
    nozzle = root.matrix_world @ V(0, 0, -ROCKET['TAIL'])
    light('rim', 'AREA', Vector((0.0, 0.9, 0.9)), RAIL, 8.0, 0.4)
    light('nozzle_lamp', 'POINT', nozzle + Vector((0, 0.12 * S, 0.05 * S)), tuple(0.4 * a + 0.6 * b for a, b in zip((1, 0.85, 0.6), RAIL)), 1.2, 0.02)
    light('key', 'SUN', Vector((-3, -8, 2)), (1, 1, 1), 1.4)
    return sc, root


def camera(sc, eye, at, fov=62, w=960, h=540):
    cam = bpy.data.objects.get('look_cam') or bpy.data.objects.new('look_cam', bpy.data.cameras.new('look_cam'))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(fov); cam.data.clip_start = 0.005
    cam.location = eye; cam.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam; sc.render.resolution_x, sc.render.resolution_y = w, h
    return cam


def shoot(sc, name):
    sc.render.filepath = os.path.join(LOOK, name); bpy.ops.render.render(write_still=True)


def main():
    os.makedirs(LOOK, exist_ok=True)
    sc, root = setup()
    centre = root.matrix_world @ V(0, 0.04, 0.0)
    # the turntable: 0 from behind (+y in Blender is the rider's back), then round its left
    for k in range(8):
        a = math.radians(45 * k); d = 0.95
        eye = centre + Vector((d * math.sin(a), d * math.cos(a), 0.32))
        camera(sc, eye, centre, fov=30, w=640, h=400); shoot(sc, f'turn-{k}.png')
    # 44's default camera behind and above (camDistOf(0.5) = 1.1, camHeightOf = 0.63), aimed at the rider
    rail = Vector((0, 0, 0))
    eye = rail + Vector((0, 1.1, 0.63)); at = root.matrix_world @ V(0, 0.05, 0.03)
    camera(sc, eye, at); shoot(sc, 'behind.png')
    # pulled back until the rider is ~60 px long (its 0.63 units across a 540 px, 62 degree view: 540 * 0.63 / (2 tan 31 d))
    d = 540 * 0.63 / (2 * math.tan(math.radians(31)) * 60)
    v = (eye - at).normalized() * d
    camera(sc, at + v, at); shoot(sc, 'small.png')
    log('look renders in', os.path.relpath(LOOK))


if __name__ == '__main__':
    main()
