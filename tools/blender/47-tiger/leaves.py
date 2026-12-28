# 47 · the leaves (#609 stage 1): six kinds grown by geometry nodes, two variants each, placed where 47 puts them.
# Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/leaves.py   (this part alone)
#
# Each kind is real mesh with a real outline, not a cut-out card. A geometry-nodes tree (`leaf_<kind>_<variant>`)
# draws the leaf's outline as one closed curve (a curve circle whose points are moved onto the outline: 47's own width
# profiles, so a leaf keeps 47's shape, u from stem 0 to tip 1 along the midrib, s across), with the cuts as part of
# that outline: the banana's tears from the edge, the monstera's slits, the fern's gaps between its leaflets, the fan
# palm's split fingers (drawn round the fan's centre); the monstera's holes by the midrib are small closed curves inside
# it. Fill Curve turns the curves into a mesh with real holes and clean edges (cuts deleted from a grid left stairs at
# 960x540: the first try), Subdivide Mesh gives it inner points, and the blade is cupped about the midrib, droops and
# curls at the tip (the fan pleated along each finger). A solidify modifier gives it its thickness. Variants differ by
# seed, cup, droop and curl.
# The kinds' meshes are in the collection `leaf_kinds` (not rendered); the leaves themselves, in `leaves`, are objects
# sharing those meshes, one per leaf of 47's layoutOf (common.layout_of, the same places, lengths, angles, tones and
# ranks), at the jungle's state (not parted); a leaf the density knob's middle does not show is not rendered. look.py
# parts them for the drop and the look. Each leaf's tone, russet, light and moon side ride in its object colour, which
# `leaf_paint` reads (Object Info).
# Left for later stages: the cloth simulation and its shape keys (stage 3), the baked maps (stage 2), the light copies.
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, PAL, KIND, ASPECT, SEED, layout_of, visible_at, log, fresh_collection, link, activate, node_group, material, run_alone, tri_count, Nodes
from mathutils import Matrix

# stage 4 (#656): a third of each kind, so the frame stops looking like one leaf copied many times. LEAF47_VARIANTS
# only for the page's study of the sheet's room (review 1 of #691: 1, 2 or 3 variants side by side)
VARIANTS = int(os.environ.get('LEAF47_VARIANTS', '3'))
# the tip rolled over towards the room (radians over the last 0.38 of the length), so the dark underside shows (review
# 1): one variant of each broad leaf
FOLD = {('banana', 1): 3.6, ('monstera', 1): 3.4, ('round', 1): 3.4}
FOLD_FROM = 0.62
# per kind and variant: cup (across), droop (back along its length), curl (the tip)
SHAPE = {
    'banana':   [(0.10, 0.10, 0.06), (0.16, 0.05, 0.12), (0.07, 0.16, 0.03)],
    'fan':      [(0.0, 0.06, 0.0), (0.0, 0.12, 0.0), (0.0, 0.03, 0.0)],
    'monstera': [(0.12, 0.08, 0.04), (0.08, 0.14, 0.08), (0.15, 0.04, 0.12)],
    'sword':    [(0.25, 0.12, 0.1), (0.25, 0.22, 0.18), (0.2, 0.06, 0.28)],
    'fern':     [(0.06, 0.15, 0.1), (0.1, 0.08, 0.16), (0.04, 0.2, 0.05)],
    'round':    [(0.18, 0.06, 0.03), (0.12, 0.1, 0.06), (0.22, 0.14, 0.1)],
}
OUTLINE_POINTS = 1000   # the outline's points (both edges): a notch 0.012 of the length wide still gets 6 of them
# the monstera's holes by the midrib (u along, s across as a share of the half-width, radius as a share of the length)
HOLES = {'monstera': [(0.38, 0.22, 0.022), (0.55, 0.25, 0.026), (0.72, 0.2, 0.02)]}
THICK = 0.01   # the blade's thickness, a share of the leaf's length
TRANSLUCENCY = 0.15   # the moon let through a leaf (leaf_paint); leaves.json gives it to the scene (stage 4, #656)


