# 47 · the tiger's body (#609 stage 1), made by Blender's own shape tools. Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/tiger.py     (this part alone)
#   blender --background --factory-startup --python tools/blender/47-tiger/build.py     (every part, in order)
#
# Nothing organic is placed vertex by vertex. The script places metaballs (ellipsoids and chains of capsules), and
# Blender makes the rest: the metaballs' field melts them into one skin, Blender turns it into a mesh, and a voxel
# remesh and a smoothing make one closed surface. Tufts of fur where the outline needs them (the cheek ruff, the chin,
# the belly, the elbows, the tail's tip) are scattered by geometry nodes, a cone on each point, turned along the
# surface and swept back, and made real as mesh; each tuft is at least 0.03 units wide at its base (4 pixels at
# 960x540; thinner ones turn to speckle, the badger's stage 3 strip). The eyes and the nose are Blender primitives put
# on the surface by its own closest-point query, the eyes set in under the skin, so its edge is their lid.
#
# Stage 1 has no rig (that is stage 2), so each held pose is its own body: the legs, the shoulder blade's roll, the
# bob, the nod and the tail's swing come from 47's poseOf at the still's phase (common.pose_of), the head is turned
# to the room by the still's turn, and the metaballs are placed there. The mirror modifier the brief names is left
# out for that reason: a walking pose is not symmetric, so both sides' blobs are listed.
#
# Objects in the collection `tiger`: tiger_drop and tiger_look (47's held drop and look), each in the tiger's own
# units (common.T: x ahead, z up, -y its near side), its paws on z = 0. A `part` attribute marks fur 0, eye 1,
# nose 2 for stripes.py; `eye_dir` holds each eye's own axis for the iris.
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import T, PHASES, SEED, pose_of, log, fresh_collection, link, activate, apply_all, node_group, run_alone, tri_count, Nodes
from mathutils import Vector, Matrix

PART = {'fur': 0.0, 'eye': 1.0, 'nose': 2.0}
MB_K = 0.575            # an element alone reaches its surface at 0.575 of its radius (stiffness 2, threshold 0.6)
HEAD_SCALE = 1.35       # 47's head is drawn 1.35 times its own sketch; the head's numbers below are already scaled
HEAD_BIG = 1.1          # and the Blender head a tenth bigger again (round 2: in the round it read small beside the body)
SIDE = 0.2              # the legs' side offset from the middle (tiger units)
TUFT_R, TUFT_FLAT = (0.04, 0.022), 0.75   # a tuft's radius at its base and tip, and how flat it is (thickness / width)
VOXEL = 0.011           # the remesh: about 1.5 px at 960x540 on the drop (140 px a unit x 1.35)

# the head about its centre, in its own frame (f ahead, u up, s towards its right/near side), already at HEAD_SCALE.
# Broad and square in front, a flat brow, the cheek ruff standing out either side, small round ears set wide.
HEAD = [
    ('skull', (-0.05, 0.03, 0.0), (0.32, 0.27, 0.3)),
    ('brow', (0.12, 0.13, 0.0), (0.24, 0.11, 0.29)),
    ('muzzle', (0.33, -0.07, 0.0), (0.21, 0.15, 0.25)),
    ('nose_bridge', (0.46, -0.03, 0.0), (0.1, 0.12, 0.18)),
    ('jaw', (0.22, -0.2, 0.0), (0.2, 0.11, 0.2)),
    ('ruff_r', (-0.12, -0.11, 0.3), (0.2, 0.22, 0.22)),
    ('ruff_l', (-0.12, -0.11, -0.3), (0.2, 0.22, 0.22)),
    ('ear_r', (-0.18, 0.36, 0.24), (0.07, 0.11, 0.11)),
    ('ear_l', (-0.18, 0.36, -0.24), (0.07, 0.11, 0.11)),
]
EYE = (0.27, 0.08, 0.15)     # the right eye's centre (head frame), before it is put on the surface
EYE_R = 0.058
NOSE = (0.57, -0.01, 0.0)
CHEEKS = [(-0.18, -0.2, 0.36), (-0.18, -0.2, -0.36)]    # where the ruff's tufts grow (head frame)
CHIN = (0.18, -0.33, 0.0)
EAR_BACK = [(-0.25, 0.38, 0.23), (-0.25, 0.38, -0.23)]   # the white spot behind each ear (stripes.py)


