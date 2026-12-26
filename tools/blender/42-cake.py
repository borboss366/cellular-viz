# 42 · Cake Three's cake, made in Blender (#609, its 26 Dec comment): the factory that runs before the show.
# Made with Blender 5.3.1 (Homebrew cask), headless:
#   blender --background --factory-startup --python tools/blender/42-cake.py
# writes experiments/assets/42/cake.glb and experiments/assets/42/cake.json beside it (the script's hash, Blender's
# version, the vertex count, the nodes, the texture sizes; qa/runner/test/cake42-glb.test.mjs checks it against the
# file). Blender's output is not promised to be byte-identical between versions, so nothing compares the .glb to a hash.
#
# The cake is 35's (the look in experiments/42-cake-three.mjs's header): beige buttercream, 16 piped rosettes round the
# rim, four strawberries, two fillings of jam between cream, on a dark plate. 42's measures, so 42's maths moves it
# unchanged: radius R = 1, height H = 0.9, the rounded top edge 0.07, the frosting's skin 0.045, the layers' heights.
# Everything here is made by this script: no outside model, texture or motion, no animation in the file.
#
# The file: 16 wedges as nodes wedge00..wedge15 (wedge j spans 42's pieceSpan(16, j): from -pi/2 + j pi/8, measured
# from +x towards +z in three's frame), each a closed mesh whose two cut faces show the layers; each rosette
# (rosette00..15) and strawberry (berry0..3) a child of the wedge it sits on (42's ownerOf); the plate its own node.
# What Blender adds over 42's code: frosting with a rounded (bevelled) top edge and a slightly uneven surface (one
# smooth field over the cake, so neighbouring wedges meet without a step), rosettes with sharp piped ridges, strawberries
# with seeds in dimples and a leaf cap, the jam bulging a little out of each cut face, the plate's edges bevelled by
# Blender's bevel modifier, and ambient occlusion baked by Cycles into one 1024 px texture (the soft shading in the folds),
# each wedge baked alone with its own decorations, so a cut face is not dark when the pieces part.
#
# Frames: the geometry is written in three's frame (y up); V() turns it into Blender's (z up), and the glTF exporter's
# +Y up turns it back, so a point (x, y, z) here is (x, y, z) in three.
import bpy, bmesh, hashlib, json, math, os, struct, sys, tempfile
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(REPO, 'experiments', 'assets', '42')

R, H, ROUND, SKIN = 1.0, 0.9, 0.07, 0.045
PHI0, W16 = -math.pi / 2, 2 * math.pi / 16
PLATE_R, BASE_Y = 1.9, 0.05
# the inside, bottom to top: [top y, kind] (42-cake-three.mjs's LAYERS); 'frost' is the cap above the last sponge
LAYERS = [(0.2, 'sponge'), (0.235, 'cream'), (0.32, 'jam'), (0.355, 'cream'), (0.52, 'sponge'), (0.555, 'cream'),
          (0.64, 'jam'), (0.675, 'cream'), (0.84, 'sponge')]
CAP_Y = 0.84
HEX = {'frost': '#d9b88f', 'sponge': '#f2deb4', 'cream': '#fff4e4', 'jam': '#c8102e', 'berry': '#d90a1f',
       'seed': '#e8c050', 'leaf': '#3f7a2a', 'plate': '#3b2a35'}
ROUGH = {'frost': 0.62, 'sponge': 0.85, 'cream': 0.8, 'jam': 0.25, 'berry': 0.32, 'seed': 0.5, 'leaf': 0.6, 'plate': 0.28}
TEX = 1024


def V(x, y, z):
    return (x, -z, y)


