# 51 · Liquid Face's bust, made in Blender 5.3.1 (docs/scenes/51-liquid-face.md). The factory that runs before the show:
#   blender --background --factory-startup --python tools/blender/51-bust.py -- <makehuman checkout> <out dir> [voxel]
#   node tools/blender/51-pack.mjs <out dir>/bust.glb
# The first writes <out dir>/bust.glb (float positions and normals, the baked light in COLOR_0, 32-bit triangles) and two
# grey stills; the second packs it into experiments/assets/51/face.glb (16-bit positions) and face.json beside it.
#
# Source and licence: the head and neck start from MakeHuman's base mesh (3dobjs/base.obj) and its targets, from
# makehumancommunity/makehuman at commit a8bc2d54ff0ac92e78ff71431b1023eda42bf482. MakeHuman's assets are released CC0
# (its LICENSE.md, and the header of base.obj); its code is AGPL and none of it is used here. This differs from 42's
# rule "no outside model"; the user was told on 26 Dec.
#
# Head and neck: MakeHuman's base mesh and targets (assets released CC0, September 2020), an even average of all its young
# adult targets (nobody's likeness), eyes closed. Blender cuts it to a classical bust, stands it on a socle and a round
# slab, remeshes everything into ONE even skin (the paint runs over its vertices, so it can run from crown to floor) and
# bakes the lamps' light with Cycles into the vertex colour: R the key softbox, G the rim softbox, B ambient occlusion.
import bpy, bmesh, sys, os, math, json
import numpy as np
from mathutils import Vector
args = sys.argv[sys.argv.index('--') + 1:]
D, OUT = os.path.join(args[0], 'makehuman/data/'), args[1]
VOX = float(args[2]) if len(args) > 2 else 0.0105
bpy.ops.wm.read_factory_settings(use_empty=True)
S = 0.56; Y0 = 4.60   # scale, and the height in the source that becomes the floor

v, faces, g = [], {}, None
for l in open(D + '3dobjs/base.obj'):
    if l.startswith('v '): v.append([float(x) for x in l.split()[1:4]])
    elif l.startswith('g '): g = l.split()[1]
    elif l.startswith('f '): faces.setdefault(g, []).append([int(t.split('/')[0]) - 1 for t in l.split()[1:]])
v = np.array(v)
def target(path, w):
    for l in open(D + 'targets/' + path):
        if l.strip() and l[0] != '#': i, x, y, z = l.split(); v[int(i)] += w * np.array([float(x), float(y), float(z)])
for r in ('african', 'asian', 'caucasian'):
    for s in ('female', 'male'): target(f'macrodetails/{r}-{s}-young.target', 1 / 6)
    for e in ('left', 'right'): target(f'expression/units/{r}/eye-{e}-closure.target', 1 / 3)
for s in ('female', 'male'): target(f'macrodetails/universal-{s}-young-averagemuscle-averageweight.target', .5)

def conv(p): p = np.asarray(p, float); return (p[0] * S, -(p[2] - .45) * S, (p[1] - Y0) * S)
def mesh(name, V, F):
    m = bpy.data.meshes.new(name); m.from_pydata(V, [], F); m.validate(); o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.delete(bm, geom=[x for x in bm.verts if not x.link_faces], context='VERTS')
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(m); bm.free(); return o
def act(o): bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def mod(o, t, **k):
    act(o); m = o.modifiers.new(t, t)
    for a, b in k.items(): setattr(m, a, b)
    bpy.ops.object.modifier_apply(modifier=m.name)
def remesh(o, vox): mod(o, 'REMESH', mode='VOXEL', voxel_size=vox, use_smooth_shade=True)
P = [conv(p) for p in v]
body = mesh('body', P, faces['body']); mod(body, 'SUBSURF', levels=2)
eyes = [mesh(k, P, faces[k]) for k in ('helper-l-eye', 'helper-r-eye')]
bpy.ops.object.select_all(action='DESELECT')
for o in eyes + [body]: o.select_set(True)
bpy.context.view_layer.objects.active = body; bpy.ops.object.join(); remesh(body, .011)

# the cut: everything of the head, and below the chin an egg
def ball(c, r): 
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=64, location=c); o = bpy.context.object; o.scale = r; bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); return o
def cyl(r1, r2, z0, z1, bevel):
    bpy.ops.mesh.primitive_cone_add(vertices=128, radius1=r1, radius2=r2, depth=z1 - z0, location=(0, 0, (z0 + z1) / 2)); o = bpy.context.object
    mod(o, 'BEVEL', width=bevel, segments=6, limit_method='ANGLE'); return o
