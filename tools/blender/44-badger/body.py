# 44 · the badger's body (#609 stage 1), made by Blender's own shape tools. Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/44-badger/body.py      (this part alone)
#   blender --background --factory-startup --python tools/blender/44-badger/build.py     (every part, in order)
#
# Nothing organic is placed vertex by vertex. The script places metaballs, Blender's blob primitives (ellipsoids for
# the body, the chest, the head, the ears and the paws, capsules along the neck, the snout, the tail and the legs), and
# Blender makes the rest:
#   the metaballs' field melts them into one shape where they meet, Blender turns it into a mesh, the mirror modifier
#   makes the left side from the right, and a voxel remesh and a smoothing make one closed surface with no seams
#   (`badger_base`). (The skin modifier over a skeleton of edges was tried first: it left a crease round the hips
#   where the hind legs branch, and the voxel remesh kept it; the log has it.)
#   the detailed copy (`badger_detail`, kept in the .blend, never exported) gets a second subdivision and three
#   displacements from Blender's procedural textures (the folds of the loose skin, the lie of the fur, the toes:
#   Voronoi cells pressed into the paws); the nose is its own blob and the claws are cones (below), not
#   displacement; the normal and
#   the shadow maps are baked from it onto the light copy (surfaces.py);
#   the light copy (`badger`, what 44 draws) is the base decimated by Blender's collapse decimation, with:
#     tufts of fur as real geometry where the outline needs them: the band's ragged edge, the cheeks, the ears, the
#     tail, the elbows, scattered by geometry nodes (points on the faces, a cone on each, turned along the surface
#     and swept back) and turned into mesh;
#     the eyes, the teeth and the claws, Blender's primitives (a sphere, cones) put on the surface by its own
#     closest-point query;
#     four shape keys, each a hook modifier on a vertex group (the groups' weights by the vertex-weight-proximity
#     modifier) applied as a shape key: `blink`, `grin`, `shout` (the lower jaw dropped), `ears_back`.
# An empty `head` marks the head's place for 44's camera (HEAD_AT); rig.py's head bone takes it over.
# Each piece carries a `part` attribute (fur, eye, tooth, claw, nose) for surfaces.py's materials; it is not exported.
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, HEAD_AT, SEED, log, fresh_collection, link, activate, apply_all, node_group, run_alone, tri_count
from mathutils import Vector, Matrix

PART = {'fur': 0.0, 'eye': 1.0, 'tooth': 2.0, 'claw': 3.0}
LIGHT_TRIS = 10500   # the decimated body, before the tufts and the small parts (the file's budget is 30,000 for all)

