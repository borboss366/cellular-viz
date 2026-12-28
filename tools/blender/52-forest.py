# 52 Falling Leaves (docs/scenes/52-falling-leaves.md): renders the forest behind the leaves in Blender 5.3.1 (Cycles):
# the scene's own camera (CAM in experiments/52-falling-leaves-math.mjs: change both or neither; a test compares them),
# a low hazy sun behind the trees, the canopy, the undergrowth and the leaf litter made of the same leaf models. Seed 11.
#   blender --background --factory-startup --python tools/blender/52-forest.py -- out/52/leaves.blend out/52/forest.exr 1920 1080 SAMPLES
#   (or python3 tools/blender/52-forest.py with the same arguments and the bpy 5.3.1 module). Writes a multilayer EXR
#   with the mist pass; then the second step, tools/blender/52-haze.py, makes experiments/assets/52/forest.jpg
import bpy, sys, math, random
from mathutils import Vector, noise
A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]; SRC, OUT, W, H, N = A[0], A[1], *map(int, A[2:5]); R = random.Random(11)
bpy.ops.wm.open_mainfile(filepath=SRC); sc = bpy.context.scene
leaf = [bpy.data.objects[n + '1'] for n in ('birch', 'oak', 'maple', 'cherry', 'ginkgo')]
def mat(name, col, trans=0, rough=.8):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    if trans:
        tr = t.nodes.new('ShaderNodeBsdfTranslucent'); tr.inputs[0].default_value = (*[min(1, c * 1.5) for c in col], 1); mx = t.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = trans
        t.links.new(b.outputs[0], mx.inputs[1]); t.links.new(tr.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], t.nodes['Material Output'].inputs[0])
    return m
