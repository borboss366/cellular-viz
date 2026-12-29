# 47 · stage 3, the tiger's movement (#609, the brief's section 2). Made with Blender 5.3.1, headless; runs alone on
# the saved file (after rig.py):
#   blender --background --factory-startup --python tools/blender/47-tiger/actions.py
#
# The brief's table at 24 frames a beat (FPB), each one Blender action with two slots (the rig's bones and the tiger's
# shape keys), keyed on every frame from the functions below, linear between frames:
#   walk        4 beats, loop  47's walk: GAIT's steps (the paw order, 1.5 body units in four beats, 0.68 on the ground,
#                              common.pose_of = 47's poseOf, go 1), the paws pinned by IK at pawOf's places, each hip
#                              dropping over the leg that carries it (the weight rolling from shoulder to shoulder),
#                              the near blade riding up over its planted foreleg, the spine swaying, the head held
#                              almost level (it moves by poseOf's nod and bob only: the neck and the head undo the
#                              body's pitch), the tail swinging as poseOf's, each bone a little later than the one
#                              before (the lag), and the belly lagging the body (#682: BELLY_LAG of the stride
#                              behind its bob and its sway, a pendulum under spine2)
#   walk_flat   4 beats, loop  the same steps at go 0: the paws not lifted, no flick, no drop, no bob; the scene mixes
#                              walk and walk_flat by `go` at the same phase, so a stop can land with a paw in the air
#   prowl       4 beats, loop  the same steps, the body PROWL['low'] lower, the head down, the blades high
#   look        4 beats        one beat to turn the head to the room, two to hold, one back; ears forward, a slow
#                              blink. Neck, head, ears and the blink only (no leg bone, no body bone)
#   breathe     4 beats, loop  the flanks, the belly and the chest (spine2, spine3, belly, chest scaled), added while it
#                              stands
#   ear         1 beat         the near ear flicks back and forward again
#   tail_flick  1 beat         the tail's last three bones flick to the side and back
#   growl       2 beats        a proposal: the jaw opens, the lips lift (snarl), the ears go back; no lunge
#   shake_off   2 beats        a proposal: shakes the rain off, a roll that runs from the head to the tail, the paws
#                              pinned where they stand
# The clip's frame f is the stride's phase f / (4 FPB): the scene sets the clip's time from the gait's phase, never
# from its own clock. A loop's last frame is its first. The ones that are not loops start and end at rest.
# Each action sits in an NLA track of its name on the rig and on the shape keys; export.py writes one glTF animation
# per name (1 s a beat at 24 frames a second), and keeps in each only the channels it moves (OWN).
import bpy, math, os, sys
from mathutils import Quaternion, Vector, Matrix
from bpy_extras import anim_utils
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import T, log, run_alone, pose_of, paw_of, GAIT, LEGS, clamp01, smooth
import rig as R

FPB = 24
PROWL = {'low': 0.1, 'neck': 14.0, 'head': -4.0, 'blades': 0.05}
REACH_SLACK = 0.002  # a leg reaches to this share short of its two bones' length (the IK's own slack)
TAIL_LAG = 0.03       # each tail bone follows the one before it by this share of the stride
SWAY = 0.035          # the spine's sway (radians, each of its three bones)
# the belly (#682): it follows the body BELLY_LAG of the stride late, up and down (the hips' bob as it was then, against
# now) and to the side (the spine's sway as it was then, a turn about the body's length of BELLY_SWING degrees);
# shake_off's roll reaches it BELLY_SHAKE beats after spine2's
BELLY_LAG, BELLY_SWING, BELLY_SHAKE = 0.08, 5.0, 0.15


def quat(axis, deg):
    return Quaternion(Vector(axis), math.radians(deg))


_SIDE = {}
def side_axis(bone):
    """the axis about which a bone's tip moves to the tiger's side (Blender's y): its rest direction x y; about up for
    a bone lying along the body, about ahead for one hanging (a yaw about up turned the hanging tail about itself: the
    first tail_flick clip)"""
    if bone not in _SIDE:
        B = R.bones()[bone]; d = (B[1] - B[0]).normalized()
        _SIDE[bone] = tuple(d.cross(Vector((0, 1, 0))).normalized())
    return _SIDE[bone]


def ease(x): return smooth(0.0, 1.0, x)


