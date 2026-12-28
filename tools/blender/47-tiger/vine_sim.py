# 47 · stage 3, the vines' swing (#609, the brief's section 5: "One or two swing: a cloth or rope simulation baked to a
# loop that the gust drives"; parked in #666 at stage 2c, taken here). Made with Blender 5.3.1, headless (after
# jungle_model.py):
#   blender --background --factory-startup --python tools/blender/47-tiger/vine_sim.py [-- --no-render]
#
# 1. The ropes. SWING's two vines (the nearest two of stage 1's three; the far one stays still) and their strands,
#    each as a rope of points along its middle: the vine's tube (forest.py's vine_<k>) averaged in ROPE_N slices along
#    its length, each strand's (strand_<k>_<j>) in STRAND_N slices down it, the strand's top joined to the vine's
#    nearest point. One mesh of edges only, the vines' two ends at each side pinned (they hang from above the frame).
# 2. The simulation. Blender's cloth on the ropes (stiff along, a little stiff to bend, as a rope), the scene's gravity,
#    at the clip's time (120 bpm, 24 frames a beat: 48 frames a second), and the bar's gust: a wind field that crosses
#    the frame from off its left edge on each bar's downbeat to off its right edge by the bar's end, as 47's gustX
#    (-1.4 to 1.4 of the frame's half width), its force falling off within GUST_R of it, blowing across and a little
#    into the frame (GUST_DIR) at GUST_STRENGTH (47's gust at the wind knob's top). BARS bars are baked.
# 3. The loop. The last bar (the swing settled into the gust's beat): its end is not quite its start, so what is left
#    at the seam is taken out evenly over the bar (reported), and the bar repeats.
# 4. The file. Each vertex of the light copy (jungle_model.py's jungle_vines, what the file draws) follows its nearest
#    rope's points (within BIND of them; the far vine and anything else keeps still), and the bar's 96 frames of that
#    are cut to KEYS shape keys (swing_0 ...) by a principal component split (numpy's SVD): what the scene plays,
#    the keys' weights at each frame of the bar from the gust's phase (vines.json), as one mesh. The largest and the
#    mean error of the keys against the simulation are reported (body units and pixels at 960x540).
# 5. The clip, a study: in the frame's own light the vines are near black on black and their swing cannot be seen,
#    so the file's vines are drawn plain grey (a glow of their own, VINE_GREY) against black, with the trunks and the
#    ground behind them as the frame has them, from 47's camera, under its moon, the keys set from the weights, two
#    bars (the loop twice): out/47-tiger/clips/vines-gust/, with EEVEE; clips.sh makes the clip with its click.
import bpy, json, math, os, sys
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OUT_DIR, BLEND, CAM, V, halfW, halfH, log, fresh_collection, link, gust_x
from look import moon_and_night

SWING = (0, 1)
ROPE_N, STRAND_N = 28, 10
FPB, BPM, SETTLE, BARS = 24, 120, 3, 6   # bars with no gust (the ropes settle under gravity), then bars with it
GUST_R, GUST_DIR, GUST_STRENGTH = 2.2, (1.0, 0.35, 0.0), 3.0
VINE_GREY = 0.35
TOWARD_ROOM_MAX = 0.3   # forest.py placed the vines behind the tiger's path for a swing of 0.3 either way
BIND, MAX_KEYS, PX_ERR = 0.15, 12, 1.0   # the fewest keys (up to MAX_KEYS) whose worst error is under PX_ERR pixels
CLOTH = {'quality': 12, 'mass': 0.06, 'tension': 300.0, 'bending': 0.8, 'air': 1.5}
CLIPS = os.path.join(OUT_DIR, 'clips')
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def slices(ob, axis, n):
    """a tube's middle: its vertices averaged in n slices along an axis (0 x, 2 z), from its low end to its high"""
    vs = [ob.matrix_world @ v.co for v in ob.data.vertices]
    lo, hi = min(v[axis] for v in vs), max(v[axis] for v in vs)
    bins = [[] for _ in range(n)]
    for v in vs: bins[min(n - 1, int((v[axis] - lo) / (hi - lo + 1e-9) * n))].append(v)
    return [sum(b, Vector()) / len(b) for b in bins if b]


