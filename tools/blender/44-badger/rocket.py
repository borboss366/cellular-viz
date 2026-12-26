# 44 · the rocket (#609 stage 1). Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/44-badger/rocket.py      (this part alone)
#
# A turned shape, so it starts as 44's does: the hull's profile (ROCKET.HULL, 44's maths) and the nose's, turned on
# a lathe by Blender's screw modifier. 44's measures hold: the axis through the origin along the rider's +z, the hull
# from -LEN/2 to the nose's tip at +LEN/2, its widest radius RADIUS, and the nozzle's mouth at -TAIL (nozzleOf: the
# flame and the trail start there). What Blender adds:
#   bevels that catch the light: the bevel modifier on the nozzle's rim; the fins' edges and the handles are curves
#   with a round bevel (Blender's curve bevel, not the modifier), the handles' ends closed by flat caps;
#   the fins, a 2D curve filled, extruded and bevelled by Blender's curve tools, then turned into mesh;
#   a nozzle with a rolled rim, turned;
#   portholes, a torus rim and a domed glass;
#   handles where the forepaws grip and pegs where the hind feet rest: curves with a round bevel;
#   rivets along the panel seams, scattered by geometry nodes (points round each seam, snapped onto the hull by a
#   proximity query, a small sphere on each), turned into mesh. The seams themselves are in the hull's material
#   (surfaces.py), baked into the normal map.
# One object `rocket`, rigid (never skinned), with four materials: `hull`, `accent` (the nose, the waist band, the
# fins: 44 sets its colour to the rail's at run time), `metal` (the nozzle, the rims, the handles), `port` (the glass).
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, ROCKET, log, fresh_collection, link, activate, apply_all, node_group, run_alone, tri_count
from mathutils import Vector, Matrix

L, RH = ROCKET['LEN'] / 2, ROCKET['RADIUS']
NOSE = [(0.040, 0.125), (0.030, 0.150), (0.018, 0.175), (0.006, 0.193), (0.0, L)]
NOSE_FROM = 0.1                       # where the accent nose starts along the axis (the hull's last profile point)
BAND = (-0.035, 0.018)                # the waist band: its centre along the axis and its width
NOZZLE = [(0.0, -0.200), (0.024, -0.200), (0.027, -0.205), (0.032, -0.214), (0.0365, -0.222), (0.0395, -0.225),
          (0.0372, -0.225), (0.0335, -0.219), (0.028, -0.212), (0.0, -0.208)]   # outer bell to the rim, back inside
FIN_ANGLES = [math.pi * 0.12, math.pi * 0.88, math.pi * 1.5]   # 44's: at the sides and below (the badger sits on top)
PORT = (0.004, 0.055)                 # the portholes: up off the axis, along it
GRIPS = [((0.040, 0.034, 0.088), (0.040, 0.034, 0.120)), ((0.050, 0.004, -0.030), (0.050, 0.004, -0.056))]
SEAMS = [-0.130, 0.010, 0.075]        # along the axis: the rings of rivets (the hull's panel seams, surfaces.py)
MATS = ['hull', 'accent', 'metal', 'port']


