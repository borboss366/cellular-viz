# 47 · stage 3, the leaves' shape keys driven by a kick and a gust (#609, the brief's section 3 and "Stage 3"). Made
# with Blender 5.3.1, headless (after leaf_model.py):
#   blender --background --factory-startup --python tools/blender/47-tiger/leaf_clips.py
# Opens out/47-tiger.blend and renders the six kinds at the front layers' size (stage 2b's leaf_<kind>, their cloth
# keys), in two rows of three (banana, fan palm, monstera above; sword grass, fern, round leaf below), from the room, under 47's moon, 24 frames a beat at 120 bpm for two bars, 960x540, with EEVEE, into
# out/47-tiger/clips/leaves-kick-gust/NNNN.png; clips.sh makes the clip with its click.
# What moves the keys is 47's own maths (experiments/47-tiger-leaves-math.mjs, copied here as numbers):
#   push   a kick on each bar's first and third beat, through 47's leaf spring (SPRING: K 60, C 7, a kick's push
#          KICK_V 0.6, at its full size here, every leaf at the kick's place), integrated at the clip's frames; the
#          key is the spring's give over PUSH_AT, the largest give one kick makes on a still spring (so a kick bends
#          a leaf to its full `push` and the next kick catches it on the way back)
#   gust   the bar's gust (47's gustX: from off the left edge on the downbeat to off the right edge by the bar's end),
#          at the wind knob's top (47's gustAmp(1) = WIND.GUST[2] = 0.3, the key at 1 there); each leaf feels it as it
#          passes its place (a bell GUST_W wide), followed with a lag (GUST_LAG s), and curls by CURL_OF_GUST of it
#   droop  0: it is the rain's, which this clip has not
# The mapping is this clip's proposal for stage 4 (the scene sets each leaf's keys from its spring, the gust and the
# rain); it writes leaves-kick-gust.json beside the frames, every key's value at every frame.
import bpy, json, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OUT_DIR, BLEND, KIND, log
from look import moon_and_night

W, H, FPB, BARS, BPM = 960, 540, 24, 2, 120
SPRING = {'K': 60.0, 'C': 7.0, 'KICK_V': 0.6, 'MAX_D': 0.25}   # 47's SPRING (its K, C, KICK_V and MAX_D)
GUST_TOP = 0.3                                                # 47's WIND.GUST[2]: gustAmp at the knob's top
GUST_W, GUST_LAG, CURL_OF_GUST = 0.45, 0.15, 0.35
COL_X = (-0.9, 0.0, 0.9)                                      # the columns across the frame, in gustX's units
KICKS = (0, 2)                                                # the beats of a bar with a kick
OUT = os.path.join(OUT_DIR, 'clips', 'leaves-kick-gust')


def gust_x(beats, bpb=4):
    f = ((beats / bpb) % 1 + 1) % 1
    return -1.4 + 2.8 * f


def spring_run(n, dt, kicks):
    """47's springStep on dx alone (the push), from rest: → the give at each frame"""
    dx = vx = 0.0; out = []
    for f in range(n):
        if f in kicks: vx += SPRING['KICK_V']
        vx += (-SPRING['K'] * dx - SPRING['C'] * vx) * dt
        dx = max(-SPRING['MAX_D'], min(SPRING['MAX_D'], dx + vx * dt))
        out.append(dx)
    return out


def drive():
    """every frame's keys for each kind: a bar of run-in first (so the clip starts as it goes on), then two bars"""
    dt = 60.0 / BPM / FPB
    n_in = 4 * FPB; n = 4 * FPB * BARS
    kicks = {b * FPB for b in range(4 * (BARS + 1)) if b % 4 in KICKS}
    gives = spring_run(n_in + n, dt, kicks)
    push_at = max(spring_run(4 * FPB, dt, {0}))
    xs = [COL_X[i % 3] for i in range(len(KIND))]   # each leaf's place across the frame (the gust's units)
    gust = [0.0] * len(KIND); frames = []
    for f in range(n_in + n):
        beats = f / FPB
        gx = gust_x(beats)
        row = {}
        for i, k in enumerate(KIND):
            want = (GUST_TOP / 0.3) * math.exp(-((xs[i] - gx) / GUST_W) ** 2)
            gust[i] += (want - gust[i]) * (1 - math.exp(-dt / GUST_LAG))
            row[k] = {'push': max(0.0, min(1.0, gives[f] / push_at)), 'gust': gust[i], 'droop': 0.0, 'curl': CURL_OF_GUST * gust[i]}
        if f >= n_in: frames.append(row)
    return frames, push_at


def main():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    leaves = [bpy.data.objects[f'leaf_{k}'] for k in KIND]
    for o in sc.objects: o.hide_render = o not in leaves and o.type not in ('LIGHT', 'CAMERA')
    moon_and_night(sc)
    sc.render.engine = 'BLENDER_EEVEE'; sc.eevee.taa_render_samples = 16
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
    sc.render.image_settings.file_format = 'PNG'
    cam = bpy.data.objects.get('clip_cam') or bpy.data.objects.new('clip_cam', bpy.data.cameras.new('clip_cam'))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.angle = math.radians(50)
    for i, ob in enumerate(leaves):
        ob.location = Vector((1.6 * (i % 3), 0.0, 1.45 if i < 3 else 0.0))
    mid = Vector((1.6, 0.0, 1.2)); cam.location = mid + Vector((0.0, -6.0, 0.6))
    cam.rotation_euler = (mid - cam.location).to_track_quat('-Z', 'Y').to_euler()
    frames, push_at = drive()
    os.makedirs(OUT, exist_ok=True)
    for f, row in enumerate(frames):
        for k, ob in zip(KIND, leaves):
            for name, v in row[k].items(): ob.data.shape_keys.key_blocks[name].value = v
        sc.render.filepath = os.path.join(OUT, f'{f:04d}.png'); bpy.ops.render.render(write_still=True)
    with open(os.path.join(OUT_DIR, 'clips', 'leaves-kick-gust.json'), 'w') as fh:
        json.dump({'bpm': BPM, 'fpb': FPB, 'kinds': KIND, 'kicks': KICKS, 'push_at': push_at, 'frames': frames}, fh)
    log(f'leaf clips: {len(frames)} frames, push at {push_at:.4f} of give, kicks on beats {KICKS} of each bar')


if __name__ == '__main__':
    main()
