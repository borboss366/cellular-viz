# 47 · stage 2c, the jungle's still parts as models (#609, the brief's "Stage 2"): stage 1's trunks, vines and ground
# (forest.py) and its first watcher, the owl (watchers.py), as the user accepted them, turned into what three.js draws.
# Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/jungle_model.py   (on build.py's .blend)
# Then jungle_export.py writes the file, and frame.py renders the whole frame standing still from the models.
#
# Objects in the collection `jungle_model` (each where stage 1 put it, so the file carries the places):
#   jungle_trunk_0..2  each trunk (its buttress roots melted in), decimated by Blender's collapse decimation to
#                 TRUNK_TRIS
#   jungle_vines  the three vines and their nine strands joined into one, decimated to VINE_TRIS
#   jungle_ground the forest floor: the mossed strip alone (the fallen leaves and roots taken off its geometry),
#                 decimated to GROUND_TRIS; the leaves and roots are baked onto it, colour and normal
#   All four share one material, `forest`, and one map atlas (unwrapped by smart projection on a smoothed copy, packed
#   together, texels by surface): colour (the paint's base colour, Cycles' diffuse colour pass) and a normal map from
#   the detail, in the light copy's tangent space. The emission map (#666, forest_glow): the fallen leaves' own glow
#   (their paint's emission, 0.85 x their layer light 0.1 x their colour), baked from the ground's detail, black
#   elsewhere. Its values are tiny (a leaf's texel 3/255 in sRGB at the middle, 42 at most): in an 8-bit map stored
#   linear (Non-Color) they round to 0 to 6, which is the likeliest reading of stage 2c's first bake, "black to the last
#   bit" (its code was never committed); stored sRGB, as the owl's, they keep. GLOW_TEX px, a PNG. No fold shade in the
#   colour: these surfaces have no glow of their own but the fallen leaves', so the moon lights them, and three draws
#   its shadow live.
#   jungle_owl    watchers.py's owl rebuilt with its parts apart: the skin decimated to OWL_TRIS, the eyeballs as they
#                 are (spheres, so their keys turn them cleanly), and four lids (an upper and a lower each side, quarter
#                 shells just outside the eyeball, hidden in the skin at rest). Its own material, `watcher`: colour and
#                 emission maps, the skin and lids baked from watchers.py's paint, the eyes painted (amber, the round
#                 pupil) in a square of their own that each eyeball maps onto by its direction (owl_unwrap); four keys:
#                   blink_half, blink   the lids turned half-way (45 degrees) and all the way (90) over the eye. A key
#                           moves each vertex in a straight line, so one 90-degree key cut the arc's chord to 0.79 of the
#                           lid's radius half-way, inside the eyeball, and the eye snapped open (review 1). The scene
#                           goes through the two in turn with lid_weights(1 - eyeOpen): blink_half up to half shut,
#                           then over to blink, so a lid follows the arc in 45-degree chords (0.92 of its radius, outside
#                           the eyeball). lid_curve measures it from the keys: how open the eye shows at each step
#                   look_l, look_r  both eyeballs turned LOOK_TURN about the head's upright axis, to its left / right
#   The owl's eyeballs (#666, owl_wet_eyes) on their own material `watcher_eye`, watcher's with the coat layer on top
#   (rig.EYE_COAT; glTF's KHR_materials_clearcoat, which three reads): stage 1's wet eyes, without a mask.
# The finish (#682, #666) alone on the saved .blend, without baking the rest again:
#   blender --background --factory-startup --python tools/blender/47-tiger/jungle_model.py -- finish
# Left out: the other two watchers (the brief: the first one, and the others only if the user sees it in the frame),
# the vines' swing (stage 3).
import bpy, bmesh, math, os, sys, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OUT_DIR, PAL, log, fresh_collection, link, activate, apply_all, run_alone, tri_count
import watchers
from mathutils import Vector, Matrix

