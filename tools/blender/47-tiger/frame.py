# 47 · stage 2c, the full frame standing still (#609, the brief's "Stage 2": "then the full frame standing still"),
# rendered by Blender from the models three.js draws. Made with Blender 5.3.1, headless (build.py, model.py,
# leaf_model.py and jungle_model.py first, all on out/47-tiger.blend):
#   blender --background --factory-startup --python tools/blender/47-tiger/frame.py
# Opens out/47-tiger.blend (nothing is saved into it) and renders into out/47-tiger/frame/ (never committed), 960x540,
# from 47's camera under stage 1's night and moon (look.py), Cycles on the GPU, the fixed seed:
#   blender-jungle.png  47's held jungle with the owl's eyes open: the backdrop card, the jungle's models (trunks,
#                       vines, ground, the owl), the leaves (leaf_model's, the front size in layers 0-2 and the light
#                       one in 3-5, each where leaves.py puts it at the density knob's middle, at rest)
#   blender-drop.png    the drop: the leaves parted as look.py parts them, the tiger (model.py's, its standing pose) on
#                       its drop place, the owl gone (47 opens no eyes on the drop)
# Each leaf's own colour, as stage 1's leaf paint gives it from the leaf's tone, russet and layer light (leaves.py), on
# the baked sheet (baked at tone 0.5, light 1, green and russet): the sheet read at the russet copy when the leaf is
# russet (Blender's v + 0.5), times light x the tone's gain (the paint's two palette colours mixed at the leaf's tone,
# over the same mixed at 0.5, channel by channel; 1 for a green fern, whose paint has one colour). Its moon side
# (`up`) is the baked one for every leaf (left for stage 4, as the second variants are, #656).
#   blender-<phase>-direct.png  the same lit as three.js lights it: the moon alone, no bounce, no surface lit by another's
#                       glow (direct_only)
#   blender-<phase>-nospec.png  the same with every Principled's specular off (no_specular)
#   blender-<phase>-parts.png   each part in one flat colour (PARTS), for frame.mjs's split of the differences
#   blender-owl-<key>.png  the owl alone close up (320x240, from the room's side): at rest, and with blink_half (half
#                       shut), blink, look_l and look_r each full on
# It writes frame.json beside the pictures, so frame.mjs's three.js draws the very same frame: the camera, the moon in
# three's axes (x, z, -y of Blender's), and per phase every shown leaf (its node in leaves.glb, its matrix in three's
# axes, its colour gain and russet), the tiger's place and scale, and whether the owl shows; and `all`, every leaf of
# 47's layout at the density knob's most (246) at the jungle's places, for the GPU frame.
import bpy, json, math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, CAM, CROSS, TIGER_Z, PHASES, PAL, KIND, OUT_DIR, halfW, layout_of, visible_at, log, open_work, fresh_collection, cycles
from leaves import leaf_matrix, VARIANTS
from look import moon_and_night, only, camera
from mathutils import Vector, Matrix

FRAME = os.path.join(OUT_DIR, 'frame')
W, H, SAMPLES = 960, 540, 64
DENSITY = 0.5               # the knob's middle, as stage 1's stills
EMISSION = 0.85             # leaf_model.py's final material
RUSSET_DV = 0.5             # leaf_model.py's SHEET['russet_dv'] (Blender's UVs)
OWL_W, OWL_H, OWL_FOV, OWL_DIST = 320, 240, 30, 2.6   # the owl's close up: in front of it, toward the room
OWL_KEYS = ['rest', 'blink_half', 'blink', 'look_l', 'look_r']
# the parts' flat colours (linear; sRGB 0/255 only, so a pixel's part reads back exactly), and which objects are which
PARTS = {'leaves': (0.0, 1.0, 0.0), 'tiger': (1.0, 0.0, 0.0), 'forest': (1.0, 1.0, 0.0), 'owl': (1.0, 0.0, 1.0), 'backdrop': (0.0, 0.0, 1.0)}
PART_OF = [('leaves', 'frame_'), ('tiger', 'tiger'), ('owl', 'jungle_owl'), ('forest', 'jungle_'), ('backdrop', 'backdrop_card')]
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))   # Blender to three's axes


