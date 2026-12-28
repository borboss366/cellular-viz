# 47 · stage 3, the tiger's skeleton (#609, the brief's section 1 "Skeleton" and section 2). Made with Blender 5.3.1,
# headless; runs alone on the saved file (after model.py):
#   blender --background --factory-startup --python tools/blender/47-tiger/rig.py
#
# The armature `tiger_rig` on stage 2a's light copy `tiger`, in the tiger's own units (common.T: x ahead, z up, -y its
# near side, the room), its rest pose the model's (47's poseOf at the drop's phase with go 0: every paw down):
#   hips, spine1-3, chest, neck, head, jaw, two ears, a tail of six, two shoulder blades that slide (each foreleg hangs
#   from its blade), four legs of three (upper, lower, paw): 30 deforming bones (the budget: 48)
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
import bpy, math, os, sys
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import T, log, activate, run_alone, pose_of
import model, tiger as body

LIMIT = 4
HB = body.HEAD_BIG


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


def weights(ob, rig):
    """bone heat on a closed copy of the light body, carried to `tiger` by data transfer"""
    src = ob.copy(); src.data = ob.data.copy(); src.name = 'tiger_heat'
    bpy.data.collections['tiger_model'].objects.link(src); src.hide_render = True
    src.modifiers.clear()
    if src.data.shape_keys: src.shape_key_clear()
    rm = src.modifiers.new('closed', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.02
    activate(src); bpy.ops.object.modifier_apply(modifier=rm.name)
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for vg in list(ob.vertex_groups): ob.vertex_groups.remove(vg)
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); ob.select_set(True)
    bpy.context.view_layer.objects.active = src
    bpy.ops.object.data_transfer(data_type='VGROUP_WEIGHTS', vert_mapping='POLYINTERP_NEAREST',
                                 layers_select_src='ALL', layers_select_dst='NAME')
    heat = src.data; bpy.data.objects.remove(src); bpy.data.meshes.remove(heat)
    deform = {b.name for b in rig.data.bones if b.use_deform}
    for n in [vg.name for vg in ob.vertex_groups if vg.name not in deform]: ob.vertex_groups.remove(ob.vertex_groups[n])
    activate(ob)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=LIMIT)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    unweighted = sum(1 for v in ob.data.vertices if not v.groups)
    log(f'rig: weights on {len(ob.data.vertices)} vertices, {unweighted} without a bone, groups {len(ob.vertex_groups)}')
    return unweighted


# ---------------------------------------------------------------- the face's shape keys
EYES = [(0.27, 0.08, 0.15), (0.27, 0.08, -0.15)]   # tiger.py's EYE and its mirror, before it is put on the surface


def smooth01(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)


def face_keys(ob):
    """the brief's five face keys, from rules on the rest head (head frame: f ahead, u up, s near)"""
    me = ob.data
    if me.shape_keys is None: ob.shape_key_add(name='Basis', from_mix=False)
    to_head, _ = body.head_frame(rest_pose(), 0.0)
    hc = to_head(0, 0, 0); fx, ux, sx = to_head(1, 0, 0) - hc, to_head(0, 1, 0) - hc, to_head(0, 0, 1) - hc
    fx, ux, sx = fx / HB, ux / HB, sx / HB      # unit axes (to_head scales by HEAD_BIG)

    def local(v):
        d = v - hc; return d.dot(fx) / HB, d.dot(ux) / HB, d.dot(sx) / HB

    # the eyeballs: the loose parts whose centre is nearest each eye's place
    part_of, parts = model.loose_parts(me)
    verts_of = {}
    for p in me.polygons:
        for vi in p.vertices: verts_of.setdefault(part_of[p.index], set()).add(vi)
    eye_parts = []
    for e in EYES:
        want = to_head(*e)
        best = min((i for i, n in enumerate(parts) if 150 < n < 2000),
                   key=lambda i: (sum((me.vertices[v].co for v in verts_of[i]), Vector()) / len(verts_of[i]) - want).length)
        eye_parts.append(best)
    rest = [v.co.copy() for v in me.vertices]

    def key(name, move):
        kb = ob.shape_key_add(name=name, from_mix=False)
        for i, c in enumerate(rest): kb.data[i].co = c + move(i, c)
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

    key('snarl', snarl)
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

    key('sniff', sniff)
    for kb in me.shape_keys.key_blocks: kb.value = 0.0
    log(f'rig: face keys {[k.name for k in me.shape_keys.key_blocks[1:]]}, eyes parts {[parts[i] for i in eye_parts]} vertices')


def run():
    ob = bpy.data.objects['tiger']
    if ob.data.shape_keys: ob.shape_key_clear()
    rig = armature()
    worst = fix_pole_angles(rig)
    assert worst < 1e-3, f'the IK moves the rest pose by {worst}'
    unweighted = weights(ob, rig)
    assert unweighted == 0, f'{unweighted} vertices without a bone'
    for md in [m for m in ob.modifiers if m.type == 'ARMATURE']: ob.modifiers.remove(md)
    md = ob.modifiers.new('rig', 'ARMATURE'); md.object = rig
    ob.parent = rig; ob.matrix_parent_inverse.identity()
    face_keys(ob)
    n = sum(1 for b in rig.data.bones if b.use_deform)
    log(f'rig: {n} deforming bones, {len(rig.data.bones) - n} controls')


if __name__ == '__main__':
    run_alone(run)