TRUNK_TRIS = 14000          # each of three (the whole frame's 300,000 less the leaves' 164,400 and the tiger's 43,876)
VINE_TRIS = 5000
GROUND_TRIS = 12000
OWL_TRIS = 4000             # the skin; the eyes and lids add theirs
TEX_COL, TEX_NRM = 2048, 2048   # the forest's atlas (the budget: 2048 px at most)
TEX_OWL = 512               # the owl's colour and emission
GLOW_TEX = 1024             # the forest's emission map: the fallen leaves' glow (at 2048 a JPEG was 67,669 bytes, at
                            # 1024 a PNG 17,076: the scene's budget had 111,161 left)
OWL_MARGIN = 6
SKIN_FIT = 0.74                # the owl's skin islands in [0, 0.74] of its map; its eyes painted in EYE_SQUARE
EYE_SQUARE = (0.76, 0.76, 0.24)   # (u, v, size)
PUPIL = 0.32                   # watchers.py's round pupil, a share of the eye's direction across
EYE_GLOW = 0.9                 # watchers.py's glow on the eyes
OWL_ISLAND_GAP = 0.03          # 15 px at 512: wider than two margins (at 0.01 a skin island's black bled over an
                               # eye's seam, a dark line on a turned eye)
PACK_MARGIN = 0.004
SMOOTH_FOR_UV = 30
CAGE, RAY = 0.06, 0.2       # the bake's rays: the fallen leaves and roots stand up to 0.1 off the strip
LID_R = 1.12                # a lid's radius, a share of its eyeball's
LOOK_TURN = math.radians(22)
LID_STEPS = 10              # lid_curve's steps from open to shut
MODEL = os.path.join(OUT_DIR, 'model')


def copy_of(ob, name, col):
    lo = ob.copy(); lo.data = ob.data.copy(); lo.name = lo.data.name = name
    for c in list(lo.users_collection): c.objects.unlink(lo)
    col.objects.link(lo)
    return lo


def decimate_to(ob, target):
    """Blender's collapse decimation, its ratio searched for so the count lands at or just under target"""
    if tri_count(ob) <= target: return
    dec = ob.modifiers.new('decimate', 'DECIMATE'); dec.decimate_type = 'COLLAPSE'
    lo_r, hi_r = 0.0, 1.0
    for _ in range(16):
        dec.ratio = (lo_r + hi_r) / 2
        got = tri_count(ob)
        if got > target: hi_r = dec.ratio
        else: lo_r = dec.ratio
        if target * 0.97 <= got <= target: break
    if tri_count(ob) > target: dec.ratio = lo_r
    apply_all(ob)


def triangulate(ob):
    """all triangles: with one n-gon left the glTF exporter writes no tangents (2a's review 1)"""
    tri = ob.modifiers.new('triangles', 'TRIANGULATE'); tri.quad_method = 'BEAUTY'; tri.ngon_method = 'BEAUTY'
    activate(ob); bpy.ops.object.modifier_apply(modifier=tri.name)
    for p in ob.data.polygons: p.use_smooth = True


def smart_uv(ob):
    """smart projection on a smoothed copy (the same faces, SMOOTH_FOR_UV iterations of Blender's smooth), the UVs
    copied back face for face: on the bark's bumps smart projection cut a trunk into about 1,500 islands and filled a
    third of the atlas (the first bake); on its smoothed copy, about a hundred"""
    sm = ob.copy(); sm.data = ob.data.copy(); bpy.context.scene.collection.objects.link(sm)
    md = sm.modifiers.new('smooth', 'SMOOTH'); md.factor = 1.0; md.iterations = SMOOTH_FOR_UV
    activate(sm); bpy.ops.object.modifier_apply(modifier=md.name)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=PACK_MARGIN, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    if not ob.data.uv_layers: ob.data.uv_layers.new(name='UVMap')
    src, dst = sm.data.uv_layers.active.data, ob.data.uv_layers.active.data
    for i in range(len(dst)): dst[i].uv = src[i].uv
    me = sm.data; bpy.data.objects.remove(sm); bpy.data.meshes.remove(me)


