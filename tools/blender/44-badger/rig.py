# 44 · the Blender-made badger (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md stage 2): the skeleton.
# Made with Blender 5.3.1, headless; runs alone on the saved file:
#   blender --background --factory-startup --python tools/blender/44-badger/rig.py
# The armature `badger_rig`: hips, spine, chest, neck, head, jaw, two ears, a tail of four, four legs of three (upper,
# lower, paw) — 24 deforming bones; and the controls that do not deform (the seat the hips are pinned to, an IK target
# and a pole for each leg). The four legs reach their targets by Blender's IK (a chain of two); the hips copy the
# seat's place. The head bone's joint is the head's centre (0.005 under HEAD_AT's UP, within the measure's 0.01).
# Weights: Blender's automatic weights (bone heat) on a decimated copy of the smooth one-skin body, carried onto the
# exported mesh (fur, tufts, eyes, teeth, claws) by Blender's data transfer from the nearest face, then limited to
# four bones a vertex and normalised, as glTF needs. The rocket stays one rigid node, not skinned.
# Bones are made in the rider's frame (x side, y up, z ahead, build size); each bone's Z axis is rolled up (or ahead,
# for the ears), so a bone's X is the side axis.
import bpy, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, log, activate, run_alone
import body

# name: (head, tail, parent) in the rider's frame, the right side (x > 0, the badger's left) and the middle; `.L`
# bones are mirrored to `.R`
H = body.HEAD
BONES = {
    'hips':      ((0.0, 0.060, -0.062), (0.0, 0.062, -0.020), None),
    'spine':     ((0.0, 0.062, -0.020), (0.0, 0.063, 0.020), 'hips'),
    'chest':     ((0.0, 0.063, 0.020), (0.0, 0.066, 0.056), 'spine'),
    'neck':      ((0.0, 0.066, 0.056), H, 'chest'),
    # the head bone runs out to the nose and the jaw lies under it, short and low, so bone heat gives the snout and the
    # upper teeth to the head and only the chin and the lower lip to the jaw (review 2: a jaw out past the head's tip
    # took the nose, and opening it bent the snout)
    'head':      (H, (0.0, 0.090, 0.182), 'neck'),
    'jaw':       (body.JAW_HINGE, (0.0, 0.0735, 0.162), 'head'),
    'ear.L':     ((0.026, 0.106, 0.110), (0.028, 0.117, 0.108), 'head'),
    'tail1':     ((0.0, 0.068, -0.078), (0.0, 0.073, -0.100), 'hips'),
    'tail2':     ((0.0, 0.073, -0.100), (0.0, 0.078, -0.122), 'tail1'),
    'tail3':     ((0.0, 0.078, -0.122), (0.0, 0.082, -0.142), 'tail2'),
    'tail4':     ((0.0, 0.082, -0.142), (0.0, 0.086, -0.165), 'tail3'),
    'arm.L':     ((0.034, 0.058, 0.058), (0.057, 0.043, 0.072), 'chest'),
    'forearm.L': ((0.057, 0.043, 0.072), (0.064, 0.025, 0.094), 'arm.L'),
    'paw.L':     ((0.064, 0.025, 0.094), (0.068, 0.016, 0.113), 'forearm.L'),
    'thigh.L':   ((0.037, 0.057, -0.052), (0.054, 0.044, -0.036), 'hips'),
    'shin.L':    ((0.054, 0.044, -0.036), (0.066, 0.021, -0.055), 'thigh.L'),
    'foot.L':    ((0.066, 0.021, -0.055), (0.070, 0.010, -0.030), 'shin.L'),
}
# the controls (not deforming): name: (place, parent); a target bone points up, so its location channels are the
# rider's (side, up, ahead)
CONTROLS = {
    'root':        ((0.0, 0.0, 0.0), None),
    'seat':        (BONES['hips'][0], 'root'),
    'ik_paw.L':    (BONES['paw.L'][0], 'root'),
    'ik_foot.L':   (BONES['foot.L'][0], 'root'),
    'pole_arm.L':  ((0.070, 0.080, 0.040), 'root'),
    'pole_leg.L':  ((0.075, 0.075, -0.020), 'root'),
}
LIMIT = 4   # glTF's four bones a vertex


def mirror(name):
    return name[:-2] + '.R' if name.endswith('.L') else name


def flip(p):
    return (-p[0], p[1], p[2])


def all_bones():
    out = {}
    for n, (h, t, par) in BONES.items():
        out[n] = (h, t, par)
        if n.endswith('.L'): out[mirror(n)] = (flip(h), flip(t), mirror(par) if par else None)
    return out


def all_controls():
    out = {}
    for n, (p, par) in CONTROLS.items():
        out[n] = (p, par)
        if n.endswith('.L'): out[mirror(n)] = (flip(p), par)
    return out


