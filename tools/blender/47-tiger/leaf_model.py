# 47 · stage 2b, the leaves as models (#609, the brief's "Stage 2" and section 3): one leaf of each of the six kinds
# (stage 1's variant 0, as the user accepted it), in the brief's two sizes, with shape keys from Blender's cloth.
# Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/leaf_model.py   (this part; leaves.py's code)
# Then leaf_export.py writes the file (blender ... --python tools/blender/47-tiger/leaf_export.py) and leaf_turn.py
# renders the leaves in Blender (... --python tools/blender/47-tiger/leaf_turn.py).
#
# Objects in the collection `leaf_model`, each in a leaf's own units (its stem at the origin, 1 long up +z, across x,
# its front facing -y, the room's side), as leaves.py grows them:
#   leaf_<kind>        the front layers' size: stage 1's blade (leaves.py's geometry nodes, before its thickness)
#                      decimated by Blender's collapse decimation until, with its thickness, it is FULL_TRIS or under
#   leaf_<kind>_light  the deep layers' size, LIGHT_TRIS or under, its UVs read off leaf_<kind>'s surface (uvs_from), so
#                      both sizes read the same sheet
# For each, in order:
#   UVs        the six front-size blades, each one island projected from the room's side, packed into one quarter of
#              the sheet. The sheet (SHEET, in Blender's UVs, v up from the image's bottom): green in the bottom half,
#              its russet copy in the top half (v + 0.5); fronts in the left half, the undersides in the right (u + 0.5).
#              In glTF's UVs (v down from the image's top, v' = 1 - v) the green fronts sit at u 0-0.5, v' 0.5-1, and a
#              russet leaf reads them at v' - 0.5 (leaves.json's `sheet`, checked against the file by
#              leaf_turntable.mjs). 47's leaves are russet now and then (the scene picks the half per leaf, stage 4)
#   keys       leaf_sim.py: push, gust, droop, curl, each the settled frame of its own cloth run on the front size,
#              the midrib held; the light copy's read off its surface (keys_from)
#   thickness  stage 1's solidify (THICK, a share of the length), applied with the keys kept: the solidified mesh is
#              Blender's own evaluation at rest and at each key alone, so the back shell and the rim follow every key;
#              the back shell's UVs moved to the underside half (u + 0.5), and `under` marks it (as leaves.py)
#   _stem      how far each point is from the stem (lu, 0 to 1), written as a vertex attribute (glTF's _STEM): the
#              scene delays the tip behind its stem by it (the brief, section 3)
# The sheet (`leaf_col`, 2048 px, JPEG) is baked from leaves.py's leaf_paint (its emission, at strength 1) with each
# leaf's own values set to a middle tone, full light, its moon side up; the deeper layers' darkening and each leaf's
# tone are the scene's per leaf (instance colour, stage 4). The material the file holds: base colour and emission from
# the sheet, the emission at leaf_paint's 0.85, roughness 0.55. Left out: the translucency (leaf_paint lets 15 % of the
# moon through; glTF's transmission is not that), a normal map (water beads), and the second and third variant of each
# kind (one of each, as the brief's 2b says).
import bpy, bmesh, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import KIND, OUT_DIR, log, fresh_collection, link, activate, apply_all, run_alone, tri_count
import leaves, leaf_sim
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

FULL_TRIS, LIGHT_TRIS = 1500, 400   # the budget's leaf, front and deep
# the sheet's halves in Blender's UVs (v up): the russet copy above the green, the undersides right of the fronts
SHEET = {'russet_dv': 0.5, 'under_du': 0.5}
TEX = 2048
MODEL = os.path.join(OUT_DIR, 'model')


def blade(col, kind, name):
    """stage 1's blade (variant 0), before its thickness, with lu, ls and lkind"""
    me = bpy.data.meshes.new(name)
    ob = link(bpy.data.objects.new(name, me), col)
    md = ob.modifiers.new('grow', 'NODES'); md.node_group = leaves.leaf_tree(kind, 0)
    apply_all(ob)
    return ob