def unwrap_together(obs, weights):
    """one atlas for several objects: each unwrapped (smart_uv), its islands scaled by its weight (a share of texels
    per unit of surface), then all packed together"""
    for ob in obs:
        smart_uv(ob)
        # smart projection scales each object to fill the square: back to world size (its area), then the weight
        uv = ob.data.uv_layers.active.data
        area3 = sum(p.area for p in ob.data.polygons)
        area2 = 0.0
        for p in ob.data.polygons:
            pts = [uv[li].uv for li in p.loop_indices]
            area2 += abs(sum(pts[i].x * pts[i - 1].y - pts[i - 1].x * pts[i].y for i in range(len(pts)))) / 2
        k = math.sqrt(area3 / max(area2, 1e-9)) * weights[ob.name]
        for d in uv: d.uv = d.uv * k
    activate(obs[0])
    for ob in obs: ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for ob in obs:
        bm = bmesh.from_edit_mesh(ob.data)
        for f in bm.faces: f.select = True
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=PACK_MARGIN, rotate=True, scale=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def image(name, size, colour, fill=(0, 0, 0, 1)):
    if bpy.data.images.get(name): bpy.data.images.remove(bpy.data.images[name])
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=not colour)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    im.generated_color = fill
    return im


def bake_target(name, objs):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    t = nt.nodes.new('ShaderNodeTexImage'); t.name = 'bake'; nt.nodes.active = t
    for ob in objs: ob.data.materials.clear(); ob.data.materials.append(m)
    return m


def bake(kind, lo, det, im, clear, margin=None, cage=CAGE, **kw):
    """selected to active: the detail's surface read along each light copy's normal, into im (cleared only on the first
    object of an atlas)"""
    lo.data.materials[0].node_tree.nodes['bake'].image = im
    bpy.ops.object.select_all(action='DESELECT')
    det.hide_render = False; det.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    bpy.ops.object.bake(type=kind, margin=margin or max(2, int(PACK_MARGIN * im.size[0] * 0.5)), use_clear=clear,
                        use_selected_to_active=True, cage_extrusion=cage, max_ray_distance=RAY, **kw)


def save(im, folder):
    im.filepath_raw = os.path.join(folder, f'{im.name}.jpg'); im.file_format = 'JPEG'
    im.save(quality=90); im.pack()


def final_material(name, col, nrm, emit, roughness, objs):
    """what the glTF exporter writes: base colour, the emission map at strength 1 (if any), roughness, the normal map
    (if any)"""
    m = bpy.data.materials[name]; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'
    p = nt.nodes.new('ShaderNodeBsdfPrincipled')
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = col; L(uv.outputs[0], tc.inputs['Vector']); L(tc.outputs['Color'], p.inputs['Base Color'])
    if emit:
        te = nt.nodes.new('ShaderNodeTexImage'); te.image = emit; L(uv.outputs[0], te.inputs['Vector']); L(te.outputs['Color'], p.inputs['Emission Color'])
        p.inputs['Emission Strength'].default_value = 1.0
    if nrm:
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm; L(uv.outputs[0], tn.inputs['Vector'])
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = 'UVMap'; L(tn.outputs['Color'], nm.inputs['Color']); L(nm.outputs['Normal'], p.inputs['Normal'])
    p.inputs['Roughness'].default_value = roughness; p.inputs['Specular IOR Level'].default_value = 0.0
    out = nt.nodes.new('ShaderNodeOutputMaterial'); L(p.outputs[0], out.inputs['Surface'])
    m.use_backface_culling = True   # single-sided: the exporter writes doubleSided false (2a's review 1)
    for ob in objs: ob.data.materials.clear(); ob.data.materials.append(m)