def width_profile(n, kind, u):
    """47's half-width profile w(u) (0..1 of the card's half width), as math nodes"""
    PI = math.pi
    def sinpow(arg, p, scale):
        sv = n.op('MAXIMUM', n.op('SINE', n.op('MULTIPLY', n.op('MINIMUM', n.op('MAXIMUM', arg, 0.0), 1.0), PI)), 0.0)
        return n.op('MULTIPLY', n.op('POWER', sv, p), scale)
    if kind == 'banana': w = sinpow(n.op('MULTIPLY', u, 1.03), 0.45, 0.95)
    elif kind == 'monstera': w = sinpow(n.op('DIVIDE', n.op('SUBTRACT', u, 0.1), 0.9), 0.6, 0.97)
    elif kind == 'sword': w = n.op('MULTIPLY', n.op('POWER', n.op('MAXIMUM', n.op('SUBTRACT', 1.0, u), 0.0), 0.7), 0.95)
    elif kind == 'fern': w = sinpow(u, 0.75, 0.95)
    else:   # round
        v = n.op('MINIMUM', n.op('MAXIMUM', n.op('DIVIDE', n.op('SUBTRACT', u, 0.12), 0.88), 0.0), 1.0)
        q = n.op('SUBTRACT', n.op('MULTIPLY', v, 2.0), 1.0)
        w = n.op('MULTIPLY', n.op('SQRT', n.op('MAXIMUM', n.op('SUBTRACT', 1.0, n.op('MULTIPLY', q, q)), 0.0)), n.op('SUBTRACT', 1.0, n.op('MULTIPLY', v, 0.25)))
    if kind != 'sword':   # a stalk under the blade
        w = n.op('MAXIMUM', w, n.op('MULTIPLY', 0.07, n.op('LESS_THAN', u, 0.16)))
    return w