def decimate_to(ob, target):
    """collapse decimation, its ratio searched until the blade with its thickness is target triangles or under"""
    so = ob.modifiers.new('thick', 'SOLIDIFY'); so.thickness = leaves.THICK; so.offset = 0.0; so.use_rim = True
    dec = ob.modifiers.new('decimate', 'DECIMATE'); dec.decimate_type = 'COLLAPSE'
    ob.modifiers.move(1, 0)   # decimate first, then the thickness
    lo, hi = 0.0, 1.0
    for _ in range(16):
        dec.ratio = (lo + hi) / 2
        if tri_count(ob) > target: hi = dec.ratio
        else: lo = dec.ratio
    dec.ratio = lo
    ob.modifiers.remove(so)
    apply_all(ob)


def weld(ob):
    """points the decimation left on top of each other merged: Blender's cloth does not move a blade with a zero-length
    edge at all, and says nothing (the banana's tears: 14 of them; the first try)"""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    bm.to_mesh(ob.data); bm.free()


def unwrap_sheet(objs):
    """the front-size blades unwrapped, packed together, then into the sheet's first quarter (u, v 0-0.5 in Blender's
    UVs: the image's bottom left)"""
    # each blade one island, projected from the room's side (its x across, z along): a blade is nearly flat seen from
    # there. Smart project split a blade into islands, and a light copy's face across a seam stretched over the sheet
    for o in objs:
        me = o.data; uv = (me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')).data
        for loop in me.loops:
            co = me.vertices[loop.vertex_index].co; uv[loop.index].uv = (co.x, co.z)
    activate(objs[0])
    for o in objs[1:]: o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=0.01, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in objs: shift_uv(o, scale=0.5)


def shift_uv(ob, du=0.0, dv=0.0, scale=1.0, only=None):
    """every face's UVs scaled and moved; with `only`, just the faces all of whose points it accepts"""
    uv = ob.data.uv_layers.active.data
    for p in ob.data.polygons:
        if only is not None and not all(only(v) for v in p.vertices): continue
        for li in p.loop_indices:
            uv[li].uv = (uv[li].uv[0] * scale + du, uv[li].uv[1] * scale + dv)


def uvs_from(ob, src):
    """the light copy's UVs read off the front-size blade: each corner takes the UV of the nearest point on src's
    surface, interpolated within that triangle. Blender's Data Transfer left corners unmapped, and 156 of the round
    light leaf's faces stretched across the whole sheet (the first try)"""
    tris = src.data; tris.calc_loop_triangles()
    suv = tris.uv_layers.active.data
    bvh = BVHTree.FromPolygons([v.co for v in tris.vertices], [t.vertices for t in tris.loop_triangles])
    lt = list(tris.loop_triangles)
    me = ob.data; uv = me.uv_layers.new(name='UVMap').data
    for loop in me.loops:
        co = me.vertices[loop.vertex_index].co
        hit, _, fi, _ = bvh.find_nearest(co)
        t = lt[fi]; a, b, c = (tris.vertices[k].co for k in t.vertices)
        ua, ub, uc = (suv[k].uv.to_3d() for k in t.loops)
        uv[loop.index].uv = barycentric_transform(hit, a, b, c, ua, ub, uc).to_2d()


def keys_from(ob, src):
    """the light copy's shape keys read off the front-size blade's: each point moves as the nearest point of src's
    surface at rest moves in each key (interpolated within that triangle). Run alone, the cloth moved the coarse copy
    differently (the banana's curl 0.34 of its length against 0.11): a leaf in the deep layers must move as in front"""
    me, sm = ob.data, src.data; sm.calc_loop_triangles(); lt = list(sm.loop_triangles)
    rest = [v.co.copy() for v in sm.vertices]
    bvh = BVHTree.FromPolygons(rest, [t.vertices for t in lt])
    hits = []
    for v in me.vertices:
        hit, _, fi, _ = bvh.find_nearest(v.co); hits.append((hit, lt[fi].vertices))
    if me.shape_keys is None: ob.shape_key_add(name='Basis', from_mix=False)
    for kb in sm.shape_keys.key_blocks[1:]:
        k = ob.shape_key_add(name=kb.name, from_mix=False)
        for i, (hit, (a, b, c)) in enumerate(hits):
            k.data[i].co = barycentric_transform(hit, rest[a], rest[b], rest[c], kb.data[a].co, kb.data[b].co, kb.data[c].co)


def thickness_with_keys(ob):
    """stage 1's solidify applied with the shape keys kept: Blender evaluates the solidified blade at rest and at each
    key alone, and the result's points become the new mesh and its keys (the topology does not change with a key)"""
    keys = [k.name for k in ob.data.shape_keys.key_blocks[1:]]
    ob.vertex_groups.new(name='shell')
    so = ob.modifiers.new('thickness', 'SOLIDIFY'); so.thickness = leaves.THICK; so.offset = 0.0
    so.shell_vertex_group = 'shell'; so.use_rim = True
    dg = bpy.context.evaluated_depsgraph_get()
    def evaluated(active):
        for k in ob.data.shape_keys.key_blocks[1:]: k.value = 1.0 if k.name == active else 0.0
        dg.update()
        return ob.evaluated_get(dg)
    base = bpy.data.meshes.new_from_object(evaluated(None), preserve_all_data_layers=True, depsgraph=dg)
    coords = {}
    for name in keys:
        e = evaluated(name); m = e.to_mesh()
        coords[name] = [c for v in m.vertices for c in v.co]
        e.to_mesh_clear()
    old = ob.data; ob.modifiers.clear(); ob.data = base; base.name = old.name; bpy.data.meshes.remove(old)
    ob.shape_key_add(name='Basis', from_mix=False)
    for name in keys:
        k = ob.shape_key_add(name=name, from_mix=False); k.data.foreach_set('co', coords[name])
    # the back face (leaves.py's way: the shell is the back if its normals face +y on the blade's lower part)
    me = ob.data; g = ob.vertex_groups['shell'].index
    shell = [any(e.group == g and e.weight > 0.5 for e in vv.groups) for vv in me.vertices]
    lu = [0.0] * len(me.vertices); me.attributes['lu'].data.foreach_get('value', lu)
    ys = [vv.normal.y for vv, sh, u in zip(me.vertices, shell, lu) if sh and u < 0.6]
    back = sum(ys) / max(len(ys), 1) > 0
    under = [1.0 if sh == back else 0.0 for sh in shell]
    a = me.attributes.get('under') or me.attributes.new('under', 'FLOAT', 'POINT'); a.data.foreach_set('value', under)
    st = me.attributes.new('_stem', 'FLOAT', 'POINT'); st.data.foreach_set('value', lu)
    ob.vertex_groups.clear()
    # the underside in the sheet's right half: the back shell's faces only (a rim face joins a front edge to a back one;
    # moved with the back, it stretched across the sheet: the first bake)
    shift_uv(ob, du=SHEET['under_du'], only=lambda vi: under[vi] > 0.5)
    return keys


def bake_source(paint):
    m = paint.copy(); m.name = 'leaf_paint_bake'; nt = m.node_tree
    em = next(n for n in nt.nodes if n.type == 'EMISSION'); em.inputs['Strength'].default_value = 1.0
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'); nt.links.new(em.outputs[0], out.inputs['Surface'])
    return m


def final_material(im):
    m = bpy.data.materials.get('leaf') or bpy.data.materials.new('leaf')
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = im
    p = nt.nodes.new('ShaderNodeBsdfPrincipled')
    L(t.outputs['Color'], p.inputs['Base Color']); L(t.outputs['Color'], p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value = 0.85; p.inputs['Roughness'].default_value = 0.55
    out = nt.nodes.new('ShaderNodeOutputMaterial'); L(p.outputs[0], out.inputs['Surface'])
    # single-sided: the blade is two shells and a rim (the webgl-scene skill, 1a; as the tiger, #655 review 1)
    m.use_backface_culling = True
    return m


def run():
    sc = bpy.context.scene
    col = fresh_collection('leaf_model')
    full, light = {}, {}
    for kind in KIND:
        det = blade(col, kind, f'leaf_{kind}')
        n0 = tri_count(det)
        lo = det.copy(); lo.data = det.data.copy(); lo.name = lo.data.name = f'leaf_{kind}_light'; col.objects.link(lo)
        decimate_to(det, FULL_TRIS); decimate_to(lo, LIGHT_TRIS); weld(det); weld(lo)
        full[kind], light[kind] = det, lo
        log(f'leaf {kind}: stage 1 blade {n0} triangles -> full {tri_count(det)}, light {tri_count(lo)} (before the thickness)')
    unwrap_sheet(list(full.values()))
    for kind in KIND: uvs_from(light[kind], full[kind])
    for kind in KIND:
        leaf_sim.shape_keys(full[kind])           # the cloth on the front size
        keys_from(light[kind], full[kind])        # the deep size moves as it does
        for ob in (full[kind], light[kind]):
            thickness_with_keys(ob)
            log(f'{ob.name}: {tri_count(ob)} triangles, keys {[k.name for k in ob.data.shape_keys.key_blocks[1:]]}')
    # the sheet: leaf_paint's emission, a middle tone, full light, the moon side up; green in the image's bottom half,
    # russet in its top half (Blender's v + 0.5)
    paint = bpy.data.materials.get('leaf_paint') or leaves.leaf_paint()
    src = bake_source(paint)
    if bpy.data.images.get('leaf_col'): bpy.data.images.remove(bpy.data.images['leaf_col'])
    im = bpy.data.images.new('leaf_col', TEX, TEX, alpha=False); im.colorspace_settings.name = 'sRGB'; im.generated_color = (0, 0, 0, 1)
    node = src.node_tree.nodes.new('ShaderNodeTexImage'); node.image = im; src.node_tree.nodes.active = node
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 16
    if sc.world is None: sc.world = bpy.data.worlds.new('world')
    obs = list(full.values())
    for o in obs: o.data.materials.clear(); o.data.materials.append(src)
    for russet in (0.0, 1.0):
        for o in obs:
            o.color = (0.5, russet, 1.0, 1.0)
            if russet: shift_uv(o, dv=SHEET['russet_dv'])
        activate(obs[0])
        for o in obs[1:]: o.select_set(True)
        bpy.ops.object.bake(type='EMIT', margin=4, use_clear=russet == 0.0)
        if russet:
            for o in obs: shift_uv(o, dv=-SHEET['russet_dv'])
    bpy.data.materials.remove(src)
    os.makedirs(os.path.join(MODEL, 'tex'), exist_ok=True)
    im.filepath_raw = os.path.join(MODEL, 'tex', 'leaf_col.jpg'); im.file_format = 'JPEG'; im.save(quality=92); im.pack()
    m = final_material(im)
    for kind in KIND:
        for o in (full[kind], light[kind]):
            o.data.materials.clear(); o.data.materials.append(m); o.color = (1, 1, 1, 1)
    # side by side for the .blend (the file writes each at the origin)
    for i, kind in enumerate(KIND):
        full[kind].location = (1.4 * i, 0, 0); light[kind].location = (1.4 * i, 0, -1.5)
    log('leaf models: ' + ', '.join(f'{k} {tri_count(full[k])}/{tri_count(light[k])}' for k in KIND))


if __name__ == '__main__':
    run_alone(run)
