# 47 · stage 3, the sprite sheets (#609, the brief's section 7 "Water, mist and breath": simulated in Blender, rendered
# to sheets the scene plays). Made with Blender 5.3.1, headless; on its own, from an empty file (nothing of the
# jungle's is needed):
#   blender --background --factory-startup --python tools/blender/47-tiger/sheets.py [-- --only drop,mist]
# Each sheet: a simulation baked by Blender (Mantaflow for the fluid and the smoke, a particle system for the spray),
# every frame rendered small (EEVEE; Cycles for the smoke, which EEVEE did not draw) on a transparent film under one
# cool moon (47's), the frames packed left to right, top to bottom into one picture: out/47-tiger/sheets/<name>.webp,
# never committed (the side branch). WebP because the stage serves .webp and not .png (docs/BLENDER_FILES.md),
# lossless (Blender's quality 100), checked on reading it back. sheets.json: Blender's version, this script's sha256,
# and for each sheet its file and bytes, frame size, grid, frames, frames a beat at which the scene plays it, loop or
# once, and the most it adds to the frame (its brightest pixel's luma times its alpha, 0-255). Then a clip of the sheet playing at 120 bpm
# over black, scaled up to the clip's frame (out/47-tiger/clips/sheet-<name>/, clips.sh makes the clip):
#   drop    a drop hitting a leaf: Mantaflow liquid, a drop falling onto a tilted blade (an obstacle, held out of the
#           picture: the scene draws its own leaf), the splash; once, one beat (24 frames)
#   mist    low mist drifting: Mantaflow smoke from a strip along the bottom, a slow wind across; the loop is two runs
#           of the bar crossfaded (each frame i of N: i / N of the first and the rest of the next), so its end is its
#           start; four beats at 12 frames a beat
#   breath  the tiger's breath: Mantaflow smoke puffed from a small source for a sixth of a second, out towards the room
#           and a little down, rising as it cools and dissolving; once, 32 frames
#   spray   spray off the fur: a particle system, droplets thrown out from a body-shaped source in its first frames,
#           falling under gravity; once, one beat
# All dim and small (the brief: nothing here may brighten the frame): each material's colour is kept low, and the
# report gives each sheet's brightest addition.
import bpy, hashlib, json, math, os, sys, time
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import OUT_DIR, PAL, SEED, log
import common