def leaf_tree(kind, v):
    """the geometry-nodes tree for one kind and variant: the outline as one closed curve (its notches part of it) and
    the holes as small closed curves, filled into a mesh (Fill Curve), subdivided, then cupped, drooped and curled"""
    cup, droop, curl = SHAPE[kind][v]
    fold = FOLD.get((kind, v), 0.0)
    g = node_group(f'leaf_{kind}_{v}')
    g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    n = Nodes(g)
    gout = n.new('NodeGroupOutput')
    seed = SEED * 10 + KIND.index(kind) * 3 + v
    N = OUTLINE_POINTS
    circ = n.new('GeometryNodeCurvePrimitiveCircle', mode='RADIUS'); circ.inputs['Resolution'].default_value = N
    idx = n.new('GeometryNodeInputIndex').outputs[0]
    t = n.op('DIVIDE', idx, float(N))
    hw = ASPECT[KIND.index(kind)] / 2

    def noise_at(a, b, scale=7.0):
        nn = n.new('ShaderNodeTexNoise', noise_dimensions='3D'); nn.inputs['Scale'].default_value = scale
        n.L(n.combine(a, b, seed * 0.37), nn.inputs['Vector'])
        return n.op('SUBTRACT', nn.outputs['Fac'], 0.5)

    def pulse(q, half, soft):
        """1 where |q - 1/2| is under half, falling over soft (q a fract)"""
        return n.op('SUBTRACT', 1.0, n.maprange(n.op('ABSOLUTE', n.op('SUBTRACT', q, 0.5)), half, half + soft, interp='SMOOTHSTEP'))

    if kind == 'fan':
        # the stalk up the middle, out along the fan's right edge, round the fingers, in along its left edge, down
        def seg(a, b):
            return n.op('MULTIPLY', n.op('GREATER_THAN', t, a - 1e-6), n.op('LESS_THAN', t, b))
        def frac(a, b):
            return n.op('DIVIDE', n.op('SUBTRACT', t, a), b - a)
        TH = 1.25
        def r_out(th):
            # the fingers' outline in polar: the tip's curve, then down into the V between fingers (47's fw, inverted)
            k = n.op('MULTIPLY', n.op('DIVIDE', n.op('ADD', th, TH), 2 * TH), 11.0)
            f = n.op('ABSOLUTE', n.op('SUBTRACT', n.op('FRACT', k), 0.5))
            y = n.op('MINIMUM', n.op('MAXIMUM', n.op('DIVIDE', n.op('SUBTRACT', 0.5, f), 0.42), 0.0), 1.0)
            inv = n.op('SUBTRACT', 0.5, n.op('SINE', n.op('DIVIDE', n.op('ARCSINE', n.op('SUBTRACT', 1.0, n.op('MULTIPLY', y, 2.0))), 3.0)))
            gap = n.op('ADD', 0.3, n.op('MULTIPLY', inv, 0.7))
            tip = n.op('SUBTRACT', 1.0, n.op('MULTIPLY', n.op('MULTIPLY', f, f), 0.08))
            return n.op('MINIMUM', tip, gap), f
        R0 = 0.15
        def polar(r, th):
            return n.op('MULTIPLY', n.op('MULTIPLY', r, n.op('SINE', th)), 0.7), n.op('ADD', 0.3, n.op('MULTIPLY', n.op('MULTIPLY', r, n.op('COSINE', th)), 0.7))
        # pieces: [0, .03) stalk up right; [.03, .07) out at +TH; [.07, .93) round; [.93, .97) in at -TH; [.97, 1) down left
        sx1, sz1 = 0.022, n.op('MULTIPLY', frac(0.0, 0.03), 0.3)
        ro_p, _ = r_out(TH)
        r1 = n.op('ADD', R0, n.op('MULTIPLY', frac(0.03, 0.07), n.op('SUBTRACT', ro_p, R0)))
        x2, z2 = polar(r1, TH)
        th3 = n.op('SUBTRACT', TH, n.op('MULTIPLY', frac(0.07, 0.93), 2 * TH))
        r3, _ = r_out(th3)
        x3, z3 = polar(r3, th3)
        ro_m, _ = r_out(-TH)
        r4 = n.op('SUBTRACT', ro_m, n.op('MULTIPLY', frac(0.93, 0.97), n.op('SUBTRACT', ro_m, R0)))
        x4, z4 = polar(r4, -TH)
        sx5, sz5 = -0.022, n.op('MULTIPLY', n.op('SUBTRACT', 1.0, frac(0.97, 1.0)), 0.3)
        parts = [(seg(0, 0.03), sx1, sz1), (seg(0.03, 0.07), x2, z2), (seg(0.07, 0.93), x3, z3), (seg(0.93, 0.97), x4, z4), (seg(0.97, 1.01), sx5, sz5)]
        X = Z = None
        for m, px, pz in parts:
            ax = n.op('MULTIPLY', m, px); az = n.op('MULTIPLY', m, pz)
            X = ax if X is None else n.op('ADD', X, ax); Z = az if Z is None else n.op('ADD', Z, az)
        holes = []
    else:
        right = n.op('LESS_THAN', t, 0.5)
        s = n.op('SUBTRACT', n.op('MULTIPLY', right, 2.0), 1.0)
        u = n.mix(right, n.op('MULTIPLY', n.op('SUBTRACT', 1.0, t), 2.0), n.op('MULTIPLY', t, 2.0), kind='FLOAT')
        w = width_profile(n, kind, u)
        depth = None
        if kind == 'banana':
            # tears from the edge towards the midrib, a few on each side, each a thin notch 0.012 of the length wide
            q = n.op('FRACT', n.op('ADD', n.op('MULTIPLY', u, 9.0), n.op('MULTIPLY', noise_at(u, s, 3.0), 2.0)))
            deep = n.op('ADD', 0.45, n.op('MULTIPLY', noise_at(n.op('FLOOR', n.op('MULTIPLY', u, 9.0)), s, 5.0), 0.8))
            depth = n.op('MULTIPLY', n.op('MULTIPLY', pulse(q, 0.04, 0.015), n.op('SUBTRACT', 1.0, deep)), n.maprange(u, 0.18, 0.24))
        elif kind == 'monstera':
            # 47's slits, from the edge in to 0.38 of the half-width
            q = n.op('FRACT', n.op('MULTIPLY', u, 6.0))
            depth = n.op('MULTIPLY', n.op('MULTIPLY', pulse(q, 0.06, 0.03), 0.62), n.maprange(u, 0.2, 0.26))
        elif kind == 'fern':
            # 47's leaflets: the gaps between them down to the midrib's strip, their ends round
            q = n.op('FRACT', n.op('SUBTRACT', n.op('MULTIPLY', u, 15.0), 0.32))
            depth = n.op('MULTIPLY', n.op('MULTIPLY', pulse(q, 0.12, 0.08), 0.9), n.maprange(u, 0.06, 0.1))
        ww = w if depth is None else n.op('MULTIPLY', w, n.op('SUBTRACT', 1.0, depth))
        X = n.op('MULTIPLY', n.op('MULTIPLY', s, ww), hw)
        # the side parts slant towards the tip (47's slant of the slits and the leaflets)
        slant = {'monstera': 0.35, 'fern': 0.5}.get(kind, 0.0)
        Z = n.op('ADD', u, n.op('MULTIPLY', n.op('ABSOLUTE', X), slant)) if slant else u
        holes = HOLES.get(kind, [])
    sp = n.new('GeometryNodeSetPosition'); n.L(circ.outputs['Curve'], sp.inputs['Geometry']); n.L(n.combine(X, 0.0, Z), sp.inputs['Position'])
    # Fill Curve works in the curve's own XY plane: draw in XY, then turn upright
    sw = n.new('GeometryNodeSetPosition'); n.L(sp.outputs[0], sw.inputs['Geometry'])
    px_, py_, pz_ = n.xyz(n.new('GeometryNodeInputPosition').outputs[0])
    n.L(n.combine(px_, pz_, 0.0), sw.inputs['Position'])
    join = n.new('GeometryNodeJoinGeometry'); n.L(sw.outputs[0], join.inputs[0])
    import random
    rng = random.Random(seed)
    for (hu, hs, hr) in holes:
        for side in (1, -1):
            c = n.new('GeometryNodeCurvePrimitiveCircle', mode='RADIUS'); c.inputs['Resolution'].default_value = 24
            c.inputs['Radius'].default_value = hr * (0.8 + 0.4 * rng.random())
            tr = n.new('GeometryNodeTransform')
            tr.inputs['Translation'].default_value = (side * hs * hw + 0.01 * rng.random(), hu + 0.04 * (rng.random() - 0.5), 0)
            tr.inputs['Scale'].default_value = (0.7, 1.3, 1)
            n.L(c.outputs['Curve'], tr.inputs['Geometry']); n.L(tr.outputs[0], join.inputs[0])
    fill = n.new('GeometryNodeFillCurve'); n.L(join.outputs[0], fill.inputs['Curve'])
    fill.inputs['Mode'].default_value = 'Triangles'
    sub = n.new('GeometryNodeSubdivideMesh'); sub.inputs['Level'].default_value = 1
    n.L(fill.outputs[0], sub.inputs['Mesh'])
    # back upright (x across, z along), the width profile kept for the material, then bent
    pos = n.new('GeometryNodeInputPosition').outputs[0]
    qx, qy, _ = n.xyz(pos)
    lw = n.op('MAXIMUM', n.op('MULTIPLY', width_profile(n, kind, qy), hw), 0.004) if kind != 'fan' else n.op('ADD', 0.7, n.op('MULTIPLY', qx, 0.0))
    geo = sub.outputs['Mesh']
    for name, val in (('lu', qy), ('ls', n.op('DIVIDE', qx, lw)), ('lkind', float(KIND.index(kind))), ('lvar', float(v))):
        st = n.new('GeometryNodeStoreNamedAttribute', data_type='FLOAT', domain='POINT'); st.inputs['Name'].default_value = name
        n.L(geo, st.inputs['Geometry']); n.put(st.inputs['Value'], val); geo = st.outputs[0]
    if kind == 'fan':
        # pleats: each finger folded along its middle, deeper out towards the tips; the fan bowed back
        th = n.op('ARCTAN2', qx, n.op('SUBTRACT', qy, 0.3))
        r = n.op('DIVIDE', n.op('SQRT', n.op('ADD', n.op('MULTIPLY', qx, qx), n.op('MULTIPLY', n.op('SUBTRACT', qy, 0.3), n.op('SUBTRACT', qy, 0.3)))), 0.7)
        f = n.op('ABSOLUTE', n.op('SUBTRACT', n.op('FRACT', n.op('MULTIPLY', n.op('DIVIDE', n.op('ADD', th, 1.25), 2.5), 11.0)), 0.5))
        Y = n.op('ADD', n.op('MULTIPLY', n.op('MULTIPLY', n.op('SUBTRACT', f, 0.25), 0.07), n.maprange(r, 0.15, 0.4)), n.op('MULTIPLY', n.op('MULTIPLY', r, r), droop))
    else:
        Y = n.op('ADD', n.op('MULTIPLY', n.op('MULTIPLY', qx, qx), cup / max(hw, 0.05) * 4),
                 n.op('ADD', n.op('MULTIPLY', n.op('MULTIPLY', qy, qy), droop), n.op('MULTIPLY', n.maprange(qy, 0.7, 1.0, 0.0, 1.0, interp='SMOOTHSTEP'), curl)))
    Zf = qy
    if fold:
        # rolled at constant curvature from FOLD_FROM to the tip: an arc of `fold` radians, curling towards -y (the room)
        k = fold / (1 - FOLD_FROM)
        d = n.op('MAXIMUM', n.op('SUBTRACT', qy, FOLD_FROM), 0.0)
        Zf = n.op('ADD', n.op('MINIMUM', qy, FOLD_FROM), n.op('DIVIDE', n.op('SINE', n.op('MULTIPLY', d, k)), k))
        Y = n.op('SUBTRACT', Y, n.op('DIVIDE', n.op('SUBTRACT', 1.0, n.op('COSINE', n.op('MULTIPLY', d, k))), k))
    bend = n.new('GeometryNodeSetPosition'); n.L(geo, bend.inputs['Geometry']); n.L(n.combine(qx, Y, Zf), bend.inputs['Position'])
    shade = n.new('GeometryNodeSetShadeSmooth'); n.L(bend.outputs[0], shade.inputs['Geometry'])
    n.L(shade.outputs[0], gout.inputs[0])
    return g


