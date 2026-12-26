# 47 · trunks, vines and the ground (#609 stage 1), new to 47 and kept behind the tiger's path. Made with Blender 5.3.1:
#   blender --background --factory-startup --python tools/blender/47-tiger/forest.py   (this part alone; leaves.py first)
#
#   trunks: three, each a curve with a bevel that tapers up its height and four buttress roots (curves flaring out
#     from its foot), turned into one mesh, melted together by a voxel remesh, and barked by a displacement from
#     Blender's procedural textures (stretched up the trunk), all behind the tiger (deeper than its 1.6);
#   vines: curves hung across the top between points above the frame, with a bevel, and a few strands falling from
#     them;
#   the ground: a strip of forest floor under the tiger's paws (47's ground line at its depth), moss by a displacement,
#     fallen leaves and roots scattered on it by geometry nodes (the leaves are leaves.py's kinds, small and flat).
# Left for stage 3: the vines' swing (a cloth or rope simulation baked to a loop).
import bpy, math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, PAL, SEED, CROSS, TIGER_Z, halfH, halfW, log, fresh_collection, link, activate, apply_all, node_group, material, run_alone, tri_count, Nodes
from mathutils import Vector

ROOT_HALF = 0.83   # a root's reach from its centre, at most: its line runs (-0.8, 0, 0) to (0.8, 0.2, 0.05), 0.825 long each way

TRUNKS = [(-4.3, -1.2, 0.55), (3.7, -3.0, 0.7), (0.9, -4.4, 0.4)]     # three's x, z, radius at the foot


def dark_paint(name, base, glow=0.0):
    """near-black, its own colour mostly, the moon from above on top"""
    m = material(name); n = Nodes(m.node_tree)
    out = n.new('ShaderNodeOutputMaterial')
    tc = n.new('ShaderNodeTexCoord')
    noise = n.new('ShaderNodeTexNoise', noise_dimensions='3D'); noise.inputs['Scale'].default_value = 3.0
    n.L(tc.outputs['Object'], noise.inputs['Vector'])
    col = n.mix(noise.outputs['Fac'], tuple(c * 0.6 for c in base[:3]) + (1,), base)
    # no glow of its own unless asked: at 0.6 the trunks were a sixth of the jungle's darkest tenth at luma 12 (review
    # 1), at 0.3 still 28 % of it at 9.8, and at 0.1 a fifth of the drop's at 3.1 (review 3); the moon lights it
    paint = n.new('ShaderNodeEmission'); n.L(col, paint.inputs['Color']); paint.inputs['Strength'].default_value = glow
    lit = n.new('ShaderNodeBsdfPrincipled'); n.L(col, lit.inputs['Base Color']); lit.inputs['Roughness'].default_value = 0.85
    # no white sheen: the specular kept bark and floor at luma 1 in the drop's darkest tenth, whatever their colour
    # (review 3)
    lit.inputs['Specular IOR Level'].default_value = 0.0
    add = n.new('ShaderNodeAddShader'); n.L(paint.outputs[0], add.inputs[0]); n.L(lit.outputs[0], add.inputs[1])
    n.L(add.outputs[0], out.inputs['Surface'])
    return m


def curve_obj(col, name, pts, radius, taper=None, res=6):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = radius; cu.bevel_resolution = res; cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'
    if taper:
        for bp, r in zip(sp.bezier_points, taper): bp.radius = r
    return link(bpy.data.objects.new(name, cu), col)


def to_mesh(ob):
    activate(ob); bpy.ops.object.convert(target='MESH')
    return bpy.context.active_object


def trunk(col, k, x, z, r, rng, bark):
    hh = halfH(z); y0 = -hh - 0.6; y1 = hh + 1.0
    lean = rng.uniform(-0.4, 0.4)
    pts = [V(x + lean * t * t, y0 + (y1 - y0) * t, z) for t in (0, 0.33, 0.66, 1.0)]
    parts = [to_mesh(curve_obj(col, f'trunk_{k}', pts, r, taper=[1.0, 0.8, 0.7, 0.62]))]
    # buttress roots: curves from up the trunk flaring out to the ground, thin and tall
    for j in range(4):
        a = j * math.pi / 2 + rng.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), math.sin(a), 0))
        top = V(x, y0 + 2.2 * r + 1.2, z); foot = top + d * (r * 3.2) + Vector((0, 0, -(2.2 * r + 1.2)))
        mid = top + d * (r * 1.0) + Vector((0, 0, -1.0))
        parts.append(to_mesh(curve_obj(col, f'root_{k}_{j}', [top, mid, foot], r * 0.35, taper=[1.0, 0.8, 0.35])))
    activate(parts[0])
    for p in parts[1:]: p.select_set(True)
    bpy.ops.object.join()
    ob = parts[0]
    rm = ob.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.05
    tex = bpy.data.textures.get('bark') or bpy.data.textures.new('bark', 'DISTORTED_NOISE')
    tex.noise_scale = 0.25; tex.distortion = 2.0
    dp = ob.modifiers.new('bark', 'DISPLACE'); dp.texture = tex; dp.strength = 0.08; dp.texture_coords = 'GLOBAL'
    sm = ob.modifiers.new('smooth', 'SMOOTH'); sm.factor = 0.5; sm.iterations = 2
    apply_all(ob)
    for p in ob.data.polygons: p.use_smooth = True
    ob.data.materials.append(bark)
    return ob