SHEETS = os.path.join(OUT_DIR, 'sheets')
CLIPS = os.path.join(OUT_DIR, 'clips')
CACHE = os.path.join(OUT_DIR, 'sheets', 'cache')
FPS = 48            # the simulations' time: 120 bpm, 24 frames a beat
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SPEC = {
    # name: frame size (px), grid (columns, rows), frames, frames a beat when played, loop
    'drop':   {'size': (128, 128), 'grid': (6, 4), 'frames': 24, 'fpb': 24, 'loop': False},
    'mist':   {'size': (256, 128), 'grid': (8, 6), 'frames': 48, 'fpb': 12, 'loop': True},
    'breath': {'size': (128, 128), 'grid': (8, 4), 'frames': 32, 'fpb': 24, 'loop': False},
    'spray':  {'size': (256, 128), 'grid': (6, 4), 'frames': 24, 'fpb': 24, 'loop': False},
}
ONLY = args[args.index('--only') + 1].split(',') if '--only' in args else list(SPEC)


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.fps = FPS; sc.render.fps_base = 1.0
    sc.render.engine = 'BLENDER_EEVEE'; sc.eevee.taa_render_samples = 32
    sc.render.film_transparent = True; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('night'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0
    moon = bpy.data.objects.new('moon', bpy.data.lights.new('moon', 'SUN')); sc.collection.objects.link(moon)
    moon.data.color = PAL['moon'][:3]; moon.data.energy = 2.2
    moon.rotation_euler = Vector((0.15, -0.35, -1.0)).to_track_quat('-Z', 'Y').to_euler()
    return sc


def camera(sc, eye, at, ortho):
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = ortho; cam.data.sensor_fit = 'HORIZONTAL'
    cam.location = Vector(eye); cam.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()


def material(name, rgb, emit=0.0, alpha=1.0, spec=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    bs = nt.nodes['Principled BSDF']; bs.inputs['Base Color'].default_value = (*rgb, 1); bs.inputs['Roughness'].default_value = 0.35
    bs.inputs['Specular IOR Level'].default_value = spec   # the moon's sheen kept low: a wet glint, not a light
    bs.inputs['Emission Color'].default_value = (*rgb, 1); bs.inputs['Emission Strength'].default_value = emit
    bs.inputs['Alpha'].default_value = alpha
    return m


def smoke_material(dom, rgb, density):
    m = bpy.data.materials.new('smoke'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    vol = nt.nodes.new('ShaderNodeVolumePrincipled'); vol.inputs['Color'].default_value = (*rgb, 1)
    vol.inputs['Density'].default_value = density
    out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(vol.outputs[0], out.inputs['Volume'])
    dom.data.materials.append(m)


def domain(kind, size, loc, res, frames, name):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); dom = bpy.context.active_object; dom.name = f'{name}_domain'
    dom.scale = size; bpy.ops.object.transform_apply(scale=True)
    md = dom.modifiers.new('fluid', 'FLUID'); md.fluid_type = 'DOMAIN'; d = md.domain_settings
    d.domain_type = kind; d.resolution_max = res; d.cache_directory = os.path.join(CACHE, name)
    d.cache_frame_start = 1; d.cache_frame_end = frames; d.cache_type = 'ALL'
    return dom, d


def flow(ob, kind, behaviour='INFLOW'):
    md = ob.modifiers.new('fluid', 'FLUID'); md.fluid_type = 'FLOW'; f = md.flow_settings
    f.flow_type = kind; f.flow_behavior = behaviour
    return f


def bake(dom):
    t = time.time()
    with bpy.context.temp_override(object=dom, active_object=dom, scene=bpy.context.scene):
        bpy.ops.fluid.bake_all()
    return time.time() - t


# ---------------------------------------------------------------- the four simulations: → (first frame, scene)
def drop():
    sc = fresh(); n = 40
    dom, d = domain('LIQUID', (0.5, 0.5, 0.45), (0, 0, 0.2), 96, n, 'drop')
    d.use_mesh = True; d.mesh_scale = 2; d.use_spray_particles = False
    d.use_collision_border_bottom = False   # the water runs out of the bottom; it does not pool on a floor
    # the blade: a thin box, tilted (a plane has no inside: the drop fell through it, and given a thickness it filled
    # the box: the first two bakes)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.08), rotation=(0.0, math.radians(18), 0.0))
    leaf = bpy.context.active_object; leaf.name = 'blade'; leaf.scale = (0.34, 0.34, 0.012)
    m = leaf.modifiers.new('fluid', 'FLUID'); m.fluid_type = 'EFFECTOR'; m.effector_settings.effector_type = 'COLLISION'
    leaf.is_holdout = True
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.025, location=(0.0, 0.0, 0.36)); w = bpy.context.active_object
    f = flow(w, 'LIQUID', 'GEOMETRY'); f.use_initial_velocity = True; f.velocity_coord = (0.0, 0.0, -1.6)
    w.hide_render = True
    log(f'sheets: drop baked in {bake(dom):.1f} s')
    dom.data.materials.append(material('water', (0.12, 0.15, 0.18), emit=0.06, spec=0.04))
    camera(sc, (0.0, -1.0, 0.35), (0.0, 0.0, 0.12), 0.42)
    return 6, sc


def mist():
    """low mist drifting in from off the left edge on a slow wind, broken into wisps by Blender's turbulence field (a
    source in the picture stayed a flat bar, and the frames hardly changed: the first three runs)"""
    sc = fresh(); N = SPEC['mist']['frames']; step = FPS * 4 // N     # a bar of the sim in N frames
    run_in = 420; n = run_in + 2 * N * step + 2
    dom, d = domain('GAS', (5.0, 1.0, 1.2), (0, 0, 0.5), 110, n, 'mist')
    d.alpha = 0.05; d.beta = 0.0; d.use_dissolve_smoke = True; d.dissolve_speed = 160; d.vorticity = 0.5
    d.use_collision_border_right = False    # the mist drifts out of the right side
    bpy.ops.mesh.primitive_cube_add(size=1, location=(-2.3, 0, 0.22)); em = bpy.context.active_object
    em.scale = (0.25, 0.7, 0.36); bpy.ops.object.transform_apply(scale=True)
    f = flow(em, 'SMOKE'); f.density = 0.7; f.temperature = 0.0
    f.use_initial_velocity = True; f.velocity_coord = (0.6, 0.0, 0.0)
    em.hide_render = True
    bpy.ops.object.effector_add(type='WIND', location=(-2.6, 0, 0.3)); wd = bpy.context.active_object
    wd.rotation_euler = (0, math.radians(90), 0); wd.field.strength = 1.2; wd.field.noise = 0.8; wd.field.seed = SEED
    bpy.ops.object.effector_add(type='TURBULENCE', location=(0, 0, 0.4)); tb = bpy.context.active_object
    tb.field.strength = 2.0; tb.field.size = 0.6; tb.field.flow = 0.0; tb.field.seed = SEED
    log(f'sheets: mist baked in {bake(dom):.1f} s')
    smoke_material(dom, (0.28, 0.32, 0.36), 3.0)
    camera(sc, (0.0, -6.0, 0.5), (0.0, 0.0, 0.5), 3.6)
    return {'start': run_in, 'step': step}, sc


def breath():
    sc = fresh(); n = 50
    dom, d = domain('GAS', (0.8, 0.8, 0.6), (0.25, -0.1, 0.3), 80, n, 'breath')
    d.alpha = 0.0; d.beta = 0.6; d.use_dissolve_smoke = True; d.dissolve_speed = 18
    d.vorticity = 0.35
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.045, location=(-0.05, 0.12, 0.28)); em = bpy.context.active_object
    f = flow(em, 'SMOKE'); f.density = 1.0; f.temperature = 1.0
    f.use_initial_velocity = True; f.velocity_coord = (2.2, -2.2, -0.6)    # out towards the room, a little down
    em.hide_render = True
    # a sixth of a second: the source on for 8 frames
    f.subframes = 1
    f.keyframe_insert('density', frame=1); f.density = 1.0; f.keyframe_insert('density', frame=8)
    f.density = 0.0; f.keyframe_insert('density', frame=9)
    log(f'sheets: breath baked in {bake(dom):.1f} s')
    smoke_material(dom, (0.3, 0.33, 0.36), 10.0)
    camera(sc, (0.25, -1.4, 0.32), (0.25, 0.0, 0.3), 0.75)
    return 2, sc