def make_kind(col, kind, v):
    me = bpy.data.meshes.new(f'leaf_{kind}_{v}')
    ob = link(bpy.data.objects.new(f'leaf_{kind}_{v}', me), col)
    md = ob.modifiers.new('grow', 'NODES'); md.node_group = leaf_tree(kind, v)
    activate(ob); bpy.ops.object.modifier_apply(modifier=md.name)
    # the thickness, and which face is the blade's back: solidify weights its new shell into a vertex group; a shader
    # cannot read vertex groups, so the weights become the `under` attribute (1 on the back face). Whether the shell is
    # the back or the front is read from its normals on the blade's lower part (u < 0.6, never rolled): the front faces
    # the leaf's -y. (Review 1: a normal or Backfacing alone cannot tell, solidify's faces both face outward and a
    # rolled tip turns its back to the room.)
    ob.vertex_groups.new(name='shell')
    so = ob.modifiers.new('thickness', 'SOLIDIFY'); so.thickness = THICK; so.offset = 0.0
    so.shell_vertex_group = 'shell'; so.use_rim = True
    bpy.ops.object.modifier_apply(modifier=so.name)
    me = ob.data; g = ob.vertex_groups['shell'].index
    shell = [any(e.group == g and e.weight > 0.5 for e in vv.groups) for vv in me.vertices]
    lu = [0.0] * len(me.vertices); me.attributes['lu'].data.foreach_get('value', lu)
    ys = [vv.normal.y for vv, sh, u in zip(me.vertices, shell, lu) if sh and u < 0.6]
    shell_is_back = sum(ys) / max(len(ys), 1) > 0
    under = me.attributes.new('under', 'FLOAT', 'POINT')
    under.data.foreach_set('value', [1.0 if sh == shell_is_back else 0.0 for sh in shell])
    ob.vertex_groups.clear()
    ob['kind'] = KIND.index(kind)
    return ob