def forest(col, scratch):
    F = bpy.data.collections['forest']
    dets, los = {}, []
    for k in range(3):
        det = bpy.data.objects[f'trunk_{k}']; lo = copy_of(det, f'jungle_trunk_{k}', col)
        decimate_to(lo, TRUNK_TRIS); dets[lo.name] = det; los.append(lo)
    # the vines and strands joined: one detail (a joined copy) and its light copy
    parts = [copy_of(o, o.name + '_d', scratch) for o in F.objects if o.name.startswith(('vine_', 'strand_'))]
    activate(parts[0])
    for p in parts[1:]: p.select_set(True)
    bpy.ops.object.join(); vd = parts[0]; vd.name = 'vines_detail'
    lo = copy_of(vd, 'jungle_vines', col); decimate_to(lo, VINE_TRIS); dets[lo.name] = vd; los.append(lo)
    # the ground: the strip alone (its faces with the floor's paint and no roots: the grid's faces are quads joined in
    # one sheet, the roots are loose tubes), then decimated
    gd = bpy.data.objects['ground']; lo = copy_of(gd, 'jungle_ground', col)
    bm = bmesh.new(); bm.from_mesh(lo.data); bm.faces.ensure_lookup_table()
    floor = [i for i, s in enumerate(lo.data.materials) if s and s.name == 'floor_paint'][0]
    # the strip is the biggest loose part
    seen, parts_ = set(), []
    for f in bm.faces:
        if f.index in seen: continue
        stack, mine = [f], []; seen.add(f.index)
        while stack:
            g = stack.pop(); mine.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen: seen.add(h.index); stack.append(h)
        parts_.append(mine)
    strip = max(parts_, key=len)
    keep = {f.index for f in strip if f.material_index == floor}
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
    bm.to_mesh(lo.data); bm.free()
    lo.data.materials.clear(); decimate_to(lo, GROUND_TRIS); dets[lo.name] = gd; los.append(lo)
    for lo in los:
        triangulate(lo)
        for a in [a.name for a in lo.data.attributes if not a.name.startswith('.') and a.name not in ('position', 'sharp_face', 'material_index')]:
            try: lo.data.attributes.remove(lo.data.attributes[a])
            except RuntimeError: pass
        log(f'forest: {lo.name} {tri_count(dets[lo.name])} triangles -> {tri_count(lo)}')
    # the trunks and the ground fill the frame's height and width; the vines are thin
    unwrap_together(los, {'jungle_trunk_0': 1.0, 'jungle_trunk_1': 1.0, 'jungle_trunk_2': 1.0, 'jungle_vines': 0.6, 'jungle_ground': 1.0})
    return los, dets


