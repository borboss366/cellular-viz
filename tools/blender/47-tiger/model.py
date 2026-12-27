# 47 · stage 2a, the tiger as a model (#609, the brief's "Stage 2"): stage 1's tiger, as the user accepted it (its eyes
# 1.5x, the brow spots raised), made once more in one standing pose and turned into what three.js draws. Made with
# Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/model.py    (this part; tiger.py's and
#                                                                                       stripes.py's code, not objects)
# Then export.py writes the file, and turn.py renders the eight sides.
#
# Objects in the collection `tiger_model`:
#   tiger_detail  tiger.py's body in the standing pose (47's poseOf at the drop's phase with go 0: every paw down, the
#                 head ahead), the coat (stripes.py) on it, its tufts, eyes and nose: what Blender renders, the bake's
#                 source; not exported
#   tiger         the light copy: tiger_detail decimated by Blender's collapse decimation to LIGHT_TRIS (the budget's
#                 45,000 less a margin), unwrapped (smart projection, packed), and baked from tiger_detail (selected
#                 to active) into two maps:
#                   colour  the coat's painted colour darkened in its folds (stripes.py's emission, at strength 1: its
#                           colour times the ambient-occlusion shade), so three.js gets the fold shadow for free
#                   normal  tiger_detail's surface and the coat's fur bump, in the light copy's tangent space
#                 then given a plain material the glTF exporter reads: the colour as the base colour and as the
#                 emission at stripes.py's 0.78 (the tiger mostly its own painted colour, the moon a rim on top: the
#                 brief, section 8), roughness 0.75 as the coat's, the normal map.
# Left out of the model, for later stages: the eyes' wet clear coat (glTF has an extension; it needs a mask), the
# mouth's inside, whiskers, the face's shape keys and the rig (stage 3, with the movement).
# The pose is a model's rest pose, not a held frame: stage 1 had a body per still; the rig will pose this one.
import bpy, bmesh, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import PHASES, OUT_DIR, log, fresh_collection, activate, apply_all, run_alone, tri_count, pose_of
import tiger, stripes
from mathutils import Vector

LIGHT_TRIS = 44000          # the light copy (the budget: 45,000 for the tiger)
TEX_COL, TEX_NRM = 2048, 1024   # the maps (the budget: 2048 px at most); the normal map at half, as the badger's
PACK_MARGIN = 0.006         # the gap between UV islands, a share of the map: 12 px at 2048, 6 at 1024
CAGE, RAY = 0.012, 0.05     # the bake's rays from the light copy to the detail (tiger units; the voxel is 0.011)
MODEL = os.path.join(OUT_DIR, 'model')
HEAD_KEEP, HEAD_FACTOR = 0.45, 1.0   # the head's share of the decimation (tiger units; the group's weight factor)
TUFT_VERTS = 40             # a loose part with fewer vertices is a tuft (a cone: 16 before the decimation)


def stand_pose():
    t = PHASES['drop']['tiger']
    return pose_of(t['ph'], 0.0)


def loose_parts(me):
    """each face's loose part (faces joined by shared vertices) and each part's vertex count"""
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    part_of, parts, seen = {}, [], set()
    for f in bm.faces:
        if f.index in seen: continue
        stack, mine = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop(); mine.append(g.index)
            for v in g.verts:
                for h in v.link_faces:
                    if h.index not in seen: seen.add(h.index); stack.append(h)
        nv = len({v.index for i in mine for v in bm.faces[i].verts})
        for i in mine: part_of[i] = len(parts)
        parts.append(nv)
    bm.free()
    return part_of, parts


