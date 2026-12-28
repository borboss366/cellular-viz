# 47 · the tiger's jungle made in Blender (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md): what the factory's parts
# share. Made with Blender 5.3.1 (Homebrew cask), headless. Each part (tiger.py, stripes.py, leaves.py, watchers.py,
# forest.py, backdrop.py) works on out/47-tiger.blend: it opens the file when it is there, makes its own collection
# again from nothing, and saves it. build.py runs them in order in one Blender.
#
# Frames: the numbers here are 47's, in three's world (experiments/47-tiger-leaves-math.mjs, read only): the camera at
# z = 10 looks at the origin, y up, +z towards the room. V() turns a point into Blender's axes (z up, the camera looking
# along +y), so three's (x, y, z) is Blender's (x, -z, y). A tiger's own units are 47's too: it faces +x, its paws on
# y = 0, about 2.3 long and 1 high at the shoulder; T() turns them into Blender's (x ahead, -y its near side, z up).
import bpy, math, os, sys
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
OUT_DIR = os.path.join(REPO, 'out', '47-tiger')
BLEND = os.path.join(REPO, 'out', '47-tiger.blend')
SEED = 47

# ---- 47's numbers, copied (the maths module is JavaScript; stage 2's test checks these against it)
CAM = {'Z': 10.0, 'FOV': 35.0}
def halfH(z): return (CAM['Z'] - z) * math.tan(math.radians(CAM['FOV'] / 2))
def halfW(z): return halfH(z) * 16 / 9
KIND = ['banana', 'fan', 'monstera', 'sword', 'fern', 'round']
ASPECT = [0.34, 0.95, 0.5, 0.07, 0.32, 0.5]
LAYERS = [
    {'z': 7.0, 'n': 6, 'len': (0.75, 1.05), 'light': 0.3, 'place': 'edge', 'kinds': [0, 2, 5, 1, 3], 'part': 1},
    {'z': 5.0, 'n': 12, 'len': (0.55, 0.8), 'light': 0.6, 'place': 'edge', 'kinds': [0, 2, 4, 5, 1, 3], 'part': 1},
    {'z': 3.0, 'n': 26, 'len': (0.34, 0.52), 'light': 0.92, 'place': 'all', 'kinds': [0, 1, 2, 3, 4, 5], 'part': 1},
    {'z': 0.0, 'n': 34, 'len': (0.3, 0.46), 'light': 0.5, 'place': 'all', 'kinds': [0, 1, 2, 3, 4, 5], 'part': 0},
    {'z': -2.5, 'n': 42, 'len': (0.28, 0.42), 'light': 0.26, 'place': 'all', 'kinds': [0, 1, 2, 4, 5, 3], 'part': 0},
    {'z': -5.0, 'n': 48, 'len': (0.26, 0.4), 'light': 0.12, 'place': 'all', 'kinds': [0, 1, 2, 4, 5, 3], 'part': 0},
]
TIGER_Z = {'DROP': 1.6, 'VERSE': 3.6}
CROSS = {'SCALE': 1.35, 'GROUND': -2.25}
FRONT_MAX, DENSITY_MAX = 1.15, 1.5
GAIT = {'STRIDE': 1.5, 'DUTY': 0.68, 'LIFT': 0.16}
# 47's leaf spring and the bar's gust (experiments/47-tiger-leaves-math.mjs: SPRING, WIND.GUST, gustX, springStep);
# tiger47-stage3.test.mjs checks these copies against it (review 1 of #683: leaf_clips.py had its own)
SPRING = {'K': 60.0, 'C': 7.0, 'KICK_V': 0.6, 'MAX_D': 0.25}
WIND_GUST = [0.0, 0.12, 0.3]


def gust_x(beats, bpb=4):
    """47's gustX: off the left edge on the downbeat to off the right edge by the bar's end (-1.4 ... 1.4)"""
    b = max(1, bpb); f = ((beats / b) % 1 + 1) % 1
    return -1.4 + 2.8 * f


def spring_push(n, dt, kicks):
    """47's springStep on dx alone, from rest, a kick (KICK_V at full size) at each frame in `kicks`: → dx a frame"""
    dt = max(0.0, min(0.05, dt)); dx = vx = 0.0; out = []
    for f in range(n):
        if f in kicks: vx += SPRING['KICK_V']
        vx += (-SPRING['K'] * dx - SPRING['C'] * vx) * dt
        dx = max(-SPRING['MAX_D'], min(SPRING['MAX_D'], dx + vx * dt))
        out.append(dx)
    return out