# the metaballs' field: an element alone reaches its surface at 0.575 of its radius (stiffness 2, threshold 0.6)
MB_K = 0.575
# the blobs, in the rider's frame at build size: 'e' an ellipsoid (centre, half-sizes side/up/along), 'c' a capsule
# (from, to, radius); right side and middle, the mirror modifier makes the left. The badger lies along the rocket's
# top (the axis at y = 0, its radius 0.055), crouched low and broad, its back below the head so the head shows over
# the shoulders from behind; the forepaws reach down to the handles at the hull's sides, the hind feet grip lower; the
# tail lies back along the rocket. The head is flat and wide with small ears (the user's look, 26 Dec): its centre,
# and the `head` empty with it, 0.005 under HEAD_AT's UP and 0.002 ahead, within the measure's 0.01 (44's maths
# unchanged).
HEAD = (0.0, HEAD_AT['UP'] - 0.005, HEAD_AT['AHEAD'] + 0.002)
BLOBS = {
    'torso':   ('e', (0.0, 0.061, -0.018), (0.053, 0.026, 0.066)),
    'chest':   ('e', (0.0, 0.063, 0.040), (0.042, 0.024, 0.040)),
    'neck':    ('c', (0.0, 0.071, 0.062), (0.0, 0.088, 0.104), 0.020),
    'head':    ('e', HEAD, (0.034, 0.021, 0.034)),
    'snout':   ('c', (0.0, 0.093, 0.142), (0.0, 0.088, 0.169), 0.0125),
    'nose':    ('e', (0.0, 0.088, 0.177), (0.008, 0.007, 0.0065)),
    'ear':     ('e', (0.027, 0.111, 0.110), (0.0065, 0.0060, 0.0030)),
    'tail0':   ('c', (0.0, 0.071, -0.082), (0.0, 0.080, -0.124), 0.013),
    'tail1':   ('c', (0.0, 0.080, -0.124), (0.0, 0.086, -0.162), 0.008),
    'arm':     ('c', (0.034, 0.058, 0.058), (0.057, 0.043, 0.072), 0.015),
    'forearm': ('c', (0.057, 0.043, 0.072), (0.064, 0.026, 0.093), 0.012),
    'paw':     ('e', (0.067, 0.018, 0.103), (0.012, 0.008, 0.015)),
    'thigh':   ('e', (0.038, 0.056, -0.052), (0.022, 0.021, 0.026)),
    'shin':    ('c', (0.054, 0.044, -0.036), (0.066, 0.022, -0.056), 0.013),
    'foot':    ('e', (0.068, 0.012, -0.042), (0.012, 0.008, 0.016)),
}
# the places the tufts, the claws and the shape keys are put from (the blobs' own points)
JOINTS = {'ear': BLOBS['ear'][1], 'elbow': BLOBS['arm'][2], 'tail_mid': BLOBS['tail1'][1], 'tail_tip': BLOBS['tail1'][2],
          'paw': BLOBS['paw'][1], 'foot': BLOBS['foot'][1]}


def metaballs(col):
    mb = bpy.data.metaballs.new('badger_blobs')
    mb.resolution = mb.render_resolution = 0.0016; mb.threshold = 0.6
    ob = link(bpy.data.objects.new('badger_blobs', mb), col)

    def ellipsoid(c, half, stiff=2.0):
        e = mb.elements.new(type='ELLIPSOID'); r = max(half)
        e.co = V(*c); e.radius = r / MB_K; e.stiffness = stiff
        hx, hy, hz = half   # side, up, along (the rider's frame) -> Blender x, z, y
        e.size_x, e.size_y, e.size_z = hx / r, hz / r, hy / r

    def capsule(a, b, rad, stiff=2.0):
        a, b = V(*a), V(*b)
        e = mb.elements.new(type='CAPSULE')
        e.co = (a + b) / 2; e.radius = rad / MB_K; e.stiffness = stiff
        e.size_x = (b - a).length / 2
        e.rotation = (b - a).to_track_quat('X', 'Z')

    for kind, *args in BLOBS.values():
        (ellipsoid if kind == 'e' else capsule)(*args)
    return ob


EYE = (0.0185, 0.103, 0.148)          # the right eye's centre, before it is put on the surface
EYE_R = 0.0052
MOUTH = (0.0105, 0.080, 0.164)        # the right corner of the mouth
CHEEK = (0.028, 0.089, 0.132)
JAW_HINGE = (0.0, 0.083, 0.134)   # where the lower jaw turns (rig.py's jaw bone starts here)


def sphere(col, name, centre, r, part, seg=16, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=centre)
    ob = bpy.context.active_object; ob.name = name
    for c in ob.users_collection: c.objects.unlink(ob)
    col.objects.link(ob)
    set_part(ob, part)
    return ob


def cone(col, name, base, tip, r, part, verts=6):
    d = Vector(tip) - Vector(base)
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=0.0, depth=d.length, location=(Vector(base) + Vector(tip)) / 2,
                                    rotation=d.to_track_quat('Z', 'Y').to_euler(), end_fill_type='TRIFAN')
    ob = bpy.context.active_object; ob.name = name
    for c in ob.users_collection: c.objects.unlink(ob)
    col.objects.link(ob)
    set_part(ob, part)
    return ob


