# 47 · stage 3, the tiger's skeleton (#609, the brief's section 1 "Skeleton" and section 2). Made with Blender 5.3.1,
# headless; runs alone on the saved file (after model.py):
#   blender --background --factory-startup --python tools/blender/47-tiger/rig.py
#
# The armature `tiger_rig` on stage 2a's light copy `tiger`, in the tiger's own units (common.T: x ahead, z up, -y its
# near side, the room), its rest pose the model's (47's poseOf at the drop's phase with go 0: every paw down):
#   hips, spine1-3, chest, neck, head, jaw, two ears, a tail of six, two shoulder blades that slide (each foreleg hangs
#   from its blade), four legs of three (upper, lower, paw), and the belly (#682: hanging from spine2 under the flanks,
#   so the belly can lag the body, the brief's section 2): 31 deforming bones (the budget: 48)
# and the controls that do not deform and are not exported: `root`, an IK target and a pole for each leg.
# The legs are 47's: each leg's bones run hip -> joint -> paw through the very points the model was built on (47's
# LEGS lengths a and b, its ik2 joint, the paw on the ground), so Blender's IK (a chain of two, to the lower bone's
# tail) puts each paw where 47's pawOf puts it. A paw bone keeps its own turn in the armature's frame (it does not
# inherit the leg's), so a paw on the ground stays flat while the leg above it turns.
# The legs are named as 47's LEGS (hindL is the near hind leg, the room's side; 47's names, not Blender's .L/.R);
# the blades and the ears `_n` (near) and `_f` (far).
# Weights: Blender's automatic weights (bone heat) on a closed copy of the light body (voxel remeshed, so the eyes, the
# nose and the tufts are one surface with it), carried onto `tiger` by Blender's data transfer from the nearest face,
# limited to four bones a vertex and normalised, as glTF needs. The corrective smooth the brief names is a Blender
# modifier the exporter cannot carry; left out (the scene would not have it).
# The face's shape keys are made here too, on `tiger` (the brief's blink, squint, snarl, ears_back, sniff): each moves
# vertices by a rule of where they are on the head (no vertex placed by hand):
#   blink      each eyeball pushed back along its own axis into its socket, so the skin closes over it
#   squint     the same, a third of the way
#   snarl      the muzzle's skin over the upper teeth lifted and wrinkled towards the nose, the lip corners drawn back
#   ears_back  the ears turned back and flat (a key, so the scene can add it to any action)
#   sniff      the nose's tip lifted, the muzzle drawn a little up
# The finish (#682): gums along the teeth (two flat arcs, the upper the head's and the lower the jaw's, their own
# material `tiger_gums`); the eyeballs on their own material `tiger_eye`, the coat's with Blender's coat layer on top
# (glTF's KHR_materials_clearcoat, which three reads): stage 1's wet eyes; the belly's weights (belly_weights).
import bpy, math, os, sys
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import T, log, activate, run_alone, pose_of, smooth as smooth01
import model, tiger as body

LIMIT = 4
HB = body.HEAD_BIG
# the belly bone (#682): hangs from under spine2 to the belly's underline (the body's lowest point there is z 0.55 at
# x 0); it takes a share of the spine's weights on the body below `flank`, between `back` and `front` along the body
# (eased over `ease`), fading in over `fade` below the flank, so the legs' vertices (on the legs' bones) keep theirs
BELLY = {'x': -0.05, 'top': 0.92, 'low': 0.56, 'flank': 0.82, 'fade': 0.2, 'back': -0.45, 'front': 0.38, 'ease': 0.18, 'top_w': 0.85}
SPINE_GROUPS = ('hips', 'spine1', 'spine2', 'spine3', 'chest')


def rest_pose():
    return model.stand_pose()


def head_point(f, u, s=0.0):
    """a point in the head's own frame at rest (tiger.py's head_frame with no turn)"""
    to_head, _ = body.head_frame(rest_pose(), 0.0)
    return to_head(f, u, s)


def tail_points(pose):
    """tiger.py's tail path at the rest pose's swing, with a point between the first two: seven points, six bones"""
    sw = pose['tail']
    p = [T(-0.88, 1.06), T(-1.2, 0.92 - 0.04 * sw, 0.04 * sw), T(-1.42 - 0.04 * sw, 0.66, 0.1 * sw),
         T(-1.54 - 0.08 * sw, 0.4, 0.15 * sw), T(-1.53 - 0.11 * sw, 0.24, 0.18 * sw), T(-1.44 - 0.13 * sw, 0.17, 0.2 * sw)]
    return [p[0], p[0].lerp(p[1], 0.5)] + p[1:]


