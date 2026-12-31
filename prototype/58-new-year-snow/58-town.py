# Renders the old town behind the snow in Blender (Cycles, bpy 5.3): a snowy square on New Year's Eve, gabled houses, a
# clock tower, a lit tree, market huts. Each kind of light is a picture of its own, so the scene can turn it alone.
# Our own town: no real building is copied.
# python town.py OUTDIR W H SAMPLES [passes: night,warm,fairy,fire,mask]    also writes OUTDIR/lights.json (bulbs, clock)
import bpy, sys, math, random, json
from mathutils import Vector, Matrix, noise
OUT, W, H, N = sys.argv[1], *map(int, sys.argv[2:5]); PASS = (sys.argv[5] if len(sys.argv) > 5 else 'night,warm,fairy,fire,mask').split(',')
R = random.Random(31); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; EM = []   # (socket, strength, group)
def link(name, d): o = bpy.data.objects.new(name, d); sc.collection.objects.link(o); return o
def mat(name, col, rough=.85, var=0, scale=1.5, bump=0, bs=20):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    if var or bump: g = t.nodes.new('ShaderNodeNewGeometry')
    if var:
        n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 6; t.links.new(g.outputs['Position'], n.inputs['Vector']); r = t.nodes.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
        e[0].position = .3; e[1].position = .7; e[0].color = (*[c * (1 - var) for c in col], 1); e[1].color = (*[min(1, c * (1 + var * .5)) for c in col], 1); t.links.new(n.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], b.inputs['Base Color'])
    if bump:
        n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = bs; n.inputs['Detail'].default_value = 5; t.links.new(g.outputs['Position'], n.inputs['Vector']); p = t.nodes.new('ShaderNodeBump'); p.inputs['Strength'].default_value = bump; p.inputs['Distance'].default_value = .05; t.links.new(n.outputs[0], p.inputs['Height']); t.links.new(p.outputs[0], b.inputs['Normal'])
    return m
def glow(name, col, k, group, room=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); e = t.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*col, 1); o = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(e.outputs[0], o.inputs[0]); EM.append((e.inputs[1], k, group))
    if room:   # a lit room is never one flat colour: curtains, a lamp, darker towards the sill
        g = t.nodes.new('ShaderNodeNewGeometry'); mp = t.nodes.new('ShaderNodeVectorMath'); mp.operation = 'MULTIPLY'; mp.inputs[1].default_value = (3.3, 3.3, .8); t.links.new(g.outputs['Position'], mp.inputs[0]); n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 1.4; n.inputs['Detail'].default_value = 3; t.links.new(mp.outputs[0], n.inputs['Vector'])
        r = t.nodes.new('ShaderNodeValToRGB'); q = r.color_ramp.elements; q[0].position = .33; q[1].position = .66; q[0].color = (*[c * .28 for c in col], 1); q[1].color = (*col, 1); t.links.new(n.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], e.inputs[0])
    return m
class Mesh:   # gathers faces of many materials in one local frame, then places them
    def __init__(s, M=Matrix()): s.v, s.f, s.i, s.m, s.M = [], [], [], [], M
    def add(s, v, f, m):
        if m not in s.m: s.m.append(m)
        k = len(s.v); s.v += [s.M @ Vector(p) for p in v]; s.f += [tuple(k + j for j in q) for q in f]; s.i += [s.m.index(m)] * len(f)
    def box(s, a, b, c, d, e, g, m): s.add([(a, c, e), (b, c, e), (b, d, e), (a, d, e), (a, c, g), (b, c, g), (b, d, g), (a, d, g)], [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], m)
    def plate(s, ring, y0, y1, m): n = len(ring); s.add([(x, y0, z) for x, z in ring] + [(x, y1, z) for x, z in ring], [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(j, j + n, (j + 1) % n + n, (j + 1) % n) for j in range(n)], m)
    def spin(s, prof, n, m, cx=0, cy=0, a0=0):   # a turned body from (radius, height) pairs, n sides
        v = [(cx + r * math.cos(a0 + 2 * math.pi * k / n), cy + r * math.sin(a0 + 2 * math.pi * k / n), z) for r, z in prof for k in range(n)]; s.add(v, [((j) * n + k, j * n + (k + 1) % n, (j + 1) * n + (k + 1) % n, (j + 1) * n + k) for j in range(len(prof) - 1) for k in range(n)], m)
    def done(s, name, smooth=False):
        me = bpy.data.meshes.new(name); me.from_pydata(s.v, [], s.f)
        for m in s.m: me.materials.append(m)
        me.polygons.foreach_set('material_index', s.i); me.polygons.foreach_set('use_smooth', [smooth] * len(s.f)); return link(name, me)
