# 47 · the stage 1 pictures, rendered by Blender (#609 stage 1, the look loop). Made with Blender 5.3.1:
#   blender --background --factory-startup --python tools/blender/47-tiger/look.py [-- --only sil|jungle|drop|look]
# Opens out/47-tiger.blend (build.py first) and renders into out/47-tiger/look/ (never committed), 960x540:
#   jungle.png, drop.png, look.png   47's held states (its check's ?qaPhase=jungle|drop|look) from 47's camera: at
#                                    z = 10 looking at the origin, a 35 degree field; the leaves where 47 puts them at
#                                    the density knob's middle, parted on the drop and the look; the watchers' eyes
#                                    open in the jungle
#   marked-<phase>.png               the same view, each part flat in a colour: blue the backdrop (this very picture),
#                                    green leaves, orange tiger, magenta watchers, yellow trunks/vines/ground (all
#                                    four of those drawn live by three.js, less richly)
#   sil-side.png, sil-front.png      the tiger alone in black on grey (47's stride sheet's grey, sRGB 0.5), the drop's
#                                    pose, from its side and from its front, orthographic
# Cycles on the GPU (Metal), fixed seed. Nothing here is saved into the .blend. It prints each render's time.
import bpy, math, os, sys, time
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, CAM, CROSS, TIGER_Z, PHASES, PAL, OUT_DIR, BLEND, halfW, layout_of, log, cycles
from leaves import leaf_matrix

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ONLY = args[args.index('--only') + 1] if '--only' in args else None
LOOK = os.path.join(OUT_DIR, 'look')
W, H = 960, 540


def engine(sc, samples=64):
    cycles(sc, samples, W, H)
    sc.render.dither_intensity = 0.0   # no noise added to the black (it lifted the darkest tenth)
    sc.render.film_transparent = False


def shoot(sc, name):
    t = time.time()
    sc.render.filepath = os.path.join(LOOK, name)
    bpy.ops.render.render(write_still=True)
    log(f'{name}: {time.time() - t:.1f} s')


def camera(sc, name='look_cam'):
    cam = bpy.data.objects.get(name) or bpy.data.objects.new(name, bpy.data.cameras.new(name))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def only(collections):
    """render only these collections (by name) and what is linked straight into the scene"""
    for c in bpy.context.scene.collection.children_recursive:
        c.hide_render = c.name not in collections and not any(p in collections for p in parents(c))


def parents(c):
    out = []
    for p in bpy.data.collections:
        if c.name in p.children: out.append(p.name); out += parents(p)
    return out


def silhouettes(sc):
    """black on grey, the drop's pose, orthographic from the side (the room) and the front (ahead of it)"""
    only({'tiger'})
    for o in bpy.data.collections['tiger'].objects:
        o.hide_render = o.name != 'tiger_drop'
        o.matrix_world = Matrix.Identity(4)
    sc.render.engine = 'BLENDER_EEVEE'
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    w = sc.world or bpy.data.worlds.new('w'); sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background') or w.node_tree.nodes.new('ShaderNodeBackground')
    out = w.node_tree.nodes.get('World Output') or w.node_tree.nodes.new('ShaderNodeOutputWorld')
    w.node_tree.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs['Color'].default_value = (0.216, 0.216, 0.216, 1); bg.inputs['Strength'].default_value = 1.0
    black = bpy.data.materials.get('sil_black') or bpy.data.materials.new('sil_black')
    black.use_nodes = True; nt = black.node_tree; nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (0, 0, 0, 1)
    mo = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0], mo.inputs[0])
    vl = bpy.context.view_layer; old = vl.material_override; vl.material_override = black
    cam = camera(sc, 'sil_cam'); cam.data.type = 'ORTHO'
    sc.render.resolution_x, sc.render.resolution_y = W, H
    # each view fitted to the tiger's own bounds, with a tenth's margin, so the whole tiger shows, paws included
    # (review 2: the fixed front scale cut the paws off); ortho_scale spans the wider of the frame's two sides
    bb = [Vector(c) for c in bpy.data.objects['tiger_drop'].bound_box]
    lo = Vector(tuple(min(c[i] for c in bb) for i in range(3))); hi = Vector(tuple(max(c[i] for c in bb) for i in range(3)))
    mid, size = (lo + hi) / 2, hi - lo
    fit = lambda across, up: 1.1 * max(across, up * W / H)
    cam.data.ortho_scale = fit(size.x, size.z)
    cam.location = (mid.x, lo.y - 8, mid.z); cam.rotation_euler = (math.radians(90), 0, 0)
    shoot(sc, 'sil-side.png')
    cam.data.ortho_scale = fit(size.y, size.z)
    cam.location = (hi.x + 8, mid.y, mid.z); cam.rotation_euler = (math.radians(90), 0, math.radians(90))
    shoot(sc, 'sil-front.png')
    vl.material_override = old
    cam.data.type = 'PERSP'


# the moon: the way its light travels (Blender's axes) and its strength; jungle_export.py writes it into jungle.json in
# three's axes, so the scene's ?jungle=glb lights the models as Blender does (stage 4)
MOON = {'dir': (0.15, -0.35, -1.0), 'energy': 2.2}


