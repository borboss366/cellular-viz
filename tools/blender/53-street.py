# 53 Cyber Leaves (docs/scenes/53-cyber-leaves.md): renders the street behind the leaves in Blender 5.3.1 (Cycles):
# the leaves' own camera (CAM in experiments/52-falling-leaves-math.mjs, 52's: change both or neither; a test compares
# them), a wet neon street at night, a leaf hologram over its far end. Each colour of light is a render of its own
# (pink, cyan, warm) and wet is how wet the ground is, so the scene turns each light alone. Seed 23.
#   blender --background --factory-startup --python tools/blender/53-street.py -- FONT.ttf out/53 1920 1080 SAMPLES [pink,cyan,warm,wet]
#   (or python3 tools/blender/53-street.py with the same arguments and the bpy 5.3.1 module, as the prototype was made)
#   FONT: M PLUS 1p Bold (SIL Open Font License); the font file stays out of the repo. Writes out/53/<pass>.exr with the
#   mist pass; then tools/blender/53-haze.py makes experiments/assets/53/pink.jpg, cyan.jpg, warm.jpg and wet.jpg
# Renders the street behind the cyber leaves in Blender (Cycles, bpy 5.3): the leaves' own camera, a wet neon street at
# night, a leaf hologram over its far end. Each colour of light is a render of its own, so the scene can turn it alone.
# python 53-street.py FONT.ttf OUTDIR W H SAMPLES [passes: pink,cyan,warm,wet]
import bpy, sys, math, random, bmesh
from mathutils import Vector, Euler
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]   # blender --python x -- args, or python3 x args
FONT, OUT, W, H, N = A[0], A[1], *map(int, A[2:5]); PASS = (A[5] if len(A) > 5 else 'pink,cyan,warm,wet').split(',')
R = random.Random(23); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
font = bpy.data.fonts.load(FONT); EM = []   # (emission node, strength, group)
def mat(name, col, rough=.7, metal=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; return m
def glow(name, col, k, group):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); e = t.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*col, 1); o = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(e.outputs[0], o.inputs[0]); EM.append((e.inputs[1], k, group)); return m
def link(name, d): o = bpy.data.objects.new(name, d); sc.collection.objects.link(o); return o
def mesh(name, v, f, m, mi=None):
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f)
    for x in (m if isinstance(m, list) else [m]): me.materials.append(x)
    if mi: me.polygons.foreach_set('material_index', mi)
    return link(name, me)
def boxes(name, L, m):   # L: (x0, x1, y0, y1, z0, z1)
    v, f = [], []
    for a, b, c, d, e, g in L:
        k = len(v); v += [(a, c, e), (b, c, e), (b, d, e), (a, d, e), (a, c, g), (b, c, g), (b, d, g), (a, d, g)]
        f += [tuple(k + i for i in q) for q in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))]
    return mesh(name, v, f, m)
def tube(pts, r, m, closed=False):
    c = bpy.data.curves.new('t', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 2; s = c.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = closed
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    c.materials.append(m); return link('t', c)
PINK, CYAN, AMB = (1, .035, .30), (.02, .62, 1), (1, .50, .10)
def dress(m, shelves):   # what is seen through a lit window: shelves and goods, or curtains; never one flat colour
    t = m.node_tree; e = next(n for n in t.nodes if n.type == 'EMISSION'); c = e.inputs[0].default_value[:]; g = t.nodes.new('ShaderNodeNewGeometry'); mp = t.nodes.new('ShaderNodeVectorMath'); mp.operation = 'MULTIPLY'; mp.inputs[1].default_value = (3.1, 3.1, 2.3) if shelves else (2.2, 2.2, .5); t.links.new(g.outputs['Position'], mp.inputs[0])
    v = t.nodes.new('ShaderNodeTexVoronoi' if shelves else 'ShaderNodeTexNoise'); v.inputs['Scale'].default_value = 1.7 if shelves else 1.3; t.links.new(mp.outputs[0], v.inputs['Vector'])
    if shelves: v.distance = 'CHEBYCHEV'
    r = t.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .16 if shelves else .32; r.color_ramp.elements[1].position = .62 if shelves else .68; r.color_ramp.elements[0].color = (*[x * .9 for x in c[:3]], 1); r.color_ramp.elements[1].color = (*[x * .05 for x in c[:3]], 1); t.links.new(v.outputs['Distance' if shelves else 0], r.inputs[0]); t.links.new(r.outputs[0], e.inputs[0])
def grime(m):
    t = m.node_tree; b = t.nodes['Principled BSDF']; c = b.inputs['Base Color'].default_value[:]; g = t.nodes.new('ShaderNodeNewGeometry'); mp = t.nodes.new('ShaderNodeVectorMath'); mp.operation = 'MULTIPLY'; mp.inputs[1].default_value = (1, 1, .22); n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 2.4; n.inputs['Detail'].default_value = 7; t.links.new(g.outputs['Position'], mp.inputs[0]); t.links.new(mp.outputs[0], n.inputs['Vector'])
    r = t.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .35; r.color_ramp.elements[1].position = .68; r.color_ramp.elements[0].color = (*[x * .3 for x in c[:3]], 1); r.color_ramp.elements[1].color = (*[x * 1.7 for x in c[:3]], 1); t.links.new(n.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], b.inputs['Base Color']); q = t.nodes.new('ShaderNodeMapRange'); q.inputs[3].default_value = .2; q.inputs[4].default_value = .85; t.links.new(n.outputs[0], q.inputs[0]); t.links.new(q.outputs[0], b.inputs['Roughness'])