def bones():
    """name: (head, tail, parent) in Blender's axes; the deforming bones"""
    P = rest_pose()
    out = {
        'hips':   (T(-0.80, 1.00), T(-0.45, 1.00), None),
        'spine1': (T(-0.45, 1.00), T(-0.15, 0.99), 'hips'),
        'spine2': (T(-0.15, 0.99), T(0.15, 0.99), 'spine1'),
        'spine3': (T(0.15, 0.99), T(0.42, 1.00), 'spine2'),
        'chest':  (T(0.42, 1.00), T(0.68, 1.02), 'spine3'),
        'neck':   (T(0.68, 1.02), head_point(-0.25, 0.0), 'chest'),
        'head':   (head_point(-0.25, 0.0), head_point(0.55, 0.0), 'neck'),
        'jaw':    (head_point(-0.05, -0.12), head_point(0.40, -0.24), 'head'),
        'belly':  (T(BELLY['x'], BELLY['top']), T(BELLY['x'], BELLY['low']), 'spine2'),
    }
    for tag, s in (('n', 1), ('f', -1)):
        out[f'ear_{tag}'] = (head_point(-0.18, 0.28, 0.24 * s), head_point(-0.19, 0.46, 0.25 * s), 'head')
    tp = tail_points(P)
    for i in range(6):
        out[f'tail{i + 1}'] = (tp[i], tp[i + 1], 'hips' if i == 0 else f'tail{i}')
    for L in P['legs']:
        w = body.SIDE if L['near'] else -body.SIDE
        fore = L['name'].startswith('fore')
        h, k, p = L['hip'], L['knee'], L['paw']
        up = 'chest' if fore else 'hips'
        if fore:   # the blade: from the top of the shoulder, over the spine, down to the leg's hip
            tag = 'n' if L['near'] else 'f'
            out[f'blade_{tag}'] = (T(h[0] - 0.16, 1.24, w * 0.65), T(h[0], h[1], w), 'chest')
            up = f'blade_{tag}'
        n = L['name']
        out[f'{n}_upper'] = (T(h[0], h[1], w), T(k[0], k[1], w), up)
        out[f'{n}_lower'] = (T(k[0], k[1], w), T(p[0], p[1], w), f'{n}_upper')
        out[f'{n}_paw'] = (T(p[0], p[1], w), T(p[0] + 0.17, p[1], w), f'{n}_lower')
    return out


def controls():
    """name: (place, parent): the root, each leg's IK target at its paw and its pole (behind a hind leg's hock,
    ahead of a foreleg's joint, as 47's ik2 bends them)"""
    P = rest_pose()
    out = {'root': (Vector((0, 0, 0)), None)}
    for L in P['legs']:
        w = body.SIDE if L['near'] else -body.SIDE
        k, p = L['knee'], L['paw']
        bend = 1 if L['name'].startswith('hind') else -1
        out[f'ik_{L["name"]}'] = (T(p[0], p[1], w), 'root')
        out[f'pole_{L["name"]}'] = (T(k[0] - 0.6 * bend, k[1], w), 'root')
    return out


LEG_NAMES = [L['name'] for L in pose_of(0.0, 0.0)['legs']]


def armature():
    if bpy.data.objects.get('tiger_rig'):
        old = bpy.data.objects['tiger_rig'].data; bpy.data.objects.remove(bpy.data.objects['tiger_rig']); bpy.data.armatures.remove(old)
    arm = bpy.data.armatures.new('tiger_rig'); ob = bpy.data.objects.new('tiger_rig', arm)
    col = bpy.data.collections['tiger_model']; col.objects.link(ob)
    activate(ob); bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    B, C = bones(), controls()
    for n, (p, par) in C.items():
        b = eb.new(n); b.head = p; b.tail = p + Vector((0, 0, 0.05)); b.roll = 0.0; b.use_deform = False
    for n, (h, t, par) in B.items():
        b = eb.new(n); b.head = h; b.tail = t; b.use_deform = True
        # each bone's Z rolled to the tiger's up (an ear's, which points up, to ahead), so a bone's X is the side axis
        b.align_roll(Vector((1, 0, 0)) if n.startswith('ear') else Vector((0, 0, 1)))
    for n, (p, par) in C.items():
        if par: eb[n].parent = eb[par]
    for n, (h, t, par) in B.items():
        b = eb[n]; b.parent = eb[par] if par else eb['root']
        b.use_connect = bool(par) and (b.head - eb[par].tail).length < 1e-6 and not n.startswith(('tail1', 'jaw', 'ear', 'blade'))
        if n.endswith('_paw'): b.use_inherit_rotation = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in ob.pose.bones: pb.rotation_mode = 'QUATERNION'
    for n in LEG_NAMES:
        k = ob.pose.bones[f'{n}_lower'].constraints.new('IK'); k.target = ob; k.subtarget = f'ik_{n}'
        k.pole_target = ob; k.pole_subtarget = f'pole_{n}'; k.pole_angle = 0.0; k.chain_count = 2; k.use_tail = True
    ob.show_in_front = True
    return ob