def moon_and_night(sc):
    """47's light: a near-black night, one cool moon from above and a little behind, so the upper edges catch it; the
    colours are kept as painted (the Standard view, no film curve)"""
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'; sc.view_settings.exposure = 0.0
    w = bpy.data.worlds.get('night') or bpy.data.worlds.new('night'); sc.world = w
    nt = w.node_tree; nt.nodes.clear()
    # true black: a night colour here lifted every gap (review 1, the darkest tenth)
    bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Color'].default_value = (0, 0, 0, 1); bg.inputs['Strength'].default_value = 0.0
    out = nt.nodes.new('ShaderNodeOutputWorld'); nt.links.new(bg.outputs[0], out.inputs[0])
    sun = bpy.data.objects.get('moon')
    if not sun:
        sun = bpy.data.objects.new('moon', bpy.data.lights.new('moon', 'SUN')); sc.collection.objects.link(sun)
    sun.data.color = PAL['moon'][:3]; sun.data.energy = MOON['energy']; sun.data.angle = math.radians(3)
    sun.rotation_euler = Vector(MOON['dir']).to_track_quat('-Z', 'Y').to_euler()


def place_phase(phase):
    """the leaves, the tiger and the watchers as 47 holds them in that phase"""
    P = PHASES[phase]; part = P['part']
    for ob in bpy.data.collections['leaves'].objects:
        side = 1 if ob['x'] < 0 else -1
        lf = dict(LEAVES[ob.name])
        ob.matrix_world = leaf_matrix(lf, extra_ang=side * part * 1.1 * lf['part'], extra_x=-side * part * lf['part'] * 0.45 * halfW(lf['z']))
    for o in bpy.data.collections['tiger'].objects:
        o.hide_render = True
    t = P['tiger']
    if t:   # the jungle has no tiger
        o = bpy.data.objects[f'tiger_{phase}']
        o.hide_render = False
        o.matrix_world = Matrix.Translation(V(t['x'], CROSS['GROUND'], TIGER_Z['DROP'])) @ Matrix.Scale(CROSS['SCALE'], 4)
    bpy.data.collections['watchers'].hide_render = phase != 'jungle'


# the marked copy's colours (flat, no light): what stays this very picture, and what three.js draws live
MARKS = {
    'backdrop_card': (0.05, 0.25, 1.0),   # blue: the backdrop, this very picture (Cycles), shown as a texture
    'leaves': (0.1, 0.9, 0.15),           # green: leaves, live in three.js (baked maps, shape keys, less light)
    'tiger': (1.0, 0.35, 0.0),            # orange: the tiger, live (skinned, baked coat and shadow)
    'watchers': (1.0, 0.0, 0.8),          # magenta: the watchers, live
    'forest': (1.0, 0.9, 0.1),            # yellow: trunks, vines, ground, live
}


def marked(sc, phase):
    """the same view with every part painted flat in its MARKS colour (EEVEE, no light): which parts are the backdrop
    picture and which three.js draws live. compare.mjs lays it half over the still."""
    swapped = {}
    for cname, rgb in MARKS.items():
        col = bpy.data.collections[cname]   # every part is built by build.py: a missing one is an error
        m = bpy.data.materials.get('mark_' + cname) or bpy.data.materials.new('mark_' + cname)
        nt = m.node_tree; nt.nodes.clear()
        em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = rgb + (1,)
        mo = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0], mo.inputs['Surface'])
        for o in col.all_objects:
            if o.data is None or not hasattr(o.data, 'materials') or o.data in swapped: continue
            swapped[o.data] = list(o.data.materials)
            for i in range(len(o.data.materials)): o.data.materials[i] = m
    eng = sc.render.engine; sc.render.engine = 'BLENDER_EEVEE'
    shoot(sc, f'marked-{phase}.png')
    sc.render.engine = eng
    for data, mats in swapped.items():
        for i, mm in enumerate(mats): data.materials[i] = mm


def stills(sc):
    only({'leaves', 'tiger', 'watchers', 'forest', 'backdrop_card'})
    engine(sc)
    moon_and_night(sc)
    cam = camera(sc); cam.data.type = 'PERSP'
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(CAM['FOV']); cam.data.clip_start = 0.1; cam.data.clip_end = 100
    cam.location = V(0, 0, CAM['Z']); cam.rotation_euler = (math.radians(90), 0, 0)
    for ph in ('jungle', 'drop', 'look'):
        if ONLY not in (None, ph): continue
        place_phase(ph)
        shoot(sc, f'{ph}.png')
        marked(sc, ph)


def main():
    os.makedirs(LOOK, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    sc = bpy.context.scene
    engine(sc)
    global LEAVES
    LEAVES = {f'leaf_{l["layer"]}_{l["i"]:03d}': l for l in layout_of(1)}
    if ONLY in (None, 'sil'):
        silhouettes(sc)
    if ONLY != 'sil':
        stills(sc)
    log('look renders in', os.path.relpath(LOOK))


if __name__ == '__main__':   # turn.py imports moon_and_night without rendering
    main()