def vines(col, rng, mat):
    out = []
    # all behind the tiger's path (its far side at 1.6 - 0.27 = 1.33; the vines swing 0.3 either way): review 1 found the
    # third at 2.2, in front of it
    for k, (z, sag) in enumerate([(0.6, 0.45), (-0.8, 0.35), (-2.2, 0.55)]):
        hh, hw = halfH(z), halfW(z)
        xa, xb = -hw * rng.uniform(0.9, 1.2), hw * rng.uniform(0.3, 1.1)
        ya = hh * 1.1
        pts = [V(xa + (xb - xa) * t, ya - hh * sag * 4 * t * (1 - t) + 0.08 * math.sin(9 * t), z + 0.3 * math.sin(3 * t)) for t in [i / 8 for i in range(9)]]
        ob = to_mesh(curve_obj(col, f'vine_{k}', pts, 0.045 + 0.015 * k, res=3))
        ob.data.materials.append(mat); out.append(ob)
        # strands falling from the vine
        for j in range(3):
            t = rng.uniform(0.15, 0.85); p = pts[int(t * 8)]
            ln = rng.uniform(0.8, 2.2)
            s = to_mesh(curve_obj(col, f'strand_{k}_{j}', [p, p + Vector((0.05, 0.0, -ln * 0.5)), p + Vector((0.12, 0.0, -ln))], 0.03, taper=[1, 0.8, 0.5], res=2))
            s.data.materials.append(mat); out.append(s)
    return out