def set_part(ob, part):
    a = ob.data.attributes.get('part') or ob.data.attributes.new('part', 'FLOAT', 'POINT')
    a.data.foreach_set('value', [PART[part]] * len(ob.data.vertices))


def join(objs, into):
    activate(into)
    for o in objs:
        o.select_set(True)
    bpy.ops.object.join()
    return into


def on_surface(body, p, inset=0.0):
    """p moved onto body's surface (Blender's closest-point query), then inset along the surface's normal"""
    ok, loc, nrm, _ = body.closest_point_on_mesh(Vector(p))
    return loc - nrm * inset, nrm


def base_mesh(col):
    blobs = metaballs(col)
    activate(blobs)
    bpy.ops.object.convert(target='MESH')
    body = bpy.context.active_object
    body.name = body.data.name = 'badger_base'
    mir = body.modifiers.new('mirror', 'MIRROR')
    mir.use_axis = (True, False, False); mir.use_clip = True; mir.use_mirror_merge = True; mir.merge_threshold = 2e-4
    rm = body.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.0014; rm.adaptivity = 0.0
    sm = body.modifiers.new('smooth', 'SMOOTH'); sm.factor = 0.6; sm.iterations = 12
    apply_all(body)
    set_part(body, 'fur')
    return body


def detail_copy(col, base):
    det = base.copy(); det.data = base.data.copy(); det.name = det.data.name = 'badger_detail'
    col.objects.link(det)
    sub = det.modifiers.new('subdivision', 'SUBSURF'); sub.levels = sub.render_levels = 1
    # the loose skin's folds: large, soft
    folds = bpy.data.textures.new('badger_folds', 'STUCCI'); folds.noise_scale = 0.012; folds.turbulence = 3.0; folds.stucci_type = 'WALL_IN'
    d1 = det.modifiers.new('folds', 'DISPLACE'); d1.texture = folds; d1.strength = 0.0014; d1.mid_level = 0.5; d1.texture_coords = 'LOCAL'
    # the lie of the fur: fine noise stretched along the body (Blender's local y, from head to tail)
    fur = bpy.data.textures.new('badger_fur', 'DISTORTED_NOISE'); fur.noise_scale = 0.0025; fur.distortion = 1.5
    d2 = det.modifiers.new('fur', 'DISPLACE'); d2.texture = fur; d2.strength = 0.0007; d2.mid_level = 0.5; d2.texture_coords = 'LOCAL'
    apply_all(det)
    # the toes: Voronoi cells pressed into the paws and the feet (a vertex group by proximity, a displacement on it)
    group_near(det, 'toes', [V(sx * p[0], p[1], p[2] + 0.004) for sx in (1, -1) for p in (JOINTS['paw'], JOINTS['foot'])], 0.007, 0.016)
    toes = bpy.data.textures.new('badger_toes', 'VORONOI'); toes.noise_scale = 0.0045; toes.distance_metric = 'DISTANCE'
    d3 = det.modifiers.new('toes', 'DISPLACE'); d3.texture = toes; d3.strength = -0.0018; d3.mid_level = 0.3
    d3.texture_coords = 'LOCAL'; d3.vertex_group = 'toes'
    apply_all(det)
    det.hide_render = True; det.hide_viewport = True   # the bake's source only (surfaces.py shows it for the bake)
    return det


def light_copy(col, base):
    lo = base.copy(); lo.data = base.data.copy(); lo.name = lo.data.name = 'badger'
    col.objects.link(lo)
    n = tri_count(lo)
    dec = lo.modifiers.new('decimate', 'DECIMATE'); dec.decimate_type = 'COLLAPSE'; dec.ratio = LIGHT_TRIS / n; dec.use_symmetry = True; dec.symmetry_axis = 'X'
    apply_all(lo)
    log(f'base {n} triangles -> light {tri_count(lo)}')
    return lo