class Action:
    """an action keyed every frame from `pose(f)`: {bone: {'rot': Q (armature axes, after the parent's), 'loc': v
    (armature axes), 'scl': the bone's own (x, along, z): (side, along, up) for a bone lying along the body, (ahead, down,
    side) for the hanging belly}}, {'ik_<leg>': place}, and {shape key: value}"""

    def __init__(self, rig, ob, name, beats, loop, own):
        self.rig, self.ob, self.key, self.name, self.beats, self.loop, self.own = rig, ob, ob.data.shape_keys, name, beats, loop, own
        self.n = round(beats * FPB)
        if bpy.data.actions.get(name): bpy.data.actions.remove(bpy.data.actions[name])
        self.act = bpy.data.actions.new(name)
        for idb in (rig, self.key):
            idb.animation_data_create(); idb.animation_data.action = self.act
            for tr in list(idb.animation_data.nla_tracks):
                if tr.name == name: idb.animation_data.nla_tracks.remove(tr)
            # the other actions' tracks silent while this one is keyed: else what they move and this one does not
            # (prowl's low hips) plays under it, the IK is solved over it and a key is remapped through it (review 1
            # of #683: shake_off's paw lifted 0.0155 in the file)
            for tr in idb.animation_data.nla_tracks: tr.mute = True

    def key_frame(self, f, bones, shapes, reach=False):
        rig = self.rig
        for name, ch in bones.items():
            pb = rig.pose.bones[name]; Rm = rig.data.bones[name].matrix_local.to_3x3()
            Rq = Rm.to_quaternion()
            if 'rot' in ch: pb.rotation_quaternion = Rq.inverted() @ ch['rot'] @ Rq
            if 'loc' in ch: pb.location = Rm.inverted() @ Vector(ch['loc'])
            if 'scl' in ch: pb.scale = Vector(ch['scl'])
        if reach: self.reach(bones, standing=reach == 'stand')
        for name, ch in bones.items():
            pb = rig.pose.bones[name]
            if 'rot' in ch: pb.keyframe_insert('rotation_quaternion', frame=f)
            if 'loc' in ch: pb.keyframe_insert('location', frame=f)
            if 'scl' in ch: pb.keyframe_insert('scale', frame=f)
        for name, v in shapes.items():
            kb = self.key.key_blocks[name]; kb.value = v; kb.keyframe_insert('value', frame=f)

    def reach(self, bones, standing=False):
        """47's walk asks a leg to reach further than its two bones at the ends of a stance (its 2D ik2 clamps and draws
        the lower segment longer): here the foreleg's blade slides along the hip-to-paw line by what is missing, and a
        hind leg's hip joint moves by it (the pelvis's tilt), so Blender's IK puts the paw where pawOf does"""
        rig = self.rig
        for n in R.LEG_NAMES:   # a hind hip joint starts each frame at rest (it is keyed on every frame)
            if n.startswith('hind'): rig.pose.bones[f'{n}_upper'].location = (0, 0, 0); bones.setdefault(f'{n}_upper', {})['loc'] = True
        bpy.context.view_layer.update()
        for n in R.LEG_NAMES:
            up, lo = rig.pose.bones[f'{n}_upper'], rig.pose.bones[f'{n}_lower']
            reach = (up.bone.length + lo.bone.length) * (1 - REACH_SLACK)
            if standing:
                # standing, never shorter than the leg's reach at rest: the far foreleg stands almost straight, so with
                # the slack the rest pose itself slid the blade (review 1 of #683: shake_off did not end at rest); the
                # walks keep the slack (Blender's IK is least exact at full stretch: their stances slid more without it)
                reach = max(reach, (rig.data.bones[f'ik_{n}'].head_local - up.bone.head_local).length)
            tgt = rig.pose.bones[f'ik_{n}'].head
            d = tgt - up.head
            if d.length <= reach: continue
            delta = d.normalized() * (d.length - reach)
            mover = rig.pose.bones[up.parent.name] if n.startswith('fore') else up
            par = mover.parent
            B = par.bone.matrix_local.inverted() @ mover.bone.matrix_local
            M = (par.matrix @ B).to_3x3()
            mover.location = mover.location + M.inverted() @ delta
            bones.setdefault(mover.name, {})['loc'] = True
            bpy.context.view_layer.update()

    def make(self, pose, reach=False):
        for f in range(self.n + 1):
            bones, shapes = pose(f / self.n)
            self.key_frame(f, bones, shapes, reach)
        self.finish()

    def finish(self):
        self.act.use_frame_range = True; self.act.frame_start = 0; self.act.frame_end = self.n
        self.act.use_cyclic = self.loop
        for slot in self.act.slots:
            bag = anim_utils.action_get_channelbag_for_slot(self.act, slot)
            for fc in bag.fcurves:
                for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
                if self.loop: fc.modifiers.new('CYCLES')
        for idb, kind in ((self.rig, 'OB'), (self.key, 'KE')):
            idb.animation_data.action = None
            if not any(s.identifier.startswith(kind) for s in self.act.slots): continue
            tr = idb.animation_data.nla_tracks.new(); tr.name = self.name
            st = tr.strips.new(self.name, 0, self.act)
            st.action_slot = next(s for s in self.act.slots if s.identifier.startswith(kind))
            st.extrapolation = 'NOTHING'
        for idb in (self.rig, self.key):
            for tr in idb.animation_data.nla_tracks: tr.mute = False
        log(f'actions: {self.name} {self.beats} beats ({self.n} frames){" loop" if self.loop else ""}, '
            f'{len(self.own)} bones')