def fix_pole_angles(ob):
    """each IK's pole angle chosen so the rest pose is unchanged with the target at rest (the badger's rig.py): 3 degree
    steps, then a tenth; → the largest move left at rest"""
    worst = 0.0
    for pb in ob.pose.bones:
        for k in pb.constraints:
            if k.type != 'IK': continue
            def moved(a):
                k.pole_angle = math.radians(a); bpy.context.view_layer.update()
                up = ob.pose.bones[pb.parent.name]
                return sum((p - q).length for p, q in ((pb.tail, ob.data.bones[pb.name].tail_local),
                                                       (pb.head, ob.data.bones[pb.name].head_local),
                                                       (up.head, ob.data.bones[up.name].head_local)))
            best = min(range(-180, 180, 3), key=moved)
            for step in (0.5, 0.1):
                best = min((best + step * i for i in range(-6, 7)), key=moved)
            d = moved(best); worst = max(worst, d)
            log(f'rig: {pb.name} pole angle {best:.1f} (rest moved {d:.5f})')
    return worst


def weights(ob, rig, below=(), inside=()):
    """bone heat on a closed copy of the light body, carried to `tiger` by data transfer"""
    src = ob.copy(); src.data = ob.data.copy(); src.name = 'tiger_heat'
    bpy.data.collections['tiger_model'].objects.link(src); src.hide_render = True
    src.modifiers.clear()
    if src.data.shape_keys: src.shape_key_clear()
    rm = src.modifiers.new('closed', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.02
    activate(src); bpy.ops.object.modifier_apply(modifier=rm.name)
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    # the belly takes its weights by rule (belly_weights), not by heat: heat would share the spine's out to it everywhere
    rig.data.bones['belly'].use_deform = False
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    rig.data.bones['belly'].use_deform = True
    for vg in list(ob.vertex_groups): ob.vertex_groups.remove(vg)
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); ob.select_set(True)
    bpy.context.view_layer.objects.active = src
    bpy.ops.object.data_transfer(data_type='VGROUP_WEIGHTS', vert_mapping='POLYINTERP_NEAREST',
                                 layers_select_src='ALL', layers_select_dst='NAME')
    heat = src.data; bpy.data.objects.remove(src); bpy.data.meshes.remove(heat)
    deform = {b.name for b in rig.data.bones if b.use_deform}
    for n in [vg.name for vg in ob.vertex_groups if vg.name not in deform]: ob.vertex_groups.remove(ob.vertex_groups[n])
    jaw_weights(ob, below, inside)
    belly_weights(ob)         # before rigid_parts: a tuft under the belly rides it too
    rigid_parts(ob, inside)   # after the jaw's: a spot on the muzzle rides whole too (review 1 of #683: six blended)
    activate(ob)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=LIMIT)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    unweighted = sum(1 for v in ob.data.vertices if not v.groups)
    log(f'rig: weights on {len(ob.data.vertices)} vertices, {unweighted} without a bone, groups {len(ob.vertex_groups)}')
    return unweighted


def belly_weights(ob):
    """the belly bone's share of the spine's weights on the body (its largest loose part) under the flanks: BELLY's
    window along the body, fading in below the flank line; each spine bone keeps (1 - w) of its own"""
    me = ob.data
    parts, verts_of = part_vertices(me)
    body_part = max(range(len(parts)), key=lambda i: parts[i])
    bg = ob.vertex_groups.get('belly') or ob.vertex_groups.new(name='belly')
    spine = {ob.vertex_groups[n].index for n in SPINE_GROUPS}
    B = BELLY; n = 0; top = 0.0
    for vi in verts_of[body_part]:
        v = me.vertices[vi]; x, z = v.co.x, v.co.z
        w = B['top_w'] * smooth01(B['flank'], B['flank'] - B['fade'], z) * smooth01(B['back'], B['back'] + B['ease'], x) * (1 - smooth01(B['front'] - B['ease'], B['front'], x))
        if w <= 1e-3: continue
        S = 0.0
        for g in v.groups:
            if g.group in spine: S += g.weight; ob.vertex_groups[g.group].add([vi], g.weight * (1 - w), 'REPLACE')
        if S <= 1e-3: continue
        bg.add([vi], w * S, 'REPLACE'); n += 1; top = max(top, w * S)
    log(f'rig: the belly takes a share of the spine on {n} vertices (at most {top:.2f})')