snow = mat('snow', (.80, .83, .88), .7, .06, 2, .35, 14); stone = mat('stone', (.30, .27, .24), .9, .45, 1.2, .5, 9); trim = mat('trim', (.62, .59, .54), .8, .2); wood = mat('wood', (.10, .055, .03), .8, .5, 3); iron = mat('iron', (.015, .016, .02), .45); dark = mat('dark', (.012, .016, .026), .12); green = mat('door', (.03, .08, .06), .6); red = mat('red', (.20, .03, .02), .6)
tile = mat('tile', (.17, .06, .035), .85, .5, 3, .8, 6); copper = mat('copper', (.10, .22, .19), .6, .4, 2)
paint = [mat(f'p{i}', c, .9, .28, .8, .2, 12) for i, c in enumerate([(.62, .40, .16), (.56, .27, .20), (.34, .43, .36), (.68, .60, .46), (.33, .38, .47), (.60, .34, .10), (.50, .16, .11), (.66, .50, .42)])]
room = [glow('r0', (1, .45, .12), 1.7, 'warm', True), glow('r1', (1, .54, .20), 1.3, 'warm', True), glow('r2', (1, .36, .07), 1.0, 'warm', True), glow('r3', (1, .60, .28), 2.0, 'warm', True)]; shop = glow('shop', (1, .50, .16), 2.6, 'warm', True); lamp = glow('lamp', (1, .62, .28), 60, 'warm'); face = glow('face', (1, .74, .40), 1.2, 'warm')
BULB = []   # (blender position, kind)   0 garland, 1 tree, 2 hut
def gable(kind, w, e, r):   # the front's outline from the left eave over the top to the right eave
    h = r - e; c = w / 2
    if kind == 'step': n = 5; L = [(0, e)] + [p for i in range(n) for p in ((c * i / n, e + h * (i + .7) / n), (c * (i + 1) / n - .001, e + h * (i + .7) / n))]
    elif kind == 'bell': L = [(0, e), (0, e + .25)] + [(c * (.06 + .52 * u + .03 * math.sin(u * 6.28)), e + .25 + h * .72 * (u ** 1.9)) for u in [i / 9 for i in range(10)]] + [(c * .60, e + h * .80), (c * .72, e + h * .93), (c * .86, e + h * 1.02)]
    elif kind == 'curl': L = [(0, e), (-.05, e + .3), (c * .30, e + .42), (c * .36, e + h * .45), (c * .42, e + h * .52), (c * .66, e + h * .58), (c * .70, e + h * .9), (c * .8, e + h * .98)]
    else: L = [(0, e)]
    return L + [(c, r + (.12 if kind != 'plain' else 0))] + [(w - x, z) for x, z in reversed(L)]
def window(g, x, z, w, h, lit, m_trim=trim, y=0):
    m = R.choice(room) if lit else dark; g.add([(x, y - .02, z), (x + w, y - .02, z), (x + w, y - .02, z + h), (x, y - .02, z + h)], [(0, 1, 2, 3)], m); q = .07
    for a, b, c, d in ((x - q, x, z - q, z + h + q), (x + w, x + w + q, z - q, z + h + q), (x, x + w, z + h, z + h + q), (x + w / 2 - .025, x + w / 2 + .025, z, z + h), (x, x + w, z + h * .62, z + h * .62 + .045)): g.box(a, b, y - .08, y + .05, c, d, m_trim)
    g.box(x - .14, x + w + .14, y - .2, y + .05, z - .15, z - .07, m_trim); k = R.uniform(.05, .11); g.box(x - .12, x + w + .12, y - .19, y - .01, z - .07, z - .07 + k, snow)