def lathe(col, name, profile, steps=48, mat=0):
    """profile [(radius, along)] turned about the rider's z axis (Blender's -y) by the screw modifier"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([V(r, 0.0, a) for r, a in profile], [(i, i + 1) for i in range(len(profile) - 1)], [])
    ob = link(bpy.data.objects.new(name, me), col)
    sc = ob.modifiers.new('lathe', 'SCREW'); sc.axis = 'Y'; sc.steps = sc.render_steps = steps; sc.angle = 2 * math.pi
    sc.use_merge_vertices = True; sc.merge_threshold = 1e-5; sc.use_normal_calculate = True
    ob['mat'] = mat
    return ob


def mats_on(ob, mats):
    ob.data.materials.clear()   # a mesh converted from a curve keeps the curve's empty slot (log entry 4)
    for m in MATS:
        ob.data.materials.append(mats[m])


def fin(col, k, ang):
    """the fin's outline (along the axis, out from it), 44's shape, as a filled, extruded, bevelled curve"""
    cu = bpy.data.curves.new(f'fin{k}', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    cu.extrude = 0.0035; cu.bevel_depth = 0.0014; cu.bevel_resolution = 2; cu.resolution_u = 8
    sp = cu.splines.new('BEZIER')
    # (along, out): root front, root back, swept tip, tip's inner corner; the edges curved as 44's quadratic curves
    pts = [(-L + 0.10, 0.0), (-L + 0.02, 0.0), (-L - 0.035, 0.075), (-L + 0.0, 0.065)]
    sp.bezier_points.add(len(pts) - 1)
    for bp, (a, o) in zip(sp.bezier_points, pts):
        bp.co = (a, o, 0); bp.handle_left_type = bp.handle_right_type = 'VECTOR'
    sp.use_cyclic_u = True
    # the curved edges: the trailing edge bows out, the leading edge bows in (44's control points)
    b = sp.bezier_points
    b[1].handle_right_type = b[2].handle_left_type = 'FREE'
    b[1].handle_right = (-L - 0.012, 0.025, 0); b[2].handle_left = (-L - 0.033, 0.055, 0)
    b[3].handle_right_type = b[0].handle_left_type = 'FREE'
    b[3].handle_right = (-L + 0.03, 0.045, 0); b[0].handle_left = (-L + 0.07, 0.018, 0)
    ob = link(bpy.data.objects.new(f'fin{k}', cu), col)
    # curve x = along the axis (the rider's +z, Blender's -y), curve y = out along the fin's direction, z = thickness
    r = V(math.cos(ang), math.sin(ang), 0.0); z = V(0, 0, 1)
    ob.matrix_world = Matrix.Translation(r * (RH - 0.012)) @ Matrix((tuple(z) + (0,), tuple(r) + (0,), tuple(z.cross(r)) + (0,), (0, 0, 0, 1))).transposed()
    activate(ob); bpy.ops.object.convert(target='MESH')
    ob = bpy.context.active_object; ob['mat'] = 1
    return ob


def tube(col, name, pts, radius, mat=2):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = radius; cu.bevel_resolution = 3
    cu.use_fill_caps = True; cu.resolution_u = 10
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
    ob = link(bpy.data.objects.new(name, cu), col)
    activate(ob); bpy.ops.object.convert(target='MESH')
    ob = bpy.context.active_object; ob['mat'] = mat
    return ob


def grips(col):
    out = []
    for i, (a, b) in enumerate(GRIPS):
        for sx in (1, -1):
            pa, pb = Vector(a), Vector(b)
            # from the hull's surface, out, along, and back in: a bar the paw closes round
            def hull_pt(p):
                d = math.hypot(p.x, p.y)
                return Vector((p.x / d * (RH - 0.003), p.y / d * (RH - 0.003), p.z))
            mid = (pa + pb) / 2
            pts = [V(sx * q.x, q.y, q.z) for q in (hull_pt(pa), pa, mid * 1.0 + Vector((0.004, 0.0, 0.0)), pb, hull_pt(pb))]
            out.append(tube(col, f'grip{i}{"l" if sx > 0 else "r"}', pts, 0.0026))
    return out


def ports(col):
    out = []
    for sx in (1, -1):
        c = V(sx * (RH - 0.001), PORT[0], PORT[1])
        rot = (0.0, sx * math.pi / 2, 0.0)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.019, minor_radius=0.0045, major_segments=32, minor_segments=8, location=c, rotation=rot)
        t = bpy.context.active_object; t.name = f'port_rim{sx}'; t['mat'] = 2
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.0175, location=V(sx * (RH - 0.006), PORT[0], PORT[1]), rotation=rot)
        g = bpy.context.active_object; g.name = f'port_glass{sx}'; g.scale = (1.0, 1.0, 0.45); g['mat'] = 3
        for o in (t, g):
            for c_ in o.users_collection: c_.objects.unlink(o)
            col.objects.link(o)
        out += [t, g]
    return out


def rivet_nodes():
    """rings of points round each seam, snapped onto the hull (proximity), a small sphere on each, realized"""
    g = node_group('rocket_rivets')
    g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N = g.nodes; Lk = g.links.new
    gin = N.new('NodeGroupInput'); gout = N.new('NodeGroupOutput')
    ring_join = N.new('GeometryNodeJoinGeometry')
    for a in SEAMS:
        c = N.new('GeometryNodeMeshCircle'); c.fill_type = 'NONE'
        c.inputs['Vertices'].default_value = 28; c.inputs['Radius'].default_value = RH + 0.01
        # the circle lies in Blender's xy plane: turned to stand across the axis (Blender's y), at its place along it
        tr = N.new('GeometryNodeTransform')
        tr.inputs['Translation'].default_value = V(0, 0, a); tr.inputs['Rotation'].default_value = (math.pi / 2, 0, 0)
        Lk(c.outputs['Mesh'], tr.inputs['Geometry']); Lk(tr.outputs[0], ring_join.inputs[0])
    pts = N.new('GeometryNodeMeshToPoints'); Lk(ring_join.outputs[0], pts.inputs['Mesh'])
    prox = N.new('GeometryNodeProximity'); prox.target_element = 'FACES'
    Lk(gin.outputs[0], prox.inputs[0])
    setp = N.new('GeometryNodeSetPosition'); Lk(pts.outputs[0], setp.inputs['Geometry']); Lk(prox.outputs['Position'], setp.inputs['Position'])
    ico = N.new('GeometryNodeMeshIcoSphere'); ico.inputs['Radius'].default_value = 0.0013; ico.inputs['Subdivisions'].default_value = 1
    inst = N.new('GeometryNodeInstanceOnPoints'); Lk(setp.outputs[0], inst.inputs['Points']); Lk(ico.outputs['Mesh'], inst.inputs['Instance'])
    real = N.new('GeometryNodeRealizeInstances'); Lk(inst.outputs[0], real.inputs[0])
    store = N.new('GeometryNodeStoreNamedAttribute'); store.data_type = 'FLOAT'; store.domain = 'POINT'
    store.inputs['Name'].default_value = 'small'; store.inputs['Value'].default_value = 1.0   # few texels (surfaces.py)
    Lk(real.outputs[0], store.inputs['Geometry'])
    j = N.new('GeometryNodeJoinGeometry'); Lk(gin.outputs[0], j.inputs[0]); Lk(store.outputs[0], j.inputs[0])
    Lk(j.outputs[0], gout.inputs[0])
    return g


def material_slots():
    """the four materials the rocket's faces take (surfaces.py makes their nodes; here they are named slots only)"""
    out = {}
    for m in MATS:
        out[m] = bpy.data.materials.get(m) or bpy.data.materials.new(m)
    return out