def ropes():
    """→ points, edges, pinned indices, and for each rope point its vine (for the report)"""
    pts, edges, pins = [], [], []
    for k in SWING:
        vine = slices(bpy.data.objects[f'vine_{k}'], 0, ROPE_N)
        base = len(pts); pts += vine
        edges += [(base + i, base + i + 1) for i in range(len(vine) - 1)]
        pins += [base, base + 1, base + len(vine) - 2, base + len(vine) - 1]
        for j in range(3):
            s = bpy.data.objects.get(f'strand_{k}_{j}')
            if not s: continue
            down = list(reversed(slices(s, 2, STRAND_N)))           # from its top down
            top = min(range(len(vine)), key=lambda i: (vine[i] - down[0]).length)
            sb = len(pts); pts += down[1:]
            edges.append((base + top, sb)); edges += [(sb + i, sb + i + 1) for i in range(len(down) - 2)]
    return pts, edges, pins


def simulate(pts, edges, pins):
    # an earlier run's ropes and wind go first (review 1 of #683: the wind was left in the .blend)
    for o in [o for o in bpy.data.objects if o.name.startswith(('vine_ropes', 'vine_gust'))]: bpy.data.objects.remove(o)
    for m in [m for m in bpy.data.meshes if m.name.startswith('vine_ropes') and m.users == 0]: bpy.data.meshes.remove(m)
    sc = bpy.context.scene
    sc.render.fps = int(FPB * BPM / 60); sc.render.fps_base = 1.0   # 48: the clip's time is the music's
    col = fresh_collection('vine_sim')
    me = bpy.data.meshes.new('vine_ropes'); me.from_pydata([tuple(p) for p in pts], edges, [])
    ob = link(bpy.data.objects.new('vine_ropes', me), col)
    pin = ob.vertex_groups.new(name='pin'); pin.add(pins, 1.0, 'REPLACE')
    md = ob.modifiers.new('cloth', 'CLOTH'); s = md.settings; C = CLOTH
    s.vertex_group_mass = 'pin'; s.quality = C['quality']; s.mass = C['mass']; s.air_damping = C['air']
    s.tension_stiffness = s.compression_stiffness = C['tension']; s.bending_stiffness = C['bending']; s.bending_model = 'LINEAR'
    md.collision_settings.use_collision = False
    n0 = SETTLE * 4 * FPB; n = n0 + BARS * 4 * FPB
    md.point_cache.frame_start = 1; md.point_cache.frame_end = n + 1
    sc.frame_start, sc.frame_end = 1, n + 1
    bpy.ops.object.effector_add(type='WIND'); w = bpy.context.active_object; w.name = 'vine_gust'
    for c in w.users_collection: c.objects.unlink(w)
    col.objects.link(w)
    w.field.shape = 'POINT'; w.field.strength = GUST_STRENGTH
    w.field.falloff_type = 'SPHERE'; w.field.use_max_distance = True; w.field.distance_max = GUST_R; w.field.falloff_power = 1.0
    w.rotation_euler = Vector(GUST_DIR).to_track_quat('Z', 'Y').to_euler()
    zmid = sum(p.y for p in pts) / len(pts)     # Blender's y is three's -z: the ropes' mean depth
    hw = halfW(-zmid); ymid = sum(p.z for p in pts) / len(pts)
    frames, settled = [], None
    for f in range(1, n + 2):
        beats = (f - 1 - n0) / FPB
        w.field.strength = GUST_STRENGTH if f > n0 else 0.0
        w.location = Vector((hw * gust_x(beats), zmid, ymid))
        sc.frame_set(f)
        if f == n0 or f > n + 1 - 4 * FPB - 1:
            e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
            a = np.array([tuple(v.co) for v in e.vertices])
            if f == n0: settled = a
            else: frames.append(a)
    bpy.data.objects.remove(w)
    return ob, frames, settled   # the last bar's 4 FPB + 1 frames; the ropes settled with no gust