def house(x, y, ang, w, d, e, r, kind, m, lit=.5, door=True):
    g = Mesh(Matrix.Translation((x, y, 0)) @ Matrix.Rotation(ang, 4, 'Z')); ring = [(0, 0)] + gable(kind, w, e, r) + [(w, 0)]; g.plate(ring[::-1], 0, .35, m); g.box(0.02, w - .02, .3, d, 0, e, m)
    top = gable(kind, w, e, r); rr = r - .25; c = w / 2; ov = .28
    if kind != 'plain':   # snow lies on the front's edge
        for (a, b), (p, q) in zip(top, top[1:]):
            if abs(p - a) > .05 and abs(q - b) < abs(p - a) * 2.5: n = .10; g.add([(a, -.05, b), (p, -.05, q), (p, .4, q), (a, .4, b), (a, -.05, b + n), (p, -.05, q + n), (p, .4, q + n), (a, .4, b + n)], [(0, 1, 5, 4), (4, 5, 6, 7), (1, 2, 6, 5), (3, 0, 4, 7), (2, 3, 7, 6)], snow)
    else: rr = r
    y0 = .3 if kind != 'plain' else -.3
    for s in (-1, 1):   # the roof: tiles, and a slab of snow with an uneven lower edge
        X = lambda u: c + s * (c + ov) * u; Z = lambda u: rr - (rr - e) * u * (c + ov) / c; g.add([(X(0), y0, Z(0)), (X(1), y0, Z(1)), (X(1), d + .2, Z(1)), (X(0), d + .2, Z(0)), (X(1), y0, Z(1) - .12), (X(0), y0, Z(0) - .12), (X(1), d + .2, Z(1) - .12)], [(0, 1, 2, 3), (0, 5, 4, 1), (1, 4, 6, 2)], tile)
        n = int(d / .3); v, f = [], []
        for i in range(n + 1):
            yy = y0 + (d + .2 - y0) * i / n; k = .93 + .09 * noise.noise(Vector((yy * 1.3, x + s, y))); th = .16 + .06 * noise.noise(Vector((yy * .9, y, x)))
            for u, q in ((0, th), (.35, th), (.7, th * 1.05), (k - .02, th), (k, th * .5), (k, .0)): v.append((X(u), yy, Z(u) + q))
            if i: f += [((i - 1) * 6 + j, (i - 1) * 6 + j + 1, i * 6 + j + 1, i * 6 + j) for j in range(5)]
        f += [tuple(range(5, -1, -1))]; g.add(v, f, snow)
        if d > 6 and R.random() < .8:   # a small dormer
            u = .55; yy = R.uniform(d * .35, d * .6); xx, zz = X(u), Z(u); lx = xx + s * .5; g.box(min(xx - s * .9, lx), max(xx - s * .9, lx), yy - .5, yy + .5, zz - .4, zz + .75, m); g.add([(lx + s * .02, yy - .3, zz - .05), (lx + s * .02, yy + .3, zz - .05), (lx + s * .02, yy + .3, zz + .6), (lx + s * .02, yy - .3, zz + .6)], [(0, 1, 2, 3)], R.choice(room)); g.box(min(xx - s * 1.1, lx + s * .15), max(xx - s * 1.1, lx + s * .15), yy - .65, yy + .65, zz + .75, zz + .95, snow)
    for k in range(R.choice((1, 2))): cx, cy = c + R.choice((-1, 1)) * c * .35, R.uniform(1.5, d - 1); g.box(cx - .28, cx + .28, cy - .28, cy + .28, rr - 1.6, rr + .7, stone); g.box(cx - .34, cx + .34, cy - .34, cy + .34, rr + .7, rr + .86, snow)
    fl = max(1, round((e - 3.1) / 2.45)); n = max(2, round(w / 1.75)); ww = .82
    g.box(-.03, w + .03, -.12, .05, 2.95, 3.1, trim); g.box(-.03, w + .03, -.12, .02, 3.1, 3.16, snow)
    for j in range(fl):
        for i in range(n): window(g, w * (i + .5) / n - ww / 2, 3.65 + j * 2.45, ww, 1.4, R.random() < lit)
    if r - e > 2.6:
        q = 2 if w > 5 else 1
        for i in range(q): window(g, c + (i - (q - 1) / 2) * 1.35 - .33, e + .35, .66, 1.05, R.random() < lit)
    if r - e > 3.6: window(g, c - .25, e + 2.1, .5, .75, R.random() < lit)
    dx = R.choice((.18, .5, .82)) * w
    if door:
        g.box(dx - .62, dx + .62, -.1, .05, 0, 2.45, trim); g.box(dx - .47, dx + .47, -.14, .0, 0, 2.05, R.choice((green, red, wood))); g.add([(dx - .47, -.13, 2.1), (dx + .47, -.13, 2.1), (dx + .47, -.13, 2.38), (dx - .47, -.13, 2.38)], [(0, 1, 2, 3)], room[0])
        for a in (w * .04 + .3, w * .55 if dx < w * .4 else w * .04 + .3 if dx > w * .6 else w * .68):
            b = a + w * .28
            if b > w - .2 or a < dx + .7 and b > dx - .7: continue
            g.add([(a, -.03, .8), (b, -.03, .8), (b, -.03, 2.4), (a, -.03, 2.4)], [(0, 1, 2, 3)], shop if R.random() < .65 else dark)
            for u in range(4): q = a + (b - a) * u / 3; g.box(q - .035, q + .035, -.1, .02, .75, 2.45, trim)
            g.box(a - .1, b + .1, -.22, .02, .66, .78, trim); g.box(a - .1, b + .1, -.22, -.02, .78, .85, snow)
    return g.done('house')