def spray():
    sc = fresh()
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.0, location=(0, 0, 0.5)); body = bpy.context.active_object
    body.scale = (0.9, 0.3, 0.28)   # drawn: hidden, its particles go too; the emitter itself is not drawn (below)
    ps = body.modifiers.new('spray', 'PARTICLE_SYSTEM').particle_system; s = ps.settings
    body.show_instancer_for_render = False   # the emitter not drawn, its particles are
    s.count = 500; s.frame_start = 1; s.frame_end = 6; s.lifetime = 40; s.emit_from = 'FACE'
    s.normal_factor = 1.2; s.factor_random = 0.6; s.object_align_factor = (0.6, 0, 0.5)
    bpy.ops.mesh.primitive_ico_sphere_add(radius=0.02, subdivisions=1, location=(0, 0, -10)); dot = bpy.context.active_object
    dot.data.materials.append(material('spray', (0.14, 0.17, 0.2), emit=0.15, spec=0.15))
    s.render_type = 'OBJECT'; s.instance_object = dot; s.particle_size = 1.0; s.size_random = 0.6
    dot.hide_render = False
    ps.seed = SEED
    camera(sc, (0.0, -4.0, 0.55), (0.0, 0.0, 0.55), 3.0)
    for f in range(1, 40): sc.frame_set(f)       # the particles' cache, in order
    log('sheets: spray, 500 droplets over the first 6 frames')
    return 1, sc


SIMS = {'drop': drop, 'mist': mist, 'breath': breath, 'spray': spray}


def render_frames(name, sc, first):
    S = SPEC[name]
    if name in ('mist', 'breath'):
        # EEVEE drew nothing of the smoke here (its grids held it: the first run); Cycles on the GPU, small frames
        common.cycles(sc, 32, *S['size']); sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = S['size']; sc.render.resolution_percentage = 100
    out = os.path.join(SHEETS, name); os.makedirs(out, exist_ok=True)
    paths = []
    if name == 'mist':
        # two runs of the bar, each rendered; crossfaded below into the loop
        for i in range(2 * S['frames']):
            sc.frame_set(first['start'] + i * first['step'])
            p = os.path.join(out, f'raw{i:04d}.png'); sc.render.filepath = p; bpy.ops.render.render(write_still=True); paths.append(p)
    else:
        for i in range(S['frames']):
            sc.frame_set(first + i)
            p = os.path.join(out, f'{i:04d}.png'); sc.render.filepath = p; bpy.ops.render.render(write_still=True); paths.append(p)
    return paths


def pixels(path):
    im = bpy.data.images.load(path); w, h = im.size
    a = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    return a.reshape(h, w, 4)   # bottom row first, as the file holds them (Standard view)


def save(arr, path):
    h, w = arr.shape[:2]
    im = bpy.data.images.new('out', w, h, alpha=True); im.pixels.foreach_set(np.clip(arr, 0, 1).astype(np.float32).ravel())
    if path.endswith('.webp'):
        im.file_format = 'WEBP'; im.save(filepath=path, quality=100)    # 100: lossless
    else:
        im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    bpy.data.images.remove(im)