def head_frame(pose, turn):
    """the head's centre and a function from its frame to the tiger's units: turned about the up axis towards the
    room by 90 degrees x turn (47's look), and nodding with the walk"""
    hc = (1.2, 0.9 + pose['nod'] + pose['bob'])
    th = math.radians(90 * turn)
    def to_tiger(f, u, s):
        f, u, s = f * HEAD_BIG, u * HEAD_BIG, s * HEAD_BIG
        return T(hc[0] + f * math.cos(th) - s * math.sin(th) + 0.05 * turn, hc[1] + u + 0.03 * turn,
                 f * math.sin(th) + s * math.cos(th))
    return to_tiger, th


def metaballs(col, name, pose, turn):
    mb = bpy.data.metaballs.new(name + '_blobs')
    mb.resolution = mb.render_resolution = 0.02; mb.threshold = 0.6
    ob = link(bpy.data.objects.new(name + '_blobs', mb), col)

    def ellipsoid(c, half, rot=None):
        e = mb.elements.new(type='ELLIPSOID'); r = max(half)
        e.co = c; e.radius = r / MB_K; e.stiffness = 2.0
        hx, hy, hz = half       # along Blender's x, y, z (before rot)
        e.size_x, e.size_y, e.size_z = hx / r, hy / r, hz / r
        if rot is not None: e.rotation = rot

    def capsule(a, b, rad):
        e = mb.elements.new(type='CAPSULE')
        e.co = (a + b) / 2; e.radius = rad / MB_K; e.stiffness = 2.0
        e.size_x = max((b - a).length / 2, 1e-4)
        e.rotation = (b - a).to_track_quat('X', 'Z')

    def chain(pts, radii, steps=3):
        """capsules along a path whose radius changes (a metaball capsule has one radius), as short pieces"""
        for i in range(len(pts) - 1):
            for k in range(steps):
                t0, t1 = k / steps, (k + 1) / steps
                a = pts[i].lerp(pts[i + 1], t0); b = pts[i].lerp(pts[i + 1], t1)
                capsule(a, b, radii[i] + (radii[i + 1] - radii[i]) * (t0 + t1) / 2)

    bob, roll = pose['bob'], pose['roll']
    # the body after 47's: torso, the deep forequarters, the rump, the belly's sag and the loose skin under it, the
    # shoulder blades over the spine (the near one rolling up over its planted foreleg), the neck
    # (the metaballs' fields add where they overlap, so each blob is smaller than 47's flat shape it stands for)
    ellipsoid(T(-0.02, 1.0 + bob), (0.78, 0.25, 0.23))
    ellipsoid(T(0.5, 0.95 + bob), (0.38, 0.26, 0.28))
    ellipsoid(T(-0.6, 1.0 + bob), (0.34, 0.26, 0.26))
    ellipsoid(T(-0.1, 0.86 + bob), (0.5, 0.18, 0.13))
    for w, up in ((0.15, 0.05 * roll), (-0.15, 0.0)):
        ellipsoid(T(0.46, 1.2 + bob + up, w), (0.22, 0.12, 0.11))
    to_head, th = head_frame(pose, turn)
    capsule(T(0.62, 1.04 + bob), to_head(-0.25, 0.0, 0.0), 0.25)
    for _, c, half in HEAD:
        # each head blob turned with the head (its axes f, u, s -> Blender's x, z, -y, then yawed)
        rot = Matrix.Rotation(-th, 4, 'Z').to_quaternion()
        ellipsoid(to_head(*c), (half[0] * HEAD_BIG, half[2] * HEAD_BIG, half[1] * HEAD_BIG), rot)
    # the tail: thick, hanging low in an arc, the end turned up, swinging with the walk (47's points), a little out
    # to the side as it swings
    sw = pose['tail']
    tail = [T(-0.88, 1.06 + bob), T(-1.2, 0.92 - 0.04 * sw + bob, 0.04 * sw), T(-1.42 - 0.04 * sw, 0.66, 0.1 * sw),
            T(-1.54 - 0.08 * sw, 0.4, 0.15 * sw), T(-1.53 - 0.11 * sw, 0.24, 0.18 * sw), T(-1.44 - 0.13 * sw, 0.17, 0.2 * sw)]
    chain(tail, [0.085, 0.07, 0.062, 0.058, 0.058, 0.06])
    # the legs from the pose: hip, joint, wrist, then a broad paw turned by its flick; the hind legs with a heavy thigh
    for L in pose['legs']:
        w = SIDE if L['near'] else -SIDE
        fore = L['name'].startswith('fore')
        h, k, p = L['hip'], L['knee'], L['paw']
        wr = (p[0], p[1] + 0.07)
        r0, r1, r2 = (0.2, 0.14, 0.125) if fore else (0.24, 0.12, 0.1)
        chain([T(h[0], h[1], w), T(k[0], k[1], w), T(wr[0], wr[1], w)], [r0, r1, r2])
        if not fore:
            ellipsoid(T(h[0] + 0.02, h[1] - 0.12, w * 1.05), (0.28, 0.22, 0.3))
        else:
            ellipsoid(T(h[0] - 0.02, h[1] - 0.08, w * 1.1), (0.22, 0.17, 0.26))
        a = L['pawA']; tip = (wr[0] + math.cos(a) * 0.17, wr[1] + math.sin(a) * 0.17)
        ellipsoid(T((wr[0] + tip[0]) / 2, (wr[1] + tip[1]) / 2 - 0.025, w), (0.12, 0.075, 0.08),
                  Matrix.Rotation(a, 4, 'Y').inverted().to_quaternion())
    return ob


