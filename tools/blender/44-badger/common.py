# 44 · the Blender-made badger (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md): what the factory's parts share.
# Made with Blender 5.3.1 (Homebrew cask), headless. The parts (body.py, rocket.py, surfaces.py, export.py) each work
# on out/44-badger.blend: a part opens it when it is there, makes its own collection again from nothing, and saves it.
# build.py runs them in order in one Blender.
#
# Frames: the numbers here are in the rider's own frame as 44 draws it under the node `roll` (three's axes: +x the
# rider's left side, +y up off the rocket's axis, +z ahead along the axis, the axis through the origin), at build size
# (44 scales the root by RIDER_SCALE). V() turns them into Blender's (z up); the glTF exporter's +Y up turns them back.
import bpy, os, sys
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
OUT_DIR = os.path.join(REPO, 'out', '44-badger')
BLEND = os.path.join(REPO, 'out', '44-badger.blend')
ASSET = os.path.join(REPO, 'experiments', 'assets', '44')
SEED = 44

# 44's measures (experiments/44-skate-park-three-math.mjs, read only; qa/runner/test/badger44-glb.test.mjs checks
# these against the module, so a change there fails the test until the file is made again)
ROCKET = {'AXIS_H': 0.065, 'TAIL': 0.225, 'LEN': 0.40, 'RADIUS': 0.055,
          'HULL': [(0.034, -0.2), (0.044, -0.188), (0.051, -0.15), (0.055, -0.06), (0.055, 0.03), (0.051, 0.075), (0.046, 0.1)]}
HEAD_AT = {'UP': ROCKET['RADIUS'] + 0.046, 'AHEAD': 0.124}
# the band's colour: no lighter than 44's band (#b4b0a6, made narrower and greyer in #601 because it glared), in
# linear RGB as Blender's shaders mix colours (review 1: raw sRGB numbers baked out lighter, to #d9d8d4)
def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
BAND_MAX = tuple(srgb_to_linear(v / 255) for v in (0xb4, 0xb0, 0xa6))


def V(x, y, z):
    """a point in the rider's frame (three's axes) -> Blender's"""
    return Vector((x, -z, y))


def log(*a):
    print('44-badger:', *a, flush=True)


def open_work():
    """out/44-badger.blend when it is there, else an empty file"""
    if os.path.exists(BLEND):
        bpy.ops.wm.open_mainfile(filepath=BLEND)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)


def save_work():
    os.makedirs(os.path.dirname(BLEND), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    log('saved', os.path.relpath(BLEND, REPO))


def fresh_collection(name):
    """the part's own collection, emptied: its objects and their meshes go, so a part runs again from nothing"""
    col = bpy.data.collections.get(name)
    if col:
        for o in list(col.all_objects):
            data = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            if data is not None and getattr(data, 'users', 1) == 0:
                getattr(bpy.data, {'MESH': 'meshes', 'CURVE': 'curves', 'CURVES': 'hair_curves'}.get(o.type, 'meshes')).remove(data)
        for c in list(col.children):
            bpy.data.collections.remove(c)
    else:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def link(obj, col):
    col.objects.link(obj)
    return obj


def activate(obj):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_all(obj):
    """every modifier on obj applied, in order (Blender's own evaluation, then the result as plain mesh data)"""
    activate(obj)
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def node_group(name, kind='GeometryNodeTree'):
    g = bpy.data.node_groups.get(name)
    if g:
        bpy.data.node_groups.remove(g)
    return bpy.data.node_groups.new(name, kind)


def run_alone(fn):
    """a part run on its own: blender --background --factory-startup --python tools/blender/44-badger/<part>.py"""
    open_work()
    fn()
    save_work()


def tri_count(obj):
    me = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear()
    return n


sys.path.insert(0, HERE)