wall = [mat('w0', (.050, .055, .070), .55), mat('w1', (.075, .070, .080), .7), mat('w2', (.035, .045, .055), .45), mat('w3', (.09, .075, .07), .8)]
metal = mat('metal', (.06, .065, .075), .35, .8); black = mat('black', (.012, .013, .017), .4)
glass = mat('glass', (.02, .025, .035), .12)
P = [glow('p', PINK, 13, 'pink'), glow('p2', (.75, .05, 1), 11, 'pink')]; C = [glow('c', CYAN, 10, 'cyan'), glow('c2', (.04, 1, .72), 8, 'cyan')]; A = [glow('a', AMB, 9, 'warm'), glow('a2', (1, .82, .12), 9, 'warm')]
win = [glass, glow('ww', (1, .60, .26), 1.5, 'warm'), glow('wb', (.30, .62, 1), 1.1, 'cyan'), glow('wp', (1, .20, .50), 1.1, 'pink'), glow('wd', (1, .72, .42), .35, 'warm')]
shop = [glow('s0', (1, .70, .38), 2.1, 'warm'), glow('s1', (.35, .80, 1), 1.9, 'cyan'), glow('s2', (1, .20, .55), 1.8, 'pink')]
for m in shop: dress(m, True)
for m in win[1:]: dress(m, False)
for m in wall: grime(m)
# ---- the buildings: uneven blocks on both sides, windows, balconies, air conditioners, pipes
HALF = 5.6; wv, wf, wi, trim, ac = [], [], [], [], []
def quad(a, b, c, d, i): k = len(wv); wv.extend((a, b, c, d)); wf.append((k, k + 1, k + 2, k + 3)); wi.append(i)
def lit(y): return R.choices(range(5), (62, 9, 5, 3, 21))[0]
for side in (-1, 1):
    y = -4.
    while y < 62:
        L = R.uniform(4.2, 8); h = R.uniform(9, 17) + max(0, y - 14) * .28; x = side * (HALF + R.uniform(0, 1.1)); far = side * 16
        boxes('b', [(min(x, far), max(x, far), y, y + L, 0, h)], R.choice(wall)); e = .02 * side; n = max(2, int(L / 1.55)); fl = int((h - 3.8) / 2.7)
        for j in range(fl):
            z = 3.9 + j * 2.7
            for i in range(n):
                a = y + (i + .18) * L / n; b = y + (i + .82) * L / n; quad((x - e, a, z), (x - e, b, z), (x - e, b, z + 1.55), (x - e, a, z + 1.55), lit(y)); trim.append((min(x, x - side * .09), max(x, x - side * .09), a - .08, b + .08, z - .12, z - .03))
                if R.random() < .28: q = x - side * .42; ac.append((min(x, q), max(x, q), a + .1, a + .85, z - .85, z - .25))
            if R.random() < .4: q = x - side * .75; trim += [(min(x, q), max(x, q), y + .3, y + L - .3, z - .28, z - .16), (min(q, q + .05 * side), max(q, q + .05 * side), y + .3, y + L - .3, z + .55, z + .62)] + [(min(q, q + .04 * side), max(q, q + .04 * side), y + .3 + u * .3, y + .33 + u * .3, z - .2, z + .6) for u in range(int((L - .6) / .3))]
            m = 3                                                    # the side that looks at the camera
            for i in range(m): a = abs(x) + .3 + i * 1.5; quad((side * a, y - .02, z), (side * (a + 1), y - .02, z), (side * (a + 1), y - .02, z + 1.5), (side * a, y - .02, z + 1.5), lit(y))
        for i in range(2): py = y + R.uniform(.2, L - .2); tube([(x - side * .12, py, 0), (x - side * .12, py, h)], R.uniform(.04, .09), metal)
        # the ground floor: a lit shop window under an awning, or a shutter
        k = R.random(); a, b = y + .5, y + L - .5
        if k < .74: quadm = R.choice(shop); mesh('shop', [(x - e, a, .55), (x - e, b, .55), (x - e, b, 2.5), (x - e, a, 2.5)], [(0, 1, 2, 3)], quadm); trim += [(min(x, x - side * .07), max(x, x - side * .07), a + u * (b - a) / 4 - .04, a + u * (b - a) / 4 + .04, .5, 2.6) for u in range(5)]
        q = x - side * 1.0; mesh('awn', [(x, a, 3.15), (x, b, 3.15), (q, b, 2.75), (q, a, 2.75), (q, b, 2.5), (q, a, 2.5)], [(0, 1, 2, 3), (3, 2, 4, 5)], R.choice([wall[1], black]))
        tube([(q, a, 2.73), (q, b, 2.73)], .022, R.choice(P + C + A)) if R.random() < .6 else None
        if R.random() < .75: tube([(x - side * .1, y + .1, h - .2), (x - side * .1, y + .1, 3.4)], .035, R.choice(P + C))
        y += L + R.choice((0, 0, .5, 1.1))