def owl(col, scratch):
    """watchers.py's owl with its parts kept apart: skin, two eyeballs, four lids"""
    spec = watchers.HEADS['owl']
    body = watchers.head(scratch, 'owl_whole', spec, ['round', 'bar', 'slit'].index(spec['pupil']))
    # watchers.head joins the eyes into the skin: split them again by the `part` attribute
    det = copy_of(body, 'owl_detail', scratch); det.data.materials.append(bpy.data.materials['watcher_skin'])
    src = bpy.data.objects['watcher_owl']
    det.matrix_world = src.matrix_world.copy()
    lo = copy_of(body, 'jungle_owl', col)
    bm = bmesh.new(); bm.from_mesh(lo.data)
    part = bm.verts.layers.float.get('part')
    eye_faces = [f for f in bm.faces if all(v[part] > 0.5 for v in f.verts)]
    # the skin alone: delete the eyes' faces, decimate; the eyes come back untouched after
    bmesh.ops.delete(bm, geom=eye_faces, context='FACES')
    bm.to_mesh(lo.data); bm.free()
    decimate_to(lo, OWL_TRIS)
    skin_tris = tri_count(lo)
    pieces = [lo]
    # the eyeballs and lids, made again where watchers.head puts them (in the head's own units, before its place)
    for side, sx in (('l', 0.5), ('r', -0.5)):
        c = Vector((sx, -spec['eye_z'], 0.05)); r = spec['eye_r']
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=r, location=c, rotation=(math.radians(90), 0, 0))
        e = bpy.context.active_object; e.name = f'eye_{side}'; pieces.append(e)
        for lid, sgn in (('up', 1), ('lo', -1)):
            # a quarter shell behind the eye's centre, above (or below) it: hidden in the skin at rest
            bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=r * LID_R, location=c)
            s = bpy.context.active_object; s.name = f'lid_{side}_{lid}'
            sbm = bmesh.new(); sbm.from_mesh(s.data)
            # keep the faces behind (Blender +y, away from the room) and on its side (z up for the upper lid), in the
            # sphere's own coordinates (its centre at 0; the first try subtracted c and kept the front too)
            bmesh.ops.delete(sbm, geom=[f for f in sbm.faces if not (f.calc_center_median().y > -1e-4 and sgn * f.calc_center_median().z > -1e-4)], context='FACES')
            sbm.to_mesh(s.data); sbm.free(); pieces.append(s)
    for p in pieces[1:]:
        for c in list(p.users_collection): c.objects.unlink(p)
        col.objects.link(p)
    # which vertices belong to what, before the join
    tags = {}
    for p in pieces:
        a = p.data.attributes.get('part') or p.data.attributes.new('part', 'FLOAT', 'POINT')
        v = 0.0 if p is lo else (1.0 if p.name.startswith('eye_') else 2.0)
        a.data.foreach_set('value', [v] * len(p.data.vertices))
        w = p.data.attributes.new('which', 'INT', 'POINT')
        w.data.foreach_set('value', [pieces.index(p)] * len(p.data.vertices))
        tags[pieces.index(p)] = p.name
        d = p.data.attributes.get('eye_dir')
        if p.name.startswith('eye_'):
            d = d or p.data.attributes.new('eye_dir', 'FLOAT_VECTOR', 'POINT')
            ctr = sum((vv.co for vv in p.data.vertices), Vector()) / len(p.data.vertices)
            d.data.foreach_set('vector', [c for vv in p.data.vertices for c in (vv.co - ctr).normalized()])
        pu = p.data.attributes.get('pupil') or p.data.attributes.new('pupil', 'FLOAT', 'POINT')
        pu.data.foreach_set('value', [0.0] * len(p.data.vertices))
    activate(lo)
    for p in pieces[1:]: p.select_set(True)
    bpy.ops.object.join()
    triangulate(lo)
    me = lo.data
    which = [0] * len(me.vertices); me.attributes['which'].data.foreach_get('value', which)
    # the keys: each turns its pieces about their centres (the eyeballs about the head's upright, the lids over the eye)
    lo.shape_key_add(name='Basis', from_mix=False)
    centres = {}
    for i, n in tags.items():
        if n.startswith(('eye_', 'lid_')):
            side = n.split('_')[1]; centres[i] = Vector((0.5 if side == 'l' else -0.5, -spec['eye_z'], 0.05))
    def key(name, rot_of):
        k = lo.shape_key_add(name=name, from_mix=False)
        for v in me.vertices:
            R = rot_of(tags[which[v.index]])
            if R is not None:
                c = centres[which[v.index]]; k.data[v.index].co = c + R @ (v.co - c)
    # blink: the upper lid turns forward and down over the front (about x: +90 degrees takes its back-and-up quarter
    # to front-and-up), the lower one forward and up (-90; the first try had the two the wrong way, behind the eye)
    for name, a in (('blink_half', math.pi / 4), ('blink', math.pi / 2)):
        key(name, lambda n, a=a: Matrix.Rotation(a, 3, 'X') if n.endswith('_up') else (Matrix.Rotation(-a, 3, 'X') if n.endswith('_lo') else None))
    # looking to the owl's own left is the frame's right from the room (it faces us): about the upright (Blender z)
    key('look_l', lambda n: Matrix.Rotation(LOOK_TURN, 3, 'Z') if n.startswith('eye_') else None)
    key('look_r', lambda n: Matrix.Rotation(-LOOK_TURN, 3, 'Z') if n.startswith('eye_') else None)
    curve = lid_curve(lo, which, tags, centres, spec['eye_r'])
    lo['lid_curve'] = json.dumps(curve)
    for a in ('which',): me.attributes.remove(me.attributes[a])
    lo.matrix_world = src.matrix_world.copy()
    log(f'owl: skin {tri_count(det)} triangles -> {skin_tris}; with eyes and lids {tri_count(lo)}; keys '
        f'{", ".join(k.name for k in me.shape_keys.key_blocks[1:])}; lids: ' + ', '.join(f'shut {c["shut"]} open {c["open"]}' for c in curve))
    return lo, det