def body_mesh(col, name, pose, turn):
    blobs = metaballs(col, name, pose, turn)
    activate(blobs)
    bpy.ops.object.convert(target='MESH')
    body = bpy.context.active_object
    body.name = body.data.name = name
    rm = body.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = VOXEL; rm.adaptivity = 0.0
    sm = body.modifiers.new('smooth', 'SMOOTH'); sm.factor = 0.6; sm.iterations = 8
    apply_all(body)
    set_attr(body, 'part', PART['fur'])
    return body


def set_attr(ob, name, value):
    a = ob.data.attributes.get(name) or ob.data.attributes.new(name, 'FLOAT', 'POINT')
    a.data.foreach_set('value', [value] * len(ob.data.vertices))


def on_surface(body, p, inset=0.0):
    ok, loc, nrm, _ = body.closest_point_on_mesh(Vector(p))
    return loc - nrm * inset, nrm


def sphere(col, name, centre, r, axis, part, seg=24, rings=14):
    """a UV sphere turned so its +z is `axis`; `eye_dir` stores each vertex's direction from its centre in the sphere's
    own frame (its z the axis), which joining it to the body does not change"""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=centre,
                                         rotation=axis.to_track_quat('Z', 'Y').to_euler())
    ob = bpy.context.active_object; ob.name = name
    for c in ob.users_collection: c.objects.unlink(ob)
    col.objects.link(ob)
    set_attr(ob, 'part', PART[part])
    d = ob.data.attributes.new('eye_dir', 'FLOAT_VECTOR', 'POINT')
    d.data.foreach_set('vector', [c for v in ob.data.vertices for c in v.co.normalized()])
    return ob