def to_three(m):
    """a Blender world matrix in three's axes, column by column (three's Matrix4.fromArray)"""
    t = C @ m @ C.inverted()
    return [round(t[r][c], 6) for c in range(4) for r in range(4)]


def gain(leaf):
    """the leaf's colour over the baked sheet's, channel by channel: leaves.py's paint mixes two palette colours at its
    tone (g1-g2 green, r1-r0 russet); the sheet was baked at tone 0.5. A green fern has one colour (gain 1)"""
    if leaf['kind'] == KIND.index('fern') and not leaf['russet']: g = (1.0, 1.0, 1.0)
    else:
        a, b = (PAL['r1'], PAL['r0']) if leaf['russet'] else (PAL['g1'], PAL['g2'])
        g = tuple((a[i] + (b[i] - a[i]) * leaf['tone']) / (a[i] + (b[i] - a[i]) * 0.5) for i in range(3))
    return [round(leaf['light'] * x, 6) for x in g]


def node_of(leaf):
    # the variant as the scene picks it (47-tiger-leaves-glb.mjs leafNode: the seed's, variant 0 without a suffix)
    v = leaf['seed'] % VARIANTS
    return f'leaf_{KIND[leaf["kind"]]}{"" if leaf["layer"] <= 2 else "_light"}{f"_v{v}" if v else ""}'


def placed(leaf, part):
    side = 1 if leaf['x'] < 0 else -1
    return leaf_matrix(leaf, extra_ang=side * part * 1.1 * leaf['part'], extra_x=-side * part * leaf['part'] * 0.45 * halfW(leaf['z']))