def leaf_paint():
    """the leaves' material: 47's painted greens (two tones either side of the midrib, the half facing the moon the
    lighter), a pale midrib and side veins, the moon on the upper outline, a dark underside, darker deeper in; mostly its
    own colour, with the moon from above as real light and shadow"""
    m = material('leaf_paint'); n = Nodes(m.node_tree)
    out = n.new('ShaderNodeOutputMaterial')
    def attr(name, kind='GEOMETRY'):
        return n.new('ShaderNodeAttribute', attribute_type=kind, attribute_name=name).outputs['Fac']
    lu, ls, kind = attr('lu'), attr('ls'), attr('lkind')
    # each leaf's own values ride in its object colour (tone, russet, light, moon side), which Object Info reads
    info = n.new('ShaderNodeObjectInfo')
    sep = n.new('ShaderNodeSeparateColor'); n.L(info.outputs['Color'], sep.inputs[0])
    tone, russet, light = sep.outputs[0], sep.outputs[1], sep.outputs[2]
    up = n.op('SUBTRACT', n.op('MULTIPLY', info.outputs['Alpha'], 2.0), 1.0)
    g = n.mix(tone, PAL['g1'], PAL['g2']); r = n.mix(tone, PAL['r1'], PAL['r0'])
    base = n.mix(russet, g, r)
    is_fern = n.op('MULTIPLY', n.op('COMPARE', kind, 4.0, 0.1), n.op('SUBTRACT', 1.0, russet))
    base = n.mix(is_fern, base, tuple(c * 1.15 for c in PAL['g2'][:3]) + (1.0,))
    facing = n.op('GREATER_THAN', n.op('MULTIPLY', ls, up), 0.0)
    col = n.mix(n.op('ADD', 0.4, n.op('MULTIPLY', facing, 0.72)), (0, 0, 0, 1), base)
    # the midrib and the side veins (not on the fan, nor the grass)
    rib = n.op('LESS_THAN', n.op('ABSOLUTE', ls), 0.07)
    vk = n.op('ABSOLUTE', n.op('SUBTRACT', n.op('FRACT', n.op('SUBTRACT', n.op('MULTIPLY', lu, 11.0), n.op('MULTIPLY', n.op('ABSOLUTE', ls), 1.6))), 0.5))
    vein = n.op('MULTIPLY', n.op('LESS_THAN', vk, 0.05), 0.35)
    veined = n.op('MULTIPLY', n.op('SUBTRACT', 1.0, n.op('COMPARE', kind, 1.0, 0.1)), n.op('SUBTRACT', 1.0, n.op('COMPARE', kind, 3.0, 0.1)))
    ribcol = n.mix(russet, tuple(c * 0.8 for c in PAL['rib'][:3]) + (1.0,), tuple(c * 1.1 for c in PAL['r0'][:3]) + (1.0,))
    col = n.mix(n.op('MULTIPLY', n.op('MAXIMUM', rib, vein), veined), col, ribcol)
    # the moon on the outline of the half facing it, past the stalk
    edge = n.op('MULTIPLY', n.op('GREATER_THAN', n.op('ABSOLUTE', ls), 0.86), n.op('MULTIPLY', facing, n.op('GREATER_THAN', lu, 0.12)))
    col = n.mix(n.op('MULTIPLY', edge, 0.8), col, tuple(c * 0.85 for c in PAL['moon'][:3]) + (1.0,))
    # stage 4 (#656): a few spots and dry edges, placed by the leaf's kind and variant (`lvar`), so each variant has its
    # own: spots darker and browner, in a few cells of a Voronoi on the blade; the dry edge, russet-brown, along parts of
    # the outline where a noise along the length is high (not on the fan's fingers nor the grass's narrow blade)
    lvar = attr('lvar')
    seedv = n.op('ADD', n.op('MULTIPLY', kind, 3.1), n.op('MULTIPLY', lvar, 1.7))
    vor = n.new('ShaderNodeTexVoronoi', voronoi_dimensions='3D'); vor.inputs['Scale'].default_value = 1.0
    n.L(n.combine(n.op('MULTIPLY', lu, 9.0), n.op('MULTIPLY', ls, 2.2), seedv), vor.inputs['Vector'])
    cellr = n.new('ShaderNodeSeparateColor'); n.L(vor.outputs['Color'], cellr.inputs[0])
    spot = n.op('MULTIPLY', n.op('LESS_THAN', vor.outputs['Distance'], 0.16), n.op('GREATER_THAN', cellr.outputs[0], 0.82))
    spot = n.op('MULTIPLY', spot, n.op('GREATER_THAN', lu, 0.2))
    col = n.mix(n.op('MULTIPLY', spot, 0.6), col, tuple(0.55 * a + 0.45 * b for a, b in zip(PAL['r1'][:3], PAL['g0'][:3])) + (1.0,))
    dn = n.new('ShaderNodeTexNoise', noise_dimensions='2D'); dn.inputs['Scale'].default_value = 5.0
    n.L(n.combine(n.op('MULTIPLY', lu, 1.0), seedv, 0.0), dn.inputs['Vector'])
    dry = n.op('MULTIPLY', n.op('GREATER_THAN', n.op('ABSOLUTE', ls), n.op('SUBTRACT', 0.9, n.op('MULTIPLY', n.op('SUBTRACT', dn.outputs['Fac'], 0.5), 0.5))),
               n.op('GREATER_THAN', dn.outputs['Fac'], 0.56))
    dry = n.op('MULTIPLY', dry, n.op('MULTIPLY', n.op('SUBTRACT', 1.0, n.op('COMPARE', kind, 1.0, 0.1)), n.op('SUBTRACT', 1.0, n.op('COMPARE', kind, 3.0, 0.1))))
    col = n.mix(n.op('MULTIPLY', dry, 0.75), col, tuple(0.8 * c for c in PAL['r0'][:3]) + (1.0,))
    # the underside dark; then darker deeper in (47's layer light)
    # the underside (make_kind marks it), three quarters darker
    under = attr('under')
    col = n.mix(n.op('MULTIPLY', under, 0.75), col, (0, 0, 0, 1))
    col = n.mix(light, (0, 0, 0, 1), col)
    paint = n.new('ShaderNodeEmission'); n.L(col, paint.inputs['Color']); paint.inputs['Strength'].default_value = 0.85
    lit = n.new('ShaderNodeBsdfPrincipled'); n.L(col, lit.inputs['Base Color']); lit.inputs['Roughness'].default_value = 0.55
    lit.inputs['Specular IOR Level'].default_value = 0.3
    tr = n.new('ShaderNodeBsdfTranslucent'); n.L(col, tr.inputs['Color'])
    mx = n.new('ShaderNodeMixShader'); mx.inputs['Fac'].default_value = TRANSLUCENCY; n.L(lit.outputs[0], mx.inputs[1]); n.L(tr.outputs[0], mx.inputs[2])
    add = n.new('ShaderNodeAddShader'); n.L(paint.outputs[0], add.inputs[0]); n.L(mx.outputs[0], add.inputs[1])
    n.L(add.outputs[0], out.inputs['Surface'])
    return m