egg = ball((0, .10, .80), (.80, .43, .50))
top = ball((0, .0, 1.62), (.66, .74, .86))
bpy.ops.object.select_all(action='DESELECT'); egg.select_set(True); top.select_set(True); bpy.context.view_layer.objects.active = egg; bpy.ops.object.join(); remesh(egg, .02)
mod(body, 'BOOLEAN', operation='INTERSECT', object=egg, solver='EXACT'); bpy.data.objects.remove(egg)
socle = cyl(.25, .19, .03, .42, .03); foot = cyl(.33, .31, -.02, .075, .02); slab = cyl(1.20, 1.24, -.13, 0, .045)
bpy.ops.object.select_all(action='DESELECT')
for o in (socle, foot, slab, body): o.select_set(True)
bpy.context.view_layer.objects.active = body; bpy.ops.object.join()
remesh(body, VOX)
mod(body, 'SMOOTH', factor=.5, iterations=2)
# the underside of the slab is never seen: drop it
bm = bmesh.new(); bm.from_mesh(body.data); bmesh.ops.delete(bm, geom=[x for x in bm.verts if x.co.z < -.115], context='VERTS')
seen, best = set(), []
for a in bm.verts:
    if a in seen: continue
    st, isl = [a], []; seen.add(a)
    while st:
        b = st.pop(); isl.append(b)
        for e in b.link_edges:
            c = e.other_vert(b)
            if c not in seen: seen.add(c); st.append(c)
    if len(isl) > len(best): best = isl
keep = set(best); bmesh.ops.delete(bm, geom=[x for x in bm.verts if x not in keep], context='VERTS')
bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(body.data); bm.free(); body.data.shade_smooth()
print('VERTS', len(body.data.vertices), 'TRIS', len(body.data.polygons))

# the light: two softboxes, baked one at a time, and the occlusion
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1)
mt = bpy.data.materials.new('m'); body.data.materials.clear(); body.data.materials.append(mt)
def area(p, size, e):
    L = bpy.data.lights.new('a', 'AREA'); L.shape = 'RECTANGLE'; L.size, L.size_y = size; L.energy = e; o = bpy.data.objects.new('a', L); bpy.context.collection.objects.link(o)
    o.location = p; o.rotation_euler = (Vector((0, 0, 1.0)) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); return o
N = len(body.data.vertices)
def bake(kind, samples):
    a = body.data.color_attributes.new('b', 'FLOAT_COLOR', 'POINT'); body.data.color_attributes.active_color = a; sc.cycles.samples = samples; act(body)
    bpy.ops.object.bake(type=kind, target='VERTEX_COLORS', **({'pass_filter': {'DIRECT'}} if kind == 'DIFFUSE' else {}))
    a = body.data.color_attributes['b']; x = np.empty(N * 4, np.float32); a.data.foreach_get('color', x); body.data.color_attributes.remove(a); return x[::4].copy()
# Blender frame: x right, -y towards the viewer, z up
KEY, RIM = (-2.6, -2.2, 3.6), (3.0, 1.4, 2.4)
o = area(KEY, (1.8, 1.8), 100); key = bake('DIFFUSE', 128); bpy.data.objects.remove(o)
o = area(RIM, (1.0, 2.6), 100); rim = bake('DIFFUSE', 128); bpy.data.objects.remove(o)
sc.world.light_settings.distance = 1.0; ao = bake('AO', 128)
co = np.empty(N * 3, np.float32); body.data.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
hi = np.percentile(key, 99.5), np.percentile(rim, 99.5); print('bake', hi, ao.mean())
c = np.ones((N, 4), np.float32); c[:, 0] = np.clip(key / hi[0], 0, 1); c[:, 1] = np.clip(rim / hi[1], 0, 1); c[:, 2] = np.clip(ao, 0, 1)
a = body.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', c.ravel()); body.data.color_attributes.active_color = a
act(body); bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'bust.glb'), export_format='GLB', use_selection=True, export_yup=True, export_materials='NONE', export_vertex_color='ACTIVE', export_animations=False)
print('GLB', os.path.getsize(os.path.join(OUT, 'bust.glb')))
json.dump({'blender': bpy.app.version_string, 'vertices': N, 'voxel': VOX}, open(os.path.join(OUT, 'bust.json'), 'w'))
# a grey still, to look at the shape
area(KEY, (1.8, 1.8), 180); area(RIM, (1, 2.6), 120)
for n, p in {'front': (0.6, -5, 1.6), 'side': (-4.6, -1.6, 1.3)}.items():
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); bpy.context.collection.objects.link(cam); cam.data.lens = 58; cam.location = p
    cam.rotation_euler = (Vector((0, 0, 1.0)) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); sc.camera = cam
    sc.render.resolution_x = 640; sc.render.resolution_y = 720; sc.cycles.samples = 24; sc.render.filepath = os.path.join(OUT, n + '.png'); bpy.ops.render.render(write_still=True)