P = lambda i: paint[i % len(paint)]
# the two sides of the square; their fronts look at it, turned a little to the camera
y = 6.5; i = 0
for w, e, r, k in ((5.6, 6.6, 10.4, 'step'), (5.0, 5.6, 9.2, 'plain'), (6.0, 7.2, 11.2, 'bell'), (5.2, 6.1, 9.8, 'curl'), (5.6, 6.6, 10.6, 'step')): house(-12.6 + (y - 6.5) * .10, y, math.pi / 2 - .10, w, 9, e, r, k, P((0, 4, 7, 2, 6)[i]), .5); y += w * .995 + .02; i += 1
y = 6.2; i = 0
for w, e, r, k in ((5.2, 5.8, 9.6, 'bell'), (6.0, 7.0, 10.8, 'step'), (5.0, 6.0, 9.6, 'plain'), (5.8, 7.0, 11.0, 'curl'), (5.6, 6.2, 10.0, 'plain')): house(12.6 - (y - 6.2) * .10 - math.sin(.1) * w * 0, y + w, -math.pi / 2 + .10, w, 9, e, r, k, P((3, 1, 5, 4, 0)[i]), .5); y += w * .995 + .02; i += 1
x = -13.2; i = 0
for w, e, r, k, dy in ((5.2, 6.2, 9.8, 'plain', .4), (5.0, 5.4, 9.0, 'step', 0), (5.6, 6.4, 10.2, 'curl', .3), (4.4, 5.2, 8.6, 'bell', -.1)): house(x, 35 + dy, 0, w, 9, e, r, k, P((5, 3, 1, 2)[i]), .6); x += w + .02; i += 1
x += 4.3   # the tower stands here
for w, e, r, k, dy in ((5.4, 6.4, 10.2, 'step', .2), (5.2, 5.4, 9.0, 'plain', .4)): house(x, 35 + dy, 0, w, 9, e, r, k, P(i + 3), .6); x += w + .02; i += 1
for _ in range(34):   # roofs further off
    yy = R.uniform(47, 100); xx = R.uniform(-1, 1) * (yy + 9) * .62; w = R.uniform(5, 8); e = R.uniform(6.5, 9) + (yy - 47) * .10; house(xx, yy, R.choice((0, 0, .3, -.3)), w, R.uniform(8, 12), e, e + w * .75, R.choice(('plain', 'step', 'bell', 'plain')), P(R.randrange(8)), .45, False)
# ---- the clock tower
TX, TY, TW_ = 9.0 - 13.2 + 13.35, 34.2, 4.2; TX = -13.2 + 5.2 + 5 + 5.6 + 4.4 + .08 + 2.15; g = Mesh(Matrix.Translation((TX, TY, 0))); h = TW_ / 2; CZ, CR = 12.55, 1.42
g.box(-h, h, 0, TW_, 0, 14.6, stone)
for s in (-1, 1): g.box(s * h - .28, s * h + .28, -.12, .4, 0, 14.6, trim)
for z in (3.4, 7.0, 10.4, 14.5): g.box(-h - .22, h + .22, -.24, TW_ + .2, z, z + .28, trim); g.box(-h - .20, h + .20, -.22, TW_ + .2, z + .28, z + .40, snow)
g.plate([(-.95, 0), (.95, 0)] + [(.95 * math.cos(a), 1.7 + 1.1 * math.sin(a)) for a in [math.pi * k / 10 for k in range(11)]], -.12, .1, wood)
window(g, -.95, 4.6, .7, 1.6, True); window(g, .25, 4.6, .7, 1.6, True); window(g, -.35, 8.0, .7, 1.7, True)
g.plate([((CR + .24) * math.cos(2 * math.pi * k / 48), CZ + (CR + .24) * math.sin(2 * math.pi * k / 48)) for k in range(48)], -.16, .1, trim); g.plate([(CR * math.cos(2 * math.pi * k / 48), CZ + CR * math.sin(2 * math.pi * k / 48)) for k in range(48)], -.20, -.1, face)
for k in range(12):
    a = 2 * math.pi * k / 12; q = .80 if k % 3 else .74; c, s = math.cos(a), math.sin(a); t = .035 if k % 3 else .07; g.add([(c * CR * q - s * t, -.215, CZ + s * CR * q + c * t), (c * CR * q + s * t, -.215, CZ + s * CR * q - c * t), (c * CR * .95 + s * t, -.215, CZ + s * CR * .95 - c * t), (c * CR * .95 - s * t, -.215, CZ + s * CR * .95 + c * t)], [(0, 1, 2, 3)], iron)