def run():
    col = fresh_collection('rocket')
    mats = material_slots()
    shell = lathe(col, 'hull', [(0.0, -0.2)] + list(ROCKET['HULL']) + NOSE, steps=48)
    sub = shell.modifiers.new('subdivision', 'SUBSURF'); sub.levels = sub.render_levels = 1
    apply_all(shell)
    # the rivets on the hull's panel seams
    md = shell.modifiers.new('rivets', 'NODES'); md.node_group = rivet_nodes()
    apply_all(shell)
    band = lathe(col, 'band', [(RH - 0.002, BAND[0] - BAND[1] / 2), (RH + 0.0025, BAND[0] - BAND[1] / 2 + 0.002),
                               (RH + 0.0032, BAND[0]), (RH + 0.0025, BAND[0] + BAND[1] / 2 - 0.002), (RH - 0.002, BAND[0] + BAND[1] / 2)], mat=1)
    nozzle = lathe(col, 'nozzle', NOZZLE, steps=40, mat=2)
    bv = nozzle.modifiers.new('rim', 'BEVEL'); bv.width = 0.0008; bv.segments = 2; bv.limit_method = 'ANGLE'
    parts = [band, nozzle] + [fin(col, k, a) for k, a in enumerate(FIN_ANGLES)] + ports(col) + grips(col)
    for o in [shell] + parts:
        if o.type == 'MESH':
            apply_all(o)
            mats_on(o, mats)
            for p in o.data.polygons:
                p.material_index = o.get('mat', 0)
                p.use_smooth = True
    # the nose takes the accent: the hull's faces ahead of the nose's start
    for p in shell.data.polygons:
        if -p.center.y > NOSE_FROM + 0.001:
            p.material_index = 1
    activate(shell)
    for o in parts:
        o.select_set(True)
    bpy.ops.object.join()
    rocket = bpy.context.active_object; rocket.name = rocket.data.name = 'rocket'
    # sharp where the parts meet at an angle, smooth across the turned surfaces
    activate(rocket); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    apply_all(rocket)
    log(f'rocket: {tri_count(rocket)} triangles, {len(rocket.data.vertices)} vertices')


if __name__ == '__main__':
    run_alone(run)