# ---------------------------------------------------------------- the tufts (geometry nodes)
def tuft_nodes():
    """points on the faces where the outline needs fur, a cone on each, turned along the surface and swept back"""
    g = node_group('badger_tufts')
    g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N = g.nodes; L = g.links.new
    gin = N.new('NodeGroupInput'); gout = N.new('NodeGroupOutput')
    pos = N.new('GeometryNodeInputPosition'); nrm = N.new('GeometryNodeInputNormal')

    def vmath(op, a, b=None, val=None):
        n = N.new('ShaderNodeVectorMath'); n.operation = op
        L(a, n.inputs[0])
        if b is not None: L(b, n.inputs[1])
        if val is not None: n.inputs[1].default_value = val
        return n

    def math(op, a, b=None, val=None, clamp=False):
        n = N.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
        if isinstance(a, float): n.inputs[0].default_value = a
        else: L(a, n.inputs[0])
        if b is not None:
            if isinstance(b, float): n.inputs[1].default_value = b
            else: L(b, n.inputs[1])
        if val is not None: n.inputs[1].default_value = val
        return n

    def near(points, radius):
        """1 within radius of any of the points (both sides), falling to 0 at radius"""
        acc = None
        for p in points:
            for sx in (1, -1):
                c = vmath('DISTANCE', pos.outputs[0]); c.inputs[1].default_value = V(sx * p[0], p[1], p[2])
                w = math('SUBTRACT', 1.0, math('DIVIDE', c.outputs['Value'], val=radius).outputs[0], clamp=True)
                acc = w if acc is None else math('MAXIMUM', acc.outputs[0], w.outputs[0])
        return acc

    # the band's edge: the same field surfaces.py paints the band with (band_field), near its threshold
    band = band_field_nodes(N, L, pos, nrm)
    edge = math('SUBTRACT', 1.0, math('DIVIDE', math('ABSOLUTE', math('SUBTRACT', band.outputs[0], val=0.5).outputs[0]).outputs[0], val=0.18).outputs[0], clamp=True)
    spots = near([JOINTS['ear']], 0.016)
    spots = math('MAXIMUM', spots.outputs[0], near([CHEEK], 0.016).outputs[0])
    spots = math('MAXIMUM', spots.outputs[0], near([JOINTS['elbow']], 0.016).outputs[0])
    spots = math('MAXIMUM', spots.outputs[0], near([JOINTS['tail_mid'], JOINTS['tail_tip']], 0.024).outputs[0])
    want = math('MAXIMUM', edge.outputs[0], spots.outputs[0])

    dist = N.new('GeometryNodeDistributePointsOnFaces'); dist.distribute_method = 'RANDOM'
    dist.inputs['Seed'].default_value = SEED
    L(gin.outputs[0], dist.inputs['Mesh'])
    # in RANDOM mode the density itself is the field (Density Factor is the Poisson mode's)
    L(math('MULTIPLY', want.outputs[0], val=1.0e5).outputs[0], dist.inputs['Density'])
    # each cone along the surface's normal, swept back toward the tail (Blender's +y) and a little down
    sweep = vmath('ADD', dist.outputs['Normal']); sweep.inputs[1].default_value = (0.0, 1.6, -0.35)
    rnd = N.new('FunctionNodeRandomValue'); rnd.data_type = 'FLOAT_VECTOR'
    rnd.inputs['Min'].default_value = (-0.45, -0.3, -0.3); rnd.inputs['Max'].default_value = (0.45, 0.3, 0.3); rnd.inputs['Seed'].default_value = SEED + 1
    jit = vmath('ADD', sweep.outputs[0], rnd.outputs['Value'])
    align = N.new('FunctionNodeAlignRotationToVector'); align.axis = 'Z'
    L(jit.outputs[0], align.inputs['Vector'])
    size = N.new('FunctionNodeRandomValue'); size.data_type = 'FLOAT'
    size.inputs['Min'].default_value = 0.6; size.inputs['Max'].default_value = 1.25; size.inputs['Seed'].default_value = SEED + 2
    cone = N.new('GeometryNodeMeshCone'); cone.fill_type = 'NONE'
    cone.inputs['Vertices'].default_value = 4; cone.inputs['Radius Top'].default_value = 0.0
    cone.inputs['Radius Bottom'].default_value = 0.0022; cone.inputs['Depth'].default_value = 0.0085
    # the cone's base at its origin, sunk a little into the skin
    tr = N.new('GeometryNodeTransform'); tr.inputs['Translation'].default_value = (0, 0, 0.0035)
    L(cone.outputs['Mesh'], tr.inputs['Geometry'])
    inst = N.new('GeometryNodeInstanceOnPoints')
    L(dist.outputs['Points'], inst.inputs['Points']); L(tr.outputs[0], inst.inputs['Instance'])
    L(align.outputs['Rotation'], inst.inputs['Rotation']); L(size.outputs['Value'], inst.inputs['Scale'])
    real = N.new('GeometryNodeRealizeInstances'); L(inst.outputs[0], real.inputs[0])
    # marked small, so surfaces.py gives each tuft a few texels in the atlas, not a body's worth
    store = N.new('GeometryNodeStoreNamedAttribute'); store.data_type = 'FLOAT'; store.domain = 'POINT'
    store.inputs['Name'].default_value = 'small'; store.inputs['Value'].default_value = 1.0
    L(real.outputs[0], store.inputs['Geometry'])
    join = N.new('GeometryNodeJoinGeometry'); L(store.outputs[0], join.inputs[0])
    L(join.outputs[0], gout.inputs[0])
    return g