def part_vertices(me):
    """the mesh's loose parts: → (each part's size, {part: its vertex numbers})"""
    part_of, parts = model.loose_parts(me)
    verts_of = {}
    for p in me.polygons:
        for vi in p.vertices: verts_of.setdefault(part_of[p.index], set()).add(vi)
    return parts, verts_of


def rigid_parts(ob, skip=()):
    """each loose part but the body (a tuft, an eye, the nose) takes, on all its vertices, the weights of the body's
    vertex nearest its root (its vertex nearest the body), so it rides the body whole: by the nearest face, a tuft at
    the tail's tip took a hind leg's weights and stayed behind when the tail flicked (the first clip)"""
    from mathutils import kdtree
    me = ob.data
    parts, verts_of = part_vertices(me)
    body_part = max(range(len(parts)), key=lambda i: parts[i])
    body = sorted(verts_of[body_part])
    kd = kdtree.KDTree(len(body))
    for vi in body: kd.insert(me.vertices[vi].co, vi)
    kd.balance()
    groups = {vg.index: vg for vg in ob.vertex_groups}
    n = 0
    for pi, vs in verts_of.items():
        if pi == body_part or vs & set(skip): continue
        root = min(vs, key=lambda v: kd.find(me.vertices[v].co)[2])
        src = kd.find(me.vertices[root].co)[1]
        w = {g.group: g.weight for g in me.vertices[src].groups}
        for v in vs:
            for gi in [g.group for g in me.vertices[v].groups]: groups[gi].remove([v])
            for gi, wt in w.items(): groups[gi].add([v], wt, 'REPLACE')
        n += 1
    log(f'rig: {n} loose parts ride the body whole')


# ---------------------------------------------------------------- the mouth (stage 2a left it out)
MOUTH = {'u': -0.10, 'f0': 0.16, 'fade': 0.06}    # the lips' line in the head frame: a plane at u, from f0 forward
MOUTH_COL = {'cavity': (0.16, 0.035, 0.035), 'tongue': (0.42, 0.13, 0.14), 'teeth': (0.85, 0.82, 0.72), 'gums': (0.30, 0.06, 0.07)}
# the gums (#682): flat arcs through the canines' roots, an ellipse across the mouth (half sizes f, u, s) whose front
# runs through the canines' places; GUM_SEG x GUM_RINGS low: 2 x 72 triangles of the 408 the budget had left
GUMS = {'up': ((0.40, 0.016, 0.0), (0.075, 0.012, 0.15)), 'lo': ((0.375, -0.016, 0.0), (0.075, 0.01, 0.14))}
GUM_SEG, GUM_RINGS = 12, 4


def head_axes():
    to_head, _ = body.head_frame(rest_pose(), 0.0)
    hc = to_head(0, 0, 0)
    return to_head, hc, (to_head(1, 0, 0) - hc) / HB, (to_head(0, 1, 0) - hc) / HB, (to_head(0, 0, 1) - hc) / HB


# the whiskers (#682, the user's pick of the three stills: GL lines, 29 Dec): WHISKERS.n each side, in the head frame (f
# ahead, u up, s to the near side, head units), from the muzzle's pad out to the side, fanned from up to down, drooping
# along their length; loose edges (glTF LINES, three's LineSegments: one pixel of the render target at any distance, no
# triangles) in their own object, `tiger_whiskers`, on the head bone (three does not skin lines: the file makes it a
# child of the head's joint, so it turns with the head)
WHISKERS = {'n': 5, 'root': (0.47, -0.03, 0.13), 'rootStep': 0.018, 'len': 0.5, 'fan': (0.35, -0.3), 'ahead': 0.15,
            'droop': 0.06, 'seg': 4, 'colour': (0.82, 0.78, 0.68)}