# ---------------------------------------------------------------- the frosting's unevenness
# one smooth field over the whole cake (cartesian sines only: no angle seam), in cake units; about ±0.01
def bump(x, y, z):
    d = 0.0045 * math.sin(5.1 * x + 1.3) * math.sin(4.3 * z + 0.7)
    d += 0.0035 * math.sin(9.7 * (0.6 * x + 0.8 * z) + 3.0 * y + 2.1)
    d += 0.0025 * math.sin(11.3 * (0.8 * x - 0.6 * z) - 2.0 * y + 0.4)
    # (no spatula ridges round the side: even at 0.0009 their 2 degrees of slope read as hard bands under the key light)
    return d


# the inside's rows, bottom to top: every band's heights (the jam's finer: it bulges); bands: (first row, last row, kind)
def inside_rows():
    rows, bands, y0 = [0.0], [], 0.0
    for y1, kind in LAYERS:
        n = 5 if kind == 'jam' else max(1, round((y1 - y0) / 0.04))
        start = len(rows) - 1
        rows += [y0 + (y1 - y0) * k / n for k in range(1, n + 1)]
        bands.append((start, len(rows) - 1, kind))
        y0 = y1
    return rows, bands


ROWS, BANDS = inside_rows()


# the outline of the frosting, bottom to top: (r, y, nr, ny) with its outward normal in the (r, y) plane. The side has
# every one of the inside's rows (and finer ones between), so each cut face's skin meets the shell vertex for vertex
def profile():
    side = [y for y in ROWS if y < H - ROUND - 1e-9]
    for i in range(1, 42):
        y = i * (H - ROUND) / 42
        if min(abs(y - r) for r in side) > 0.006:
            side.append(y)
    pts = [(R, y, 1.0, 0.0) for y in sorted(side)] + [(R, H - ROUND, 1.0, 0.0)]
    # the rounded top edge (the bevel), with the cap's height CAP_Y on it so the cut face meets the shell there
    th = sorted(set([i / 8 * math.pi / 2 for i in range(1, 9)] + [math.asin((CAP_Y - (H - ROUND)) / ROUND)]))
    for t in th:
        pts.append((R - ROUND + ROUND * math.cos(t), H - ROUND + ROUND * math.sin(t), math.cos(t), math.sin(t)))
    for i in range(1, 15):
        r = (R - ROUND) * (1 - i / 14)
        pts.append((r, H, 0.0, 1.0))
    return pts


PROFILE = profile()
CAP_P = next(i for i, p in enumerate(PROFILE) if abs(p[1] - CAP_Y) < 1e-9 and p[0] > 0.5)


def surf(p, a):
    r, y, nr, ny = p
    x, z = r * math.cos(a), r * math.sin(a)
    d = bump(x, y, z)
    r2, y2 = r + nr * d, y + ny * d
    return (r2 * math.cos(a), y2, r2 * math.sin(a))


def top_y(x, z):
    return H + bump(x, H, z)


# ---------------------------------------------------------------- materials
def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_materials(img):
    mats = {}
    for name, hx in HEX.items():
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        rgb = [srgb_to_lin(int(hx[i:i + 2], 16) / 255) for i in (1, 3, 5)]
        bsdf.inputs['Base Color'].default_value = (*rgb, 1.0)
        bsdf.inputs['Roughness'].default_value = ROUGH[name]
        m.use_backface_culling = True   # every mesh is closed and wound outward: single-sided in the file too (no doubleSided)
        if name != 'plate':
            tex = nt.nodes.new('ShaderNodeTexImage')
            tex.image = img
            tex.name = 'bake'
            nt.nodes.active = tex
        mats[name] = m
    return mats


def link_bake(mats):
    # after the bake: the baked shading times the colour, as the exporter reads it (baseColorTexture x baseColorFactor)
    for name, m in mats.items():
        if name == 'plate':
            continue
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        tex = nt.nodes['bake']
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        mix.inputs[7].default_value = bsdf.inputs['Base Color'].default_value
        nt.links.new(tex.outputs['Color'], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])