# ---------------------------------------------------------------- the walk family
def far_roll(ph):
    q = (ph + LEGS[3]['off']) % 1.0
    return math.sin(math.pi * clamp01(q / GAIT['DUTY'])) if q < GAIT['DUTY'] else 0.0


def gait_pose(ph, go, low=0.0, neck=0.0, head=0.0, blades=0.0):
    """the body over 47's legs at the stride's phase ph: → bones, shapes"""
    P = pose_of(ph, go)
    legs = {L['name']: L for L in P['legs']}
    down = {n: (1.0 if legs[n]['down'] else 0.0) * clamp01(go) for n in legs}
    back = 0.03 * (down['hindL'] + down['hindR']) / 2; front = 0.03 * (down['foreL'] + down['foreR']) / 2
    pitch = math.atan((front - back) / 1.4)            # + noses down (a turn about Blender's y)
    roll_h = math.atan(0.03 * (down['hindL'] - down['hindR']) / 0.4)   # + the near side down (about x)
    roll_f = math.atan(0.03 * (down['foreL'] - down['foreR']) / 0.4)
    bob = P['bob']
    out = {}
    q_hips = quat((1, 0, 0), math.degrees(roll_h)) @ quat((0, 1, 0), math.degrees(pitch))
    out['hips'] = {'loc': (0.0, 0.0, bob - back - low), 'rot': q_hips}
    sway = [quat((0, 0, 1), math.degrees(SWAY * go * math.sin(2 * math.pi * ph - 0.6 * i))) for i in range(3)]
    for i in range(3): out[f'spine{i + 1}'] = {'rot': sway[i]}
    q_chest = quat((1, 0, 0), math.degrees(roll_f - roll_h)) @ quat((0, 0, 1), math.degrees(-SWAY * go * 1.2 * math.sin(2 * math.pi * ph - 1.2)))
    out['chest'] = {'rot': q_chest}
    # the blades: the near one up over its planted foreleg (poseOf's roll), the far one over its own
    out['blade_n'] = {'loc': (0.0, 0.0, 0.05 * P['roll'] + blades)}
    out['blade_f'] = {'loc': (0.0, 0.0, 0.05 * far_roll(ph) * go + blades)}
    # the head held level, moved by nod and bob alone: the neck lifts the head's joint back to where poseOf puts it,
    # and the head undoes every turn above it
    joint_x = R.head_point(-0.25, 0.0).x
    z_now = bob - back - low - math.tan(pitch) * (joint_x - (-0.80))
    z_want = bob + P['nod'] - 0.6 * low
    d_neck = math.degrees(math.atan((z_want - z_now) / 0.25)) * -1 + neck
    q_neck = quat((0, 1, 0), d_neck)
    out['neck'] = {'rot': q_neck}
    acc = q_hips @ sway[0] @ sway[1] @ sway[2] @ q_chest @ q_neck
    out['head'] = {'rot': acc.inverted() @ quat((0, 1, 0), head)}
    # the belly, late: where the body's bob was BELLY_LAG ago, and the sway as it was then
    then = pose_of(ph - BELLY_LAG, go)
    out['belly'] = {'loc': (0.0, 0.0, then['bob'] - bob),
                    'rot': quat((1, 0, 0), BELLY_SWING * go * math.sin(2 * math.pi * (ph - BELLY_LAG) - 0.6))}
    # the tail: poseOf's swing (sideways and a little up and back), each bone later by TAIL_LAG of the stride
    sw0 = R.rest_pose()['tail']
    for i in range(6):
        sw = 0.18 * math.sin(2 * math.pi * (ph - TAIL_LAG * (i + 1)) + 0.7) - sw0
        out[f'tail{i + 1}'] = {'rot': quat(side_axis(f'tail{i + 1}'), -sw * 40 / (1 + 0.15 * i))}   # + sw: to the near side, as poseOf's
    # the paws: IK targets at pawOf's places, each paw turned by its flick
    for L in P['legs']:
        w = R.body.SIDE if L['near'] else -R.body.SIDE
        out[f'ik_{L["name"]}'] = {'loc': T(L['paw'][0], L['paw'][1], w) - CONTROLS()[f'ik_{L["name"]}'][0]}
        out[f'{L["name"]}_paw'] = {'rot': quat((0, 1, 0), -math.degrees(L['pawA']))}
    return out, {}