def band_field_nodes(N, L, pos, nrm):
    """the band's field (geometry nodes): 1 on the grey mantle, 0 on the black, 0.5 at its ragged edge. The mantle is
    the top of the badger from the crown back: where the surface faces up enough, its edge broken by noise; ahead of
    the eyes it stops. surfaces.py builds the same field in the material (band_field_shader), so the tufts sit on the
    edge the paint has."""
    sep = N.new('ShaderNodeSeparateXYZ'); N_ = N.new('ShaderNodeSeparateXYZ')
    L(pos.outputs[0], sep.inputs[0]); L(nrm.outputs[0], N_.inputs[0])
    noise = N.new('ShaderNodeTexNoise'); noise.noise_dimensions = '3D'
    noise.inputs['Scale'].default_value = BAND_NOISE_SCALE; noise.inputs['Detail'].default_value = 4.0; noise.inputs['Roughness'].default_value = 0.6
    L(pos.outputs[0], noise.inputs['Vector'])
    return band_formula(N, L, sep.outputs['Y'], N_.outputs['Z'], noise.outputs['Fac'], sep.outputs['X'])


BAND_NOISE_SCALE = 90.0
BAND_UP, BAND_RAG, BAND_SOFT = 0.40, 0.25, 0.06   # a broad, clean band (the user's look: it read as a bear)
BAND_SIDE = 0.030      # Blender |x|: the mantle stays on the back, off the legs and the lower flanks
BAND_FRONT = -0.150     # Blender y: the band stops ahead of the crown (rider frame z 0.150, behind the eyes)


def band_formula(N, L, y, nz, fac, x):
    """field = clamp over (nz + RAG (fac - 0.5) - UP), times the stops at the front and at the sides; shared by the node
    trees (the noise ragging the side's edge too)"""
    def m(op, a, b, clamp=False):
        n = N.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L(v, n.inputs[i])
        return n.outputs[0]
    rag = m('MULTIPLY', m('SUBTRACT', fac, 0.5), BAND_RAG)
    s = m('ADD', m('SUBTRACT', nz, BAND_UP), rag)
    up = m('ADD', m('MULTIPLY', s, 0.5 / BAND_SOFT), 0.5, clamp=True)
    front = m('ADD', m('MULTIPLY', m('SUBTRACT', y, BAND_FRONT), 1 / 0.012), 0.5, clamp=True)
    side = m('ADD', m('MULTIPLY', m('SUBTRACT', m('ADD', BAND_SIDE, m('MULTIPLY', rag, 0.03)), m('ABSOLUTE', x, 0.0)), 1 / 0.008), 0.5, clamp=True)
    return _mul(N, L, _mul(N, L, up, front).outputs[0], side)