def bind(light, pts, edges):
    """each light vertex: (a, b, t) of its nearest rope edge, or None beyond BIND"""
    P = [Vector(p) for p in pts]; out = []
    for v in light.data.vertices:
        c = light.matrix_world @ v.co; best = None
        for a, b in edges:
            ab = P[b] - P[a]; t = max(0.0, min(1.0, (c - P[a]).dot(ab) / max(ab.length_squared, 1e-12)))
            d = (c - (P[a] + ab * t)).length
            if best is None or d < best[0]: best = (d, a, b, t)
        out.append(best[1:] if best[0] <= BIND else None)
    return out


def main(render_clip=True):
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    pts, edges, pins = ropes()
    log(f'vines: ropes of {len(pts)} points, {len(edges)} edges, {len(pins)} pinned (vines {SWING})')
    ob, frames, settled = simulate(pts, edges, pins)
    rest = np.array([tuple(p) for p in pts])
    sag = np.linalg.norm(settled - rest, axis=1).max()
    log(f'vines: under gravity alone the ropes settle {sag:.3f} units from the model\'s curve; the swing is taken from there, '
        f'so the vines swing about the shape stage 2c drew')
    seam = np.abs(frames[-1] - frames[0]).max()
    n = len(frames) - 1
    loop = [frames[f] - (frames[-1] - frames[0]) * (f / n) for f in range(n)]   # the seam taken out evenly
    disp = [fr - settled for fr in loop]
    amp = max(np.linalg.norm(d, axis=1).max() for d in disp)
    room = max(float(-d[:, 1].min()) for d in disp)    # towards the room: Blender's -y
    log(f'vines: towards the room at most {room:.3f} units (stage 1 allowed {TOWARD_ROOM_MAX})')
    assert room <= TOWARD_ROOM_MAX, f'the vines swing {room} towards the room'
    light = bpy.data.objects['jungle_vines']
    b = bind(light, pts, edges)
    nb = sum(1 for x in b if x)
    idx = np.array([(x[0], x[1]) if x else (0, 0) for x in b]); tt = np.array([x[2] if x else 0.0 for x in b])
    on = np.array([1.0 if x else 0.0 for x in b])
    D = np.stack([(d[idx[:, 0]] * (1 - tt)[:, None] + d[idx[:, 1]] * tt[:, None]) * on[:, None] for d in disp])   # (n, V, 3)
    X = D.reshape(n, -1)
    U, S, Vt = np.linalg.svd(X, full_matrices=False)
    px = 540 / (2 * halfH(-float(rest[:, 1].mean())))   # pixels a unit at 960x540 at the ropes' mean depth
    table = []
    for KEYS in range(1, MAX_KEYS + 1):
        Wt = U[:, :KEYS] * S[:KEYS]; C = Vt[:KEYS]
        err = np.linalg.norm((Wt @ C).reshape(D.shape) - D, axis=2)
        table.append(f'{KEYS}: {err.max() * px:.2f}')
        if err.max() * px < PX_ERR: break
    log(f'vines: the worst error (px) by the number of keys: {", ".join(table)}')
    scale = np.abs(Wt).max(axis=0); Wt = Wt / scale; C = C * scale[:, None]
    share = (S[:KEYS] ** 2).sum() / (S ** 2).sum()
    log(f'vines: {nb} of {len(b)} light vertices follow the ropes; the swing at most {amp:.3f} units; the seam '
        f'{seam:.4f} units taken out over the bar; {KEYS} keys hold {100 * share:.2f} % of it, error at most '
        f'{err.max():.4f} units ({err.max() * px:.2f} px), mean {err[err > 0].mean() if (err > 0).any() else 0:.5f}; the swing {amp * px:.0f} px')
    # the keys on the light copy
    if light.data.shape_keys is None: light.shape_key_add(name='Basis', from_mix=False)
    for kb in [kb for kb in light.data.shape_keys.key_blocks if kb.name.startswith('swing_')]:
        light.shape_key_remove(kb)    # an earlier run's keys go: it may have cut to more of them
    for k in range(KEYS):
        name = f'swing_{k}'
        kb = light.data.shape_keys.key_blocks.get(name) or light.shape_key_add(name=name, from_mix=False)
        Ck = C[k].reshape(-1, 3)
        basis = light.data.shape_keys.key_blocks['Basis']
        for i, v in enumerate(kb.data): v.co = basis.data[i].co + Vector(Ck[i])
        kb.slider_min = -1.0; kb.value = 0.0
    out = {'bpm': BPM, 'fpb': FPB, 'bars_baked': BARS, 'swing': SWING, 'keys': [f'swing_{k}' for k in range(KEYS)],
           'weights': np.round(Wt, 5).tolist(), 'seam': float(seam), 'swing_max': float(amp), 'toward_room': room, 'settle': float(sag), 'kept': float(share),
           'error_max': float(err.max()), 'gust': {'r': GUST_R, 'dir': GUST_DIR, 'strength': GUST_STRENGTH}, 'cloth': CLOTH}
    os.makedirs(CLIPS, exist_ok=True)
    with open(os.path.join(CLIPS, 'vines.json'), 'w') as fh: json.dump(out, fh)
    # the simulation's ropes, their mesh and their collection go before the .blend is saved: only the keys stay
    rope_mesh = ob.data; bpy.data.objects.remove(ob); bpy.data.meshes.remove(rope_mesh)
    col = bpy.data.collections.get('vine_sim')
    if col is not None and not col.objects: bpy.data.collections.remove(col)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    if not render_clip or '--no-render' in args: return
    render(light, Wt)