mesh('win', wv, wf, win, wi); boxes('trim', trim, metal); boxes('ac', ac, wall[1])
# ---- far towers, for the end of the street
tw, tv, tf, ti = [], [], [], []
for k in range(26):
    y = R.uniform(66, 120); x = R.uniform(-34, 34); w = R.uniform(4, 9); h = R.uniform(16, 46) * (1.1 if abs(x) > 7 else .62); tw.append((x, x + w, y, y + w, 0, h))
    for i in range(int(w / 1.1)):
        for j in range(int(h / 1.7)):
            if R.random() < .42: q = len(tv); a, z = x + .25 + i * 1.1, 1 + j * 1.7; tv += [(a, y - .05, z), (a + .7, y - .05, z), (a + .7, y - .05, z + 1), (a, y - .05, z + 1)]; tf.append((q, q + 1, q + 2, q + 3)); ti.append(R.choice((1, 1, 2, 2, 3, 4)))
boxes('towers', tw, wall[2]); mesh('tw', tv, tf, win, ti)
# ---- signs. Tubes: letters as outlines of glass tube; boxes: solid letters on a dark panel
def sign(text, x, y, z, s, m, m2=None, tubes=True, col=True, ang=0):
    """a sign that sticks out from the wall, seen from the camera; col: letters under each other"""
    t = '\n'.join(text) if col else text; w = s * 1.25 if col else s * (len(text) + .3); h = s * 1.12 * len(text) + s * .3 if col else s * 1.4
    c = bpy.data.curves.new('txt', 'FONT'); c.body = t; c.font = font; c.size = s; c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.space_line = .75 if col else 1; c.extrude = .012
    if tubes: c.fill_mode = 'NONE'; c.bevel_depth = s * .021; c.bevel_resolution = 1; c.extrude = 0
    c.materials.append(m); o = link('txt', c); o.rotation_euler = (math.pi / 2, 0, ang); bpy.context.view_layer.update()
    bb = [Vector(q) for q in o.bound_box]; mid = sum(bb, Vector()) / 8; o.location = Vector((x, y - .14, z)) - Euler((math.pi / 2, 0, ang)).to_matrix() @ mid
    w = max(w, (max(q.x for q in bb) - min(q.x for q in bb)) + s * .3); h = max(h, (max(q.y for q in bb) - min(q.y for q in bb)) + s * .3)
    p = boxes('panel', [(-w / 2, w / 2, 0, .16, -h / 2, h / 2)], black); p.location = (x, y, z); p.rotation_euler = (0, 0, ang)
    if m2: r = .045 * s + .008; q = tube([(-w / 2 + .05, -.03, -h / 2 + .05), (w / 2 - .05, -.03, -h / 2 + .05), (w / 2 - .05, -.03, h / 2 - .05), (-w / 2 + .05, -.03, h / 2 - .05)], r * .55, m2, True); q.location = (x, y, z); q.rotation_euler = (0, 0, ang)
    s_ = 1 if x > 0 else -1; boxes('arm', [(min(x, s_ * 7), max(x, s_ * 7), y + .05, y + .1, z + k - .03, z + k + .03) for k in (-h * .35, h * .35)], metal)
