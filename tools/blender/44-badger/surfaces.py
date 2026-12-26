# 44 · the surfaces (#609 stage 1): node materials, baked by Cycles into the three maps glTF carries.
# Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/44-badger/surfaces.py      (this part alone)
#
# Every surface is a node material built here from Blender's procedural textures (noise, voronoi, wave), colour
# ramps and maths; nothing is painted by hand and nothing comes from outside:
#   fur     black, under the grey mantle from the crown to the tail (the same field body.py puts the tufts on, its
#           edge ragged by noise), strands along the body by a wave texture; grey paws (so a raised paw reads against
#           the dark sky, as 44's); eyes near black with a highlight, a wet nose, ivory teeth, dark claws. The
#           mantle is never lighter than 44's band (#b4b0a6, #601).
#   hull    cream paint, worn through to metal in patches, panel seams (rings at the rivets, four lines along), soot
#           round the tail, not a mirror (roughness above 0.3)
#   accent  a light neutral paint, chipped, scuffed on the nose: 44 multiplies it by the rail's colour at run time
#   metal   dark steel, sooted inside the nozzle; port: dark glass
# The light copies (`badger`, `rocket`) are unwrapped together into one UV map and baked:
#   colour and metal (each through the emission pass), roughness, the shadow map (ambient occlusion,
#   badger and rocket together, so each darkens the other where they touch), and the normal map: the badger's from
#   its detailed copy (selected to active: the folds, the fur's lie and strands), the rocket's from its own
#   material's bump (the seams). Roughness, metal and the shadow are packed into one image as glTF wants them
#   (occlusion in red, roughness in green, metal in blue). So three textures: colour, packed, normal.
# The materials then read the maps (Principled BSDF, a normal-map node, the glTF output group for the occlusion),
# and the procedural nodes are removed. The images go to out/44-badger/tex/ and are packed into the .blend.
import bpy, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, BAND_MAX, OUT_DIR, log, activate, node_group, run_alone
import body

TEX = 2048          # the colour map
TEX_DATA = 1024     # the normal map (the file's 4 MB: at 2048 all three came to 3.7 MB of JPEG)
PACK_MARGIN = 0.010  # the gap between UV islands (a share of the atlas): 5 px at 512, 20 px at 2048
TEX_ORM = 512       # the packed map, a PNG (no JPEG bleed between its channels): at 1024 it was 1.46 MB, the file 4.63 MB
MATS = ['fur', 'hull', 'accent', 'metal', 'port']