def armature():
    if bpy.data.objects.get('badger_rig'):
        old = bpy.data.objects['badger_rig'].data; bpy.data.objects.remove(bpy.data.objects['badger_rig']); bpy.data.armatures.remove(old)
    arm = bpy.data.armatures.new('badger_rig'); ob = bpy.data.objects.new('badger_rig', arm)
    bpy.context.scene.collection.objects.link(ob)
    activate(ob); bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    for n, (p, par) in all_controls().items():
        b = eb.new(n); b.head = V(*p); b.tail = V(*p) + Vector((0, 0, 0.012)); b.roll = 0.0; b.use_deform = False
    for n, (h, t, par) in all_bones().items():
        b = eb.new(n); b.head = V(*h); b.tail = V(*t); b.use_deform = True
        b.align_roll(Vector((0, -1, 0)) if n.startswith('ear') else Vector((0, 0, 1)))
    for n, (p, par) in all_controls().items():
        if par: eb[n].parent = eb[par]
    for n, (h, t, par) in all_bones().items():
        b = eb[n]; b.parent = eb[par] if par else eb['root']
        b.use_connect = bool(par) and (b.head - eb[par].tail).length < 1e-6 and not n.startswith(('arm', 'thigh', 'tail1', 'jaw', 'ear'))
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in ob.pose.bones: pb.rotation_mode = 'QUATERNION'
    # the hips pinned to the seat; each leg a chain of two reaching its target, its knee or elbow toward its pole
    c = ob.pose.bones['hips'].constraints.new('COPY_LOCATION'); c.target = ob; c.subtarget = 'seat'
    for s in ('L', 'R'):
        for low, tgt, pole in ((f'forearm.{s}', f'ik_paw.{s}', f'pole_arm.{s}'), (f'shin.{s}', f'ik_foot.{s}', f'pole_leg.{s}')):
            k = ob.pose.bones[low].constraints.new('IK'); k.target = ob; k.subtarget = tgt
            k.pole_target = ob; k.pole_subtarget = pole; k.pole_angle = 0.0; k.chain_count = 2
            k.use_tail = True    # the chain ends at the lower bone's tail, the wrist or the ankle, where the target sits
        # the paw and the foot keep their own turn (the targets carry place only)
    ob.show_in_front = True
    return ob


def fix_pole_angles(ob):
    """each IK's pole angle chosen so the rest pose is unchanged when the target sits at rest: searched in 3 degree steps,
    then refined to a tenth"""
    import math
    for pb in ob.pose.bones:
        for k in pb.constraints:
            if k.type != 'IK': continue
            def moved(a):
                k.pole_angle = math.radians(a); bpy.context.view_layer.update()
                return sum((p - q).length for p, q in ((pb.tail, ob.data.bones[pb.name].tail_local),
                                                       (pb.head, ob.data.bones[pb.name].head_local)))
            best = min(range(-180, 180, 3), key=moved)
            for step in (0.5, 0.1):
                best = min((best + step * i for i in range(-6, 7)), key=moved)
            d = moved(best)
            log(f'rig: {pb.name} pole angle {best:.1f} (rest moved {d:.5f})')


def weights(ob, rig):
    """bone heat on a decimated copy of the one-skin body, carried to the exported mesh by data transfer"""
    src = bpy.data.objects['badger_base'].copy(); src.data = src.data.copy(); src.name = 'badger_heat'
    bpy.context.scene.collection.objects.link(src); src.hide_viewport = False; src.hide_render = True
    src.modifiers.clear()
    dec = src.modifiers.new('fewer', 'DECIMATE'); dec.ratio = 18000 / max(1, len(src.data.polygons))
    activate(src); bpy.ops.object.modifier_apply(modifier=dec.name)
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    # the exported mesh: no groups but the bones'
    for vg in list(ob.vertex_groups): ob.vertex_groups.remove(vg)
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); ob.select_set(True)
    bpy.context.view_layer.objects.active = src   # from the active object to the selected one
    bpy.ops.object.data_transfer(data_type='VGROUP_WEIGHTS', vert_mapping='POLYINTERP_NEAREST',
                                 layers_select_src='ALL', layers_select_dst='NAME')
    heat = src.data; bpy.data.objects.remove(src); bpy.data.meshes.remove(heat)   # no orphan data left in the .blend
    # only the deforming bones' groups, before the limit and the normalising, so no other group takes one of the four
    deform = {b.name for b in rig.data.bones if b.use_deform}
    for n in [vg.name for vg in ob.vertex_groups if vg.name not in deform]: ob.vertex_groups.remove(ob.vertex_groups[n])
    activate(ob)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=LIMIT)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    unweighted = sum(1 for v in ob.data.vertices if not v.groups)
    log(f'rig: weights on {len(ob.data.vertices)} vertices, {unweighted} without a bone, groups {len(ob.vertex_groups)}')
    return unweighted


def run():
    rig = armature()
    fix_pole_angles(rig)
    ob = bpy.data.objects['badger']
    unweighted = weights(ob, rig)
    assert unweighted == 0, f'{unweighted} vertices without a bone'
    for md in [m for m in ob.modifiers if m.type == 'ARMATURE']: ob.modifiers.remove(md)
    md = ob.modifiers.new('rig', 'ARMATURE'); md.object = rig
    ob.parent = rig; ob.matrix_parent_inverse.identity()
    # the head's place is the head bone now
    if bpy.data.objects.get('head'): bpy.data.objects.remove(bpy.data.objects['head'])
    n = sum(1 for b in rig.data.bones if b.use_deform)
    log(f'rig: {n} deforming bones, {len(rig.data.bones) - n} controls')


if __name__ == '__main__':
    run_alone(run)