def frame_material():
    """leaf_model.py's `leaf` with each leaf's own colour: the sheet at v + RUSSET_DV x russet (Object Info's alpha),
    times the gain (Object Info's colour), into the base colour and the emission at EMISSION"""
    src = bpy.data.materials['leaf']
    im = next(n for n in src.node_tree.nodes if n.type == 'TEX_IMAGE').image
    m = bpy.data.materials.get('leaf_frame') or bpy.data.materials.new('leaf_frame')
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    info = nt.nodes.new('ShaderNodeObjectInfo')
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'
    off = nt.nodes.new('ShaderNodeCombineXYZ'); mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
    L(info.outputs['Alpha'], mul.inputs[0]); mul.inputs[1].default_value = RUSSET_DV; L(mul.outputs[0], off.inputs['Y'])
    add = nt.nodes.new('ShaderNodeVectorMath'); add.operation = 'ADD'; L(uv.outputs[0], add.inputs[0]); L(off.outputs[0], add.inputs[1])
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; L(add.outputs[0], t.inputs['Vector'])
    tint = nt.nodes.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.blend_type = 'MULTIPLY'; tint.inputs['Factor'].default_value = 1.0
    L(t.outputs['Color'], tint.inputs['A']); L(info.outputs['Color'], tint.inputs['B'])
    p = nt.nodes.new('ShaderNodeBsdfPrincipled')
    L(tint.outputs['Result'], p.inputs['Base Color']); L(tint.outputs['Result'], p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value = EMISSION; p.inputs['Roughness'].default_value = 0.55
    out = nt.nodes.new('ShaderNodeOutputMaterial'); L(p.outputs[0], out.inputs['Surface'])
    m.use_backface_culling = True
    return m


def direct_only(sc, phase):
    """the frame lit as three.js lights it: the moon alone, no bounce, and no surface lighting another by its glow
    (each material's emission still seen by the camera, as three's emissive): Cycles at 0 bounces, every material's
    emission sampling off. frame.mjs measures three.js against it, to tell the port from Cycles' extra light"""
    keep = (sc.cycles.max_bounces, sc.cycles.diffuse_bounces, sc.cycles.glossy_bounces, sc.cycles.transmission_bounces)
    mats = [m for m in bpy.data.materials if m.users]
    samp = {m.name: m.cycles.emission_sampling for m in mats}
    sc.cycles.max_bounces = sc.cycles.diffuse_bounces = sc.cycles.glossy_bounces = sc.cycles.transmission_bounces = 0
    for m in mats: m.cycles.emission_sampling = 'NONE'
    sc.render.filepath = os.path.join(FRAME, f'blender-{phase}-direct.png'); bpy.ops.render.render(write_still=True)
    for m in mats: m.cycles.emission_sampling = samp[m.name]
    sc.cycles.max_bounces, sc.cycles.diffuse_bounces, sc.cycles.glossy_bounces, sc.cycles.transmission_bounces = keep


def no_specular(sc, phase):
    """the frame with every Principled's specular off (Specular IOR Level 0), the rest as rendered: how much of Blender's
    light on a surface is its specular. three's materials from glTF (MeshStandardMaterial) keep theirs (F0 0.04, as
    Principled's default 0.5 level); frame.mjs measures three against this too"""
    keep = {}
    for m in bpy.data.materials:
        if not m.users or not m.node_tree: continue
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                keep[(m.name, n.name)] = n.inputs['Specular IOR Level'].default_value; n.inputs['Specular IOR Level'].default_value = 0.0
    sc.render.filepath = os.path.join(FRAME, f'blender-{phase}-nospec.png'); bpy.ops.render.render(write_still=True)
    for (mn, nn), v in keep.items(): bpy.data.materials[mn].node_tree.nodes[nn].inputs['Specular IOR Level'].default_value = v


def parts(sc, phase):
    """the same view with each part in one flat colour (PARTS, emission, no light): which part each pixel is, for
    frame.mjs's split of the differences (three.js draws the same with ?parts=1)"""
    keep, made = {}, {}
    for ob in bpy.context.scene.objects:
        if ob.type != 'MESH' or ob.hide_render: continue
        part = next((k for k, pre in PART_OF if ob.name.startswith(pre)), None)
        if part is None: continue
        if part not in made:
            m = bpy.data.materials.get('part_' + part) or bpy.data.materials.new('part_' + part)
            m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
            em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = PARTS[part] + (1,)
            nt.links.new(em.outputs[0], nt.nodes.new('ShaderNodeOutputMaterial').inputs['Surface']); made[part] = m
        keep[ob.name] = [s.material for s in ob.material_slots]
        for sl in ob.material_slots: sl.link = 'OBJECT'; sl.material = made[part]
    filt = sc.render.filter_size; samp = sc.cycles.samples
    sc.render.filter_size = 0.01; sc.cycles.samples = 1   # one flat colour a pixel, no blend at the edges
    sc.render.filepath = os.path.join(FRAME, f'blender-{phase}-parts.png'); bpy.ops.render.render(write_still=True)
    sc.render.filter_size = filt; sc.cycles.samples = samp
    for name, ms in keep.items():
        ob = bpy.data.objects[name]
        for sl, m in zip(ob.material_slots, ms): sl.material = None; sl.link = 'DATA'


def main():
    open_work()
    sc = bpy.context.scene
    os.makedirs(FRAME, exist_ok=True)
    col = fresh_collection('frame_leaves')
    mat = frame_material()
    meshes = {o.name: o.data for o in bpy.data.collections['leaf_model'].objects}
    layout = layout_of(1)
    obs = []
    for leaf in layout:
        if not visible_at(leaf, DENSITY): continue
        name = node_of(leaf)
        me = meshes[name].copy(); me.name = f'frame_{leaf["layer"]}_{leaf["i"]:03d}'
        if me.shape_keys:   # at rest: the keys off (a copy per leaf, so each can take the frame's material)
            for k in me.shape_keys.key_blocks: k.value = 0.0
        me.materials.clear(); me.materials.append(mat)
        ob = bpy.data.objects.new(me.name, me); col.objects.link(ob)
        g = gain(leaf); ob.color = (g[0], g[1], g[2], 1.0 if leaf['russet'] else 0.0)
        obs.append((ob, leaf))
    only({'frame_leaves', 'jungle_model', 'tiger_model', 'backdrop_card'})
    bpy.data.objects['tiger_detail'].hide_render = True
    tiger, owl = bpy.data.objects['tiger'], bpy.data.objects['jungle_owl']
    cycles(sc, SAMPLES, W, H); sc.render.dither_intensity = 0.0; sc.render.film_transparent = False
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_depth = '8'
    moon_and_night(sc); moon = bpy.data.objects['moon']
    cam = camera(sc, 'frame_cam'); cam.data.type = 'PERSP'
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(CAM['FOV']); cam.data.clip_start = 0.1; cam.data.clip_end = 100
    cam.location = V(0, 0, CAM['Z']); cam.rotation_euler = (math.radians(90), 0, 0)
    bpy.context.view_layer.update()   # the moon's matrix_world (2a's review 1)
    mdir = moon.matrix_world.to_quaternion() @ Vector((0, 0, -1))
    meta = {'size': [W, H], 'fov': CAM['FOV'], 'cam': [0, 0, CAM['Z']], 'density': DENSITY,
            'moon': {'dir': [round(mdir.x, 5), round(mdir.z, 5), round(-mdir.y, 5)], 'colour': list(moon.data.color), 'energy': moon.data.energy},
            'emission': EMISSION, 'russetDv': -RUSSET_DV, 'phases': {},
            'parts': {k: [round(255 * c) for c in v] for k, v in PARTS.items()}}
    for phase in ('jungle', 'drop'):
        P = PHASES[phase]
        rows = []
        for ob, leaf in obs:
            ob.matrix_world = placed(leaf, P['part'])
            rows.append({'node': node_of(leaf), 'm': to_three(ob.matrix_world), 'gain': list(ob.color[:3]), 'russet': int(leaf['russet'])})
        t = P['tiger']
        tiger.hide_render = not t
        tp = None
        if t:
            tiger.matrix_world = Matrix.Translation(V(t['x'], CROSS['GROUND'], TIGER_Z['DROP'])) @ Matrix.Scale(CROSS['SCALE'], 4)
            tp = {'pos': [t['x'], CROSS['GROUND'], TIGER_Z['DROP']], 'scale': CROSS['SCALE']}
        owl.hide_render = phase != 'jungle'
        if owl.data.shape_keys:
            for k in owl.data.shape_keys.key_blocks: k.value = 0.0
        meta['phases'][phase] = {'leaves': rows, 'tiger': tp, 'owl': phase == 'jungle'}
        t0 = time.time()
        sc.render.filepath = os.path.join(FRAME, f'blender-{phase}.png')
        bpy.ops.render.render(write_still=True)
        log(f'blender-{phase}.png: {len(rows)} leaves, {time.time() - t0:.1f} s')
        direct_only(sc, phase); no_specular(sc, phase); parts(sc, phase)
    # the owl close up, alone (the jungle's other parts hidden), at rest and with each key full on
    for ob in bpy.data.collections['jungle_model'].objects: ob.hide_render = ob is not owl
    for ob, _ in obs: ob.hide_render = True
    bpy.data.collections['backdrop_card'].hide_render = True; tiger.hide_render = True
    sc.render.resolution_x, sc.render.resolution_y = OWL_W, OWL_H
    oc = owl.matrix_world.to_translation(); eye = oc + Vector((0, -OWL_DIST, 0))
    cam.location = eye; cam.rotation_euler = (math.radians(90), 0, 0); cam.data.angle = math.radians(OWL_FOV)
    for key in OWL_KEYS:
        for k in owl.data.shape_keys.key_blocks: k.value = 1.0 if k.name == key else 0.0
        sc.render.filepath = os.path.join(FRAME, f'blender-owl-{key}.png')
        bpy.ops.render.render(write_still=True)
    for k in owl.data.shape_keys.key_blocks: k.value = 0.0
    meta['owl'] = {'size': [OWL_W, OWL_H], 'fov': OWL_FOV, 'eye': [round(eye.x, 5), round(eye.z, 5), round(-eye.y, 5)],
                   'look': [round(oc.x, 5), round(oc.z, 5), round(-oc.y, 5)], 'keys': OWL_KEYS}
    log(f'owl close up: {", ".join(OWL_KEYS)}')
    meta['all'] = [{'node': node_of(l), 'm': to_three(placed(l, 0.0)), 'gain': gain(l), 'russet': int(l['russet'])} for l in layout]
    with open(os.path.join(FRAME, 'frame.json'), 'w') as f:
        json.dump(meta, f); f.write('\n')
    log(f'frame.json: {len(meta["all"])} leaves at the most, {len(obs)} shown at the knob\'s middle')


if __name__ == '__main__':
    main()