def new_object(name, bm, mats_used, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats_used:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if parent:
        ob.parent = parent
    return ob


def finish(bm, sharp_deg=35.0):
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(sharp_deg):
            e.smooth = False


# ---------------------------------------------------------------- one wedge
SA = 12              # angle steps per wedge (192 round the cake)
NC = 6               # columns across a cut face's inside
JAM_BULGE = 0.012


def wedge_mesh(j, mi):
    a0, a1 = PHI0 + j * W16, PHI0 + (j + 1) * W16
    bm = bmesh.new()
    P = len(PROFILE)
    angles = [a0 + (a1 - a0) * i / SA for i in range(SA + 1)]
    ring = [[bm.verts.new(V(*surf(PROFILE[p], a))) for a in angles] for p in range(P - 1)]
    apex = bm.verts.new(V(*surf(PROFILE[-1], 0.0)))

    def face(vs, mat):
        f = bm.faces.new(vs)
        f.material_index = mi[mat]
        return f

    for p in range(P - 2):
        for i in range(SA):
            face([ring[p][i], ring[p][i + 1], ring[p + 1][i + 1], ring[p + 1][i]], 'frost')
    for i in range(SA):
        face([ring[P - 2][i], ring[P - 2][i + 1], apex], 'frost')

    rows = ROWS
    axis = [bm.verts.new(V(0.0, y, 0.0)) for y in rows]
    rin = R - SKIN
    side_idx = {round(PROFILE[p][1], 9): p for p in range(CAP_P + 1)}

    def cut(a, i_ring, out_n):
        # grid[row][col]: col 0 the axis (shared by both faces), col NC on the skin's inner line
        grid = []
        for ri, y in enumerate(rows):
            row = [axis[ri]]
            for c in range(1, NC + 1):
                r = rin * c / NC
                row.append(bm.verts.new(V(r * math.cos(a), y, r * math.sin(a))))
            grid.append(row)
        # the jam bulges out of the cut: a hump across its band, nothing at its edges, the axis or the skin
        for b0, b1, kind in BANDS:
            if kind != 'jam':
                continue
            for ri in range(b0 + 1, b1):
                v = (ri - b0) / (b1 - b0)
                for c in range(1, NC):
                    s = math.sin(math.pi * v) * math.sin(math.pi * c / NC) ** 0.6
                    grid[ri][c].co = grid[ri][c].co + Vector(V(*[JAM_BULGE * s * k for k in out_n]))
        for b0, b1, kind in BANDS:
            for ri in range(b0, b1):
                for c in range(NC):
                    face([grid[ri][c], grid[ri][c + 1], grid[ri + 1][c + 1], grid[ri + 1][c]], kind)
                # the frosting's skin between the inner line and the shell's outline at this angle
                pa, pb = side_idx[round(rows[ri], 9)], side_idx[round(rows[ri + 1], 9)]
                skin = [grid[ri][NC]] + [ring[p][i_ring] for p in range(pa, pb + 1)] + [grid[ri + 1][NC]]
                face(skin, 'frost')
        # the cap: all frosting, from the last sponge's top to the apex
        top = grid[-1]
        cap = list(top) + [ring[p][i_ring] for p in range(CAP_P, P - 1)] + [apex]
        face(cap, 'frost')
        return grid

    # outward normals of the two cut planes (three's frame)
    g0 = cut(a0, 0, (math.sin(a0), 0.0, -math.cos(a0)))
    g1 = cut(a1, SA, (-math.sin(a1), 0.0, math.cos(a1)))
    # the bottom: closed (it sits on the plate)
    bottom = list(g0[0]) + [ring[0][i] for i in range(SA + 1)] + list(reversed(g1[0][1:]))
    face(bottom, 'frost')
    # the last skin row joins the shell between the bottom's ring and the first row (already shared): nothing more
    finish(bm)
    return bm


# ---------------------------------------------------------------- a piped rosette
def rosette_mesh(mi):
    bm = bmesh.new()
    N, NR, R0, HR = 96, 22, 0.085, 0.085 * 1.25
    rings = []
    for k in range(NR):
        u = k / (NR - 1) * 0.97
        base = R0 * (1 - 0.35 * u * u) * math.sqrt(max(0.0, 1 - u ** 2.2) if u > 0.6 else 1.0)
        ring = []
        for i in range(N):
            ph = 2 * math.pi * i / N
            c = math.cos(8 * ph + 6.5 * u)
            ridge = math.copysign(abs(c) ** 0.7, c)        # crests sharper than a sine: a star nozzle's
            rr = base * (1 + 0.16 * ridge * (1 - 0.55 * u))
            y = HR * math.sin(u * math.pi / 2) + 0.02 * u ** 3
            ring.append(bm.verts.new(V(rr * math.cos(ph), y, rr * math.sin(ph))))
        rings.append(ring)
    tip = bm.verts.new(V(0.0, HR + 0.035, 0.0))
    for k in range(NR - 1):
        for i in range(N):
            f = bm.faces.new([rings[k][i], rings[k + 1][i], rings[k + 1][(i + 1) % N], rings[k][(i + 1) % N]])
            f.material_index = mi['frost']
    for i in range(N):
        f = bm.faces.new([rings[-1][i], tip, rings[-1][(i + 1) % N]])
        f.material_index = mi['frost']
    f = bm.faces.new(list(reversed(rings[0])))
    f.material_index = mi['frost']
    finish(bm, 60.0)
    return bm


# ---------------------------------------------------------------- a strawberry, tip up, with seeds and a leaf cap
def berry_shape(u, ph):
    # u 0 (base) .. 1 (tip); 42's berry outline, a little lumpy
    k = 1 - 0.62 * u ** 1.6
    lump = 1 + 0.025 * math.sin(5 * ph + 3 * u) * math.sin(math.pi * u)
    return k * lump


def berry_point(u, ph, inset=0.0):
    t = math.pi * (1 - u)            # polar angle from the top
    s = math.sin(t)
    y = 0.13 * math.cos(t)
    y = (y * 0.55 if y < 0 else y * 1.35) + 0.07
    r = 0.13 * s * berry_shape(u, ph) - inset
    return Vector((r * math.cos(ph), y, r * math.sin(ph)))


def berry_mesh(mi):
    bm = bmesh.new()
    NU, NP = 30, 44
    seeds = []
    NS, GA = 64, math.pi * (3 - math.sqrt(5))
    for s in range(NS):
        u = 0.14 + 0.76 * (s + 0.5) / NS
        seeds.append((u, (s * GA) % (2 * math.pi)))
    rings = []
    for k in range(1, NU):
        u = k / NU
        ring = []
        for i in range(NP):
            ph = 2 * math.pi * i / NP
            dip = 0.0
            for su, sp in seeds:
                dd = (u - su) ** 2 * 9 + (math.atan2(math.sin(ph - sp), math.cos(ph - sp)) * max(0.2, math.sin(math.pi * u))) ** 2
                dip = max(dip, math.exp(-dd / 0.0035))
            ring.append(bm.verts.new(V(*berry_point(u, ph, 0.006 * dip))))
        rings.append(ring)
    bot, top = bm.verts.new(V(*berry_point(0.0, 0.0))), bm.verts.new(V(*berry_point(1.0, 0.0)))
    for k in range(len(rings) - 1):
        for i in range(NP):
            f = bm.faces.new([rings[k][i], rings[k][(i + 1) % NP], rings[k + 1][(i + 1) % NP], rings[k + 1][i]])
            f.material_index = mi['berry']
    for i in range(NP):
        bm.faces.new([bot, rings[0][(i + 1) % NP], rings[0][i]]).material_index = mi['berry']
        bm.faces.new([top, rings[-1][i], rings[-1][(i + 1) % NP]]).material_index = mi['berry']
    # the seeds: small pointed grains sitting in their dimples
    for su, sp in seeds:
        c = berry_point(su, sp, 0.0035)
        n = (berry_point(su, sp, -0.01) - c).normalized()
        t1 = Vector((0, 1, 0)).cross(n).normalized()
        t2 = n.cross(t1)
        L, Wd = 0.0075, 0.0032
        pts = [c + t2 * L, c - t2 * L, c + t1 * Wd, c - t1 * Wd, c + n * 0.003, c - n * 0.002]
        vs = [bm.verts.new(V(*p)) for p in pts]
        for a, b, cc in [(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)]:
            bm.faces.new([vs[a], vs[b], vs[cc]]).material_index = mi['seed']
    # the leaf cap: six pointed sepals from the base, curling out and down onto the frosting. Each a closed thin solid
    # (a top and an underside 0.004 apart, joined round the edge and meeting at the tip), so it is drawn single-sided
    THICK = 0.004
    for s in range(6):
        ph = s * math.pi / 3 + 0.2
        side = Vector((-math.sin(ph), 0, math.cos(ph)))
        top, bot = [], []
        for k in range(6):
            t = k / 6
            reach = 0.02 + 0.11 * t
            yy = 0.02 + 0.026 * math.sin(math.pi * t * 0.8) - 0.012 * t * t   # clear of the frosting's bumps
            half = 0.028 * math.sin(math.pi * (0.08 + 0.84 * t)) * (1 - t) ** 0.3   # above 0 up to the last row
            ctr = Vector((reach * math.cos(ph), yy, reach * math.sin(ph)))
            row = [ctr + side * w + Vector((0, 0.003 * (1 - abs(w) / half), 0)) for w in (-half, 0.0, half)]
            top.append([bm.verts.new(V(*p)) for p in row])
            bot.append([bm.verts.new(V(*(p - Vector((0, THICK, 0))))) for p in row])
        t = 1.0
        tip = bm.verts.new(V(*Vector(((0.02 + 0.11) * math.cos(ph), 0.02 + 0.026 * math.sin(math.pi * 0.8) - 0.012 - THICK / 2, (0.02 + 0.11) * math.sin(ph)))))
        F = lambda vs: setattr(bm.faces.new(vs), 'material_index', mi['leaf'])
        for k in range(5):
            for a in range(2):
                F([top[k][a], top[k][a + 1], top[k + 1][a + 1], top[k + 1][a]])
                F([bot[k][a], bot[k + 1][a], bot[k + 1][a + 1], bot[k][a + 1]])
            F([top[k][0], top[k + 1][0], bot[k + 1][0], bot[k][0]])          # the two long edges
            F([top[k][2], bot[k][2], bot[k + 1][2], top[k + 1][2]])
        for a in range(2):                                                    # to the tip
            F([top[5][a], top[5][a + 1], tip])
            F([bot[5][a + 1], bot[5][a], tip])
        F([top[5][0], tip, bot[5][0]])
        F([top[5][2], bot[5][2], tip])
        for a in range(2):                                                    # the base's end
            F([top[0][a + 1], top[0][a], bot[0][a], bot[0][a + 1]])
    finish(bm, 50.0)
    return bm


# ---------------------------------------------------------------- the plate (Blender's bevel on its edges)
def plate_object(mat):
    bm = bmesh.new()
    N = 128
    lo = [bm.verts.new(V((PLATE_R - 0.05) * math.cos(2 * math.pi * i / N), 0.0, (PLATE_R - 0.05) * math.sin(2 * math.pi * i / N))) for i in range(N)]
    hi = [bm.verts.new(V(PLATE_R * math.cos(2 * math.pi * i / N), BASE_Y, PLATE_R * math.sin(2 * math.pi * i / N))) for i in range(N)]
    for i in range(N):
        bm.faces.new([lo[i], lo[(i + 1) % N], hi[(i + 1) % N], hi[i]])
    bm.faces.new(hi)
    bm.faces.new(list(reversed(lo)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    ob = new_object('plate', bm, [mat])
    mod = ob.modifiers.new('bevel', 'BEVEL')
    mod.width, mod.segments, mod.limit_method, mod.angle_limit = 0.012, 3, 'ANGLE', math.radians(40)
    mod.harden_normals = True
    return ob


# ---------------------------------------------------------------- the bake
def bake(objs, all_objs, mats, img):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.render.bake.margin = 6
    sc.render.bake.use_clear = False
    if sc.world is None:
        sc.world = bpy.data.worlds.new('world')
    for ob, context, reach in objs:
        # the occlusion's reach: the frosting's folds, or a rosette's grooves (a reach bigger than the rosette darkened
        # it all over in stripes)
        sc.world.light_settings.distance = reach
        for o in all_objs:
            o.hide_render = o not in context
            o.select_set(False)
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type='AO', margin=6, use_clear=False)
    for o in all_objs:
        o.hide_render = False


def unwrap(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    # the rosette and the strawberry are small and full of folds: three times the texels of the frosting (pack keeps
    # the islands' relative sizes)
    for o in objs:
        if o.data.name in ('rosette', 'berry'):
            uv = o.data.uv_layers.active.data
            for d in uv:
                d.uv = d.uv * 3.0
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


# ---------------------------------------------------------------- the glb's own numbers, for cake.json
def glb_stats(path):
    data = open(path, 'rb').read()
    magic, ver, length = struct.unpack_from('<4sII', data, 0)
    jlen, jtype = struct.unpack_from('<II', data, 12)
    gj = json.loads(data[20:20 + jlen])
    bin_off = 20 + jlen + 8
    acc = gj['accessors']
    verts = sum(acc[p['attributes']['POSITION']]['count'] for m in gj['meshes'] for p in m['primitives'])
    tris = sum(acc[p['indices']]['count'] // 3 for m in gj['meshes'] for p in m['primitives'])
    nodes = gj['nodes']
    tree = {}
    for i in gj['scenes'][gj.get('scene', 0)]['nodes']:
        n = nodes[i]
        tree[n['name']] = sorted(nodes[c]['name'] for c in n.get('children', []))
    texs = []
    for im in gj.get('images', []):
        bv = gj['bufferViews'][im['bufferView']]
        b = data[bin_off + bv.get('byteOffset', 0): bin_off + bv.get('byteOffset', 0) + bv['byteLength']]
        texs.append({'mime': im['mimeType'], 'bytes': len(b), 'size': image_size(b)})
    return {'bytes': len(data), 'vertices': verts, 'triangles': tris, 'meshes': len(gj['meshes']),
            'nodes': tree, 'materials': sorted(m['name'] for m in gj.get('materials', [])), 'textures': texs,
            'animations': len(gj.get('animations', []))}


def image_size(b):
    if b[:8] == b'\x89PNG\r\n\x1a\n':
        return list(struct.unpack('>II', b[16:24]))
    i = 2
    while i < len(b):
        if b[i] != 0xFF:
            i += 1
            continue
        mk = b[i + 1]
        if mk in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack('>HH', b[i + 5:i + 9])
            return [w, h]
        i += 2 + struct.unpack('>H', b[i + 2:i + 4])[0]
    return None


# ---------------------------------------------------------------- main
def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    img = bpy.data.images.new('cake-ao', TEX, TEX, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    img.generated_color = (1, 1, 1, 1)
    mats = make_materials(img)
    order = ['frost', 'sponge', 'cream', 'jam']
    wedges, rosettes, berries = [], [], []
    rmi = {'frost': 0}
    bmi = {'berry': 0, 'seed': 1, 'leaf': 2}
    ros_me = berry_me = None
    for j in range(16):
        bm = wedge_mesh(j, {k: i for i, k in enumerate(order)})
        w = new_object(f'wedge{j:02d}', bm, [mats[k] for k in order])
        wedges.append(w)
    for j in range(16):
        a = PHI0 + (j + 0.5) * W16
        if ros_me is None:
            ro = new_object('rosette00', rosette_mesh(rmi), [mats['frost']])
            ro.data.name = 'rosette'
            ros_me = ro.data
        else:
            ro = bpy.data.objects.new(f'rosette{j:02d}', ros_me)
            bpy.context.scene.collection.objects.link(ro)
        x, z = 0.86 * math.cos(a), 0.86 * math.sin(a)
        ro.parent = wedges[j]
        ro.matrix_world = Matrix.Translation(V(x, top_y(x, z) - 0.008, z)) @ Matrix.Rotation(-a + 0.3 * j, 4, 'Z')
        rosettes.append(ro)
    for q in range(4):
        j = 4 * q + 1
        a = PHI0 + (j + 0.5) * W16
        if berry_me is None:
            be = new_object('berry0', berry_mesh(bmi), [mats['berry'], mats['seed'], mats['leaf']])
            be.data.name = 'berry'
            berry_me = be.data
        else:
            be = bpy.data.objects.new(f'berry{q}', berry_me)
            bpy.context.scene.collection.objects.link(be)
        x, z = 0.5 * math.cos(a), 0.5 * math.sin(a)
        rx, ry, rz = 0.12 * math.sin(q * 2.1), q * 1.3, 0.15 * math.cos(q * 1.7)
        # three's Euler XYZ (Rx Ry Rz) in Blender's axes: three y is Blender z, three z is Blender -y
        rot = Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(ry, 4, 'Z') @ Matrix.Rotation(-rz, 4, 'Y')
        be.parent = wedges[j]
        be.matrix_world = Matrix.Translation(V(x, top_y(x, z) - 0.004, z)) @ rot
        berries.append(be)
    plate = plate_object(mats['plate'])
    bpy.context.view_layer.update()

    unwrap(wedges + [rosettes[0], berries[0]])
    all_objs = wedges + rosettes + berries + [plate]
    jobs = []
    for j, w in enumerate(wedges):
        jobs.append((w, [w] + [o for o in rosettes + berries if o.parent is w], 0.15))
    jobs.append((rosettes[0], [rosettes[0]], 0.03))
    jobs.append((berries[0], [berries[0]], 0.04))
    bake(jobs, all_objs, mats, img)
    # the baked occlusion, softened: folds darken to about 0.45, open frosting stays white
    px = list(img.pixels)
    for i in range(0, len(px), 4):
        v = 0.45 + 0.55 * px[i]
        px[i] = px[i + 1] = px[i + 2] = v
    img.pixels = px
    tmp = tempfile.TemporaryDirectory(prefix='42-cake-')   # the baked image's file, for the exporter; removed at the end
    img.filepath_raw = os.path.join(tmp.name, 'cake-ao.png')
    img.file_format = 'PNG'
    img.save()
    link_bake(mats)

    os.makedirs(OUT, exist_ok=True)
    glb = os.path.join(OUT, 'cake.glb')
    bpy.ops.object.select_all(action='DESELECT')
    for o in all_objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_animations=False, export_cameras=False, export_lights=False, export_extras=False,
                              export_materials='EXPORT', export_image_format='JPEG', export_jpeg_quality=88,
                              export_vertex_color='NONE', export_texcoords=True, export_normals=True, export_tangents=False)
    st = glb_stats(glb)
    script = open(os.path.abspath(__file__), 'rb').read()
    meta = {'script': 'tools/blender/42-cake.py', 'scriptSha256': hashlib.sha256(script).hexdigest(),
            'blender': bpy.app.version_string, **st}
    with open(os.path.join(OUT, 'cake.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
        f.write('\n')
    tmp.cleanup()
    print('CAKE', json.dumps({k: meta[k] for k in ('bytes', 'vertices', 'triangles', 'textures')}))


main()