FLICK = {'FORE': 1.9, 'HIND': 0.7, 'END': 0.74}
LEGS = [
    {'name': 'hindL', 'off': 0.0, 'hip': (-0.6, 0.9), 'a': 0.5, 'b': 0.55, 'bend': 1, 'near': True},
    {'name': 'foreL', 'off': 0.25, 'hip': (0.58, 0.84), 'a': 0.45, 'b': 0.48, 'bend': -1, 'near': True},
    {'name': 'hindR', 'off': 0.5, 'hip': (-0.52, 0.9), 'a': 0.5, 'b': 0.55, 'bend': 1, 'near': False},
    {'name': 'foreR', 'off': 0.75, 'hip': (0.66, 0.84), 'a': 0.45, 'b': 0.48, 'bend': -1, 'near': False},
]
# the held states of 47-tiger-leaves.mjs's ?qaPhase= (the check's stills): where the tiger stands, its stride's phase,
# go and the head's turn; the leaves part on the drop and the look, and the density knob is held at 0.5
PHASES = {
    'jungle': {'tiger': None, 'part': 0.0},
    'drop': {'tiger': {'x': -2.2, 'ph': 0.35, 'go': 1.0, 'turn': 0.0}, 'part': 1.0},
    'look': {'tiger': {'x': -1.4, 'ph': 0.12, 'go': 0.4, 'turn': 1.0}, 'part': 1.0},
}

# 47's palette (docs/scenes/47-tiger-leaves.md), sRGB hex -> linear, as Blender's shaders mix colours
def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def hexlin(h):
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (1, 3, 5)) + (1.0,)
PAL = {k: hexlin(v) for k, v in {
    'g0': '#0e2a1c', 'g1': '#1d5236', 'g2': '#2f7a4a', 'rib': '#5f9e6e', 'moon': '#9cc7c4',
    'r0': '#8a3b1e', 'r1': '#5a2412', 'orange': '#e8862a', 'cream': '#e6d2a8', 'amber': '#ffc23d'}.items()}


# ---- 47's seeded hash (hash2 and unit), bit for bit: Math.imul is a 32-bit multiply
def _imul(a, b):
    return ((a & 0xffffffff) * (b & 0xffffffff)) & 0xffffffff
def hash2(a, b):
    h = (_imul(a, 0x27d4eb2d) ^ _imul((b + 0x9e3779b9) & 0xffffffff, 0x85ebca6b)) & 0xffffffff
    h = _imul(h ^ (h >> 15), 0x2c1b3c6d); h = _imul(h ^ (h >> 12), 0x297a2d39)
    return (h ^ (h >> 15)) & 0xffffffff
def unit(a, b):
    return hash2(a, b) / 4294967296
def lerp(a, b, t): return a + (b - a) * t
def clamp01(x): return max(0.0, min(1.0, x))
def smooth(a, b, x):
    t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t)


def layout_of(seed=1):
    """47's layoutOf: every leaf at the most the density knob can ask for, front to back (the same places, kinds,
    lengths, angles, tones and ranks as the scene's)"""
    out = []
    for li, L in enumerate(LAYERS):
        hh, hw = halfH(L['z']), halfW(L['z'])
        n = round(L['n'] * (FRONT_MAX if li < 2 else DENSITY_MAX) + 1e-9)
        for k in range(n):
            u = lambda j: unit(seed * 7919 + li * 1031 + k, j)
            if L['place'] == 'edge':
                side, t = k % 3, (k + u(1)) / n
                if side == 0:
                    x = -hw * (0.95 + 0.2 * u(2)); y = -hh + 2 * hh * lerp(0.05, 0.95, u(3)); ang = -lerp(0.5, 1.3, u(4))
                elif side == 2:
                    x = hw * (0.95 + 0.2 * u(2)); y = -hh + 2 * hh * lerp(0.05, 0.95, u(3)); ang = lerp(0.5, 1.3, u(4))
                else:
                    x = hw * (2 * t - 1) * 1.1; y = -hh * (1.05 + 0.1 * u(3)); ang = (1 if x > 0 else -1) * lerp(0.0, 0.7, u(4))
            else:
                cols = max(2, round(math.sqrt(n * 16 / 9))); rows = math.ceil(n / cols); c = k % cols; r = k // cols
                x = -hw * 1.1 + 2.2 * hw * (c + u(1)) / cols
                y = -hh * 1.15 + 2.1 * hh * (r + u(2)) / rows - 0.25 * hh
                ang = (u(4) - 0.5) * 2.2 + (x / hw) * -0.25
            kind = L['kinds'][int(u(5) * len(L['kinds'])) % len(L['kinds'])]
            ln = 2 * hh * lerp(*L['len'], u(6)) * (1.25 if kind == 3 else 0.7 if kind == 1 else 1)
            russet = 1 <= li <= 3 and u(7) < 0.07 and kind != 3
            out.append({'i': len(out), 'layer': li, 'kind': kind, 'x': x, 'y': y, 'z': L['z'] - 0.04 * u(8), 'ang': ang,
                        'len': ln, 'wid': ln * ASPECT[kind], 'tone': u(9), 'russet': russet,
                        'light': L['light'] * (0.78 + 0.32 * u(10)), 'up': 1 if math.cos(ang) >= 0 else -1,
                        'part': L['part'], 'seed': hash2(seed, len(out)) % 997, 'rank': u(11)})
    return out