def ground(col, mat):
    """the forest floor under the tiger: a strip along its ground line, mossed, with fallen leaves and roots on it"""
    z0 = TIGER_Z['DROP']; y = CROSS['GROUND']
    me = bpy.data.meshes.new('ground'); ob = link(bpy.data.objects.new('ground', me), col)
    g = node_group('ground_scatter')
    g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    n = Nodes(g); gout = n.new('NodeGroupOutput')
    grid = n.new('GeometryNodeMeshGrid')
    grid.inputs['Size X'].default_value = 2 * halfW(z0) + 4; grid.inputs['Size Y'].default_value = 3.3
    grid.inputs['Vertices X'].default_value = 300; grid.inputs['Vertices Y'].default_value = 66
    # the strip from under the near paws (three's z 1.9) back to -1.4: its near edge never in front of the tiger (review
    # 1); its local y is 1.6 - three's z
    gtr = n.new('GeometryNodeTransform'); gtr.inputs['Translation'].default_value = (0, 1.35, 0)
    n.L(grid.outputs['Mesh'], gtr.inputs['Geometry'])
    # moss: the strip's height from noise
    pos = n.new('GeometryNodeInputPosition').outputs[0]
    moss = n.new('ShaderNodeTexNoise', noise_dimensions='3D'); moss.inputs['Scale'].default_value = 2.5; moss.inputs['Detail'].default_value = 6.0
    n.L(pos, moss.inputs['Vector'])
    sp = n.new('GeometryNodeSetPosition'); n.L(gtr.outputs[0], sp.inputs['Geometry'])
    # moss only dips below the ground line, so nothing on the strip rises over a paw
    n.L(n.combine(0.0, 0.0, n.op('MINIMUM', n.op('MULTIPLY', n.op('SUBTRACT', moss.outputs['Fac'], 0.5), 0.25), 0.0)), sp.inputs['Offset'])
    # fallen leaves and roots only behind the far paws (three's z under 1.2), so none stands in front of the tiger
    gy = n.xyz(n.new('GeometryNodeInputPosition').outputs[0])[1]
    behind = n.op('GREATER_THAN', gy, 0.4)
    # fallen leaves: leaves.py's round and banana kinds, small, flat on the ground, turned at random
    pts = n.new('GeometryNodeDistributePointsOnFaces', distribute_method='RANDOM')
    pts.inputs['Density'].default_value = 0.8; pts.inputs['Seed'].default_value = SEED + 5
    n.L(sp.outputs[0], pts.inputs['Mesh']); n.L(behind, pts.inputs['Selection'])
    kinds = n.new('GeometryNodeCollectionInfo'); kinds.inputs['Separate Children'].default_value = True; kinds.inputs['Reset Children'].default_value = True
    kinds.inputs['Collection'].default_value = bpy.data.collections['leaf_kinds']
    inst = n.new('GeometryNodeInstanceOnPoints'); inst.inputs['Pick Instance'].default_value = True
    n.L(pts.outputs['Points'], inst.inputs['Points']); n.L(kinds.outputs[0], inst.inputs['Instance'])
    rot = n.new('FunctionNodeRandomValue', data_type='FLOAT_VECTOR')
    rot.inputs['Min'].default_value = (1.35, -0.2, 0.0); rot.inputs['Max'].default_value = (1.8, 0.2, 6.28); rot.inputs['Seed'].default_value = SEED + 6
    eul = n.new('FunctionNodeEulerToRotation'); n.L(rot.outputs['Value'], eul.inputs[0]); n.L(eul.outputs[0], inst.inputs['Rotation'])
    sc = n.new('FunctionNodeRandomValue', data_type='FLOAT'); sc.inputs['Min'].default_value = 0.25; sc.inputs['Max'].default_value = 0.5; sc.inputs['Seed'].default_value = SEED + 7
    n.L(sc.outputs['Value'], inst.inputs['Scale'])
    real = n.new('GeometryNodeRealizeInstances'); n.L(inst.outputs[0], real.inputs[0])
    # roots: curve lines across the strip, a bevel by curve to mesh
    rpts = n.new('GeometryNodeDistributePointsOnFaces', distribute_method='RANDOM')
    # a root turns any way about its centre and reaches ROOT_HALF from it, so its centre keeps that much further back
    # than the leaves' line, and both its ends stay behind the far paws too (review 2)
    root_behind = n.op('GREATER_THAN', gy, 0.4 + ROOT_HALF)
    rpts.inputs['Density'].default_value = 0.35; rpts.inputs['Seed'].default_value = SEED + 8; n.L(sp.outputs[0], rpts.inputs['Mesh']); n.L(root_behind, rpts.inputs['Selection'])
    line = n.new('GeometryNodeCurvePrimitiveLine'); line.inputs['Start'].default_value = (-0.8, 0, 0); line.inputs['End'].default_value = (0.8, 0.2, 0.05)   # |end| <= ROOT_HALF
    rs = n.new('GeometryNodeResampleCurve'); rs.inputs['Count'].default_value = 8; n.L(line.outputs[0], rs.inputs['Curve'])
    rinst = n.new('GeometryNodeInstanceOnPoints'); n.L(rpts.outputs['Points'], rinst.inputs['Points']); n.L(rs.outputs[0], rinst.inputs['Instance'])
    rrot = n.new('FunctionNodeRandomValue', data_type='FLOAT_VECTOR'); rrot.inputs['Min'].default_value = (0, 0, 0); rrot.inputs['Max'].default_value = (0, 0, 6.28)
    rrot.inputs['Seed'].default_value = SEED + 9
    e2 = n.new('FunctionNodeEulerToRotation'); n.L(rrot.outputs['Value'], e2.inputs[0]); n.L(e2.outputs[0], rinst.inputs['Rotation'])
    rreal = n.new('GeometryNodeRealizeInstances'); n.L(rinst.outputs[0], rreal.inputs[0])
    prof = n.new('GeometryNodeCurvePrimitiveCircle', mode='RADIUS'); prof.inputs['Radius'].default_value = 0.05; prof.inputs['Resolution'].default_value = 6
    c2m = n.new('GeometryNodeCurveToMesh'); n.L(rreal.outputs[0], c2m.inputs['Curve']); n.L(prof.outputs['Curve'], c2m.inputs['Profile Curve'])
    j = n.new('GeometryNodeJoinGeometry'); n.L(sp.outputs[0], j.inputs[0]); n.L(c2m.outputs[0], j.inputs[0])
    setm = n.new('GeometryNodeSetMaterial'); setm.inputs['Material'].default_value = mat
    n.L(j.outputs[0], setm.inputs['Geometry'])
    j2 = n.new('GeometryNodeJoinGeometry'); n.L(setm.outputs[0], j2.inputs[0]); n.L(real.outputs[0], j2.inputs[0])
    n.L(j2.outputs[0], gout.inputs[0])
    md = ob.modifiers.new('scatter', 'NODES'); md.node_group = g
    apply_all(ob)
    ob.location = V(0, y, z0)
    ob.color = (0.25, 0.0, 0.1, 0.5)   # the fallen leaves' tone, russet, light and moon side (leaf_paint reads them)
    return ob


def run():
    col = fresh_collection('forest')
    rng = random.Random(SEED)
    bark = dark_paint('bark_paint', (0.014, 0.016, 0.012, 1.0))
    vine = dark_paint('vine_paint', tuple(c * 0.5 for c in PAL['g0'][:3]) + (1.0,))
    floor = dark_paint('floor_paint', tuple(c * 0.15 for c in PAL['g0'][:3]) + (1.0,))   # look round 3: darker, it read as a pale ledge
    for k, (x, z, r) in enumerate(TRUNKS):
        ob = trunk(col, k, x, z, r, rng, bark)
        log(f'trunk {k}: {tri_count(ob)} triangles')
    vines(col, rng, vine)
    gr = ground(col, floor)
    log(f'ground: {tri_count(gr)} triangles; forest {len(col.objects)} objects')


if __name__ == '__main__':
    run_alone(run)