# ---------------------------------------------------------------- the tufts (geometry nodes)
def tuft_nodes(to_head, pose):
    """points on the faces where the outline needs fur, a cone on each along the surface, swept back and down"""
    g = node_group('tiger_tufts')
    g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    n = Nodes(g)
    gin = n.new('NodeGroupInput'); gout = n.new('NodeGroupOutput')
    pos = n.new('GeometryNodeInputPosition').outputs[0]
    nrm = n.new('GeometryNodeInputNormal').outputs[0]

    def near(points, radius):
        acc = None
        for p in points:
            d = n.vop('DISTANCE', pos, tuple(p))
            w = n.op('SUBTRACT', 1.0, n.op('DIVIDE', d, radius), clamp=True)
            acc = w if acc is None else n.op('MAXIMUM', acc, w)
        return acc

    px, py, pz = n.xyz(pos); nx, ny, nz = n.xyz(nrm)
    # the belly's fringe: facing down, under the body between the legs
    belly = n.op('MULTIPLY', n.maprange(nz, -0.35, -0.75), n.op('MULTIPLY', n.maprange(px, -0.85, -0.6), n.maprange(px, 0.55, 0.3)))
    belly = n.op('MULTIPLY', belly, n.op('MULTIPLY', n.maprange(pz, 0.85, 0.7), n.maprange(pz, 0.45, 0.55)))
    ruff = n.op('MULTIPLY', near([to_head(*c) for c in CHEEKS], 0.26), 2.2)
    chin = near([to_head(*CHIN)], 0.12)
    fore = [L for L in pose['legs'] if L['name'].startswith('fore')]
    elbows = near([T(L['hip'][0] - 0.12, L['hip'][1] - 0.3, 0.2 if L['near'] else -0.2) for L in fore], 0.13)
    tail_tip = near([T(-1.47 - 0.13 * pose['tail'], 0.18, 0.2 * pose['tail'])], 0.14)
    want = n.op('MAXIMUM', n.op('MAXIMUM', n.op('MAXIMUM', belly, ruff), n.op('MAXIMUM', chin, elbows)), tail_tip)

    dist = n.new('GeometryNodeDistributePointsOnFaces', distribute_method='RANDOM')
    dist.inputs['Seed'].default_value = SEED
    n.L(gin.outputs[0], dist.inputs['Mesh'])
    # in RANDOM mode the density itself is the field (Density Factor belongs to Poisson: the badger's log, entry 1)
    n.L(n.op('MULTIPLY', want, 420.0), dist.inputs['Density'])
    # each tuft along the surface's normal, swept back and down: along the body (-x) on the body, along the head's own
    # backward axis on the ruff and the chin, so the turned head's ruff does not sweep across its cheek (review 1)
    head_back = to_head(-1, 0, 0) - to_head(0, 0, 0)
    near_head = n.op('MAXIMUM', ruff, chin)
    back = n.mix(near_head, (-0.9, 0.0, -0.5), tuple(0.9 * head_back.normalized() + Vector((0, 0, -0.5))), kind='VECTOR')
    sweep = n.vop('ADD', dist.outputs['Normal'], back)
    rnd = n.new('FunctionNodeRandomValue', data_type='FLOAT_VECTOR')
    rnd.inputs['Min'].default_value = (-0.35, -0.35, -0.25); rnd.inputs['Max'].default_value = (0.35, 0.35, 0.25)
    rnd.inputs['Seed'].default_value = SEED + 1
    jit = n.vop('ADD', sweep, rnd.outputs['Value'])
    align = n.new('FunctionNodeAlignRotationToVector', axis='Z'); n.L(jit, align.inputs['Vector'])
    size = n.new('FunctionNodeRandomValue', data_type='FLOAT')
    size.inputs['Min'].default_value = 1.0; size.inputs['Max'].default_value = 1.35; size.inputs['Seed'].default_value = SEED + 2
    cone = n.new('GeometryNodeMeshCone', fill_type='NGON')
    # a blunt flattened tuft (tiger units), at the smallest random scale (1.0): 0.08 x 0.06 at its base and
    # 0.044 x 0.033 at its tip, so it is 0.03 or more thick everywhere, the tip included (the brief's 4 px)
    cone.inputs['Vertices'].default_value = 8
    cone.inputs['Radius Bottom'].default_value = TUFT_R[0]; cone.inputs['Radius Top'].default_value = TUFT_R[1]
    cone.inputs['Depth'].default_value = 0.1
    tr = n.new('GeometryNodeTransform'); tr.inputs['Translation'].default_value = (0, 0, 0.035)
    tr.inputs['Scale'].default_value = (1.0, TUFT_FLAT, 1.0)
    n.L(cone.outputs['Mesh'], tr.inputs['Geometry'])
    inst = n.new('GeometryNodeInstanceOnPoints')
    n.L(dist.outputs['Points'], inst.inputs['Points']); n.L(tr.outputs[0], inst.inputs['Instance'])
    n.L(align.outputs['Rotation'], inst.inputs['Rotation']); n.L(size.outputs['Value'], inst.inputs['Scale'])
    real = n.new('GeometryNodeRealizeInstances'); n.L(inst.outputs[0], real.inputs[0])
    store = n.new('GeometryNodeStoreNamedAttribute', data_type='FLOAT', domain='POINT')
    store.inputs['Name'].default_value = 'tuft'; store.inputs['Value'].default_value = 1.0
    n.L(real.outputs[0], store.inputs['Geometry'])
    join = n.new('GeometryNodeJoinGeometry'); n.L(store.outputs[0], join.inputs[0]); n.L(gin.outputs[0], join.inputs[0])
    n.L(join.outputs[0], gout.inputs[0])
    return g


