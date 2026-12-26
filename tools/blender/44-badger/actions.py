# 44 · the Blender-made badger (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md stage 2): the actions.
# Made with Blender 5.3.1, headless; runs alone on the saved file (after rig.py):
#   blender --background --factory-startup --python tools/blender/44-badger/actions.py
# The brief's table, at 24 frames a beat: ride 8 (loop), grip 4 (loop), jam 4 (loop), pump 1, wave_l and wave_r 6.5
# (ACT.WAVE, back and forth once a bar: ACT.WAVE_RATE), shake 3 (ACT.SHAKE, four shakes a beat), hang 4 (loop), look_back 2.
# Each is one Blender action with two slots (the rig's bones and the badger's shape keys), keyed with Blender's own
# tools: the paws and the feet move by their IK targets (on the handles and the pegs in the grip, which is the rest
# pose), the hips are pinned to the seat (only the seat moves them), ease is Blender's SINE interpolation, the
# overshoot its BACK interpolation, and the tail and the ears are keyed late (a lag in frames) so they follow the body.
# A loop's keys run from its first frame to its last with the same pose at both, and its curves repeat (Blender's
# Cycles modifier), so a lagged key wraps round; the others start and end at rest (the scene blends them in and out).
# Each action sits in an NLA track of its name on the rig and on the shape keys; export.py writes one glTF animation
# per name (1 s a beat at 24 frames a second; the scene sets each action's time from the beat).
# Rotations are given in the rider's frame (degrees): pitch about the side axis (a bone pointing ahead tips down, one
# pointing back tips up, an ear tips ahead), yaw about up (a bone pointing ahead turns to the badger's left, +x), roll
# about ahead (the left side rises). Places are offsets in metres at build size: (side, up, ahead).
import bpy, math, os, sys
from mathutils import Quaternion, Vector
from bpy_extras import anim_utils
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import log, run_alone

FPB = 24
WAVE, WAVE_RATE, SHAKE, IN, OUT = 6.5, 1 / 4, 3, 0.6, 0.8    # 44's ACT (WAVE, WAVE_RATE, SHAKE, IN, OUT)
EASE = ('SINE', 'EASE_IN_OUT')
POP = ('BACK', 'EASE_OUT')          # out past the pose and back: the overshoot
LIN = ('LINEAR', 'AUTO')
ZERO3 = (0.0, 0.0, 0.0)


def rider_quat(p, y, r):
    """a rotation in the rider's frame (degrees) as a quaternion in Blender's axes (rider x = X, up = Z, ahead = -Y)"""
    return (Quaternion((0, 0, 1), math.radians(y)) @ Quaternion((1, 0, 0), math.radians(p))
            @ Quaternion((0, -1, 0), math.radians(r)))