def leaf_matrix(leaf, extra_ang=0.0, extra_x=0.0):
    """where 47 draws a leaf (its stem at x, y, z; turned by its angle in the frame) with a seeded turn about its own
    length and a tilt to or from the camera, so the blades are not all flat to the room"""
    a = leaf['ang'] + extra_ang
    turn = (((leaf['seed'] * 37) % 100) / 100 - 0.5) * 0.9
    tilt = (((leaf['seed'] * 61) % 100) / 100 - 0.5) * 0.6
    loc = V(leaf['x'] + extra_x, leaf['y'], leaf['z'])
    return (Matrix.Translation(loc) @ Matrix.Rotation(-a, 4, 'Y') @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(turn, 4, 'Z')
            @ Matrix.Scale(leaf['len'], 4))


def run():
    kinds_col = fresh_collection('leaf_kinds')
    kinds_col.hide_render = True
    paint = leaf_paint()
    meshes = {}
    for kind in KIND:
        for v in range(VARIANTS):
            ob = make_kind(kinds_col, kind, v)
            ob.data.materials.append(paint)
            ob.hide_render = True; ob.hide_viewport = True
            meshes[(KIND.index(kind), v)] = ob.data
            log(f'leaf {kind} {v}: {tri_count(ob)} triangles')
    col = fresh_collection('leaves')
    shown = 0
    for leaf in layout_of(1):
        v = leaf['seed'] % VARIANTS
        ob = link(bpy.data.objects.new(f'leaf_{leaf["layer"]}_{leaf["i"]:03d}', meshes[(leaf['kind'], v)]), col)
        ob.matrix_world = leaf_matrix(leaf)
        ob.color = (leaf['tone'], 1.0 if leaf['russet'] else 0.0, leaf['light'], (leaf['up'] + 1) / 2)
        for k in ('x', 'ang', 'part', 'layer', 'seed', 'kind'):
            ob[k] = float(leaf[k])
        ob.hide_render = not visible_at(leaf, 0.5)
        shown += not ob.hide_render
    log(f'leaves: {len(col.objects)} placed, {shown} shown at the density knob\'s middle')


if __name__ == '__main__':
    run_alone(run)