class Nodes:
    """a small builder over a material's node tree"""

    def __init__(self, mat):
        self.t = mat.node_tree; self.N = self.t.nodes; self.L = self.t.links

    def new(self, kind, **props):
        n = self.N.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.L.new(a, b)

    def put(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket): self.L.new(v, sock)
        else: sock.default_value = v

    def math(self, op, a, b=0.0, clamp=False):
        n = self.new('ShaderNodeMath', operation=op, use_clamp=clamp)
        self.put(n.inputs[0], a); self.put(n.inputs[1], b)
        return n.outputs[0]

    def mix(self, a, b, fac, blend='MIX'):
        # the Mix node has a float, a vector and a colour socket under each name; ['A'] is the float one (log entry 5)
        n = self.new('ShaderNodeMix', data_type='RGBA', blend_type=blend)
        A, B = [s for s in n.inputs if s.type == 'RGBA']
        self.put(n.inputs['Factor'], fac); self.put(A, a); self.put(B, b)
        return next(s for s in n.outputs if s.type == 'RGBA')

    def mixf(self, a, b, fac):
        n = self.new('ShaderNodeMix', data_type='FLOAT')
        self.put(n.inputs['Factor'], fac); self.put(n.inputs['A'], a); self.put(n.inputs['B'], b)
        return n.outputs['Result']

    def noise(self, vec, scale, detail=3.0, rough=0.55, dims='3D'):
        n = self.new('ShaderNodeTexNoise', noise_dimensions=dims)
        self.put(n.inputs['Vector'], vec); n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough
        return n.outputs['Fac']

    def ramp(self, fac, a, b, pa=0.0, pb=1.0):
        n = self.new('ShaderNodeMapRange', clamp=True)
        self.put(n.inputs['Value'], fac)
        n.inputs['From Min'].default_value = a; n.inputs['From Max'].default_value = b
        n.inputs['To Min'].default_value = pa; n.inputs['To Max'].default_value = pb
        return n.outputs['Result']

    def colour_ramp(self, fac, stops):
        """a colour ramp (Blender's ValToRGB) used as a grey curve: stops [(position, value)], its value out"""
        n = self.new('ShaderNodeValToRGB'); els = n.color_ramp.elements
        while len(els) < len(stops): els.new(0.5)
        for e, (p, v) in zip(els, stops): e.position = p; e.color = (v, v, v, 1)
        self.put(n.inputs['Fac'], fac)
        bw = self.new('ShaderNodeRGBToBW'); self.link(n.outputs['Color'], bw.inputs[0])
        return bw.outputs[0]

    def near(self, pos, centre, radius, mirror=True):
        """1 at centre (and its mirror across x), 0 from radius out"""
        p = pos
        if mirror:
            sep = self.new('ShaderNodeSeparateXYZ'); self.link(pos, sep.inputs[0])
            ab = self.math('ABSOLUTE', sep.outputs['X'])
            cmb = self.new('ShaderNodeCombineXYZ'); self.link(ab, cmb.inputs[0]); self.link(sep.outputs['Y'], cmb.inputs[1]); self.link(sep.outputs['Z'], cmb.inputs[2])
            p = cmb.outputs[0]
        d = self.new('ShaderNodeVectorMath', operation='DISTANCE'); self.link(p, d.inputs[0]); d.inputs[1].default_value = centre
        return self.ramp(d.outputs['Value'], radius, radius * 0.45, 0.0, 1.0)


def fresh_material(name):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    m.use_backface_culling = True   # every mesh is closed or its open side faces the inside
    return m