class Action:
    def __init__(self, rig, ob, name, beats, loop):
        self.rig, self.key, self.name, self.beats, self.loop = rig, ob.data.shape_keys, name, beats, loop
        self.n = round(beats * FPB)
        self.act = bpy.data.actions.new(name)
        for idb in (rig, self.key):
            idb.animation_data_create(); idb.animation_data.action = self.act
        self.interp = {}   # (slot kind, data path, index, frame) -> (interpolation, easing)

    def _frames(self, keys, lag):
        keys = sorted(keys, key=lambda k: k[0])
        if self.loop:
            assert keys[0][0] == 0, f'{self.name}: a loop keys its first frame'
            if keys[-1][0] != self.beats: keys = keys + [(self.beats, keys[0][1], keys[0][2] if len(keys[0]) > 2 else EASE)]
        out = []
        for k in keys:
            t = round(k[0] * FPB)
            # a loop's lagged keys run past its end and wrap (its curves repeat); in one that is not a loop the lag
            # shrinks to nothing by the last frame (t + lag (1 - t / n)), so every key keeps its own frame and the
            # chain still follows in turn (review 1: clamped to the last frame, the tail's hold and end keys fell on one)
            f = t + lag if self.loop else round(t + lag * (1 - t / self.n))
            out.append((f, k[1], k[2] if len(k) > 2 else EASE))
        return out

    def _note(self, kind, path, size, f, it):
        for i in range(size): self.interp[(kind, path, i, f)] = it

    def rot(self, bone, keys, lag=0):
        pb = self.rig.pose.bones[bone]
        R = self.rig.data.bones[bone].matrix_local.to_quaternion()
        for f, (p, y, r), it in self._frames(keys, lag):
            pb.rotation_quaternion = R.inverted() @ rider_quat(p, y, r) @ R
            pb.keyframe_insert('rotation_quaternion', frame=f)
            self._note('OB', f'pose.bones["{bone}"].rotation_quaternion', 4, f, it)

    def loc(self, bone, keys, lag=0, mirror=False):
        """a control's place; mirror: the same keys for its .R twin, side flipped"""
        pb = self.rig.pose.bones[bone]
        for f, d, it in self._frames(keys, lag):
            pb.location = Vector(d); pb.keyframe_insert('location', frame=f)
            self._note('OB', f'pose.bones["{bone}"].location', 3, f, it)
        if mirror: self.loc(bone[:-2] + '.R', [(k[0], (-k[1][0], k[1][1], k[1][2])) + tuple(k[2:]) for k in keys], lag)

    def scl(self, bone, keys, lag=0):
        """a bone's scale in its own axes (x side, y along the bone, z up)"""
        pb = self.rig.pose.bones[bone]
        for f, s, it in self._frames(keys, lag):
            pb.scale = Vector(s); pb.keyframe_insert('scale', frame=f)
            self._note('OB', f'pose.bones["{bone}"].scale', 3, f, it)

    def shape(self, name, keys, lag=0):
        kb = self.key.key_blocks[name]
        for f, v, it in self._frames(keys, lag):
            kb.value = v; kb.keyframe_insert('value', frame=f)
            self._note('KE', f'key_blocks["{name}"].value', 1, f, it)

    def both_rot(self, bone_l, keys, lag=0):
        """the same keys on a .L bone and its .R twin, yaw and roll flipped"""
        self.rot(bone_l, keys, lag)
        self.rot(bone_l[:-2] + '.R', [(k[0], (k[1][0], -k[1][1], -k[1][2])) + tuple(k[2:]) for k in keys], lag)

    def finish(self):
        # every channel the action does not move is keyed at rest, so each action stands alone: nothing left over from
        # another track or from the saved pose (a bone it never keys would otherwise keep whatever pose was last there)
        keyed = {k[1] for k in self.interp}
        for pb in self.rig.pose.bones:
            for prop, size in (('location', 3), ('rotation_quaternion', 4), ('scale', 3)):
                path = f'pose.bones["{pb.name}"].{prop}'
                if path in keyed: continue
                setattr(pb, prop, (0, 0, 0) if prop == 'location' else (1, 0, 0, 0) if size == 4 else (1, 1, 1))
                pb.keyframe_insert(prop, frame=0)
        for kb in self.key.key_blocks[1:]:
            if f'key_blocks["{kb.name}"].value' not in keyed: kb.value = 0.0; kb.keyframe_insert('value', frame=0)
        self.act.use_frame_range = True; self.act.frame_start = 0; self.act.frame_end = self.n
        self.act.use_cyclic = self.loop
        for slot in self.act.slots:
            kind = slot.identifier[:2]
            bag = anim_utils.action_get_channelbag_for_slot(self.act, slot)
            for fc in bag.fcurves:
                # a key's interpolation in Blender shapes the segment leaving it; the keys here name the curve that
                # arrives at them (POP: out past this pose and back), so each goes on the key before (review 2: on the
                # key itself the overshoot fell on the way back to rest)
                kps = sorted(fc.keyframe_points, key=lambda k: k.co.x)
                for prev, kp in zip(kps, kps[1:]):
                    it = self.interp.get((kind, fc.data_path, fc.array_index, round(kp.co.x)))
                    if it: prev.interpolation, prev.easing = it
                if self.loop: fc.modifiers.new('CYCLES')
        # into an NLA track of its name on the rig and on the shape keys, so export.py writes one animation per name
        for idb, kind in ((self.rig, 'OB'), (self.key, 'KE')):
            idb.animation_data.action = None
            tr = idb.animation_data.nla_tracks.new(); tr.name = self.name
            st = tr.strips.new(self.name, 0, self.act)
            st.action_slot = next(s for s in self.act.slots if s.identifier.startswith(kind))
            st.extrapolation = 'NOTHING'
        log(f'actions: {self.name} {self.beats} beats ({self.n} frames){" loop" if self.loop else ""}')


def tail(a, keys_fn, beats_keys, lag=4):
    """the tail's four bones, each following the one before it by `lag` frames: keys_fn(i, value) shapes each joint"""
    for i in range(4):
        a.rot(f'tail{i + 1}', [(b, keys_fn(i, v)) + tuple(rest) for b, v, *rest in beats_keys], lag=lag * (i + 1))