sign('落葉', -4.55, 3.2, 4.75, 1.02, P[0], C[0]); sign('電脳', 4.5, 4.4, 5.5, 1.08, C[0], P[0]); sign('ラーメン', 4.55, 8.6, 4.4, .74, A[0], None, False)
sign('秋風', -4.45, 8.2, 6.9, 1.15, C[1], C[0]); sign('雨夜', -4.35, 14.5, 5.2, 1.2, P[1], P[0], False); sign('紅葉', 4.3, 13.5, 7.8, 1.35, P[0], A[0])
sign('酒場', 4.4, 19, 4.6, 1.1, A[1], None); sign('夢', -4.3, 21, 9.2, 1.9, C[0], P[1], False); sign('風', 4.1, 25, 10, 2.0, C[1], None, False); sign('夜市', -4.1, 30, 6.5, 1.5, A[0], P[0], False)
sign('葉', 4., 34, 6.2, 1.9, P[0], C[0]); sign('OPEN', 4.75, 2.1, 3.45, .36, P[0], A[1], True, False)
for k in range(16): s_ = R.choice((-1, 1)); y = R.uniform(24, 60); z = R.uniform(4, 15); w = R.uniform(.5, 1.1); h = R.uniform(1.6, 5); x = s_ * R.uniform(4.1, 5.0); boxes('fs', [(x - w / 2, x + w / 2, y, y + .15, z, z + h)], R.choice(P + C + C + A[:1]))
# ---- things on the pavement
def vend(x, y, m):
    s_ = 1 if x > 0 else -1; boxes('v', [(x - .42, x + .42, y, y + .95, 0, 1.95)], wall[0]); f = x - s_ * .43; mesh('vf', [(f, y + .08, .85), (f, y + .87, .85), (f, y + .87, 1.82), (f, y + .08, 1.82)], [(0, 1, 2, 3)], m); mesh('vf2', [(x - .36, y - .01, .2), (x + .36, y - .01, .2), (x + .36, y - .01, 1.82), (x - .36, y - .01, 1.82)], [(0, 1, 2, 3)], black); tube([(x - .4, y - .03, .05), (x - .4, y - .03, 1.92), (x + .4, y - .03, 1.92), (x + .4, y - .03, .05)], .016, m)
vend(-5.0, 3.9, shop[1]); vend(-5.0, 5.0, shop[2]); vend(5.1, 6.2, shop[0]); vend(5.0, 11, shop[1])
boxes('kerb', [(-7, -HALF + 1.0, 1.2, 62, 0, .13), (HALF - 1.0, 7, 1.2, 62, 0, .13)], wall[1])
for k in range(19):    # cables across the street, some with lanterns
    y = 2.5 + k * 2. + R.uniform(-.8, .8); z0, z1 = R.uniform(6.6, 11), R.uniform(6.6, 11); dip = R.uniform(.4, 1.3); pts = [(-6.4 + 12.8 * u, y + (u - .5) * 2, z0 + (z1 - z0) * u - dip * 4 * u * (1 - u)) for u in [i / 20 for i in range(21)]]; tube(pts, .018, black)
    if k in (3, 6, 9):
        for i in range(3, 18, 2): bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=.17, location=(pts[i][0], pts[i][1], pts[i][2] - .24)); o = bpy.context.object; o.scale = (1, 1, 1.25); o.data.materials.append(A[0] if k != 6 else P[0])
# ---- the hologram: our own maple leaf, outline and veins as thin light
maple = [(.007,-.5),(.006,-.36),(.009,-.2),(.10,-.24),(.20,-.215),(.17,-.16),(.27,-.12),(.25,-.08),(.32,-.03),(.36,.07),(.42,.09),(.41,.15),(.49,.235),(.38,.215),(.35,.255),(.27,.20),(.17,.15),(.155,.17),(.20,.27),(.175,.31),(.185,.375),(.115,.36),(.075,.42),(0,.5)]
ring = maple + [(-x, y) for x, y in reversed(maple[:-1])]; HX, HY, HZ, HS = -.6, 40, 10.6, 11.; holo = glow('holo', PINK, 7, 'pink'); holi = glow('holi', (1, .10, .55), .45, 'pink'); hv = glow('hv', (1, .16, .62), 5, 'pink')
at = lambda x, y, d=0: (HX + x * HS, HY + d, HZ + y * HS)
tube([at(*p) for p in ring], .10, holo, True); mesh('hf', [at(*p, .1) for p in ring], [tuple(range(len(ring)))], holi)
for a, L in ((0, .66), (.86, .56), (-.86, .56), (1.42, .30), (-1.42, .30)):
    d = (math.sin(a), math.cos(a)); tube([at(0, -.2, -.05), at(d[0] * L, -.2 + d[1] * L, -.05)], .05, hv)
    for u in (.3, .5, .7):
        for s_ in (-1, 1): b = a + s_ * .72; q = (d[0] * L * u, -.2 + d[1] * L * u); tube([at(*q, -.05), at(q[0] + math.sin(b) * L * .2, q[1] + math.cos(b) * L * .2, -.05)], .03, hv)