cols = [(.50, .24, .02), (.62, .36, .03), (.40, .10, .012), (.22, .22, .03), (.28, .09, .02)]
def add(name, v, f, m, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.materials.append(m); me.polygons.foreach_set('use_smooth', [smooth] * len(f)); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
bark = mat('bark', (.045, .028, .018)); 
t = bark.node_tree; nz = t.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 9; bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .8; t.links.new(nz.outputs[0], bp.inputs['Height']); t.links.new(bp.outputs[0], t.nodes['Principled BSDF'].inputs['Normal'])
def tube(path, rad, seg=12):
    v, f = [], []
    for i, (p, r) in enumerate(zip(path, rad)):
        d = (path[min(i + 1, len(path) - 1)] - path[max(0, i - 1)]).normalized(); a = d.cross(Vector((0, 1, .01))).normalized(); b = d.cross(a)
        for k in range(seg): 
            q = 2 * math.pi * k / seg; n = 1 + .16 * noise.noise(Vector((math.cos(q) * 1.4, math.sin(q) * 1.4, i * .35 + p.x))); v.append(p + (a * math.cos(q) + b * math.sin(q)) * r * n)
        if i: f += [((i - 1) * seg + k, (i - 1) * seg + (k + 1) % seg, i * seg + (k + 1) % seg, i * seg + k) for k in range(seg)]
    return v, f
hill = lambda x, y: .9 * max(0, (y - 5) / 30) ** 1.3 * 3 + .35 * noise.noise(Vector((x * .13, y * .13, 0))) * min(1, max(0, (y - 1) / 6))
crowns = []
def tree(x, y, r, lean):
    h = R.uniform(13, 18); base = Vector((x, y, hill(x, y) - .3)); wob = R.uniform(0, 9)
    path = [base + Vector((lean * u * h + .35 * noise.noise(Vector((u * 3, wob, 0))), .2 * noise.noise(Vector((u * 3, 0, wob))), u * h)) for u in [i / 18 for i in range(19)]]
    rad = [r * (1 - .6 * i / 18) * (1 + .9 * math.exp(-i * 1.6)) for i in range(19)]; add('trunk', *tube(path, rad), bark)
    for b in range(9):
        i = R.randint(5, 17); a = R.uniform(0, 6.28); L = R.uniform(2, 4.5); s = path[i]; d = Vector((math.cos(a), math.sin(a) * .7, R.uniform(.05, .6))); q = [s + d * L * u + Vector((0, 0, .5 * u * u + .25 * noise.noise(Vector((u * 4, b, wob))))) for u in (0, .2, .4, .6, .8, 1)]
        add('branch', *tube(q, [rad[i] * .42 * (1 - .8 * u) for u in (0, .2, .4, .6, .8, 1)], 6), bark); crowns.extend((q[3], q[4], q[5]))
for x, y, r in [(-6.6, 3.2, .42), (6.9, 2.2, .5), (-3.4, 9, .30), (3.6, 8, .34), (9.5, 9, .36), (-10.5, 9.5, .4)]: tree(x, y, r, R.uniform(-.03, .03))
for k in range(34):
    y = R.uniform(12, 42); x = R.uniform(-1, 1) * (8 + y * .8)
    if abs(x / (y + 9) + .42) < .045: continue        # a gap for the sun
    tree(x, y, R.uniform(.16, .36), R.uniform(-.05, .05))
def scatter(pts, name):   # one mesh per leaf kind and colour, joined by geometry instancing on faces
    for i in range(5):
        for c in range(len(cols)):
            p = pts[(i * 5 + c)::25]; v, f = [], []
            for q, s, up in p:
                a = Vector((R.gauss(0, 1), R.gauss(0, 1), R.gauss(0, 1))); 
                n = (Vector((0, 0, 1)) + a * .32).normalized() if up else a.normalized(); tdir = n.orthogonal().normalized(); ang = R.uniform(0, 6.28); bt = n.cross(tdir); u = tdir * math.cos(ang) + bt * math.sin(ang); w = n.cross(u); k = len(v)
                v += [q + u * s * .5, q + w * s, q - u * s * .5, q - w * s]; f.append((k, k + 1, k + 2, k + 3))
            o = add(name, v, f, M0[c], False); o.instance_type = 'FACES'; o.use_instance_faces_scale = True; o.instance_faces_scale = 1; o.show_instancer_for_render = False
            ch = leaf[i].copy(); ch.data = leaf[i].data.copy(); ch.data.materials.clear(); ch.data.materials.append(M0[c]); ch.location = (0, 0, 0); sc.collection.objects.link(ch); ch.parent = o
M0 = [mat(f'leaf{c}', col, .55, .55) for c, col in enumerate(cols)]
can = []
for q in crowns:
    for _ in range(26 if q.y > 11 else 44): can.append((q + Vector((R.gauss(0, 1.1), R.gauss(0, 1.1), R.gauss(0, .7))), R.uniform(.16, .30), 0))
scatter(can, 'canopy')
bush = []
for _ in range(46):
    y = R.uniform(8, 26); c = Vector((R.uniform(-1, 1) * (7 + y * .8), y, 0)); c.z = hill(c.x, y) + .3; s = R.uniform(.5, 1.3)
    if abs(c.x) < 2.5 and y < 14: continue
    for _ in range(90): bush.append((c + Vector((R.gauss(0, s), R.gauss(0, s), abs(R.gauss(0, s * .8)))), R.uniform(.12, .24), 0))
scatter(bush, 'bush')
lit = []
for _ in range(30000):
    y = -7.5 + 34 * R.random() ** 1.7; x = R.uniform(-1, 1) * (5 + (y + 9) * .75); lit.append((Vector((x, y, hill(x, y) + R.uniform(.0, .05))), R.uniform(.14, .30), 1))
scatter(lit, 'litter')
for o in leaf: o.hide_render = True
for o in list(sc.objects):
    if o.name in [n + '0' for n in ('birch', 'oak', 'maple', 'cherry', 'ginkgo')]: o.hide_render = True
g = 60; v = [(x * 1.6 - 48, y * 1.1 - 10, hill(x * 1.6 - 48, y * 1.1 - 10) - .02) for y in range(g + 1) for x in range(g + 1)]
add('ground', v, [(y * (g + 1) + x, y * (g + 1) + x + 1, (y + 1) * (g + 1) + x + 1, (y + 1) * (g + 1) + x) for y in range(g) for x in range(g)], mat('soil', (.03, .016, .008)))
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 5.5; sun.color = (1, .66, .34); sun.angle = .03; so = bpy.data.objects.new('sun', sun); d = Vector((-.45, 1, .33)); so.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(so)
# the sky: a warm glow round the sun, cool and dim elsewhere
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; T = w.node_tree; bg = T.nodes['Background']; tc = T.nodes.new('ShaderNodeTexCoord'); dp = T.nodes.new('ShaderNodeVectorMath'); dp.operation = 'DOT_PRODUCT'; dp.inputs[1].default_value = d.normalized(); T.links.new(tc.outputs['Generated'], dp.inputs[0])
rp = T.nodes.new('ShaderNodeValToRGB'); e = rp.color_ramp.elements; e[0].position = 0; e[0].color = (.045, .06, .075, 1); e[1].position = 1; e[1].color = (6, 3.4, 1.35, 1)
for p, c in ((.72, (.16, .13, .10, 1)), (.93, (.75, .42, .17, 1)), (.985, (2.1, 1.15, .45, 1))): q = e.new(p); q.color = c
T.links.new(dp.outputs['Value'], rp.inputs[0]); T.links.new(rp.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 1
cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); co.location = (0, -9, 1.7); co.rotation_euler = (Vector((0, 0, 2.4)) - co.location).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(co); sc.camera = co
cam.sensor_fit = 'VERTICAL'; cam.angle = math.radians(40); cam.dof.use_dof = True; cam.dof.focus_distance = 8.2; cam.dof.aperture_fstop = .22
sc.render.engine = 'CYCLES'; sc.cycles.samples = N; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 5; sc.cycles.sample_clamp_indirect = 3
sc.render.resolution_x = W; sc.render.resolution_y = H; sc.view_settings.view_transform = 'Standard'; pass
vl = bpy.context.view_layer; vl.use_pass_mist = True; w.mist_settings.start = 9; w.mist_settings.depth = 42
sc.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'; sc.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'; sc.render.filepath = OUT; bpy.ops.render.render(write_still=True)