_C = {}
def CONTROLS():
    if not _C: _C.update(R.controls())
    return _C


def walk(ph): return gait_pose(ph, 1.0)
def walk_flat(ph): return gait_pose(ph, 0.0)
def prowl(ph): return gait_pose(ph, 1.0, low=PROWL['low'], neck=PROWL['neck'], head=PROWL['head'], blades=PROWL['blades'])


# ---------------------------------------------------------------- standing actions (t: 0..1 over the action)
def look(t):
    b = t * 4
    turn = ease(b) if b < 1 else (1.0 if b < 3 else 1 - ease(b - 3))
    blink = ease((b - 1.6) / 0.4) if b < 2.0 else 1 - ease((b - 2.0) / 0.5)
    ears = turn * 18
    return ({'neck': {'rot': quat((0, 0, 1), -35 * turn) @ quat((0, 1, 0), -4 * turn)},
             'head': {'rot': quat((0, 0, 1), -55 * turn) @ quat((1, 0, 0), -6 * turn)},
             'ear_n': {'rot': quat((0, 1, 0), ears)}, 'ear_f': {'rot': quat((0, 1, 0), ears)}},
            {'blink': clamp01(blink)})


def breathe(t):
    # one breath over the four beats: in for 1.6 beats, out for 2.4
    b = t * 4; s = ease(b / 1.6) if b < 1.6 else 1 - ease((b - 1.6) / 2.4)
    return ({'spine2': {'scl': (1 + 0.05 * s, 1, 1 + 0.03 * s)}, 'spine3': {'scl': (1 + 0.045 * s, 1, 1 + 0.035 * s)},
             'chest': {'scl': (1 + 0.03 * s, 1, 1 + 0.03 * s)}, 'belly': {'scl': (1, 1 + 0.02 * s, 1 + 0.04 * s)}}, {})
# the belly hangs: its own axes are (ahead, down, side), so it swells 4 % sideways and 2 % down (review 1 of #718: it had
# the spine's (side, along, up) and stretched front to back)


def ear(t):
    a = -32 * math.sin(math.pi * clamp01(t / 0.35)) if t < 0.35 else 6 * math.sin(math.pi * clamp01((t - 0.35) / 0.4)) * (t < 0.75)
    return ({'ear_n': {'rot': quat((0, 1, 0), a) @ quat((0, 0, 1), -0.4 * a)}}, {})


def tail_flick(t):
    out = {}
    for i, k in ((4, 0.0), (5, 0.06), (6, 0.12)):
        x = clamp01((t - k) / 0.7)
        out[f'tail{i}'] = {'rot': quat(side_axis(f'tail{i}'), 30 * math.sin(math.pi * x) * (1 - 0.3 * x))}
    return out, {}


def growl(t):
    b = t * 2
    o = ease(b / 0.5) if b < 1.5 else 1 - ease((b - 1.5) / 0.5)
    shiver = 1.5 * math.sin(2 * math.pi * 6 * b) * o
    return ({'jaw': {'rot': quat((0, 1, 0), 11 * o + shiver)}, 'head': {'rot': quat((0, 1, 0), 5 * o)},
             'neck': {'rot': quat((0, 1, 0), -3 * o)}},
            {'snarl': o, 'ears_back': 0.8 * o, 'squint': 0.6 * o})


SHAKE_LEN = 1.1      # each bone's shake, in beats; the last (the tail's tip, 0.84 later) ends by the second beat
SHAKE = ['head', 'neck', 'chest', 'spine3', 'spine2', 'spine1', 'hips', 'tail1', 'tail2', 'tail3', 'tail4', 'tail5', 'tail6']