def principled(nb, colour, rough, metal, normal=None):
    p = nb.new('ShaderNodeBsdfPrincipled')
    nb.put(p.inputs['Base Color'], colour); nb.put(p.inputs['Roughness'], rough); nb.put(p.inputs['Metallic'], metal)
    # the colour and the metal both ride out through the emission pass, one bake each, switched by `bake_mode` (0 the
    # colour, 1 the metal): Cycles' diffuse-colour bake multiplies the colour by (1 - metal), which baked the metal
    # parts 4-6 times too dark (review 1), and Cycles has no metal bake. Emission is never exported.
    em = nb.new('ShaderNodeCombineColor'); nb.put(em.inputs[0], metal); nb.put(em.inputs[1], metal); nb.put(em.inputs[2], metal)
    mode = nb.new('ShaderNodeValue'); mode.name = 'bake_mode'; mode.outputs[0].default_value = 0.0
    nb.link(nb.mix(colour, em.outputs[0], mode.outputs[0]), p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = 1.0
    if normal is not None: nb.link(normal, p.inputs['Normal'])
    out = nb.new('ShaderNodeOutputMaterial'); out.name = 'out'
    nb.link(p.outputs[0], out.inputs['Surface'])
    return p


def coords(nb):
    tc = nb.new('ShaderNodeTexCoord')
    return tc.outputs['Object']


def fur_source(mat, strands=False):
    """the badger's fur and face, procedural (strands: the fine bump for the detailed copy's normal bake)"""
    nb = Nodes(mat)
    pos = coords(nb)
    geo = nb.new('ShaderNodeNewGeometry')
    part = nb.new('ShaderNodeAttribute', attribute_name='part').outputs['Fac']
    # the mantle: body.py's band field, the same formula on the shading normal and the object's position
    sep = nb.new('ShaderNodeSeparateXYZ'); nb.link(pos, sep.inputs[0])
    nrm = nb.new('ShaderNodeVectorTransform', vector_type='NORMAL', convert_from='WORLD', convert_to='OBJECT')
    nb.link(geo.outputs['Normal'], nrm.inputs[0])
    nsep = nb.new('ShaderNodeSeparateXYZ'); nb.link(nrm.outputs[0], nsep.inputs[0])
    nz = nb.new('ShaderNodeTexNoise', noise_dimensions='3D'); nb.link(pos, nz.inputs['Vector'])
    nz.inputs['Scale'].default_value = body.BAND_NOISE_SCALE; nz.inputs['Detail'].default_value = 4.0; nz.inputs['Roughness'].default_value = 0.6
    band = body.band_formula(nb.N, nb.L.new, sep.outputs['Y'], nsep.outputs['Z'], nz.outputs['Fac'], sep.outputs['X']).outputs[0]
    # strands along the body (Blender's y), broken up
    wave = nb.new('ShaderNodeTexWave', wave_type='BANDS', bands_direction='X')
    nb.link(pos, wave.inputs['Vector']); wave.inputs['Scale'].default_value = 900.0; wave.inputs['Distortion'].default_value = 6.0
    wave.inputs['Detail'].default_value = 3.0; wave.inputs['Detail Scale'].default_value = 2.0
    streak = nb.colour_ramp(wave.outputs['Fac'], [(0.1, 0.0), (0.55, 0.55), (0.9, 1.0)])
    clump = nb.noise(pos, 260.0, 2.0)
    # as black as the code-built rider's fur (#0c0b0b), so the flanks frame the band at 60 px (lighter, they read brown
    # under the amber rim)
    black = nb.mix((0.0030, 0.0028, 0.0028, 1), (0.0075, 0.0068, 0.0066, 1), nb.math('MULTIPLY', streak, clump))
    # the band's own colour, a cold light grey with only a little strand variation (the user's look, 26 Dec: the darker
    # mantle read as a brown bear); between 0.93 and 0.97 of the band, as JPEG's ringing lifts the brightest texels
    grey = nb.mix(tuple(c * 0.93 for c in BAND_MAX) + (1,), tuple(c * 0.97 for c in BAND_MAX) + (1,), nb.math('MULTIPLY', streak, nb.ramp(clump, 0.3, 0.7, 0.6, 1.0)))
    col = nb.mix(black, grey, band)
    # grey paws and feet, darker than the mantle
    paws = nb.math('MAXIMUM', nb.near(pos, V(*body.JOINTS['paw']), 0.018), nb.near(pos, V(*body.JOINTS['foot']), 0.017))
    col = nb.mix(col, tuple(c * 0.55 for c in BAND_MAX) + (1,), nb.math('MULTIPLY', paws, nb.ramp(streak, 0.0, 1.0, 0.75, 1.0)))
    rough = nb.mixf(0.82, 0.74, streak)
    # the wet nose
    nose = nb.near(pos, V(0.0, 0.088, 0.182), 0.0100, mirror=False)
    col = nb.mix(col, (0.004, 0.004, 0.005, 1), nose); rough = nb.mixf(rough, 0.16, nose)
    # the parts: eye (near black, a highlight up and ahead, out to the side), tooth, claw
    is_eye = nb.ramp(part, 0.5, 0.6); is_tooth = nb.ramp(part, 1.5, 1.6); is_claw = nb.ramp(part, 2.5, 2.6)
    hl_dir = nb.new('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    ax = nb.new('ShaderNodeSeparateXYZ'); nb.link(nrm.outputs[0], ax.inputs[0])
    absn = nb.new('ShaderNodeCombineXYZ'); nb.link(nb.math('ABSOLUTE', ax.outputs['X']), absn.inputs[0]); nb.link(ax.outputs['Y'], absn.inputs[1]); nb.link(ax.outputs['Z'], absn.inputs[2])
    nb.link(absn.outputs[0], hl_dir.inputs[0]); hl_dir.inputs[1].default_value = (0.35, -0.55, 0.76)
    hl = nb.ramp(hl_dir.outputs['Value'], 0.90, 0.95)
    eye = nb.mix((0.006, 0.005, 0.005, 1), (0.85, 0.85, 0.82, 1), hl)
    col = nb.mix(col, eye, is_eye); rough = nb.mixf(rough, 0.12, is_eye)
    col = nb.mix(col, (0.80, 0.75, 0.64, 1), is_tooth); rough = nb.mixf(rough, 0.4, is_tooth)
    col = nb.mix(col, (0.06, 0.052, 0.045, 1), is_claw); rough = nb.mixf(rough, 0.35, is_claw)
    normal = None
    if strands:
        bump = nb.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.6; bump.inputs['Distance'].default_value = 0.0004
        nb.link(wave.outputs['Fac'], bump.inputs['Height']); normal = bump.outputs['Normal']
    principled(nb, col, rough, 0.0, normal)


def seams(nb, sep):
    """1 on the hull's panel seams: rings at the rivets, four lines along the axis"""
    from rocket import SEAMS
    acc = None
    along = nb.math('MULTIPLY', sep.outputs['Y'], -1.0)
    for s in SEAMS:
        r = nb.ramp(nb.math('ABSOLUTE', nb.math('SUBTRACT', along, s)), 0.0014, 0.0005)
        acc = r if acc is None else nb.math('MAXIMUM', acc, r)
    # the lines along: four, by the angle round the axis (at 45, 135, 225, 315 degrees, clear of the badger's seat)
    ang = nb.new('ShaderNodeMath', operation='ARCTAN2'); nb.link(sep.outputs['Z'], ang.inputs[0]); nb.link(sep.outputs['X'], ang.inputs[1])
    k = nb.math('COSINE', nb.math('MULTIPLY', ang.outputs[0], 4.0))
    lines = nb.ramp(nb.math('ADD', k, 1.0), 0.004, 0.0015)
    return nb.math('MAXIMUM', acc, lines, clamp=True)


def hull_source(mat):
    nb = Nodes(mat); pos = coords(nb)
    sep = nb.new('ShaderNodeSeparateXYZ'); nb.link(pos, sep.inputs[0])
    # pale and plain at a distance (the user's look, 26 Dec): few worn patches, light seams, soot only at the nozzle
    wear = nb.ramp(nb.noise(pos, 70.0, 6.0, 0.65), 0.72, 0.78)           # paint worn through to the metal
    # paint flakes: Voronoi cells, the ones nearest their seed points chipped off where the noise has worn the paint
    vor = nb.new('ShaderNodeTexVoronoi', feature='F1', distance='EUCLIDEAN'); nb.link(pos, vor.inputs['Vector']); vor.inputs['Scale'].default_value = 260.0
    chips = nb.math('MULTIPLY', nb.ramp(vor.outputs['Distance'], 0.22, 0.12), nb.ramp(nb.noise(pos, 40.0, 3.0), 0.5, 0.6))
    bare = nb.math('MAXIMUM', wear, chips, clamp=True)
    paint = nb.mix((0.80, 0.80, 0.78, 1), (0.84, 0.84, 0.82, 1), nb.noise(pos, 30.0))
    col = nb.mix(paint, (0.58, 0.58, 0.60, 1), bare)
    soot = nb.math('MULTIPLY', nb.ramp(sep.outputs['Y'], 0.160, 0.199), nb.ramp(nb.noise(pos, 45.0, 4.0), 0.3, 0.6, 0.55, 1.0))
    col = nb.mix(col, (0.035, 0.03, 0.028, 1), soot)
    sm = seams(nb, sep)
    col = nb.mix(col, (0.45, 0.45, 0.44, 1), nb.math('MULTIPLY', sm, 0.5))
    rough = nb.mixf(nb.mixf(0.42, 0.34, bare), 0.75, soot)
    metal = nb.mixf(0.1, 0.75, bare)
    bump = nb.new('ShaderNodeBump'); bump.invert = True; bump.inputs['Strength'].default_value = 0.8; bump.inputs['Distance'].default_value = 0.0006
    nb.link(sm, bump.inputs['Height'])
    principled(nb, col, rough, metal, bump.outputs['Normal'])


def accent_source(mat):
    nb = Nodes(mat); pos = coords(nb)
    sep = nb.new('ShaderNodeSeparateXYZ'); nb.link(pos, sep.inputs[0])
    chips = nb.ramp(nb.noise(pos, 220.0, 3.0), 0.68, 0.72)
    # scuffs on the nose: noise stretched across the axis, only ahead of the nose's start
    st = nb.new('ShaderNodeMapping'); nb.link(pos, st.inputs['Vector']); st.inputs['Scale'].default_value = (1.0, 12.0, 1.0)
    scuff = nb.math('MULTIPLY', nb.ramp(nb.noise(st.outputs[0], 90.0, 3.0), 0.60, 0.66), nb.ramp(nb.math('MULTIPLY', sep.outputs['Y'], -1.0), 0.11, 0.15))
    col = nb.mix((0.80, 0.79, 0.77, 1), (0.30, 0.29, 0.28, 1), nb.math('MAXIMUM', chips, nb.math('MULTIPLY', scuff, 0.7), clamp=True))
    principled(nb, col, nb.mixf(0.45, 0.62, scuff), nb.mixf(0.05, 0.5, chips))


def metal_source(mat):
    nb = Nodes(mat); pos = coords(nb)
    sep = nb.new('ShaderNodeSeparateXYZ'); nb.link(pos, sep.inputs[0])
    soot = nb.ramp(sep.outputs['Y'], 0.205, 0.224)
    col = nb.mix(nb.mix((0.15, 0.15, 0.17, 1), (0.22, 0.22, 0.24, 1), nb.noise(pos, 120.0)), (0.02, 0.018, 0.017, 1), soot)
    principled(nb, col, nb.mixf(0.38, 0.8, soot), nb.mixf(0.85, 0.3, soot))


def port_source(mat):
    nb = Nodes(mat)
    principled(nb, (0.02, 0.025, 0.04, 1), 0.08, 0.0)


# ---------------------------------------------------------------- the atlas
def unwrap(objs):
    bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
    for o in objs:
        activate(o)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002)
        bpy.ops.object.mode_set(mode='OBJECT')
    # the badger is what the camera looks at: twice the rocket's texels; a tuft or a rivet (marked `small` by the
    # geometry nodes that made it) needs only a few, the eyes, teeth and claws a little less than the fur
    for o in objs:
        me = o.data
        small = me.attributes.get('small'); part = me.attributes.get('part')
        k = 2.0 if o.name == 'badger' else 1.0
        uv = me.uv_layers.active.data
        for li, lp in enumerate(me.loops):
            f = k
            if small is not None and small.data[lp.vertex_index].value > 0.5: f = 0.12
            elif part is not None and part.data[lp.vertex_index].value > 0.5: f = k * 0.6
            uv[li].uv = uv[li].uv * f
    activate(objs[0])
    for o in objs[1:]: o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=PACK_MARGIN, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def image(name, colour=True, fill=(0, 0, 0, 1), size=None):
    if bpy.data.images.get(name): bpy.data.images.remove(bpy.data.images[name])
    size = size or (TEX if colour else TEX_DATA)
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=not colour)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    im.generated_color = fill
    return im