def ride(a):
    # leaning forward into the wind, breathing, the head bobbing a little, the ears and the tail streaming and fluttering
    a.rot('chest', [(0, (6, 0, 0)), (2, (5, 0, 1)), (4, (6, 0, 0)), (6, (5, 0, -1))])
    a.scl('chest', [(0, (1, 1, 1)), (2, (1.035, 1, 1.03)), (4, (1, 1, 1)), (6, (1.035, 1, 1.03))])
    a.rot('neck', [(0, (2, 0, 0)), (4, (4, 0, 0))])
    a.rot('head', [(0, (-8, 0, 0)), (1, (-10, 2, 0)), (2, (-8, 0, 0)), (3, (-10, -2, 0)), (4, (-8, 0, 0)),
                   (5, (-10, 2, 0)), (6, (-8, 0, 0)), (7, (-10, -2, 0))])
    ears = [(b / 2, (-28 + (5 if i % 2 else -3), 0, 0)) for i, b in enumerate(range(0, 16))]
    a.both_rot('ear.L', ears, lag=3)
    tail(a, lambda i, v: (6 + 2 * i, v * (1 + 0.5 * i), 0), [(0, 0), (1, 6), (2, 0), (3, -6), (4, 0), (5, 6), (6, 0), (7, -6)], lag=4)
    a.shape('blink', [(0, 0), (5.0, 0), (5.1, 1, LIN), (5.25, 0), (8, 0)])
    a.shape('ears_back', [(0, 0.5), (8, 0.5)])


def grip(a):
    # crouched flat: the seat pressed down, the head low, the paws clamped on the handles and the feet on the pegs
    a.loc('seat', [(0, (0, -0.005, 0)), (4, (0, -0.005, 0))])
    a.rot('chest', [(0, (4, 0, 0)), (0.5, (5, 0, 0)), (1, (4, 0, 0)), (1.5, (5, 0, 0)), (2, (4, 0, 0)), (2.5, (5, 0, 0)), (3, (4, 0, 0)), (3.5, (5, 0, 0))])
    a.rot('neck', [(0, (10, 0, 0))])
    a.rot('head', [(0, (-12, 0, 0))])
    a.loc('ik_paw.L', [(0, (-0.006, 0.004, 0.004))], mirror=True)
    a.loc('ik_foot.L', [(0, (-0.004, -0.002, 0.0))], mirror=True)
    a.both_rot('ear.L', [(0, (-40, 0, 0)), (1, (-44, 0, 0)), (2, (-40, 0, 0)), (3, (-44, 0, 0))], lag=2)
    tail(a, lambda i, v: (-4 - i, v, 0), [(0, 0), (1, 3), (2, 0), (3, -3)], lag=3)
    a.shape('ears_back', [(0, 1)])


def jam(a):
    # a nod on each beat (out past the pose and back), the belly squashed by it, a sway across the bar
    nod = []
    for b in range(4):
        nod += [(b, (0, 0, 0)), (b + 0.18, (14, 0, 0), POP), (b + 0.6, (2, 0, 0))]
    a.rot('neck', nod)
    a.rot('head', [(b + d, (p, 0, 0)) for b in range(4) for d, p in ((0, 0), (0.18, -5), (0.6, 0))])
    a.scl('spine', [(b + d, s) for b in range(4) for d, s in ((0, (1, 1, 1)), (0.18, (1.05, 1, 0.93)), (0.6, (1, 1, 1)))])
    a.rot('chest', [(0, (0, 0, 0)), (1, (0, 4, 7)), (2, (0, 0, 0)), (3, (0, -4, -7))])
    a.rot('hips', [(0, (0, 0, 0)), (1, (0, -2, -3)), (2, (0, 0, 0)), (3, (0, 2, 3))])
    a.both_rot('ear.L', [(b + d, (p, 0, 0)) for b in range(4) for d, p in ((0, -20), (0.25, -6), (0.6, -20))], lag=3)
    tail(a, lambda i, v: (4, v * (1 + 0.4 * i), 0), [(0, 0), (1, -10), (2, 0), (3, 10)], lag=5)
    a.shape('grin', [(0, 0.5)])


def pump(a):
    # the right paw (the badger's right, -x) punched up past the head and back, a shout, the head up
    a.loc('ik_paw.R', [(0, ZERO3), (0.35, (0.006, 0.072, 0.012), POP), (1, ZERO3)])
    a.rot('chest', [(0, ZERO3), (0.35, (-4, 0, -6), POP), (1, ZERO3)])
    a.rot('head', [(0, ZERO3), (0.35, (-14, 0, 0), POP), (1, ZERO3)])
    a.shape('shout', [(0, 0), (0.3, 0.8), (0.75, 0.8), (1, 0)])
    a.both_rot('ear.L', [(0, ZERO3), (0.35, (-30, 0, 0)), (1, ZERO3)], lag=3)
    tail(a, lambda i, v: (v * (1 + 0.3 * i), 0, 0), [(0, 0), (0.35, 14, POP), (1, 0)], lag=3)


