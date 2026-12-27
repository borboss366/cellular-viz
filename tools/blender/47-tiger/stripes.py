# 47 · the tiger's coat (#609 stage 1): one node material, `tiger_coat`, on tiger_drop and tiger_look. Made with
# Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/stripes.py   (this part alone; tiger.py first)
#
# Nothing is painted by hand. The coat is worked out on the body's own coordinates (the tiger's units: x ahead, z up):
#   stripes on the body: bands across the body (so they wrap round it), warped by noise and by the height, wide at the
#   spine and thinning towards the belly, broken on the flanks by a second noise; bold, about five to a unit;
#   rings on the tail (the bands follow its arc: down the hanging part, along the top), its tip black;
#   bands on the legs, the paws plain;
#   the pale belly and chest, the cream muzzle and chin, the white cheek ruff and the white spot over each eye, the
#   black backs of the ears with a white spot each, a few thin marks on the brow and the cheeks (the face's stripes
#   thin out);
#   the eyes amber with a round black pupil and a wet highlight (a clear coat), the nose dark.
# The places on the head come from the object (tiger.py stores them as custom properties: the head's centre and its
# forward axis, the cheeks, the ears' backs, the chin), read by the Attribute node's object mode.
# The light: the tiger's colour is mostly its own painted colour (an emission), darkened in its folds by Cycles'
# ambient occlusion, with the moon on top as a rim (the brief, section 8: a real night light turns orange to brown).
# The lie of the fur is a bump from stretched noise. For stage 2 all of this is baked to maps; stage 1 renders it live.
import bpy, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import PAL, log, material, run_alone, Nodes

DARK = (0.004, 0.003, 0.003, 1.0)
WHITE = (0.82, 0.8, 0.74, 1.0)
NOSE = (0.06, 0.025, 0.025, 1.0)