def target(mat, im):
    """the image node the bake writes into: the material's active node"""
    nt = mat.node_tree
    n = nt.nodes.get('bake') or nt.nodes.new('ShaderNodeTexImage')
    n.name = 'bake'; n.image = im
    nt.nodes.active = n


def bake_margin(im):
    """the bake's margin in pixels: under half the gap pack_islands leaves at this image's size, so one object's margin
    never paints over another's islands (review 2: 8 px at 512 put the rocket's metal on 10 % of the badger's texels)"""
    return max(1, int(PACK_MARGIN * im.size[0] * 0.4))


def bake(kind, objs, im, mats, **kw):
    for m in mats: target(m, im)
    activate(objs[0])
    for o in objs[1:]: o.select_set(True)
    bpy.ops.object.bake(type=kind, margin=bake_margin(im), use_clear=False, **kw)


def pixels(im):
    a = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32); im.pixels.foreach_get(a)
    return a.reshape(-1, 4)


def gltf_output_group():
    """the glTF exporter's own output group: its Occlusion input becomes the material's occlusion texture"""
    g = bpy.data.node_groups.get('glTF Material Output') or node_group('glTF Material Output', 'ShaderNodeTree')
    if not g.interface.items_tree:
        g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    return g


def final_material(mat, col, orm, nrm):
    mat.node_tree.nodes.clear()
    nb = Nodes(mat)
    uv = nb.new('ShaderNodeUVMap', uv_map='UVMap')
    t_col = nb.new('ShaderNodeTexImage', image=col); t_orm = nb.new('ShaderNodeTexImage', image=orm); t_nrm = nb.new('ShaderNodeTexImage', image=nrm)
    for t in (t_col, t_orm, t_nrm): nb.link(uv.outputs[0], t.inputs['Vector'])
    sep = nb.new('ShaderNodeSeparateColor'); nb.link(t_orm.outputs['Color'], sep.inputs[0])
    nm = nb.new('ShaderNodeNormalMap', uv_map='UVMap'); nb.link(t_nrm.outputs['Color'], nm.inputs['Color'])
    p = nb.new('ShaderNodeBsdfPrincipled')
    nb.link(t_col.outputs['Color'], p.inputs['Base Color']); nb.link(sep.outputs['Green'], p.inputs['Roughness'])
    nb.link(sep.outputs['Blue'], p.inputs['Metallic']); nb.link(nm.outputs['Normal'], p.inputs['Normal'])
    g = nb.new('ShaderNodeGroup'); g.node_tree = gltf_output_group(); nb.link(sep.outputs['Red'], g.inputs['Occlusion'])
    glow(nb, p, mat.name, t_col)
    out = nb.new('ShaderNodeOutputMaterial'); nb.link(p.outputs[0], out.inputs['Surface'])