def lid_weights(shut):
    """the two lid keys' weights for a shut share (1 - eyeOpen): blink_half up to half shut, then over to blink. The
    scene (stage 3) and frame.html use the same rule (jungle.json's lids)"""
    shut = min(1.0, max(0.0, shut))
    return {'blink_half': 2 * shut, 'blink': 0.0} if shut <= 0.5 else {'blink_half': 2 - 2 * shut, 'blink': 2 * shut - 1}


def lid_curve(lo, which, tags, centres, r, steps=LID_STEPS):
    """how open the eye shows at each shut share, from the keys themselves: along the eye's middle strip (|x| < r/4
    from its centre), the lowest point an upper lid reaches and the highest a lower lid reaches, counting only lid
    vertices outside the eyeball (one inside it is hidden); open = the eye's height between them as the room sees it
    from the front, (sin up - sin low) / 2 (1 at rest, 0 shut; half shut shows sin 45 = 0.71 of it), and the lids'
    least distance from the eye's centre over the whole way, in eyeball radii"""
    kb = lo.data.shape_keys.key_blocks
    base = [v.co.copy() for v in kb['Basis'].data]
    dk = {n: [kb[n].data[i].co - base[i] for i in range(len(base))] for n in ('blink_half', 'blink')}
    out = []
    for s in range(steps + 1):
        shut = s / steps; w = lid_weights(shut); up, lo_, least = 90.0, -90.0, 9.0
        for i, b in enumerate(base):
            n = tags[which[i]]
            if not n.startswith('lid_'): continue
            q = b + w['blink_half'] * dk['blink_half'][i] + w['blink'] * dk['blink'][i] - centres[which[i]]
            d = q.length / r; least = min(least, d)
            if abs(q.x) > r / 4 or d < 1.0: continue
            ang = math.degrees(math.atan2(q.z, -q.y))   # 0 straight at the room, +90 up, -90 down, +-180 behind
            # straight behind is the seam: an upper lid's vertex there reads -180 or 180 by its z's last bit, so it is
            # read as behind (up to 270), a lower lid's as behind the other way (down to -270)
            if n.endswith('_up'): up = min(up, max(ang + 360 if ang < -90 else ang, 0.0))
            else: lo_ = max(lo_, min(ang - 360 if ang > 90 else ang, 0.0))
        seen = (math.sin(math.radians(up)) - math.sin(math.radians(lo_))) / 2
        out.append({'shut': round(shut, 3), 'open': round(max(0.0, seen), 3), 'leastR': round(least, 3)})
    return out


def owl_unwrap(lo):
    """smart projection for the skin, fitted into the map's lower left SKIN_FIT; every lid's UVs on one texel in the
    middle of the biggest skin face (a lid is skin; the bake's rays from it met the amber eye, the first bake); and each
    eyeball mapped straight onto the painted eye in the upper right corner, EYE_SQUARE: its UV is where its direction
    from the eye's centre points (x right, y up, as watchers.py's pupil reads it), so a turned eye shows only amber and
    its pupil (baked, a turned eye showed a dark arc where the detail's skin cuts its eyeball: the first look keys)"""
    activate(lo); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=OWL_ISLAND_GAP)
    bpy.ops.object.mode_set(mode='OBJECT')
    me = lo.data; part = [0.0] * len(me.vertices); me.attributes['part'].data.foreach_get('value', part)
    edir = [0.0] * (3 * len(me.vertices)); me.attributes['eye_dir'].data.foreach_get('vector', edir)
    uv = me.uv_layers.active.data
    for d in uv: d.uv = d.uv * SKIN_FIT
    skin = max((p for p in me.polygons if all(part[v] < 0.5 for v in p.vertices)), key=lambda p: p.area)
    at = sum((uv[li].uv for li in skin.loop_indices), Vector((0, 0))) / skin.loop_total
    lids = eyes = 0
    x0, y0, sz = EYE_SQUARE
    for p in me.polygons:
        if all(part[v] > 1.5 for v in p.vertices):
            lids += 1
            for li in p.loop_indices: uv[li].uv = at
        elif all(0.5 < part[v] < 1.5 for v in p.vertices):
            eyes += 1
            for li, v in zip(p.loop_indices, p.vertices):
                uv[li].uv = (x0 + sz * (0.5 + 0.48 * edir[3 * v]), y0 + sz * (0.5 + 0.48 * edir[3 * v + 1]))
    log(f'owl: {lids} lid faces read the skin at uv ({at.x:.3f}, {at.y:.3f}); {eyes} eye faces on the painted eye')