def _mul(N, L, a, b):
    n = N.new('ShaderNodeMath'); n.operation = 'MULTIPLY'; n.use_clamp = True
    L(a, n.inputs[0]); L(b, n.inputs[1])
    return n


def tufts(col, light):
    t = light.copy(); t.data = light.data.copy(); t.name = t.data.name = 'badger_tufts'
    col.objects.link(t)
    md = t.modifiers.new('tufts', 'NODES'); md.node_group = tuft_nodes()
    apply_all(t)
    set_part(t, 'fur')
    log(f'tufts: {tri_count(t)} triangles')
    return t


# ---------------------------------------------------------------- the face, the claws
def face(col, base):
    parts = []
    for sx in (1, -1):
        c, n = on_surface(base, V(sx * EYE[0], EYE[1], EYE[2]), inset=EYE_R * 0.45)
        parts.append(sphere(col, f'eye_{"l" if sx > 0 else "r"}', c, EYE_R, 'eye'))
    # the teeth: two canines and four small incisors along the mouth's front, showing under the lip
    for sx in (1, -1):
        b, n = on_surface(base, V(sx * 0.0085, 0.0795, 0.171), inset=0.0012)
        parts.append(cone(col, f'canine_{sx}', b, b + Vector((0, -0.0012, -0.0052)), 0.0019, 'tooth'))
        for k in (0.0022, 0.0055):
            b, n = on_surface(base, V(sx * k, 0.0798, 0.1765), inset=0.0010)
            parts.append(cone(col, f'incisor_{sx}_{k}', b, b + Vector((0, -0.0006, -0.0030)), 0.0011, 'tooth', verts=5))
    return parts


def claws(col, base):
    parts = []
    for name in ('paw', 'foot'):
        p = Vector(JOINTS[name])
        for sx in (1, -1):
            for k in range(4):
                q = V(sx * (p.x + 0.002), p.y - 0.004, p.z + 0.006) + Vector((sx * (k - 1.5) * 0.0042, 0, 0))
                b, n = on_surface(base, q, inset=0.0008)
                tip = b + (n * 0.6 + Vector((0, -0.8, -0.6))).normalized() * 0.0075
                parts.append(cone(col, f'claw_{name}_{sx}_{k}', b, tip, 0.0013, 'claw', verts=5))
    return parts


# ---------------------------------------------------------------- the shape keys
def group_near(ob, name, points, near, far):
    """a vertex group whose weights fall from 1 within near of the points to 0 at far (vertex-weight-proximity)"""
    vg = ob.vertex_groups.new(name=name)
    vg.add(range(len(ob.data.vertices)), 0.0, 'REPLACE')
    me = bpy.data.meshes.new(name + '_targets'); me.from_pydata([Vector(p) for p in points], [], [])
    tgt = bpy.data.objects.new(name + '_targets', me); bpy.context.scene.collection.objects.link(tgt)
    md = ob.modifiers.new(name + '_weights', 'VERTEX_WEIGHT_PROXIMITY')
    md.vertex_group = name; md.target = tgt; md.proximity_mode = 'GEOMETRY'; md.proximity_geometry = {'VERTEX'}
    md.min_dist = far; md.max_dist = near; md.falloff_type = 'SMOOTH'
    activate(ob); bpy.ops.object.modifier_apply(modifier=md.name)
    bpy.data.objects.remove(tgt); bpy.data.meshes.remove(me)
    return vg