def shake_off(t):
    b = t * 2; out = {}
    for i, n in enumerate(SHAKE):
        x = b - 0.07 * i                            # the roll runs from the head to the tail
        env = math.sin(math.pi * clamp01(x / SHAKE_LEN)) if 0 < x < SHAKE_LEN else 0.0
        amp = (22 if n == 'head' else 9 if n in ('neck', 'chest') else 6 if n.startswith('spine') or n == 'hips' else 14)
        a = amp * env * math.sin(2 * math.pi * 3 * x)
        out[n] = {'rot': quat((1, 0, 0), a) if not n.startswith('tail') else quat(side_axis(n), a)}
    x = b - 0.07 * SHAKE.index('spine2') - BELLY_SHAKE
    env = math.sin(math.pi * clamp01(x / SHAKE_LEN)) if 0 < x < SHAKE_LEN else 0.0
    out['belly'] = {'rot': quat((1, 0, 0), 8 * env * math.sin(2 * math.pi * 3 * x))}
    for e, k in (('ear_n', 0.1), ('ear_f', 0.12)):
        x = b - k; env = math.sin(math.pi * clamp01(x / SHAKE_LEN)) if 0 < x < SHAKE_LEN else 0.0
        out[e] = {'rot': quat((1, 0, 0), 30 * env * math.sin(2 * math.pi * 3 * x))}
    return out, {'squint': math.sin(math.pi * clamp01(b / 1.9))}


ACTIONS = {
    # name: (beats, loop, the pose, the bones it keeps: None for the whole body)
    'walk': (4, True, walk, None), 'walk_flat': (4, True, walk_flat, None), 'prowl': (4, True, prowl, None),
    'look': (4, False, look, ['neck', 'head', 'ear_n', 'ear_f']),
    'breathe': (4, True, breathe, ['spine2', 'spine3', 'belly', 'chest']),
    'ear': (1, False, ear, ['ear_n']),
    'tail_flick': (1, False, tail_flick, ['tail4', 'tail5', 'tail6']),
    'growl': (2, False, growl, ['jaw', 'head', 'neck']),
    'shake_off': (2, False, shake_off, None),
}
PROPOSALS = ['growl', 'shake_off']
LOOK_KEYS = {'look': ['blink'], 'growl': ['snarl', 'ears_back', 'squint'], 'shake_off': ['squint']}


def rest(rig, key):
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0); pb.scale = (1, 1, 1)
    for kb in key.key_blocks: kb.value = 0.0


def run():
    rig, ob = bpy.data.objects['tiger_rig'], bpy.data.objects['tiger']
    sc = bpy.context.scene; sc.render.fps = FPB; sc.render.fps_base = 1.0
    key = ob.data.shape_keys
    for idb in (rig, key):
        idb.animation_data_create()
        for tr in list(idb.animation_data.nla_tracks): idb.animation_data.nla_tracks.remove(tr)
    deform = [b.name for b in rig.data.bones if b.use_deform]
    for name, (beats, loop, fn, own) in ACTIONS.items():
        rest(rig, key)
        a = Action(rig, ob, name, beats, loop, own or deform)
        if own is None:
            # the whole body: every bone is keyed (the ones the pose leaves at rest too), so each action stands alone
            def full(t, fn=fn):
                bones, shapes = fn(t)
                for n in deform:   # a whole pose: rotation, place and size (at rest where the pose leaves them)
                    ch = bones.setdefault(n, {})
                    ch.setdefault('rot', Quaternion()); ch.setdefault('loc', (0.0, 0.0, 0.0)); ch.setdefault('scl', (1.0, 1.0, 1.0))
                # and every IK target, at rest unless the pose places it: a target an action does not key keeps what
                # the last track evaluated left there (review 1 of #683: shake_off held a walk's lifted paw)
                for L in R.LEG_NAMES:
                    bones.setdefault(f'ik_{L}', {'loc': (0.0, 0.0, 0.0)})
                return bones, shapes
            # the paws pinned where they stand, shake_off's too (review 1 of #683)
            a.make(full, reach='walk' if name in ('walk', 'walk_flat', 'prowl') else 'stand')
        else:
            a.make(fn)
    rest(rig, key)
    log(f'actions: {len(ACTIONS)} in NLA tracks; proposals {PROPOSALS}')


if __name__ == '__main__':
    run_alone(run)