def coat():
    m = material('tiger_coat'); n = Nodes(m.node_tree)
    out = n.new('ShaderNodeOutputMaterial')
    tc = n.new('ShaderNodeTexCoord'); P = tc.outputs['Object']
    x, y, z = n.xyz(P)
    part = n.new('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name='part').outputs['Fac']

    def obj(name):
        return n.new('ShaderNodeAttribute', attribute_type='OBJECT', attribute_name=name).outputs['Vector']

    def near(p, r):
        """1 at p, 0 at r away"""
        return n.op('SUBTRACT', 1.0, n.op('DIVIDE', n.vop('DISTANCE', P, p), r), clamp=True)

    def step(v, edge, soft=0.02):
        """0 below edge, 1 above, over 2 soft (edge a number or a socket)"""
        if isinstance(edge, (int, float)):
            return n.maprange(v, edge - soft, edge + soft)
        return n.op('MULTIPLY_ADD', n.op('SUBTRACT', v, edge), 0.5 / soft, 0.5, clamp=True)

    head = obj('head_c'); fwd = obj('head_fwd')
    hv = n.vop('SUBTRACT', P, head)
    hf = n.vop('DOT_PRODUCT', hv, fwd)                     # ahead along the head
    hx, hy, hz = n.xyz(hv)
    side = n.vop('CROSS_PRODUCT', (0.0, 0.0, 1.0), fwd)
    hs = n.op('ABSOLUTE', n.vop('DOT_PRODUCT', hv, side))  # out to either side
    in_head = n.op('SUBTRACT', 1.0, step(n.vop('LENGTH', hv), 0.62, 0.05))

    # ---- the body's stripes: s = 5 x + warp; a band where |fract(s) - 1/2| is under its width
    warp = n.new('ShaderNodeTexNoise', noise_dimensions='3D')
    warp.inputs['Scale'].default_value = 1.6; warp.inputs['Detail'].default_value = 2.0
    n.L(P, warp.inputs['Vector'])
    s = n.op('ADD', n.op('MULTIPLY', x, 5.0), n.op('MULTIPLY', n.op('SUBTRACT', warp.outputs['Fac'], 0.5), 1.6))
    s = n.op('ADD', s, n.op('MULTIPLY', n.op('SINE', n.op('ADD', n.op('MULTIPLY', z, 6.5), n.op('MULTIPLY', x, 1.7))), 0.45))
    k = n.op('MULTIPLY', n.op('ABSOLUTE', n.op('SUBTRACT', n.op('FRACT', s), 0.5)), 2.0)
    # wide at the spine, none on the belly; each stripe its own width (a hash of its index); broken on the flanks
    width = n.op('MULTIPLY', n.maprange(z, 0.62, 1.2, 0.0, 0.62), n.op('ADD', 0.8, n.op('MULTIPLY', n.op('SINE', n.op('MULTIPLY', n.op('FLOOR', s), 2.3)), 0.35)))
    brk = n.new('ShaderNodeTexNoise', noise_dimensions='3D'); brk.inputs['Scale'].default_value = 4.0; n.L(P, brk.inputs['Vector'])
    width = n.op('MULTIPLY', width, n.maprange(brk.outputs['Fac'], 0.32, 0.45, 0.25, 1.0))
    body_stripe = n.op('SUBTRACT', 1.0, step(k, width, 0.04))
    body_zone = n.op('MULTIPLY', n.maprange(x, -0.98, -0.9), n.maprange(x, 0.95, 0.85))
    body_stripe = n.op('MULTIPLY', n.op('MULTIPLY', body_stripe, body_zone), n.op('SUBTRACT', 1.0, in_head))

    # ---- the tail: rings along its arc (down the hanging part, along the top), the tip black
    tail_zone = n.maprange(x, -0.9, -1.0)
    arc = n.op('ADD', n.op('MULTIPLY', n.op('SUBTRACT', 1.1, z), 1.0), n.op('MULTIPLY', n.op('ABSOLUTE', n.op('ADD', x, 0.9)), 0.6))
    tk = n.op('MULTIPLY', n.op('ABSOLUTE', n.op('SUBTRACT', n.op('FRACT', n.op('MULTIPLY', arc, 6.0)), 0.5)), 2.0)
    tail_stripe = n.op('MAXIMUM', n.op('SUBTRACT', 1.0, step(tk, 0.42, 0.05)), n.maprange(z, 0.3, 0.24))
    tail_stripe = n.op('MULTIPLY', tail_stripe, tail_zone)

    # ---- the legs: bands, the paws plain
    leg_zone = n.op('MULTIPLY', n.maprange(z, 0.62, 0.55), n.op('SUBTRACT', 1.0, tail_zone))
    lk = n.op('MULTIPLY', n.op('ABSOLUTE', n.op('SUBTRACT', n.op('FRACT', n.op('ADD', n.op('MULTIPLY', z, 4.2), n.op('MULTIPLY', x, 0.8))), 0.5)), 2.0)
    leg_stripe = n.op('MULTIPLY', n.op('MULTIPLY', n.op('SUBTRACT', 1.0, step(lk, 0.3, 0.05)), leg_zone), n.maprange(z, 0.16, 0.24))

    # ---- the face: thin marks on the brow (bands across, above the eyes) and two on each cheek
    brow = n.op('MULTIPLY', n.maprange(hz, 0.12, 0.18), n.maprange(hf, 0.25, 0.1))
    bk = n.op('MULTIPLY', n.op('ABSOLUTE', n.op('SUBTRACT', n.op('FRACT', n.op('MULTIPLY', hs, 9.0)), 0.5)), 2.0)
    brow_stripe = n.op('MULTIPLY', n.op('SUBTRACT', 1.0, step(bk, 0.22, 0.05)), brow)
    cheek = n.op('MULTIPLY', n.op('MULTIPLY', n.maprange(hs, 0.22, 0.28), n.maprange(hf, 0.12, -0.02)), n.maprange(hz, 0.08, 0.0))
    ck = n.op('MULTIPLY', n.op('ABSOLUTE', n.op('SUBTRACT', n.op('FRACT', n.op('ADD', n.op('MULTIPLY', hz, 9.0), n.op('MULTIPLY', hf, 3.0))), 0.5)), 2.0)
    cheek_stripe = n.op('MULTIPLY', n.op('SUBTRACT', 1.0, step(ck, 0.25, 0.05)), cheek)
    face_stripe = n.op('MULTIPLY', n.op('MAXIMUM', brow_stripe, cheek_stripe), in_head)

    stripe = n.op('MAXIMUM', n.op('MAXIMUM', body_stripe, tail_stripe), n.op('MAXIMUM', leg_stripe, face_stripe))

    # ---- the pale parts: belly and chest cream; muzzle and chin cream; cheek ruff and the spots over the eyes white
    belly = n.op('MULTIPLY', n.maprange(z, 0.8, 0.7), n.op('MULTIPLY', n.maprange(x, -0.85, -0.75), n.maprange(x, 1.0, 0.9)))
    belly = n.op('MULTIPLY', belly, n.maprange(z, 0.45, 0.55))
    muzzle = n.op('MULTIPLY', n.maprange(hf, 0.25, 0.35), n.maprange(hz, 0.02, -0.04))
    chin = near(obj('chin'), 0.16)
    cream = n.op('MAXIMUM', n.op('MAXIMUM', belly, n.op('MULTIPLY', muzzle, in_head)), chin)
    ruff = n.op('MAXIMUM', near(obj('cheek_r'), 0.3), near(obj('cheek_l'), 0.3))
    ruff = n.op('MULTIPLY', step(ruff, 0.25, 0.04), n.maprange(hz, 0.02, -0.04))
    # the spots over the eyes: up 0.07 (the user, 28 Dec: "let them move up") so the 1.5x eyes no longer reach them
    over_eye = n.op('MULTIPLY', n.op('MULTIPLY', n.maprange(hz, 0.19, 0.22), n.maprange(hz, 0.29, 0.26)), n.op('MULTIPLY', n.maprange(hf, 0.18, 0.24), n.maprange(hs, 0.08, 0.12)))
    white = n.op('MAXIMUM', ruff, n.op('MULTIPLY', over_eye, in_head))
    # the ears: black at the back, a white spot in the middle of each
    ears = n.op('MAXIMUM', near(obj('ear_r'), 0.16), near(obj('ear_l'), 0.16))
    ear_back = n.op('MULTIPLY', step(ears, 0.01, 0.01), n.maprange(hf, -0.1, -0.16))
    ear_spot = n.op('MULTIPLY', step(ears, 0.6, 0.05), ear_back)

    col = PAL['orange']
    col = n.mix(cream, col, PAL['cream'])
    col = n.mix(white, col, WHITE)
    col = n.mix(n.op('MAXIMUM', stripe, ear_back), col, DARK)
    col = n.mix(ear_spot, col, WHITE)

    # ---- the eyes: amber, a round black pupil; the nose dark
    edir = n.new('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name='eye_dir').outputs['Vector']
    # each eye's own frame is stored per vertex (tiger.py): its +z, the sphere's pole, points out of the head
    pole = n.xyz(edir)[2]
    eye_col = n.mix(step(pole, 0.93, 0.01), PAL['amber'], DARK)
    is_eye = step(part, 0.5, 0.01); is_nose = step(part, 1.5, 0.01)
    col = n.mix(is_eye, col, eye_col)
    col = n.mix(is_nose, col, NOSE)

    # ---- the light: own colour, darkened in folds; the moon as a rim; the eyes wet
    ao = n.new('ShaderNodeAmbientOcclusion', samples=8); ao.inputs['Distance'].default_value = 0.25
    shade = n.maprange(ao.outputs['AO'], 0.0, 1.0, 0.45, 1.0)
    paint = n.new('ShaderNodeEmission'); n.L(n.mix(shade, (0, 0, 0, 1), col, blend='MIX'), paint.inputs['Color'])
    paint.inputs['Strength'].default_value = 0.78
    fur = n.new('ShaderNodeTexNoise', noise_dimensions='3D'); fur.inputs['Scale'].default_value = 60.0; fur.inputs['Detail'].default_value = 3.0
    stretch = n.new('ShaderNodeMapping'); stretch.inputs['Scale'].default_value = (0.25, 1.0, 1.0); n.L(P, stretch.inputs['Vector'])
    n.L(stretch.outputs[0], fur.inputs['Vector'])
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.25; bump.inputs['Distance'].default_value = 0.01
    n.L(fur.outputs['Fac'], bump.inputs['Height'])
    lit = n.new('ShaderNodeBsdfPrincipled')
    n.L(col, lit.inputs['Base Color']); lit.inputs['Roughness'].default_value = 0.75
    n.L(bump.outputs['Normal'], lit.inputs['Normal'])
    n.L(n.op('MULTIPLY', is_eye, 1.0), lit.inputs['Coat Weight']); lit.inputs['Coat Roughness'].default_value = 0.03
    add = n.new('ShaderNodeAddShader'); n.L(paint.outputs[0], add.inputs[0]); n.L(lit.outputs[0], add.inputs[1])
    n.L(add.outputs[0], out.inputs['Surface'])
    return m


def dress(ob, m):
    """the coat on one of tiger.py's bodies, with the head's places it reads (stage 2a's model.py dresses its own)"""
    h = ob['head']
    # tiger.py's points: head centre, cheeks r/l, ears' backs r/l, chin
    for key, i in (('head_c', 0), ('cheek_r', 1), ('cheek_l', 2), ('ear_r', 3), ('ear_l', 4), ('chin', 5)):
        ob[key] = list(h[i])
    ob.data.materials.clear(); ob.data.materials.append(m)


def run():
    m = coat()
    for name in ('tiger_drop', 'tiger_look'):
        dress(bpy.data.objects[name], m)   # tiger.py builds both: a missing one is an error
    log('stripes: tiger_coat on the tigers')


if __name__ == '__main__':
    run_alone(run)