def unwrap(ob):
    """smart projection, then each loose part's islands scaled before packing: the body is what the camera looks at
    (1), the eyes and the nose a little less (0.6), a tuft (a loose cone of a few vertices, about 2,000 of them) only a
    few texels (0.12): unscaled, the tufts took most of the map and the body a corner (the first bake)"""
    activate(ob)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=PACK_MARGIN)
    bpy.ops.object.mode_set(mode='OBJECT')
    me = ob.data
    part_of, parts = loose_parts(me)
    big = max(range(len(parts)), key=lambda i: parts[i])
    k = [1.0 if i == big else (0.12 if nv < TUFT_VERTS else 0.6) for i, nv in enumerate(parts)]
    uv = me.uv_layers.active.data
    for p in me.polygons:
        f = k[part_of[p.index]]
        for li in p.loop_indices: uv[li].uv = uv[li].uv * f
    log(f'unwrap: {len(parts)} loose parts, {sum(1 for nv in parts if nv < TUFT_VERTS)} tufts')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=PACK_MARGIN, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def image(name, size, colour):
    if bpy.data.images.get(name): bpy.data.images.remove(bpy.data.images[name])
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=not colour)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    im.generated_color = (0, 0, 0, 1) if colour else (0.5, 0.5, 1.0, 1)
    return im


def bake_source(coat):
    """the coat with its emission alone at strength 1 on the output: what the colour bake reads (EMIT)"""
    m = coat.copy(); m.name = 'tiger_coat_bake'
    nt = m.node_tree
    em = next(n for n in nt.nodes if n.type == 'EMISSION')
    em.inputs['Strength'].default_value = 1.0
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    nt.links.new(em.outputs[0], out.inputs['Surface'])
    # the fold shade sees the detail alone: the light copy sits in the same place during the bake, and its surface
    # darkened every fold (the first bake: the orange share a third under Blender's render)
    for n in nt.nodes:
        if n.type == 'AMBIENT_OCCLUSION': n.only_local = True
    return m


def target_material(im):
    m = bpy.data.materials.get('tiger') or bpy.data.materials.new('tiger')
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    t = nt.nodes.new('ShaderNodeTexImage'); t.name = 'bake'; t.image = im; nt.nodes.active = t
    return m


def bake(kind, lo, det, im, **kw):
    lo.data.materials[0].node_tree.nodes['bake'].image = im
    activate(lo); det.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    margin = max(1, int(PACK_MARGIN * im.size[0] * 0.4))
    bpy.ops.object.bake(type=kind, margin=margin, use_clear=True, use_selected_to_active=True, cage_extrusion=CAGE,
                        max_ray_distance=RAY, **kw)