def whiskers(rig):
    to_head, hc, fx, ux, sx = head_axes()
    W = WHISKERS; rf, ru, rs = W['root']; verts, edges = [], []
    for side in (1, -1):
        for i in range(W['n']):
            t = i / (W['n'] - 1); up = W['fan'][0] + (W['fan'][1] - W['fan'][0]) * t
            p0 = Vector(to_head(rf - 0.01 * i, ru - W['rootStep'] * (i - (W['n'] - 1) / 2), side * rs))
            d = (sx * side + fx * W['ahead'] + ux * up).normalized()
            for k in range(W['seg'] + 1):
                q = k / W['seg']
                verts.append(p0 + d * (W['len'] * HB * q) - ux * (W['droop'] * HB * q * q))
                if k: edges.append((len(verts) - 2, len(verts) - 1))
    old = bpy.data.objects.get('tiger_whiskers')
    if old: bpy.data.objects.remove(old)
    if bpy.data.meshes.get('tiger_whiskers'): bpy.data.meshes.remove(bpy.data.meshes['tiger_whiskers'])   # the name kept
    me = bpy.data.meshes.new('tiger_whiskers'); me.from_pydata([tuple(v) for v in verts], edges, [])
    m = bpy.data.materials.get('tiger_whiskers') or bpy.data.materials.new('tiger_whiskers')
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    bs = nt.nodes.new('ShaderNodeBsdfPrincipled'); bs.inputs['Base Color'].default_value = (*W['colour'], 1)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(bs.outputs[0], out.inputs['Surface'])
    m.use_backface_culling = True   # single-sided as the file's others (lines have no sides; the file-wide check)
    me.materials.append(m)
    ob = bpy.data.objects.new('tiger_whiskers', me)
    for c in bpy.data.objects['tiger'].users_collection: c.objects.link(ob)
    # on the head bone at rest, where they were built
    was = rig.data.pose_position; rig.data.pose_position = 'REST'; bpy.context.view_layer.update()
    ob.parent = rig; ob.parent_type = 'BONE'; ob.parent_bone = 'head'
    bpy.context.view_layer.update(); ob.matrix_world = Matrix.Identity(4)
    rig.data.pose_position = was; bpy.context.view_layer.update()
    log(f'whiskers: {len(edges)} line segments, {len(verts)} vertices, on the head bone')


def flat_material(name, rgb):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    bs = nt.nodes.new('ShaderNodeBsdfPrincipled'); bs.inputs['Base Color'].default_value = (*rgb, 1)
    bs.inputs['Roughness'].default_value = 0.45
    # the coat's own glow (model.py: the emission at 0.78 of its colour), so the inside reads under the moon as the coat does
    bs.inputs['Emission Color'].default_value = (*rgb, 1); bs.inputs['Emission Strength'].default_value = 0.78
    out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(bs.outputs[0], out.inputs['Surface'])
    m.use_backface_culling = True   # single-sided in the file (the webgl-scene skill, 1a): closed shapes, seen from outside
    return m