def wave(side):
    s = 1 if side == 'l' else -1
    paw = 'ik_paw.L' if side == 'l' else 'ik_paw.R'

    def make(a):
        # one paw up beside the head, back and forth once a bar (44's ACT.WAVE_RATE), the head turned over that shoulder
        up = (s * 0.022, 0.086, 0.020)   # beside the head and out, clear of it
        keys = [(0, ZERO3), (IN, up, POP)]
        b = IN
        while b + 1 <= WAVE - OUT:
            b += 1
            ph = 2 * math.pi * WAVE_RATE * (b - IN)
            keys.append((b, (up[0] + s * 0.026 * math.sin(ph), up[1] + 0.005 * math.cos(2 * ph), up[2])))
        keys += [(WAVE - OUT, keys[-1][1]), (WAVE, ZERO3)]
        a.loc(paw, keys)
        a.rot('paw.L' if side == 'l' else 'paw.R', [(0, ZERO3), (IN, (-50, 0, 0)), (WAVE - OUT, (-50, 0, 0)), (WAVE, ZERO3)])
        turn = (-6, s * 32, s * 6)
        a.rot('neck', [(0, ZERO3), (IN, (0, s * 12, 0)), (WAVE - OUT, (0, s * 12, 0)), (WAVE, ZERO3)])
        a.rot('head', [(0, ZERO3), (IN, turn, POP), (WAVE - OUT, turn), (WAVE, ZERO3)])
        a.rot('chest', [(0, ZERO3), (IN, (0, s * 6, s * 5)), (WAVE - OUT, (0, s * 6, s * 5)), (WAVE, ZERO3)])
        a.both_rot('ear.L', [(0, ZERO3), (IN, (-10, 0, 0)), (WAVE - OUT, (-10, 0, 0)), (WAVE, ZERO3)], lag=3)
        tail(a, lambda i, v: (2 * (v != 0), v * (1 + 0.3 * i), 0), [(0, 0), (2, -s * 8), (4, s * 8), (WAVE, 0)], lag=4)   # at rest at both ends
        a.shape('grin', [(0, 0), (IN, 0.7), (WAVE - OUT, 0.7), (WAVE, 0)])
    return make


def shake(a):
    # both paws out ahead, shaken four times a beat (44's ACT.SHAKE), the head up
    out = (0.0, 0.022, 0.042)
    keys = [(0, ZERO3), (0.5, out, POP)]
    b, k = 0.5, 0
    while b + 0.125 < SHAKE - 0.5:
        b += 0.125; k += 1
        keys.append((b, (out[0], out[1] + (0.008 if k % 2 else -0.004), out[2]), LIN))
    keys += [(SHAKE - 0.5, out), (SHAKE, ZERO3)]
    a.loc('ik_paw.L', keys, mirror=True)
    a.rot('chest', [(0, ZERO3), (0.5, (-6, 0, 0)), (SHAKE - 0.5, (-6, 0, 0)), (SHAKE, ZERO3)])
    a.rot('head', [(0, ZERO3), (0.5, (-10, 0, 0)), (SHAKE - 0.5, (-10, 0, 0)), (SHAKE, ZERO3)])
    a.both_rot('ear.L', [(0, ZERO3)] + [(0.5 + j * 0.25, (-12 if j % 2 else -4, 0, 0)) for j in range(9)] + [(SHAKE, ZERO3)], lag=2)
    a.shape('shout', [(0, 0), (0.5, 0.4), (SHAKE - 0.5, 0.4), (SHAKE, 0)])
    tail(a, lambda i, v: (v, 0, 0), [(0, 0), (0.5, 10), (SHAKE - 0.5, 10), (SHAKE, 0)], lag=3)