def pack(name, paths):
    S = SPEC[name]; (fw, fh), (cols, rows) = S['size'], S['grid']
    frames = [pixels(p) for p in paths]
    if name == 'mist':
        N = S['frames']; A, B = frames[:N], frames[N:]
        frames = [(i / N) * A[i] + (1 - i / N) * B[i] for i in range(N)]
    atlas = np.zeros((rows * fh, cols * fw, 4), dtype=np.float32)
    for i, fr in enumerate(frames):
        c, r = i % cols, i // cols
        y0 = (rows - 1 - r) * fh          # the image's rows run bottom up: the first frame at the top left
        atlas[y0:y0 + fh, c * fw:(c + 1) * fw] = fr
    path = os.path.join(SHEETS, f'{name}.webp'); save(atlas, path)
    # compared as drawn (colour times alpha, and alpha): WebP may drop the colour of a fully clear pixel
    pre = lambda x: np.concatenate([x[..., :3] * x[..., 3:], x[..., 3:]], axis=-1)
    back = pre(pixels(path)); saved = pre(np.clip(atlas, 0, 1))
    lost = float(np.abs(back - saved).max() * 255)
    if lost > 0.51: raise RuntimeError(f'{name}.webp is not the render: {lost:.2f} levels off')
    stale = os.path.join(SHEETS, f'{name}.png')
    if os.path.exists(stale): os.remove(stale)     # the first version's type, not served on the stage
    luma = (0.2126 * atlas[..., 0] + 0.7152 * atlas[..., 1] + 0.0722 * atlas[..., 2]) * atlas[..., 3]
    log(f'sheets: {name}.webp read back {lost:.2f} levels at most from the render (lossless)')
    return frames, float(luma.max() * 255), float((atlas[..., 3] > 0.02).mean())


def clip(name, frames):
    """the sheet playing at 120 bpm over black (24 clip frames a beat), scaled up to fill the clip's height"""
    S = SPEC[name]; fw, fh = S['size']; W, H = 960, 540
    k = min(W // fw, H // fh); out = os.path.join(CLIPS, f'sheet-{name}'); os.makedirs(out, exist_ok=True)
    hold = 24 // S['fpb']
    seq = [i for i in range(len(frames)) for _ in range(hold)]
    total = 4 * 24
    if S['loop']: seq = (seq * (2 * total // len(seq) + 1))[:2 * total]
    else: seq = (seq + [None] * (total - len(seq) % total if len(seq) % total else 0)) * (2 if len(seq) <= total else 1)
    for f, i in enumerate(seq):
        canvas = np.zeros((H, W, 4), dtype=np.float32); canvas[..., 3] = 1
        if i is not None:
            fr = np.kron(frames[i], np.ones((k, k, 1), dtype=np.float32))
            y0, x0 = (H - fh * k) // 2, (W - fw * k) // 2
            a = fr[..., 3:4]
            canvas[y0:y0 + fh * k, x0:x0 + fw * k, :3] = fr[..., :3] * a
        save(canvas, os.path.join(out, f'{f:04d}.png'))
    return len(seq)


def main():
    meta_path = os.path.join(SHEETS, 'sheets.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    meta = {k: v for k, v in meta.items() if k in SPEC}    # the sheets an earlier run made; its version lines go
    for name in ONLY:
        first, sc = SIMS[name]()
        paths = render_frames(name, sc, first)
        frames, lum, cover = pack(name, paths)
        n = clip(name, frames)
        S = SPEC[name]
        meta[name] = {**S, 'file': f'{name}.webp', 'bytes': os.path.getsize(os.path.join(SHEETS, f'{name}.webp')),
                      'atlas': [S['size'][0] * S['grid'][0], S['size'][1] * S['grid'][1]], 'max_add_luma': round(lum, 1),
                      'covered': round(cover, 4)}
        log(f'sheets: {name} {S["frames"]} frames of {S["size"][0]}x{S["size"][1]} in {meta[name]["atlas"]}, adds at most '
            f'luma {lum:.1f} of 255, {100 * cover:.1f} % of the sheet covered; clip {n} frames')
    os.makedirs(SHEETS, exist_ok=True)
    meta['blender'] = bpy.app.version_string
    meta['script'] = {'tools/blender/47-tiger/sheets.py': hashlib.sha256(open(os.path.abspath(__file__), 'rb').read()).hexdigest()}
    with open(meta_path, 'w') as fh: json.dump(meta, fh, indent=1)


if __name__ == '__main__':
    main()