def knob3(k, abc):
    a, b, c = abc
    return lerp(a, b, 2 * k) if k <= 0.5 else lerp(b, c, 2 * k - 1)
def share_of(layer, k):
    d = knob3(k, (0.6, 1, 1.5))
    return min(d, FRONT_MAX) / FRONT_MAX if layer < 2 else d / DENSITY_MAX
def visible_at(leaf, k):
    return leaf['rank'] < share_of(leaf['layer'], k)


# ---- the walk (47's pawOf, ik2, poseOf), for the tiger's held poses
def paw_of(p):
    q = p % 1.0; D, S = GAIT['DUTY'], GAIT['STRIDE']
    if q < D: return {'x': S * (D / 2 - q), 'y': 0.0, 'down': True, 's': 0.0}
    s = (q - D) / (1 - D); e = s * s * (3 - 2 * s)
    return {'x': S * D * (e - 0.5), 'y': GAIT['LIFT'] * math.sin(math.pi * s), 'down': False, 's': s}
def ik2(h, f, a, b, bend):
    dx, dy = f[0] - h[0], f[1] - h[1]
    d = max(abs(a - b) + 1e-4, min(a + b - 1e-4, math.hypot(dx, dy)))
    c = max(-1, min(1, (a * a + d * d - b * b) / (2 * a * d))); al = math.acos(c); base = math.atan2(dy, dx)
    ang = base - bend * al
    return (h[0] + a * math.cos(ang), h[1] + a * math.sin(ang))
def paw_angle(s, fore):
    return -(FLICK['FORE'] if fore else FLICK['HIND']) * math.sin(math.pi * clamp01(s / FLICK['END'])) if s > 0 else 0.0
def pose_of(ph, go=1.0):
    legs = []
    for L in LEGS:
        p = paw_of(ph + L['off']); g = clamp01(go)
        paw = (L['hip'][0] + 0.06 * (1 if L['hip'][0] > 0 else -1) + p['x'], p['y'] * g)
        hip = (L['hip'][0], L['hip'][1] - (0.03 if p['down'] else 0) * g)
        legs.append({'name': L['name'], 'near': L['near'], 'hip': hip, 'knee': ik2(hip, paw, L['a'], L['b'], L['bend']),
                     'paw': paw, 'down': p['down'], 'pawA': paw_angle(p['s'], L['bend'] < 0) * g})
    fl = paw_of(ph + LEGS[1]['off'])
    roll = (1 if fl['down'] else 0) * math.sin(math.pi * clamp01(((ph + LEGS[1]['off']) % 1.0) / GAIT['DUTY']))
    return {'legs': legs, 'roll': roll * go, 'bob': 0.02 * math.sin(4 * math.pi * ph) * go,
            'nod': 0.04 * math.sin(4 * math.pi * ph + 1.2) * go, 'tail': 0.18 * math.sin(2 * math.pi * ph + 0.7)}


def V(x, y, z):
    """a point in three's world (47's) -> Blender's"""
    return Vector((x, -z, y))


def T(x, y, w=0.0):
    """a point in the tiger's own units (x ahead, y up, w towards its near side, the room) -> Blender's"""
    return Vector((x, -w, y))


def log(*a):
    print('47-tiger:', *a, flush=True)


def open_work():
    if os.path.exists(BLEND):
        bpy.ops.wm.open_mainfile(filepath=BLEND)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)