# ---- the wet street
fl = mesh('street', [(-60, -10, 0), (60, -10, 0), (60, 140, 0), (-60, 140, 0)], [(0, 1, 2, 3)], mat('road', (.022, .024, .030), .3)); t = fl.data.materials[0].node_tree; b = t.nodes['Principled BSDF']; g = t.nodes.new('ShaderNodeNewGeometry')
def noise(scale, detail, src=None):
    n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; t.links.new(g.outputs['Position'], n.inputs['Vector']); return n
def ramp(n, a, b_, lo, hi): r = t.nodes.new('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHSTEP'; r.inputs[1].default_value = a; r.inputs[2].default_value = b_; r.inputs[3].default_value = lo; r.inputs[4].default_value = hi; t.links.new(n.outputs[0], r.inputs[0]); return r
pud = ramp(noise(.42, 3), .40, .60, 0, 1); rg = t.nodes.new('ShaderNodeMapRange'); t.links.new(pud.outputs[0], rg.inputs[0]); rg.inputs[3].default_value = .24; rg.inputs[4].default_value = .04; t.links.new(rg.outputs[0], b.inputs['Roughness'])
bp = t.nodes.new('ShaderNodeBump'); grit = noise(38, 4); t.links.new(grit.outputs[0], bp.inputs['Height']); st = t.nodes.new('ShaderNodeMapRange'); t.links.new(pud.outputs[0], st.inputs[0]); st.inputs[3].default_value = .32; st.inputs[4].default_value = .012; t.links.new(st.outputs[0], bp.inputs['Strength']); bp.inputs['Distance'].default_value = .03; t.links.new(bp.outputs[0], b.inputs['Normal']); b.inputs['IOR'].default_value = 1.6
line = mat('line', (.30, .30, .32), .35); boxes('lines', [(-.09, .09, y, y + 2.2, 0, .004) for y in range(-7, 60, 5)] + [(s_ * 4.1 - .06, s_ * 4.1 + .06, -9, 62, 0, .004) for s_ in (-1, 1)], line)
# ---- night sky, lit from below; the leaves' own camera (experiments/52-falling-leaves-math.mjs CAM: change both or neither)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.10, .16, .34, 1)
cam = bpy.data.cameras.new('cam'); co = link('cam', cam); co.location = (0, -9, 1.7); co.rotation_euler = (Vector((0, 0, 2.4)) - co.location).to_track_quat('-Z', 'Y').to_euler(); sc.camera = co
cam.sensor_fit = 'VERTICAL'; cam.angle = math.radians(40); cam.dof.use_dof = True; cam.dof.focus_distance = 11; cam.dof.aperture_fstop = 1.0
sc.render.engine = 'CYCLES'; sc.cycles.samples = N; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = .03; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 4; sc.cycles.sample_clamp_indirect = 4; sc.cycles.sample_clamp_direct = 30
sc.render.resolution_x = W; sc.render.resolution_y = H; sc.view_settings.view_transform = 'Standard'; sc.render.use_persistent_data = True
bpy.context.view_layer.use_pass_mist = True; w.mist_settings.start = 8; w.mist_settings.depth = 70; w.mist_settings.falloff = 'LINEAR'
sc.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'; sc.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
for p in PASS:
    if p == 'wet':     # how wet the ground is, 0 where it is not ground
        e = t.nodes.new('ShaderNodeEmission'); mr = t.nodes.new('ShaderNodeMapRange'); t.links.new(pud.outputs[0], mr.inputs[0]); mr.inputs[3].default_value = .30; mr.inputs[4].default_value = 1; t.links.new(mr.outputs[0], e.inputs[1]); t.links.new(e.outputs[0], t.nodes['Material Output'].inputs[0]); sc.cycles.samples = 16; sc.cycles.max_bounces = 0
        line.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = (1, 1, 1, 1); line.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = .4
    for s, k, grp in EM: s.default_value = k if grp == p else 0
    bg.inputs[1].default_value = .16 if p == 'warm' else 0
    sc.render.filepath = f'{OUT}/{p}.exr'; bpy.ops.render.render(write_still=True); print('done', p, flush=True)