def mouth(ob):
    """the lips cut along MOUTH's plane round the muzzle (Blender's bisect, then the cut's edges split: nothing opens
    at rest), and inside a dark cavity, a tongue and four canines; → the vertices below the lips (the jaw's)"""
    import bmesh
    to_head, hc, fx, ux, sx = head_axes()
    me = ob.data; bm = bmesh.new(); bm.from_mesh(me)
    co = Vector(to_head(0, MOUTH['u'], 0)); no = ux
    def f_of(v): return (v - hc).dot(fx) / HB
    faces = [fc for fc in bm.faces if f_of(fc.calc_center_median()) > MOUTH['f0'] and abs((fc.calc_center_median() - co).dot(no)) < 0.06]
    geom = list({e for fc in faces for e in fc.edges}) + faces + list({v for fc in faces for v in fc.verts})
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, dist=1e-5)
    cut = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge) and all(f_of(v.co) > MOUTH['f0'] for v in e.verts)]
    bmesh.ops.split_edges(bm, edges=cut)
    bm.to_mesh(me); bm.free()
    # the jaw's side: below the plane, ahead of f0 (a vertex on the cut by the faces it belongs to)
    below = set()
    side = {}
    for p in me.polygons:
        c = Vector(p.center)
        for vi in p.vertices: side.setdefault(vi, []).append((c - co).dot(no))
    for v in me.vertices:
        d = (v.co - co).dot(no)
        if abs(d) < 1e-4: d = sum(side.get(v.index, [0])) 
        if d < 0 and f_of(v.co) > MOUTH['f0'] - MOUTH['fade'] and (v.co - hc).length < 0.75 * HB: below.add(v.index)
    # the inside, made of Blender primitives in the head frame, joined to the tiger
    made = []
    def prim(kind, centre, half, mat, bone, point=None):
        """a ball or a cone (its tip along `point`, a head-frame axis) in the head frame: half sizes along (f, u, s),
        placed by the head's own axes (review 1 of #683: Blender's scale took them as x, y, z, which swapped the
        height and the width); its vertices tagged for the bone that carries it whole ('head', 'jaw') or 'split' (by
        the lips' plane), through a vertex group that survives the join"""
        if kind == 'ball': bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1.0)
        elif kind == 'gum': bpy.ops.mesh.primitive_uv_sphere_add(segments=GUM_SEG, ring_count=GUM_RINGS, radius=1.0)
        else: bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=1.0, radius2=0.0, depth=2.0)   # its tip at +z
        o = bpy.context.active_object
        for c in o.users_collection: c.objects.unlink(o)
        bpy.data.collections['tiger_model'].objects.link(o)
        hf, hu, hs = (h * HB for h in half)
        if kind in ('ball', 'gum'):
            cols = (fx * hf, ux * hu, sx * hs)
        else:   # z along the tip, x along f; y completes a right-handed frame (the cone's normals stay outward)
            z = point.normalized(); x = (fx - z * fx.dot(z)).normalized(); y = z.cross(x)
            cols = (x * hf, y * hs, z * hu)
        m = Matrix.Identity(4)
        for j, col in enumerate(cols): m.col[j][:3] = col
        m.col[3][:3] = to_head(*centre)
        o.matrix_world = m
        o.data.materials.append(mat); made.append(o)
        o.vertex_groups.new(name=f'mouth_{bone}').add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
        return o
    cav, ton, tee, gum = (flat_material(f'tiger_{k}', MOUTH_COL[k]) for k in ('cavity', 'tongue', 'teeth', 'gums'))
    u = MOUTH['u']
    # the cavity fills the head behind the lips (three draws front faces only: through an open mouth it is what shows,
    # not the skin's inside), its roof the head's and its floor the jaw's; the tongue lies on the floor, below the lips'
    # plane, the jaw's; the canines stand a little out of the walls, so they show in the opening: the upper two the
    # head's, tips down, the lower two the jaw's, tips up
    prim('ball', (0.30, u - 0.01, 0.0), (0.2, 0.045, 0.12), cav, 'split')
    prim('ball', (0.31, u - 0.032, 0.0), (0.16, 0.02, 0.125), ton, 'jaw')
    for s_ in (1, -1):
        prim('cone', (0.42, u - 0.022, 0.125 * s_), (0.02, 0.04, 0.02), tee, 'head', point=-ux)
        prim('cone', (0.39, u + 0.012, 0.118 * s_), (0.017, 0.03, 0.017), tee, 'jaw', point=ux)
    # the gums along the teeth: the upper over the upper canines' roots (above the lips, the head's), the lower under
    # the lower ones' (the jaw's); hidden at rest, they show with the teeth when the mouth opens
    for side, bone in (('up', 'head'), ('lo', 'jaw')):
        (cf, cu, cs), half = GUMS[side]
        prim('gum', (cf, u + cu, cs), half, gum, bone)
    for o in made:
        o.select_set(True)
        bpy.context.view_layer.objects.active = o; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    n_before = len(me.vertices)
    for o in bpy.context.view_layer.objects: o.select_set(o in made or o is ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.join()
    me = ob.data
    # no face of more than four corners (the bisect's, the cones' caps): the exporter drops the tangents silently then
    bm = bmesh.new(); bm.from_mesh(me)
    big = [fc for fc in bm.faces if len(fc.verts) > 4]
    bmesh.ops.triangulate(bm, faces=big); bm.to_mesh(me); bm.free()
    tag = {g.index: g.name for g in ob.vertex_groups if g.name.startswith('mouth_')}
    for v in me.vertices[n_before:]:
        role = next((tag[g.group] for g in v.groups if g.group in tag), 'mouth_split')
        if role == 'mouth_jaw' or (role == 'mouth_split' and (v.co - co).dot(no) < 0): below.add(v.index)
    for gi in sorted(tag, reverse=True): ob.vertex_groups.remove(ob.vertex_groups[gi])
    log(f'rig: the mouth cut along {len(cut)} edges, its inside {len(me.vertices) - n_before} vertices, the jaw\'s side {len(below)} vertices')
    return below, set(range(n_before, len(me.vertices)))


def jaw_weights(ob, below, inside):
    """the jaw takes the vertices below the lips (whole at the front, less towards the hinge) and nothing else; the
    head the rest of what the jaw had, and the inside above the lips"""
    to_head, hc, fx, ux, sx = head_axes()
    jaw, head = ob.vertex_groups['jaw'], ob.vertex_groups['head']
    for v in ob.data.vertices:
        f = (v.co - hc).dot(fx) / HB
        if v.index in below:
            w = 1.0 if v.index in inside else smooth01(MOUTH['f0'] - MOUTH['fade'], MOUTH['f0'] + 0.04, f)
            for gi in [g.group for g in v.groups]:
                if gi not in (jaw.index, head.index): ob.vertex_groups[gi].remove([v.index])
            jaw.add([v.index], w, 'REPLACE'); head.add([v.index], 1 - w, 'REPLACE') if w < 1 else head.remove([v.index])
        else:
            had = next((g.weight for g in v.groups if g.group == jaw.index), 0.0)
            if v.index in inside:
                for gi in [g.group for g in v.groups]: ob.vertex_groups[gi].remove([v.index])
                head.add([v.index], 1.0, 'REPLACE')
            elif had > 0:
                jaw.remove([v.index]); hw = next((g.weight for g in v.groups if g.group == head.index), 0.0)
                head.add([v.index], hw + had, 'REPLACE')


# ---------------------------------------------------------------- the face's shape keys
EYES = [(0.27, 0.08, 0.15), (0.27, 0.08, -0.15)]   # tiger.py's EYE and its mirror, before it is put on the surface


def eye_parts_of(me, parts, verts_of):
    """the eyeballs: the loose parts whose centre is nearest each eye's place"""
    to_head = head_axes()[0]
    out = []
    for e in EYES:
        want = to_head(*e)
        out.append(min((i for i, n in enumerate(parts) if 150 < n < 2000),
                       key=lambda i: (sum((me.vertices[v].co for v in verts_of[i]), Vector()) / len(verts_of[i]) - want).length))
    return out


# the eyes' wet coat (#682, stage 1's still): Blender's coat layer, glTF's KHR_materials_clearcoat
EYE_COAT = {'weight': 1.0, 'roughness': 0.05, 'ior': 1.5}


def coat_material(src, name):
    """a copy of src (its Principled's maps and values) with the coat layer on, as the glTF exporter reads it"""
    m = bpy.data.materials.get(name)
    if m: bpy.data.materials.remove(m)
    m = src.copy(); m.name = name
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    p.inputs['Coat Weight'].default_value = EYE_COAT['weight']; p.inputs['Coat Roughness'].default_value = EYE_COAT['roughness']
    p.inputs['Coat IOR'].default_value = EYE_COAT['ior']
    return m


def wet_eyes(ob):
    """the eyeballs' faces on `tiger_eye`, the coat's material with the coat layer"""
    me = ob.data
    parts, verts_of = part_vertices(me)
    eyes = set().union(*(verts_of[i] for i in eye_parts_of(me, parts, verts_of)))
    me.materials.append(coat_material(bpy.data.materials['tiger'], 'tiger_eye')); k = len(me.materials) - 1
    n = 0
    for p in me.polygons:
        if all(v in eyes for v in p.vertices): p.material_index = k; n += 1
    log(f'rig: {n} faces of the eyes on tiger_eye (coat {EYE_COAT})')


def face_keys(ob, inside=(), below=()):
    """the brief's five face keys, from rules on the rest head (head frame: f ahead, u up, s near). The mouth's
    parts (`inside`: the cavity, the tongue, the canines) move only with the head and the jaw, never by a key; the
    jaw's side of the lips (`below`) is left out of `snarl`, which lifts the upper lip (review 2 of #683: snarl
    stretched the canines and lifted the tongue and the lower lip)"""
    me = ob.data
    if me.shape_keys is None: ob.shape_key_add(name='Basis', from_mix=False)
    to_head, hc, fx, ux, sx = head_axes()
    inside, below = set(inside), set(below)

    def local(v):
        d = v - hc; return d.dot(fx) / HB, d.dot(ux) / HB, d.dot(sx) / HB

    parts, verts_of = part_vertices(me)
    eye_parts = eye_parts_of(me, parts, verts_of)
    rest = [v.co.copy() for v in me.vertices]

    def key(name, move, keep=frozenset()):
        kb = ob.shape_key_add(name=name, from_mix=False)
        still = inside | keep
        for i, c in enumerate(rest): kb.data[i].co = c if i in still else c + move(i, c)
        return kb

    def eye_move(depth):
        moves = {}
        for pi in eye_parts:
            vs = verts_of[pi]; c = sum((rest[v] for v in vs), Vector()) / len(vs)
            # the eye's axis: from its centre to its most exposed point (furthest out along the head's side and ahead)
            out = max(vs, key=lambda v: (rest[v] - c).dot((sx * (1 if local(c)[2] > 0 else -1) + fx * 0.8).normalized()))
            ax = (rest[out] - c).normalized(); r = max((rest[v] - c).length for v in vs)
            for v in vs: moves[v] = -ax * depth * r
        return lambda i, c: moves.get(i, Vector())

    key('blink', eye_move(1.05))
    key('squint', eye_move(0.35))

    def snarl(i, c):
        f, u, s = local(c)
        if f < 0.12 or u < -0.2 or u > 0.12: return Vector()
        w = smooth01(0.12, 0.3, f) * (1 - smooth01(0.02, 0.12, u)) * smooth01(-0.2, -0.1, u)
        # lifted (up), drawn back towards the cheeks at the corners (|s| large), wrinkled: a little ripple along f
        return (ux * 0.035 + fx * (-0.02 * smooth01(0.1, 0.25, abs(s))) + ux * 0.008 * math.sin(f * 60)) * w * HB

    key('snarl', snarl, keep=below)
    ears = [head_point(-0.18, 0.28, 0.24), head_point(-0.18, 0.28, -0.24)]

    def ears_back(i, c):
        for e in ears:
            d = c - e
            if d.length > 0.2 * HB or d.dot(ux) < -0.02: continue
            w = smooth01(-0.02, 0.12, d.dot(ux) / HB) * (1 - smooth01(0.12, 0.2, d.length / HB))
            # turned back about the ear's base, the side axis (a turn about the near side takes up to behind)
            return Matrix.Rotation(1.0 * w, 3, sx) @ d - d
        return Vector()

    key('ears_back', ears_back)

    def sniff(i, c):
        f, u, s = local(c)
        if f < 0.35 or u < -0.15: return Vector()
        w = smooth01(0.35, 0.55, f) * smooth01(-0.15, 0.0, u)
        return (ux * 0.025 + fx * 0.006) * w * HB

    key('sniff', sniff, keep=below)   # the nose's: below the lips it would move the jaw's side
    for kb in me.shape_keys.key_blocks: kb.value = 0.0
    log(f'rig: face keys {[k.name for k in me.shape_keys.key_blocks[1:]]}, eyes parts {[parts[i] for i in eye_parts]} vertices')


def run():
    ob = bpy.data.objects['tiger']
    # the run starts from stage 2a's light mesh each time (kept as `tiger_2a`, a fake user): the mouth cuts it
    base = bpy.data.meshes.get('tiger_2a')
    if base is None:
        base = ob.data.copy(); base.name = 'tiger_2a'; base.use_fake_user = True
        if base.shape_keys:
            tmp = bpy.data.objects.new('tmp_2a', base); bpy.context.scene.collection.objects.link(tmp)
            tmp.shape_key_clear(); bpy.data.objects.remove(tmp)
    old = ob.data; ob.data = base.copy(); ob.data.name = 'tiger'
    if old.users == 0: bpy.data.meshes.remove(old)
    for vg in list(ob.vertex_groups): ob.vertex_groups.remove(vg)
    if ob.data.shape_keys: ob.shape_key_clear()
    rig = armature()
    worst = fix_pole_angles(rig)
    assert worst < 1e-3, f'the IK moves the rest pose by {worst}'
    below, inside = mouth(ob)
    unweighted = weights(ob, rig, below, inside)
    assert unweighted == 0, f'{unweighted} vertices without a bone'
    for md in [m for m in ob.modifiers if m.type == 'ARMATURE']: ob.modifiers.remove(md)
    md = ob.modifiers.new('rig', 'ARMATURE'); md.object = rig
    ob.parent = rig; ob.matrix_parent_inverse.identity()
    face_keys(ob, inside, below)
    wet_eyes(ob)
    whiskers(rig)
    n = sum(1 for b in rig.data.bones if b.use_deform)
    log(f'rig: {n} deforming bones, {len(rig.data.bones) - n} controls')


if __name__ == '__main__':
    run_alone(run)