def save_work():
    os.makedirs(os.path.dirname(BLEND), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    log('saved', os.path.relpath(BLEND, REPO))


def fresh_collection(name, parent=None):
    """the part's own collection, emptied (its objects, their data and its child collections go), so a part runs again
    from nothing"""
    col = bpy.data.collections.get(name)
    if col:
        def empty(c):
            for ch in list(c.children):
                empty(ch); bpy.data.collections.remove(ch)
            for o in list(c.objects):
                bpy.data.objects.remove(o, do_unlink=True)
        empty(col)
    else:
        col = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(col)
    purge()
    return col


def purge():
    """data no object uses any more (the meshes, curves and metaballs of objects just removed)"""
    for coll in (bpy.data.meshes, bpy.data.curves, bpy.data.metaballs):
        for d in list(coll):
            if d.users == 0: coll.remove(d)


def link(obj, col):
    col.objects.link(obj)
    return obj


def activate(obj):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        if o is not None: o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_all(obj):
    """every modifier on obj applied, in order"""
    activate(obj)
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def node_group(name, kind='GeometryNodeTree'):
    g = bpy.data.node_groups.get(name)
    if g:
        bpy.data.node_groups.remove(g)
    return bpy.data.node_groups.new(name, kind)


def material(name):
    m = bpy.data.materials.get(name)
    if m:
        bpy.data.materials.remove(m)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    return m


def run_alone(fn):
    """a part run on its own: blender --background --factory-startup --python tools/blender/47-tiger/<part>.py"""
    open_work()
    fn()
    save_work()


def cycles(sc, samples, w, h):
    """Cycles on this Mac's GPU (Metal), denoised, the fixed seed; fails loudly when Metal is not there (the timings
    in the pull request are for the GPU)"""
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'; prefs.get_devices()
    gpus = [d for d in prefs.devices if d.type == 'METAL']
    if not gpus: raise RuntimeError('no Metal device for Cycles')
    for d in prefs.devices: d.use = d.type == 'METAL'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.seed = SEED
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100


def tri_count(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    me = obj.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    obj.evaluated_get(dg).to_mesh_clear()
    return n


class Nodes:
    """a small builder for node trees (shader or geometry): n.op('MULTIPLY', a, b) links sockets or sets numbers"""
    def __init__(self, tree):
        self.t = tree; self.N = tree.nodes; self.L = tree.links.new

    def new(self, kind, **props):
        n = self.N.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def put(self, sock, v):
        if v is None: return
        if isinstance(v, (int, float)): sock.default_value = v
        elif isinstance(v, tuple): sock.default_value = v
        else: self.L(v, sock)

    def op(self, operation, a, b=None, c=None, clamp=False):
        n = self.new('ShaderNodeMath', operation=operation, use_clamp=clamp)
        self.put(n.inputs[0], a); self.put(n.inputs[1], b); self.put(n.inputs[2], c)
        return n.outputs[0]

    def vop(self, operation, a, b=None, scale=None):
        n = self.new('ShaderNodeVectorMath', operation=operation)
        self.put(n.inputs[0], a); self.put(n.inputs[1], b)
        if scale is not None: self.put(n.inputs['Scale'], scale)
        return n.outputs['Value'] if operation in ('LENGTH', 'DISTANCE', 'DOT_PRODUCT') else n.outputs['Vector']

    def xyz(self, v):
        n = self.new('ShaderNodeSeparateXYZ'); self.put(n.inputs[0], v)
        return n.outputs['X'], n.outputs['Y'], n.outputs['Z']

    def combine(self, x, y, z):
        n = self.new('ShaderNodeCombineXYZ')
        self.put(n.inputs[0], x); self.put(n.inputs[1], y); self.put(n.inputs[2], z)
        return n.outputs[0]

    def mix(self, fac, a, b, kind='RGBA', blend='MIX'):
        """ShaderNodeMix by type: in 5.3 inputs['A'] is the float socket (the badger's log, entry 5), so the sockets are
        picked by their type"""
        n = self.new('ShaderNodeMix', data_type=kind, blend_type=blend)
        want = {'RGBA': 'RGBA', 'FLOAT': 'VALUE', 'VECTOR': 'VECTOR'}[kind]
        A, B = [s for s in n.inputs if s.type == want and s.name in ('A', 'B')][:2]
        self.put(n.inputs['Factor'], fac); self.put(A, a); self.put(B, b)
        return next(s for s in n.outputs if s.type == want)

    def ramp(self, fac, stops):
        """a colour ramp: stops [(pos, (r, g, b, a))]"""
        n = self.new('ShaderNodeValToRGB'); el = n.color_ramp.elements
        while len(el) > len(stops): el.remove(el[-1])
        while len(el) < len(stops): el.new(0.5)
        for e, (p, c) in zip(el, stops):
            e.position = p; e.color = c
        self.put(n.inputs[0], fac)
        return n.outputs['Color']

    def maprange(self, v, a, b, c=0.0, d=1.0, clamp=True, interp='LINEAR'):
        n = self.new('ShaderNodeMapRange', interpolation_type=interp, clamp=clamp)
        self.put(n.inputs['Value'], v); n.inputs['From Min'].default_value = a; n.inputs['From Max'].default_value = b
        n.inputs['To Min'].default_value = c; n.inputs['To Max'].default_value = d
        return n.outputs['Result']


sys.path.insert(0, HERE)