# The user's exception (26 Dec, "faint glow") to the brief's "nothing on the badger glows": the band and the hull glow
# as faintly as the code-built rider's (bandMat emissive 0.07, 0.07, 0.066; hullMat 0.05, 0.05, 0.055), so the band
# reads cold grey at 60 px under 44's dim night and amber rim. Nothing else glows. The hull's is a constant; the band
# is part of `fur`, so its glow is the colour map times a factor that brings the band's own colour (0.95 of BAND_MAX,
# linear) to the code's 0.07: the black fur then glows under 0.002, the grey paws about 0.04 (the code's paws are
# band material too). The eyes, the teeth and the claws are not `fur` in the file but `parts`, with the same maps and
# no glow (extra review: through the colour map the eye highlights glowed 0.15 and the teeth 0.13).
HULL_GLOW = (0.05, 0.05, 0.055)
BAND_GLOW = (0.07, 0.07, 0.066)
FUR_GLOW_FACTOR = tuple(round(g / (0.95 * c), 4) for g, c in zip(BAND_GLOW, BAND_MAX))


def glow(nb, p, name, t_col):
    if name == 'hull':
        nb.put(p.inputs['Emission Color'], HULL_GLOW + (1,)); p.inputs['Emission Strength'].default_value = 1.0
    elif name == 'fur':
        nb.link(nb.mix(t_col.outputs['Color'], FUR_GLOW_FACTOR + (1,), 1.0, blend='MULTIPLY'), p.inputs['Emission Color'])
        p.inputs['Emission Strength'].default_value = 1.0
    else:
        p.inputs['Emission Strength'].default_value = 0.0


