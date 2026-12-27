# 52 Falling Leaves (docs/scenes/52-falling-leaves.md): makes the falling-leaf models and the leaf atlas in Blender
# 5.3.1: five species of our own outlines (no outside model or photo), curled with Blender's modifiers. Fixed seed (7).
#   blender --background --factory-startup --python tools/blender/52-leaves.py -- out/52
#   (or python3 tools/blender/52-leaves.py out/52 with the bpy 5.3.1 module, as the prototype was made; either way
#   with numpy and pillow: Blender's own Python has numpy but not pillow, add it with its python -m pip install pillow)
# -> out/52/leaves.json (two levels of detail), leaves.jpg, leaves.blend (the .blend for 52-forest.py; never committed).
# leaves.json and leaves.jpg go to experiments/assets/52/, described in experiments/assets/52/assets.json
import bpy, sys, json, math, random
from mathutils import Vector, noise
from mathutils.geometry import delaunay_2d_cdt
import numpy as np
from PIL import Image, ImageFilter
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]; OUT = A[0]; R = random.Random(7)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
S = math.sin; P = math.pi
def pinnate(width, peak, teeth, tooth, lobes=0, lobe=0, n=46):
    """right half, stem to tip: y -0.5 .. 0.5"""
    pts = [(.007, -.5), (.006, -.40), (.008, -.30)]
    for i in range(1, n):
        u = i / n; w = width * (S(P * u ** peak)) ** .8
        if lobes: w *= 1 - lobe * (.5 + .5 * math.cos(2 * P * lobes * u ** .9)) * min(1, u * 5) * min(1, (1 - u) * 4)
        if teeth: w += tooth * ((u * teeth) % 1) * min(1, 5 * u, 5 * (1 - u))
        pts.append((max(.008, w), -.30 + .8 * u))
    return pts + [(0, .5)]
def poly(p, step=.035):
    out = []
    for a, b in zip(p, p[1:]):
        k = max(1, round(math.dist(a, b) / step)); out += [(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k) for i in range(k)]
    return out + [p[-1]]
maple = [(.007,-.5),(.006,-.36),(.009,-.2),(.10,-.24),(.20,-.215),(.17,-.16),(.27,-.12),(.25,-.08),(.32,-.03),(.36,.07),(.42,.09),(.41,.15),(.49,.235),(.38,.215),(.35,.255),(.27,.20),(.17,.15),(.155,.17),(.20,.27),(.175,.31),(.185,.375),(.115,.36),(.075,.42),(0,.5)]
def ginkgo():
    pts = [(.007, -.5), (.006, -.3), (.014, -.12)]
    for i in range(29):
        a = 1.28 * (1 - i / 28); r = .5 + .018 * S(i * 1.9) - (.13 * max(0, 1 - i and 0)); r -= .20 * max(0, 1 - a / .10)
        pts.append((r * S(a), -.10 + r * math.cos(a) * 1.0))
    pts[-1] = (0, pts[-1][1]); return pts