def render(light, Wt):
    sc = bpy.context.scene
    show = {o for o in bpy.data.collections['jungle_model'].objects if not o.name.startswith('jungle_owl')}
    for o in sc.objects: o.hide_render = o not in show and o.type not in ('LIGHT', 'CAMERA')
    moon_and_night(sc)
    grey = bpy.data.materials.get('vine_study') or bpy.data.materials.new('vine_study'); grey.use_nodes = True
    nt = grey.node_tree; nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (VINE_GREY, VINE_GREY, VINE_GREY, 1)
    o_ = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0], o_.inputs['Surface'])
    light.data.materials.clear(); light.data.materials.append(grey)   # not saved: the .blend was saved before
    sc.render.engine = 'BLENDER_EEVEE'; sc.eevee.taa_render_samples = 16
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 960, 540, 100
    sc.render.image_settings.file_format = 'PNG'
    cam = bpy.data.objects.get('clip_cam') or bpy.data.objects.new('clip_cam', bpy.data.cameras.new('clip_cam'))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam; cam.data.type = 'PERSP'; cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(CAM['FOV'])
    cam.data.clip_start = 0.1; cam.data.clip_end = 100
    cam.location = V(0, 0, CAM['Z']); cam.rotation_euler = (math.radians(90), 0, 0)
    out = os.path.join(CLIPS, 'vines-gust'); os.makedirs(out, exist_ok=True)
    n = Wt.shape[0]
    for f in range(2 * n):
        for k in range(Wt.shape[1]): light.data.shape_keys.key_blocks[f'swing_{k}'].value = float(Wt[f % n, k])
        sc.render.filepath = os.path.join(out, f'{f:04d}.png'); bpy.ops.render.render(write_still=True)
    log(f'vines: clip {2 * n} frames')


if __name__ == '__main__':
    main()