def parts_material(lo, col, orm, nrm):
    """the eyes, the teeth and the claws (body.py's `part` attribute over 0) out of `fur` into `parts`: the same three
    maps, so they look the same, but no glow (only the band and the hull glow, the user's exception)"""
    m = fresh_material('parts'); final_material(m, col, orm, nrm)
    if 'parts' not in [s.name for s in lo.data.materials if s]: lo.data.materials.append(m)
    k = [s.name for s in lo.data.materials].index('parts')
    part = lo.data.attributes['part'].data
    n = 0
    for poly in lo.data.polygons:
        if all(part[v].value > 0.5 for v in poly.vertices): poly.material_index = k; n += 1
    log(f'surfaces: {n} faces of eyes, teeth and claws in `parts`')


def run():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 64
    if sc.world is None: sc.world = bpy.data.worlds.new('world')
    lo, rk, det = bpy.data.objects['badger'], bpy.data.objects['rocket'], bpy.data.objects['badger_detail']
    mats = {m: fresh_material(m) for m in MATS}
    det_mat = fresh_material('fur_detail')
    for o, names in ((lo, ['fur']), (det, None)):
        o.data.materials.clear()
        o.data.materials.append(mats['fur'] if names else det_mat)
    fur_source(mats['fur']); fur_source(det_mat, strands=True)
    hull_source(mats['hull']); accent_source(mats['accent']); metal_source(mats['metal']); port_source(mats['port'])
    for i, m in enumerate(rk.data.materials):
        assert m.name in MATS, m.name
    unwrap([lo, rk])
    col, nrm = image('badger_col', True), image('badger_nrm', False, (0.5, 0.5, 1.0, 1))
    rough, metal, ao = image('_rough', False, size=TEX_ORM), image('_metal', False, size=TEX_ORM), image('_ao', False, (1, 1, 1, 1), size=TEX_ORM)
    allm = list(mats.values())
    for o in (lo, rk, det): o.hide_render = False; o.hide_viewport = False
    det.hide_render = True
    log('baking colour, roughness, metal')
    sc.cycles.samples = 1
    def mode(v):
        for m in allm: m.node_tree.nodes['bake_mode'].outputs[0].default_value = v
    mode(0.0); bake('EMIT', [lo, rk], col, allm)
    mode(1.0); bake('EMIT', [lo, rk], metal, allm)
    bake('ROUGHNESS', [lo, rk], rough, allm)
    log('baking the shadow map (occlusion)')
    sc.cycles.samples = 96
    sc.world.light_settings.distance = 0.03
    bake('AO', [lo, rk], ao, allm)
    log('baking the normal maps')
    sc.cycles.samples = 4
    bake('NORMAL', [rk], nrm, allm, normal_space='TANGENT')
    det.hide_render = False
    target(mats['fur'], nrm)
    activate(lo); det.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    bpy.ops.object.bake(type='NORMAL', margin=bake_margin(nrm), use_clear=False, use_selected_to_active=True, cage_extrusion=0.0025,
                        max_ray_distance=0.006, normal_space='TANGENT')
    det.hide_render = True; det.hide_viewport = True
    # pack occlusion (softened: folds to about 0.4), roughness and metal into one image, glTF's order
    # an 8-bit image, so its PNG is 8 bits a channel (a float image saved as a 16-bit PNG: 3.2 MB)
    if bpy.data.images.get('badger_orm'): bpy.data.images.remove(bpy.data.images['badger_orm'])
    orm = bpy.data.images.new('badger_orm', TEX_ORM, TEX_ORM, alpha=False, float_buffer=False); orm.colorspace_settings.name = 'Non-Color'
    a, r, m = pixels(ao), pixels(rough), pixels(metal)
    o = np.stack([0.4 + 0.6 * a[:, 0], r[:, 0], m[:, 0], np.ones(len(a), np.float32)], axis=1)
    orm.pixels.foreach_set(o.ravel())
    for im in (rough, metal, ao): bpy.data.images.remove(im)
    tex = os.path.join(OUT_DIR, 'tex'); os.makedirs(tex, exist_ok=True)
    # the colour and the normal map as JPEG; the packed map as PNG, since JPEG's colour subsampling bled its three
    # independent channels into each other (review 1: metal 0 read 0.059); export.py keeps each image's format
    for im, fmt, ext in ((col, 'JPEG', 'jpg'), (orm, 'PNG', 'png'), (nrm, 'JPEG', 'jpg')):
        im.filepath_raw = os.path.join(tex, f'{im.name}.{ext}'); im.file_format = fmt
        im.save(quality=92); im.pack()
    for m in allm: final_material(m, col, orm, nrm)
    parts_material(lo, col, orm, nrm)
    bpy.data.materials.remove(det_mat)
    log('surfaces baked:', ', '.join(f'{im.name} {im.size[0]}px' for im in (col, orm, nrm)))


if __name__ == '__main__':
    run_alone(run)