SPEC = [
 dict(n='birch',  half=pinnate(.29, .62, 15, .022), veins=('pin', 7, .55), bend=(38, 26), tw=14),
 dict(n='oak',    half=pinnate(.27, 1.22, 0, 0, 4.5, .46, 60), veins=('pin', 6, .5), bend=(46, -34), tw=-20),
 dict(n='maple',  half=poly(maple), veins=('palm',), bend=(30, 40), tw=10),
 dict(n='cherry', half=pinnate(.145, .85, 0, 0), veins=('pin', 9, .7), bend=(70, 40), tw=36),
 dict(n='ginkgo', half=ginkgo(), veins=('fan', 19), bend=(24, -38), tw=8),
]
def act(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def apply(o):
    act(o)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
def flat(half, grid):
    ring = half + [(-x, y) for x, y in reversed(half) if x > 1e-6]
    pts = [Vector(p) for p in ring]; n = len(pts); edges = [(i, (i + 1) % n) for i in range(n)]
    ys = np.arange(-.3, .5, grid)
    def inside(x, y):
        c = False
        for i in range(n):
            a, b = pts[i], pts[i - 1]
            if (a.y > y) != (b.y > y) and x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x: c = not c
        return c
    near = lambda x, y: min((p - Vector((x, y))).length for p in pts) < grid * .45
    for j, y in enumerate(ys):
        for x in np.arange(-.5, .5001, grid):
            if inside(x, y) and not near(x, y): pts.append(Vector((x, float(y))))
    v, e, f, *_ = delaunay_2d_cdt(pts, edges, [], 1, 1e-6); return v, f
def curl(o, s, k):
    act(o); bpy.ops.object.mode_set(mode='OBJECT')
    tex = bpy.data.textures.new('c', 'CLOUDS'); tex.noise_scale = .42
    m = o.modifiers.new('ripple', 'DISPLACE'); m.texture = tex; m.strength = .09; m.mid_level = .5
    # the axis: X bends the leaf along its length, Y rolls its sides together
    for axis, a in (('X', s['bend'][0]), ('Y', s['bend'][1])):
        e = bpy.data.objects.new('ax', None); sc.collection.objects.link(e)
        m = o.modifiers.new('bend', 'SIMPLE_DEFORM'); m.deform_method = 'BEND'; m.deform_axis = axis; m.angle = math.radians(a)
    m = o.modifiers.new('twist', 'SIMPLE_DEFORM'); m.deform_method = 'TWIST'; m.deform_axis = 'Y'; m.angle = math.radians(s['tw'])
def mesh(s, grid, name, keep=1):
    v, f = flat(s['half'], grid); me = bpy.data.meshes.new(name); me.from_pydata([(p.x, p.y, 0) for p in v], [], f)
    uv = me.uv_layers.new(name='uv')
    for l in me.loops: p = me.vertices[l.vertex_index].co; uv.data[l.index].uv = (p.x + .5, p.y + .5)
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); act(o)
    if me.polygons[0].normal.z < 0: me.flip_normals()
    if keep < 1:
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = keep; apply(o)
    curl(o, s, 1); apply(o); o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons)); return o
data = []
for i, s in enumerate(SPEC):
    rec = {'name': s['n'], 'lod': []}
    for lod, (g, keep) in enumerate([(.10, 1), (.17, .62)]):
        o = mesh(s, g, f"{s['n']}{lod}", keep); me = o.data; c = sum((v.co for v in me.vertices), Vector()) / len(me.vertices)
        uvs = {}
        for l in me.loops: uvs[l.vertex_index] = me.uv_layers[0].data[l.index].uv[:]
        me.calc_loop_triangles(); vs = []
        for v in me.vertices:
            q = v.co - c; n = v.normal; u = uvs.get(v.index, (0, 0)); vs += [round(x, 4) for x in (*q, *n, *u)]
        rec['lod'].append({'v': vs, 'i': [k for t in me.loop_triangles for k in t.vertices]})
        o.location.x = i * 1.2; o.location.y = -lod * 1.3
        print(s['n'], lod, len(me.vertices), 'verts', len(me.loop_triangles), 'tris', 'dims', [round(d, 2) for d in o.dimensions])
    data.append(rec)
json.dump(data, open(OUT + '/leaves.json', 'w'), separators=(',', ':'))
bpy.ops.wm.save_as_mainfile(filepath=OUT + '/leaves.blend')
# ---- the atlas: veins as tapered curves rendered by Cycles straight from above, five tiles in a row
for o in list(sc.objects): bpy.data.objects.remove(o)
def em(col):
    m = bpy.data.materials.new('e'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); e = t.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*col, 1); q = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(e.outputs[0], q.inputs[0]); return m