def paint_eye(im, glow):
    """the eye in EYE_SQUARE, as watchers.py's paint has it: amber, the owl's round pupil (radius PUPIL of the eye's
    direction across) black; the colour map at the amber, the emission map at the amber x EYE_GLOW (linear, then sRGB)"""
    w = im.size[0]; x0, y0, sz = EYE_SQUARE
    a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a); a = a.reshape(w, w, 4)
    ys, xs = np.mgrid[0:w, 0:w]
    ex = ((xs + 0.5) / w - x0) / sz; ey = ((ys + 0.5) / w - y0) / sz
    inside = (ex >= 0) & (ex <= 1) & (ey >= 0) & (ey <= 1)
    dx, dy = (ex - 0.5) / 0.48, (ey - 0.5) / 0.48
    pupil = np.hypot(dx, dy) < PUPIL
    lin = np.array(PAL['amber'][:3], np.float32) * (EYE_GLOW if glow else 1.0)
    # a byte image's pixels are its sRGB values (the first try wrote linear ones: the eyes came out orange)
    amber = np.where(lin <= 0.0031308, 12.92 * lin, 1.055 * lin ** (1 / 2.4) - 0.055)
    a[inside, :3] = amber; a[inside & pupil, :3] = 0.0; a[inside, 3] = 1.0
    im.pixels.foreach_set(a.ravel()); im.update()


def owl_bake_source(det):
    """the owl's paint as the bake reads it: the colour on the emission (strength 1) for the colour bake; the glow
    alone for the emission bake"""
    m = bpy.data.materials['watcher_skin']
    col = m.copy(); col.name = 'owl_bake_col'; nt = col.node_tree
    em = next(n for n in nt.nodes if n.type == 'EMISSION'); out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    # the colour the emission and the Principled both read: whatever feeds the emission's Color
    lk = next(l for l in nt.links if l.to_node == em and l.to_socket.name == 'Color')
    e2 = nt.nodes.new('ShaderNodeEmission'); e2.inputs['Strength'].default_value = 1.0
    nt.links.new(lk.from_socket, e2.inputs['Color']); nt.links.new(e2.outputs[0], out.inputs['Surface'])
    return col