def hook_key(ob, key, group, pivot, matrix):
    """the shape key `key`: the group's vertices moved by matrix about pivot (a hook modifier applied as a shape key)"""
    emp = bpy.data.objects.new(key + '_hook', None); bpy.context.scene.collection.objects.link(emp)
    emp.location = pivot
    bpy.context.view_layer.update()
    md = ob.modifiers.new(key, 'HOOK'); md.object = emp; md.vertex_group = group; md.falloff_type = 'NONE'
    md.center = pivot
    md.matrix_inverse = emp.matrix_world.inverted()
    # the hook's deform is emp_now @ matrix_inverse, and matrix_inverse already holds T(-pivot) (review 1: subtracting
    # it again moved the keys 15-18 cm away)
    emp.matrix_world = Matrix.Translation(pivot) @ matrix
    bpy.context.view_layer.update()
    activate(ob)
    bpy.ops.object.modifier_apply_as_shapekey(modifier=md.name, keep_modifier=False)
    bpy.data.objects.remove(emp)


def shape_keys(ob):
    if not ob.data.shape_keys:
        ob.shape_key_add(name='Basis', from_mix=False)
    # blink: the eyes pressed flat into the head (scaled to 0.12 of their height about the eyes' centre)
    eyes = ob.vertex_groups.new(name='eyes')
    eyes.add([v.index for v in ob.data.vertices if ob.data.attributes['part'].data[v.index].value == 1.0], 1.0, 'REPLACE')
    eye_c = V(0, EYE[1], EYE[2])
    hook_key(ob, 'blink', 'eyes', eye_c, Matrix.Diagonal((1.0, 1.0, 0.12, 1.0)))
    # grin: the corners of the mouth drawn up and back
    group_near(ob, 'mouth', [V(sx * MOUTH[0], MOUTH[1], MOUTH[2]) for sx in (1, -1)], 0.003, 0.010)
    hook_key(ob, 'grin', 'mouth', V(0, MOUTH[1], MOUTH[2]), Matrix.Translation((0, 0.0035, 0.0030)))
    # ears_back: the ears laid back, turned 55 degrees about the line through their bases
    ear = JOINTS['ear']
    group_near(ob, 'ears', [V(sx * ear[0], ear[1] + 0.004, ear[2]) for sx in (1, -1)], 0.004, 0.013)
    hook_key(ob, 'ears_back', 'ears', V(0, ear[1] - 0.006, ear[2]), Matrix.Rotation(math.radians(-55), 4, 'X'))
    # shout: the lower jaw dropped 24 degrees about its hinge, the lower lip and the chin with it; the six teeth are the
    # upper teeth and stay (the jaw bone opens it the same way in the actions)
    group_near(ob, 'chin', [V(0, 0.0765, z) for z in (0.148, 0.158, 0.168)] + [V(sx * 0.008, 0.0775, 0.160) for sx in (1, -1)], 0.004, 0.009)
    hook_key(ob, 'shout', 'chin', V(0, JAW_HINGE[1], JAW_HINGE[2]), Matrix.Rotation(math.radians(24), 4, 'X'))


def run():
    col = fresh_collection('body')
    for t in ('badger_folds', 'badger_fur', 'badger_toes'):
        if bpy.data.textures.get(t): bpy.data.textures.remove(bpy.data.textures[t])
    base = base_mesh(col)
    detail_copy(col, base)
    lo = light_copy(col, base)
    tu = tufts(col, lo)
    small = face(col, base) + claws(col, base)
    # the detailed copy gets the same face and claws, so the bake sees them in place
    det = bpy.data.objects['badger_detail']
    det_small = []
    for o in small + [tu]:
        c = o.copy(); c.data = o.data.copy(); col.objects.link(c); det_small.append(c)
    det.hide_viewport = False
    join(det_small, det); det.hide_viewport = True
    join([tu] + small, lo)
    shape_keys(lo)
    for o in lo.data.polygons:
        o.use_smooth = True
    base.hide_render = True; base.hide_viewport = True
    head = bpy.data.objects.new('head', None); col.objects.link(head); head.location = V(*HEAD)
    head.empty_display_size = 0.01
    log(f'body: {tri_count(lo)} triangles in the light copy, {len(lo.data.vertices)} vertices, shape keys {[k.name for k in lo.data.shape_keys.key_blocks]}')


if __name__ == '__main__':
    run_alone(run)