white = em((1, 1, 1)); grey = em((.42, .42, .42))
def vein(pts, r, i, mat):
    c = bpy.data.curves.new('v', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 1; sp = c.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for k, (x, y) in enumerate(pts): sp.points[k].co = (x + i, y, .01, 1); sp.points[k].radius = 1 - .75 * k / (len(pts) - 1)
    c.materials.append(mat); sc.collection.objects.link(bpy.data.objects.new('v', c))
def bow(a, ang, L, k, n=9):
    p = [a]; 
    for j in range(n): t = ang + k * j / n; p.append((p[-1][0] + L / n * S(t), p[-1][1] + L / n * math.cos(t)))
    return p
def side(a, ang, L, i, k=-.35, r=.0042):
    for sg in (1, -1):
        m = bow(a, ang * sg, L, k * sg); vein(m, r, i, white)
        for q in range(1, len(m) - 1): 
            for z in (1, -1): vein(bow(m[q], ang * sg + z * .85, L * .16 * R.uniform(.7, 1.2), 0, 4), .0016, i, grey)
for i, s in enumerate(SPEC):
    k = s['veins']
    if k[0] == 'pin':
        vein([(0, -.5), (0, -.3), (0, 0), (0, .49)], .0085, i, white)
        for j in range(k[1]):
            y = -.24 + .62 * j / k[1]; side((0, y), k[2] * 1.35, .36 * (1 - .45 * j / k[1]), i, -.55)
    elif k[0] == 'palm':
        vein([(0, -.5), (0, -.2)], .008, i, white); vein([(0, -.2), (0, .1), (0, .49)], .0075, i, white)
        for ang, L in ((.82, .62), (1.42, .34)):
            for sg in (1, -1):
                m = bow((0, -.2), ang * sg, L, .02 * sg); vein(m, .006, i, white)
                for q in range(2, 9):
                    for z in (1, -1): vein(bow(m[q], ang * sg + z * .75, .13, 0, 5), .0028, i, grey)
        for y in (-.02, .06, .14, .22, .3): side((0, y), .75, .15, i, 0, .0034)
    else:
        vein([(0, -.5), (0, -.12)], .009, i, white)
        for j in range(k[1] * 2 + 1): vein(bow((0, -.12), (j / k[1] - 1) * 1.26, .54, 0), .0032, i, white if j % 2 else grey)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 5; co = bpy.data.objects.new('c', cam); co.location = (2, 0, 2); sc.collection.objects.link(co); sc.camera = co
sc.render.engine = 'CYCLES'; sc.cycles.samples = 12; sc.cycles.use_denoising = False; sc.view_settings.view_transform = 'Raw'
sc.render.resolution_x = 2560; sc.render.resolution_y = 512; sc.render.filepath = OUT + '/veins.png'; bpy.ops.render.render(write_still=True)
V = Image.open(OUT + '/veins.png').convert('L').filter(ImageFilter.GaussianBlur(.8))
# blotches from Blender's noise, and how close the edge is (0 at the edge, 1 well inside)
from PIL import ImageDraw
M = Image.new('L', (2560, 512)); d = ImageDraw.Draw(M)
for i, s in enumerate(SPEC):
    ring = s['half'] + [(-x, y) for x, y in reversed(s['half'])]; d.polygon([((x + .5 + i) * 512, (.5 - y) * 512) for x, y in ring], fill=255)
E = M.filter(ImageFilter.GaussianBlur(20)); E = E.point(lambda x: max(0, min(255, int((x - 118) * 2.1))))
b = np.zeros((128, 640)); 
for y in range(128):
    for x in range(640):
        q = Vector((x / 128 * 3.2, y / 128 * 3.2, 3.3)); b[y, x] = .5 + .42 * noise.fractal(q, 1, 2, 4) + .22 * max(0, noise.noise(q * 4.1)) 
B = Image.fromarray((np.clip(b, 0, 1) * 255).astype('uint8')).resize((2560, 512), Image.BICUBIC)
Image.merge('RGB', (V, B, E)).save(OUT + '/leaves.jpg', quality=88)
# a look at the shapes, lit