def hang(a):
    # holding on by the forepaws: the body slid back and up off the seat, stretched out behind the paws, which stay on
    # the handles (the arms reach forward), the hind legs and the tail streaming back like a flag, the mouth open
    # as far back and up as the arms still reach the handles: within 3 mm (review 1: at 0.036 back they were 3 cm off)
    a.loc('seat', [(0, (0, 0.008, -0.008)), (1, (0.002, 0.009, -0.009)), (2, (0, 0.008, -0.008)), (3, (-0.002, 0.009, -0.009))])
    a.rot('hips', [(0, (4, 0, 0)), (1, (3, 3, 3)), (2, (4, 0, 0)), (3, (3, -3, -3))])
    a.rot('spine', [(0, (4, 0, 0)), (1, (3, -2, -2)), (2, (4, 0, 0)), (3, (3, 2, 2))])
    a.rot('chest', [(0, (6, 0, 0)), (1, (6, 2, 0)), (2, (6, 0, 0)), (3, (6, -2, 0))])
    a.rot('neck', [(0, (-14, 0, 0))])
    a.rot('head', [(0, (-8, 0, 0)), (1, (-8, 0, 3)), (2, (-8, 0, 0)), (3, (-8, 0, -3))])
    a.loc('ik_paw.L', [(0, (-0.006, 0.004, 0.004))], mirror=True)
    for s, ph in (('L', 0), ('R', 2)):
        x = 0.006 if s == 'L' else -0.006
        a.loc(f'ik_foot.{s}', [(((b + ph) % 4), (x, 0.036 + (0.010 if b % 2 else 0.0), -0.080 - (0.008 if b % 2 else 0.0))) for b in range(4)])
    # the chin carries about 0.6 of the jaw's turn (bone heat), so it opens 30-36 degrees for a mouth wide open
    a.rot('jaw', [(0, (30, 0, 0)), (1, (36, 0, 0)), (2, (30, 0, 0)), (3, (36, 0, 0))])
    a.both_rot('ear.L', [(b / 2, (-60 if (b % 2) else -48, 0, 0)) for b in range(8)], lag=2)
    tail(a, lambda i, v: (-2, v * (1 + 0.6 * i), 0), [(0, 0), (1, 10), (2, 0), (3, -10)], lag=4)
    a.shape('ears_back', [(0, 1)])


def look_back(a):
    # a look over the left shoulder at the camera behind, with a grin and a blink, and back
    a.rot('chest', [(0, ZERO3), (0.6, (0, 18, 6), POP), (1.4, (0, 18, 6)), (2, ZERO3)])
    a.rot('neck', [(0, ZERO3), (0.6, (-6, 45, 0), POP), (1.4, (-6, 45, 0)), (2, ZERO3)])
    a.rot('head', [(0, ZERO3), (0.6, (-8, 55, 12), POP), (1.4, (-8, 55, 12)), (2, ZERO3)])
    a.shape('grin', [(0, 0), (0.6, 1), (1.4, 1), (2, 0)])
    a.shape('blink', [(0, 0), (1.0, 0), (1.06, 1, LIN), (1.2, 0), (2, 0)])
    a.both_rot('ear.L', [(0, ZERO3), (0.6, (-15, 0, 0)), (1.4, (-15, 0, 0)), (2, ZERO3)], lag=4)
    tail(a, lambda i, v: (4 * (v != 0), v * (1 + 0.4 * i), 0), [(0, 0), (0.6, -14), (1.4, -14), (2, 0)], lag=4)   # at rest at both ends


# name: (beats, loop, maker)
ACTIONS = {
    'ride': (8, True, ride), 'grip': (4, True, grip), 'jam': (4, True, jam), 'pump': (1, False, pump),
    'wave_l': (WAVE, False, wave('l')), 'wave_r': (WAVE, False, wave('r')), 'shake': (SHAKE, False, shake),
    'hang': (4, True, hang), 'look_back': (2, False, look_back),
}


def rest(rig, key):
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0); pb.scale = (1, 1, 1)
    for kb in key.key_blocks: kb.value = 0.0


def run():
    rig, ob = bpy.data.objects['badger_rig'], bpy.data.objects['badger']
    key = ob.data.shape_keys
    for idb in (rig, key):
        if idb.animation_data:
            for tr in list(idb.animation_data.nla_tracks): idb.animation_data.nla_tracks.remove(tr)
            idb.animation_data.action = None
    for act in [a for a in bpy.data.actions if a.name in ACTIONS or a.name.split('.')[0] in ACTIONS]: bpy.data.actions.remove(act)
    sc = bpy.context.scene
    sc.render.fps = FPB; sc.render.fps_base = 1.0    # 1 s a beat in the file
    for name, (beats, loop, make) in ACTIONS.items():
        rest(rig, key)
        a = Action(rig, ob, name, beats, loop)
        make(a)
        a.finish()
    rest(rig, key)
    sc.frame_start, sc.frame_end = 0, max(round(b * FPB) for b, *_ in ACTIONS.values())


if __name__ == '__main__':
    run_alone(run)