def join(objs, into):
    activate(into)
    for o in objs: o.select_set(True)
    bpy.ops.object.join()
    return into


def build(col, name, pose, turn):
    body = body_mesh(col, name, pose, turn)
    to_head, th = head_frame(pose, turn)
    md = body.modifiers.new('tufts', 'NODES'); md.node_group = tuft_nodes(to_head, pose)
    apply_all(body)
    parts = []
    # the eyes look along the head's forward axis, a little out to each side
    for s in (1, -1):
        c = to_head(EYE[0], EYE[1], s * EYE[2])
        loc, nrm = on_surface(body, c, inset=EYE_R * 0.5)
        fwd = (to_head(1, 0, 0) - to_head(0, 0, 0)).normalized()
        side = (to_head(0, 0, s) - to_head(0, 0, 0)).normalized()
        parts.append(sphere(col, f'{name}_eye_{s}', loc, EYE_R, (fwd + 0.35 * side).normalized(), 'eye'))
    loc, nrm = on_surface(body, to_head(*NOSE), inset=0.03)
    nose = sphere(col, f'{name}_nose', loc, 0.075, nrm, 'nose', seg=16, rings=10)
    nose.scale = (1.25, 1.0, 0.8); apply_scale(nose)
    parts.append(nose)
    join(parts, body)
    for p in body.data.polygons: p.use_smooth = True
    # where 47's head is, and which way it looks, for stripes.py (the face's marks, the ear spots, the ruff's white)
    body['head'] = [list(to_head(*c)) for c in [(0, 0, 0)] + CHEEKS + EAR_BACK + [CHIN, NOSE]]
    body['head_fwd'] = list((to_head(1, 0, 0) - to_head(0, 0, 0)).normalized())
    log(f'{name}: {tri_count(body)} triangles, {len(body.data.vertices)} vertices')
    return body


def apply_scale(ob):
    activate(ob); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)


def run():
    col = fresh_collection('tiger')
    for ph in ('drop', 'look'):
        t = PHASES[ph]['tiger']
        build(col, f'tiger_{ph}', pose_of(t['ph'], t['go']), t['turn'])


if __name__ == '__main__':
    run_alone(run)