a8 = math.pi / 8; cy = TW_ / 2; g.spin([(2.0, 14.8), (1.9, 15.2)], 8, trim, 0, cy, a8); bell = glow('bell', (1, .55, .2), 5, 'warm')
for k in range(8): a = a8 + 2 * math.pi * k / 8; g.box(1.72 * math.cos(a) - .16, 1.72 * math.cos(a) + .16, cy + 1.72 * math.sin(a) - .16, cy + 1.72 * math.sin(a) + .16, 15.2, 17.0, trim)
g.spin([(.55, 15.3), (.55, 15.9), (.35, 16.5), (.0, 16.6)], 12, bell, 0, cy); g.spin([(2.1, 17.0), (2.1, 17.25)], 8, trim, 0, cy, a8)
g.spin([(2.25, 17.25), (2.05, 17.7), (1.35, 18.2), (.95, 18.9), (.85, 19.3)], 8, snow, 0, cy, a8); g.spin([(.85, 19.3), (.40, 21.1), (.09, 23.0), (.05, 23.9)], 8, copper, 0, cy, a8); g.spin([(0, 22.9), (.17, 23.05), (0, 23.2)], 10, trim, 0, cy)
g.done('tower')
# ---- a church further off
g = Mesh(Matrix.Translation((-13, 82, 0))); g.box(-4, 4, 0, 8, 0, 27, paint[3]); g.box(-3, 3, 7, 34, 0, 20, paint[3]); g.spin([(5.0, 27), (4.6, 28.5), (3.2, 30.2), (2.5, 31.4), (2.5, 34.5), (3.0, 35), (2.4, 36.6), (1.1, 38), (.8, 40)], 8, snow, 0, 4, a8); g.spin([(.8, 40), (.1, 47)], 8, copper, 0, 4, a8)
for z in (20, 26.6): g.box(-4.3, 4.3, -.3, 8.3, z, z + .5, trim)
window(g, -.8, 21.5, 1.6, 3.4, True); g.done('church')
# ---- the square: snow with trodden ways through it
n = 150; hgt = lambda x, y: .05 * noise.noise(Vector((x * .5, y * .5, 0))) + .025 * noise.noise(Vector((x * 2.1, y * 2.1, 3))) + .35 * max(0, (abs(x) - 9.4) / 2.6) ** 2 * (1 if y > 5 else 0)
v = [(-32 + 64 * i / n, -9 + 120 * (j / n) ** 1.7, 0) for j in range(n + 1) for i in range(n + 1)]; v = [(a, b, min(.6, hgt(a, b)) if b < 40 else 0) for a, b, _ in v]
g = Mesh(); road = mat('road', (.72, .76, .83), .75); g.add(v, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)], road); g.done('square', True)
t = road.node_tree; b = t.nodes['Principled BSDF']; geo = t.nodes.new('ShaderNodeNewGeometry')
def tex(kind, scale, out, detail=5): q = t.nodes.new(kind); q.inputs['Scale'].default_value = scale; (q.inputs.get('Detail') and setattr(q.inputs['Detail'], 'default_value', detail)); t.links.new(geo.outputs['Position'], q.inputs['Vector']); return q.outputs[out]
def math_(op, a, b_): q = t.nodes.new('ShaderNodeMath'); q.operation = op; [t.links.new(z, q.inputs[i]) if hasattr(z, 'node') else setattr(q.inputs[i], 'default_value', z) for i, z in enumerate((a, b_))]; return q.outputs[0]
sx = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(geo.outputs['Position'], sx.inputs[0]); px, py = sx.outputs[0], sx.outputs[1]
way = lambda c0, k, wd: math_('SUBTRACT', 1, math_('DIVIDE', math_('ABSOLUTE', math_('SUBTRACT', px, math_('ADD', c0, math_('MULTIPLY', py, k))), 0), wd))
w_ = math_('MAXIMUM', way(.2, .15, 1.7), math_('MAXIMUM', way(3.2, -.35, 1.1), way(4.6, .16, .9))); w_ = math_('ADD', w_, math_('MULTIPLY', math_('SUBTRACT', tex('ShaderNodeTexNoise', 1.6, 0), .5), 2.6))
mr = t.nodes.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'; t.links.new(w_, mr.inputs[0]); mr.inputs[1].default_value = -.1; mr.inputs[2].default_value = 1.3; mr.inputs[4].default_value = .72
vo = t.nodes.new('ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; vo.inputs['Scale'].default_value = 5.5; t.links.new(geo.outputs['Position'], vo.inputs['Vector']); cb = t.nodes.new('ShaderNodeMapRange'); t.links.new(vo.outputs[0], cb.inputs[0]); cb.inputs[2].default_value = .12
mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; t.links.new(mr.outputs[0], mx.inputs[0]); mx.inputs[6].default_value = (.78, .82, .89, 1); mx.inputs[7].default_value = (.13, .12, .13, 1); t.links.new(mx.outputs[2], b.inputs['Base Color']); ro = t.nodes.new('ShaderNodeMapRange'); t.links.new(mr.outputs[0], ro.inputs[0]); ro.inputs[3].default_value = .8; ro.inputs[4].default_value = .32; t.links.new(ro.outputs[0], b.inputs['Roughness'])
hh = math_('ADD', math_('MULTIPLY', cb.outputs[0], math_('MULTIPLY', mr.outputs[0], .7)), math_('MULTIPLY', tex('ShaderNodeTexNoise', 7, 0), 1.1)); bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .7; bp.inputs['Distance'].default_value = .06; t.links.new(hh, bp.inputs['Height']); t.links.new(bp.outputs[0], b.inputs['Normal'])
# ---- the tree
fir = mat('fir', (.018, .055, .030), .8, .4, 5); tw = Mesh(); rr = random.Random(4)
def needles(M, L, m):
    for i in range(int(L * 46)):
        u = i / int(L * 46) * L
        for s in (-1, 1): l = .10 * (1 - .5 * u / L); a = rr.uniform(.5, 1.1) * s; q = Vector((u, 0, 0)); d = Vector((math.cos(a), math.sin(a), rr.uniform(-.5, .5))) * l; e = Vector((.012, 0, 0)); M_ = M; tw.add([M_ @ (q - e), M_ @ (q + e), M_ @ (q + d)], [(0, 1, 2)], m)
needles(Matrix(), 1, fir)
for i in range(7):
    for s in (-1, 1): u = .15 + i * .11; needles(Matrix.Translation((u, 0, 0)) @ Matrix.Rotation(s * .85, 4, 'Z'), .42 * (1.1 - u), fir)
def lump(p, d, r): tw.add([(p[0] + d[0] * u + r * k * math.cos(a) * -d[1], p[1] + d[1] * u + r * k * math.cos(a) * d[0], .012 + r * k * .6 * max(0, math.sin(a))) for u, k in ((0, .3), (.3, 1), (.7, .8), (1, .1)) for a in [math.pi * j / 4 for j in range(5)]], [(j * 5 + k, j * 5 + k + 1, j * 5 + k + 6, j * 5 + k + 5) for j in range(3) for k in range(4)], snow)
lump((.25, 0), (.7, 0), .055)
for i in (1, 3, 5): 
    for s in (-1, 1): u = .15 + i * .11; L = .36 * (1.1 - u); lump((u + .03, s * .03), (L * .66, s * L * .75), .035)
twig = tw.done('twig'); twig.hide_render = True; KX, KY, KH, KR = -4.3, 13.5, 9.0, 2.75
for i in range(1500):
    u = 1 - math.sqrt(rr.random()); z = .8 + (KH - 1.1) * u; r = KR * (1 - u) ** .92 + .10; a = i * 2.39996; L = min(1.15, .35 + r * .5); o = bpy.data.objects.new('t', twig.data); sc.collection.objects.link(o); s0 = max(0, r - L); o.location = (KX + math.cos(a) * s0, KY + math.sin(a) * s0, z + rr.uniform(-.1, .1)); o.scale = (L, L * rr.uniform(.8, 1.1), L); o.rotation_euler = (rr.uniform(-.3, .3), rr.uniform(.12, .5) - .5 * max(0, u - .8), a + rr.uniform(-.25, .25))
g = Mesh(Matrix.Translation((KX, KY, 0))); g.spin([(.22, 0), (.16, 4), (.04, KH)], 10, wood); g.spin([(KR * .78, .9), (.08, KH - .5)], 24, mat('core', (.006, .014, .010), .9)); g.done('trunk')
ball = [mat('b0', (.45, .02, .015), .18), mat('b1', (.60, .35, .06), .2)]; star = glow('star', (1, .74, .30), 16, 'fairy'); bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=1); so = bpy.context.object; so.hide_render = True
for m in ball: d = so.data.copy(); d.materials.clear(); d.materials.append(m); d.polygons.foreach_set('use_smooth', [True] * len(d.polygons)); m['mesh'] = d.name
def orb(p, r, d): o = bpy.data.objects.new('o', d); sc.collection.objects.link(o); o.location = p; o.scale = (r,) * 3; return o
for i in range(150): u = 1 - math.sqrt(rr.random()); z = .9 + (KH - 1.3) * u; r = KR * (1 - u) ** .92 + .16; a = rr.uniform(0, 6.283); orb((KX + r * math.cos(a), KY + r * math.sin(a), z), rr.uniform(.07, .11), bpy.data.meshes[ball[i % 2]['mesh']])
for i in range(560): u = (i + .5) / 560; u = 1 - math.sqrt(1 - u); z = .85 + (KH - 1.15) * u; r = KR * (1 - u) ** .92 + .17; a = u * 6.283 * 13; BULB.append(((KX + r * math.cos(a), KY + r * math.sin(a), z), 1))
g = Mesh(Matrix.Translation((KX, KY - .05, KH + .32))); g.plate([((.46 if k % 2 == 0 else .19) * math.sin(math.pi * k / 5), (.46 if k % 2 == 0 else .19) * math.cos(math.pi * k / 5)) for k in range(10)][::-1], -.05, .05, star); g.done('star')
# ---- garlands over the square, market huts, lanterns
def tube(pts, r, m): c = bpy.data.curves.new('t', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; s = c.splines.new('POLY'); s.points.add(len(pts) - 1); [setattr(p, 'co', (*q, 1)) for p, q in zip(s.points, pts)]; c.materials.append(m); link('t', c)
def garland(a, b, dip, step=.42, kind=0): a, b = Vector(a), Vector(b); n = int((b - a).length / step); f = lambda u: a.lerp(b, u) - Vector((0, 0, dip * 4 * u * (1 - u))); tube([f(i / 30) for i in range(31)], .012, iron); BULB.extend((tuple(f((i + .5) / n) - Vector((0, 0, .07))), kind) for i in range(n))
for a, b, d in (((-11.9, 11.5, 7.9), (12.0, 13.5, 7.7), 1.3), ((-11.4, 18.5, 8.2), (11.6, 17.5, 8.4), 1.3), ((-11.0, 24.5, 8.2), (11.0, 25.5, 8.2), 1.2), ((-10.6, 31, 8.4), (10.6, 30, 8.4), 1.1)): garland(a, b, d)
def hut(x, y, ang, w=2.7):
    M = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(ang, 4, 'Z'); g = Mesh(M); c = w / 2; g.box(-c, c, 0, 2, 0, 1.0, wood); g.box(-c, c, 1.9, 2, 1, 2.3, wood); g.box(-c - .1, c + .1, -.25, .15, 1.0, 1.08, wood)
    for s in (-1, 1): g.box(s * c - .06, s * c + .06, 0, .12, 0, 2.3, wood); g.box(s * c - .04, s * c + .04, .1, 2, 1, 2.3, wood)
    g.add([(-c, 1.85, 1.05), (c, 1.85, 1.05), (c, 1.85, 2.25), (-c, 1.85, 2.25)], [(0, 1, 2, 3)], shop)
    for i in range(11): u = -c + .2 + i * (w - .4) / 10; k = R.uniform(.12, .3); g.box(u - .08, u + .08, .1, .4, 1.08, 1.08 + k, R.choice((red, green, ball[1], trim, wood)))
    ym = .85; top = [(-c - .3, 2.25), (0, 3.25), (c + .3, 2.25)]
    g.add([(-c, 0.02, 2.3), (c, .02, 2.3), (0, .02, 3.15)], [(0, 1, 2)], wood)
    for s in (0, 1): (a, za), (b, zb) = top[s], top[s + 1]; g.add([(a, -.45, za), (b, -.45, zb), (b, 2.2, zb), (a, 2.2, za), (a, -.45, za + .2), (b, -.45, zb + .2), (b, 2.2, zb + .2), (a, 2.2, za + .2)], [(0, 1, 5, 4), (4, 5, 6, 7), (3, 0, 4, 7), (1, 2, 6, 5)], snow); g.add([(a, -.47, za - .1), (b, -.47, zb - .1), (b, -.47, zb), (a, -.47, za)], [(0, 1, 2, 3)], wood)
    g.done('hut'); n = 9
    for s in (0, 1): BULB.extend((tuple(M @ Vector((top[s][0] + (top[s + 1][0] - top[s][0]) * (i + .5) / n, -.52, top[s][1] + (top[s + 1][1] - top[s][1]) * (i + .5) / n - .12))), 2) for i in range(n))
hut(6.9, 14.0, -.45); hut(8.3, 19.0, -.6); hut(-8.7, 18.5, .55); hut(7.4, 25.5, -.4); hut(-7.8, 25.5, .4); hut(.2, 29.5, 0)
def lantern(x, y):
    g = Mesh(Matrix.Translation((x, y, 0))); g.spin([(.17, 0), (.15, .5), (.07, .65), (.05, 3.1), (.10, 3.15), (.05, 3.25)], 10, iron); g.spin([(.14, 3.28), (.21, 3.7)], 6, glow('lamp', (1, .60, .25), 42, 'warm')); g.spin([(.27, 3.7), (.10, 3.92), (0, 4.02)], 6, iron); g.spin([(.26, 3.73), (.17, 3.92), (0, 4.0)], 8, snow)
    for k in range(6): a = 2 * math.pi * k / 6; g.box(.2 * math.cos(a) - .012, .2 * math.cos(a) + .012, .2 * math.sin(a) - .012, .2 * math.sin(a) + .012, 3.25, 3.72, iron)
    g.done('lantern')
for p in ((-8.6, 9.5), (7.9, 9.8), (3.3, 20), (-1.4, 23), (9.2, 28.5), (-9.4, 28)): lantern(*p)
# a snowman by the tree
g = Mesh(Matrix.Translation((-1.3, 11.8, 0))); ball_ = lambda r, z, m, cx=0, cy=0: g.spin([(r * math.sin(math.pi * k / 10), z - r * math.cos(math.pi * k / 10)) for k in range(11)], 18, m, cx, cy)
ball_(.44, .38, snow); ball_(.31, .98, snow); ball_(.22, 1.42, snow); g.spin([(.30, 1.58), (.30, 1.61), (.17, 1.62), (.17, 1.92), (0, 1.92)], 16, iron); g.spin([(.23, 1.20), (.26, 1.25), (.21, 1.30)], 16, red)
for q in ((-.075, -.205, 1.47), (.075, -.205, 1.47), (0, -.31, 1.05), (0, -.30, .92)): ball_(.026, q[2], iron, q[0], q[1])
g.add([(-.03, -.2, 1.42), (.03, -.2, 1.42), (0, -.2, 1.47), (0.02, -.48, 1.41)], [(0, 1, 3), (1, 2, 3), (2, 0, 3)], mat('carrot', (.7, .16, .02), .6)); g.done('snowman', True)
# ---- the bulbs: small lamps here (they light the snow round them), drawn again live by the scene
BC = {0: (1, .66, .30), 1: (1, .60, .24), 2: (1, .55, .22)}; so2 = {k: so.data.copy() for k in BC}
for k, d in so2.items(): d.materials.clear(); d.materials.append(glow(f'bulb{k}', BC[k], {0: 26, 1: 15, 2: 14}[k], 'fairy'))
for p, k in BULB: orb(p, .034, so2[k])
# ---- what lights the snow: the moon, warm floodlights on the towers, the fireworks
def light(kind, name, loc, to, e, col, grp, size=1, spot=1): l = bpy.data.lights.new(name, kind); o = link(name, l); l.color = col; o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); EM.append(((l, 'energy'), e, grp)); (kind == 'SPOT' and setattr(l, 'spot_size', spot)); (setattr(l, 'angle', .02) if kind == 'SUN' else setattr(l, 'shadow_soft_size', size)); return l
light('SUN', 'moon', (-14, -16, 24), (0, 14, 0), .34, (.52, .68, 1), 'night'); light('SPOT', 'fl', (TX - 1, 26, 9), (TX, 35, 15), 2600, (1, .66, .36), 'warm', .5, .75); light('SPOT', 'fl2', (-13, 62, 16), (-13, 82, 34), 16000, (1, .68, .40), 'warm', 1, .9)
for i, (x_, y_) in enumerate(((-8.6, 9.5), (7.9, 9.8), (3.3, 20), (-1.4, 23), (9.2, 28.5), (-9.4, 28))): light('POINT', f'l{i}', (x_, y_ - .35, 3.35), (0, 0, 0), 210, (1, .56, .22), 'warm', .12)
light('POINT', 'f1', (3, 52, 34), (0, 0, 0), 52000, (1, 1, 1), 'fire', 3); light('POINT', 'f2', (-5, 6, 26), (0, 0, 0), 9000, (1, 1, 1), 'fire', 2)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; T = w.node_tree; bg = T.nodes['Background']; tc = T.nodes.new('ShaderNodeTexCoord'); sp = T.nodes.new('ShaderNodeSeparateXYZ'); T.links.new(tc.outputs['Generated'], sp.inputs[0]); rp = T.nodes.new('ShaderNodeValToRGB'); T.links.new(sp.outputs[2], rp.inputs[0]); T.links.new(rp.outputs[0], bg.inputs[0]); q = rp.color_ramp.elements
q[0].position = 0; q[0].color = (.30, .27, .42, 1); q[1].position = 1; q[1].color = (.022, .045, .13, 1)
for p, c in ((.12, (.17, .20, .42, 1)), (.30, (.065, .11, .29, 1))): z = q.new(p); z.color = c
cam = bpy.data.cameras.new('cam'); co = link('cam', cam); co.location = (0, -9, 1.7); co.rotation_euler = (Vector((0, 0, 3.1)) - co.location).to_track_quat('-Z', 'Y').to_euler(); sc.camera = co; cam.sensor_fit = 'VERTICAL'; cam.angle = math.radians(40)   # new-year-snow-math.js CAM: change both or neither
bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); eye = co.location; L = []
for p, k in BULB:   # which bulbs the camera sees
    p = Vector(p); d = p - eye; ok = not sc.ray_cast(dg, eye, d.normalized(), distance=d.length - .12)[0]
    if ok: L += [round(p.x, 3), round(p.z, 3), round(-p.y, 3), k]