def final_material(col, nrm):
    """what the glTF exporter writes: base colour and emission from the colour map, roughness, the normal map"""
    m = bpy.data.materials['tiger']; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = col
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm
    for t in (tc, tn): L(uv.outputs[0], t.inputs['Vector'])
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = 'UVMap'; L(tn.outputs['Color'], nm.inputs['Color'])
    p = nt.nodes.new('ShaderNodeBsdfPrincipled')
    L(tc.outputs['Color'], p.inputs['Base Color']); L(tc.outputs['Color'], p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value = 0.78; p.inputs['Roughness'].default_value = 0.75
    L(nm.outputs['Normal'], p.inputs['Normal'])
    out = nt.nodes.new('ShaderNodeOutputMaterial'); L(p.outputs[0], out.inputs['Surface'])
    # single-sided, as the badger (surfaces.py): the exporter writes doubleSided false, and three does not light a back
    # face from inside (the webgl-scene skill, 1a; review 1)
    m.use_backface_culling = True


def run():
    sc = bpy.context.scene
    col = fresh_collection('tiger_model')
    det = tiger.build(col, 'tiger_detail', stand_pose(), 0.0)
    coat = bpy.data.materials.get('tiger_coat') or stripes.coat()
    stripes.dress(det, coat)
    lo = det.copy(); lo.data = det.data.copy(); lo.name = lo.data.name = 'tiger'; col.objects.link(lo)
    n = tri_count(lo)
    # the head keeps more of its triangles than the body (the first decimation left the muzzle in flat facets): a
    # vertex group, 1 within HEAD_KEEP of the head's centre falling to 0 at twice that, weighs the collapse;
    hc = Vector(det['head'][0]); g = lo.vertex_groups.new(name='keep')
    # and the tufts keep theirs (decimated, the belly's turned into spikes under the brief's 0.03 units)
    part_of, parts = loose_parts(lo.data)
    tuft_v = {v for p in lo.data.polygons if parts[part_of[p.index]] < TUFT_VERTS for v in p.vertices}
    for v in lo.data.vertices:
        w = 1.0 if v.index in tuft_v else max(0.0, min(1.0, 2.0 - (v.co - hc).length / HEAD_KEEP))
        if w > 0: g.add([v.index], w, 'REPLACE')
    # Blender's collapse reads the group as where it may collapse, so the head is the group inverted; the ratio that
    # lands on LIGHT_TRIS is searched for (the group changes how far a given ratio goes)
    dec = lo.modifiers.new('decimate', 'DECIMATE'); dec.decimate_type = 'COLLAPSE'
    dec.vertex_group = 'keep'; dec.invert_vertex_group = True; dec.vertex_group_factor = HEAD_FACTOR
    lo_r, hi_r = 0.0, 1.0
    for _ in range(14):
        dec.ratio = (lo_r + hi_r) / 2
        got = tri_count(lo)
        if got > LIGHT_TRIS: hi_r = dec.ratio
        else: lo_r = dec.ratio
        if LIGHT_TRIS - 400 <= got <= LIGHT_TRIS: break
    dec.ratio = lo_r if tri_count(lo) > LIGHT_TRIS else dec.ratio
    apply_all(lo)
    lo.vertex_groups.clear()
    for a in [a.name for a in lo.data.attributes if a.name in ('part', 'eye_dir')]: lo.data.attributes.remove(lo.data.attributes[a])
    def tufts(me):
        po, ps = loose_parts(me); return sum(1 for v in ps if v < TUFT_VERTS), sum(v for v in ps if v < TUFT_VERTS)
    (nt0, nv0), (nt1, nv1) = tufts(det.data), tufts(lo.data)
    log(f'tiger_detail {n} triangles -> tiger {tri_count(lo)}; tufts {nt0} of {nv0} vertices -> {nt1} of {nv1}')
    # all triangles before the unwrap, the bakes and the export: the tufts' n-gon caps survive the decimation, and with
    # one n-gon left the glTF exporter writes no tangents and three makes its own from screen derivatives, not the space
    # the normal map was baked in (review 1)
    tri = lo.modifiers.new('triangles', 'TRIANGULATE'); tri.quad_method = 'BEAUTY'; tri.ngon_method = 'BEAUTY'
    activate(lo); bpy.ops.object.modifier_apply(modifier=tri.name)
    unwrap(lo)
    c_im, n_im = image('tiger_col', TEX_COL, True), image('tiger_nrm', TEX_NRM, False)
    lo.data.materials.clear(); lo.data.materials.append(target_material(c_im))
    # Cycles on the CPU for the bake (the badger's way; the GPU's bake is not what the stills were checked with)
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
    if sc.world is None: sc.world = bpy.data.worlds.new('world')
    src = bake_source(coat)
    det.data.materials.clear(); det.data.materials.append(src)
    log('baking the colour (paint x fold shade)')
    sc.cycles.samples = 64
    bake('EMIT', lo, det, c_im)
    det.data.materials.clear(); det.data.materials.append(coat)
    log('baking the normal map')
    sc.cycles.samples = 4
    bake('NORMAL', lo, det, n_im, normal_space='TANGENT')
    bpy.data.materials.remove(src)
    tex = os.path.join(MODEL, 'tex'); os.makedirs(tex, exist_ok=True)
    for im in (c_im, n_im):
        im.filepath_raw = os.path.join(tex, f'{im.name}.jpg'); im.file_format = 'JPEG'
        im.save(quality=92); im.pack()
    final_material(c_im, n_im)
    lo['stage'] = '2a'
    log(f'model: tiger {tri_count(lo)} triangles, {len(lo.data.vertices)} vertices; maps {TEX_COL} and {TEX_NRM} px')


if __name__ == '__main__':
    run_alone(run)