def run():
    sc = bpy.context.scene
    col = fresh_collection('jungle_model')
    scratch = fresh_collection('jungle_scratch'); scratch.hide_render = True
    los, dets = forest(col, scratch)
    ow, odet = owl(col, scratch)
    owl_unwrap(ow)
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
    if sc.world is None: sc.world = bpy.data.worlds.new('world')
    tex = os.path.join(MODEL, 'tex'); os.makedirs(tex, exist_ok=True)
    # the forest's atlas: colour and normal (no emission map: the first bake's was black to the last bit, the fallen
    # leaves' glow being 0.85 x their layer light 0.1 x their dark colour)
    c_im, n_im = image('forest_col', TEX_COL, True), image('forest_nrm', TEX_NRM, False, (0.5, 0.5, 1.0, 1))
    bake_target('forest', los)
    for i, lo in enumerate(los):
        det = dets[lo.name]
        sc.cycles.samples = 16
        bake('DIFFUSE', lo, det, c_im, i == 0, pass_filter={'COLOR'})
        sc.cycles.samples = 4
        bake('NORMAL', lo, det, n_im, i == 0, normal_space='TANGENT')
        log(f'baked {lo.name}')
    for im in (c_im, n_im): save(im, tex)
    final_material('forest', c_im, n_im, None, 0.85, los)
    # the owl: colour (its paint, read as emission at strength 1) and its glow
    oc, oe = image('owl_col', TEX_OWL, True), image('owl_emit', TEX_OWL, True)
    bake_target('watcher', [ow])
    src = owl_bake_source(odet)
    odet.data.materials.clear(); odet.data.materials.append(src)
    sc.cycles.samples = 16
    # the skin and lids from the detail (the keys at rest: the lids sit inside the skin, so the skin is what the rays
    # from them meet); the eyes painted after, in their own square
    bake('EMIT', ow, odet, oc, True, margin=OWL_MARGIN)
    odet.data.materials.clear(); odet.data.materials.append(bpy.data.materials['watcher_skin'])
    bake('EMIT', ow, odet, oe, True, margin=OWL_MARGIN)
    paint_eye(oc, False); paint_eye(oe, True)
    bpy.data.materials.remove(src)
    for im in (oc, oe): save(im, tex)
    final_material('watcher', oc, None, oe, 0.6, [ow])
    for ob in los + [ow]: ob['stage'] = '2c'
    bpy.data.collections.remove(scratch)
    finish()
    log('jungle_model: ' + ', '.join(f'{o.name} {tri_count(o)}' for o in los + [ow]) + f'; all {sum(tri_count(o) for o in los + [ow])} triangles')


def forest_glow():
    """the fallen leaves' glow baked from the ground's detail into the forest's emission map (black on the trunks and
    vines: no glow of their own), sRGB bytes; the forest's material gets it at strength 1"""
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 16
    lo, det = bpy.data.objects['jungle_ground'], bpy.data.objects['ground']
    tex = os.path.join(MODEL, 'tex'); os.makedirs(tex, exist_ok=True)
    em = image('forest_emit', GLOW_TEX, True)
    tgt = bake_target('forest_glow_bake', [lo])
    bake('EMIT', lo, det, em, True)
    a = np.empty(len(em.pixels), np.float32); em.pixels.foreach_get(a); a = np.round(a.reshape(-1, 4)[:, :3] * 255)
    if a.max() <= 1: raise RuntimeError(f'forest_glow: the bake is black (max {a.max()})')
    em.filepath_raw = os.path.join(tex, 'forest_emit.png'); em.file_format = 'PNG'; em.save(); em.pack()
    los = [bpy.data.objects[n] for n in ('jungle_trunk_0', 'jungle_trunk_1', 'jungle_trunk_2', 'jungle_vines', 'jungle_ground')]
    bpy.data.materials.remove(tgt)
    final_material('forest', bpy.data.images['forest_col'], bpy.data.images['forest_nrm'], em, 0.85, los)
    log(f'forest_glow: {GLOW_TEX} px, {int((a.max(1) > 0).sum())} texels lit, the brightest {int(a.max())}/255 (sRGB)')


def owl_wet_eyes():
    """the owl's eyeballs' faces (`part` 1) on `watcher_eye`: watcher's maps with the coat layer (rig.coat_material)"""
    from rig import coat_material, EYE_COAT
    ow = bpy.data.objects['jungle_owl']; me = ow.data
    part = [0.0] * len(me.vertices); me.attributes['part'].data.foreach_get('value', part)
    while len(me.materials) > 1: me.materials.pop()
    me.materials.append(coat_material(bpy.data.materials['watcher'], 'watcher_eye'))
    n = 0
    for p in me.polygons:
        eye = all(0.5 < part[v] < 1.5 for v in p.vertices); p.material_index = 1 if eye else 0; n += eye
    log(f'owl_wet_eyes: {n} faces on watcher_eye (coat {EYE_COAT})')


def finish():
    forest_glow()
    owl_wet_eyes()


if __name__ == '__main__':
    if 'finish' in (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []): run_alone(finish)
    else: run_alone(run)