json.dump({'bulbs': L, 'clock': [TX, CZ, -(TY - .22), CR]}, open(f'{OUT}/lights.json', 'w'), separators=(',', ':')); print('bulbs seen', len(L) // 4, 'of', len(BULB), flush=True)
sc.render.engine = 'CYCLES'; sc.cycles.samples = N; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = .03; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 4; sc.cycles.sample_clamp_indirect = 3; sc.cycles.sample_clamp_direct = 30
sc.render.resolution_x = W; sc.render.resolution_y = H; sc.view_settings.view_transform = 'Standard'; sc.render.use_persistent_data = True; bpy.context.view_layer.use_pass_mist = True; w.mist_settings.start = 12; w.mist_settings.depth = 400; w.mist_settings.falloff = 'LINEAR'
sc.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'; sc.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
for p in PASS:
    if p == 'mask': sc.cycles.samples = 24; sc.cycles.max_bounces = 0; sc.cycles.use_denoising = False
    for s, k, grp in EM:
        v = k if grp == p else 0
        if isinstance(s, tuple): setattr(*s, v)
        else: s.default_value = v
    bg.inputs[1].default_value = .55 if p == 'night' else 0
    sc.render.filepath = f'{OUT}/{p}.exr'; bpy.ops.render.render(write_still=True); print('done', p, flush=True)
