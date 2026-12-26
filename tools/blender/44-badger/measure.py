# 44 · the badger's baked maps, measured (#609 stage 1, reviews 1 and 2). Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/44-badger/measure.py
# Opens out/44-badger.blend (build.py first) and samples the colour map the file carries at every face corner's UV:
#   the mantle   the badger's fur corners (not eye, tooth, claw) whose sampled colour is a light grey (luminance over
#                0.25, saturation under 0.15): its median, 95th percentile and maximum in sRGB hex, against 44's band
#                #b4b0a6, which the brief says the bake is never lighter than
#   the metal    the rocket's `metal` corners: the median linear colour (it was 4-6x too dark when the colour came
#                from Cycles' diffuse-colour bake, which multiplies by 1 - metal)
#   the port     the normal map at the rocket's flat glass: faces tilted off flat (fur normals from a bake margin)
import bpy, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import BLEND, OUT_DIR

bpy.ops.wm.open_mainfile(filepath=BLEND)
# the JPEG the file carries, read back: an 8-bit sRGB image's pixels are its stored sRGB values, made linear here
im = bpy.data.images.load(os.path.join(OUT_DIR, 'tex', 'badger_col.jpg'), check_existing=False)
w, h = im.size
px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(h, w, 4)[:, :, :3]
px = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)


def corners(ob, keep):
    me = ob.data; uv = me.uv_layers.active.data; out = []
    for poly in me.polygons:
        if not keep(me, poly): continue
        for li in poly.loop_indices:
            u, v = uv[li].uv
            out.append(px[min(h - 1, max(0, int(v * h))), min(w - 1, max(0, int(u * w)))])
    return np.array(out)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * c ** (1 / 2.4) - 0.055)


def hexs(c):
    return '#' + ''.join(f'{int(round(v * 255)):02x}' for v in to_srgb(c))


bd = bpy.data.objects['badger']; part = bd.data.attributes['part']
fur = corners(bd, lambda me, p: all(part.data[me.loops[li].vertex_index].value == 0.0 for li in p.loop_indices))
s = to_srgb(fur); lum = s @ np.array([0.2126, 0.7152, 0.0722]); sat = s.max(1) - s.min(1)
mantle = fur[(lum > 0.25) & (sat < 0.15)]
lumm = to_srgb(mantle) @ np.array([0.2126, 0.7152, 0.0722]); order = np.argsort(lumm)
pick = lambda q: mantle[order[min(len(order) - 1, int(q * (len(order) - 1)))]]
print(f'MANTLE corners {len(mantle)}: median {hexs(pick(0.5))}, p95 {hexs(pick(0.95))}, max {hexs(pick(1.0))} (44\'s band #b4b0a6)')
rk = bpy.data.objects['rocket']
mi = [i for i, m in enumerate(rk.data.materials) if m.name == 'metal'][0]
metal = corners(rk, lambda me, p: p.material_index == mi)
print(f'METAL corners {len(metal)}: median linear colour {np.round(np.median(metal, 0), 3).tolist()}')

# the normal map at the rocket's `port` texels (flat glass, no bump): how many read a tilt over 0.2 off flat, which
# fur normals from the badger's bake margin would (review 2)
nim = bpy.data.images.load(os.path.join(OUT_DIR, 'tex', 'badger_nrm.jpg'), check_existing=False)
nw, nh = nim.size
npx = np.empty(nw * nh * 4, np.float32); nim.pixels.foreach_get(npx); npx = npx.reshape(nh, nw, 4)[:, :, :3]
pi = [i for i, m in enumerate(rk.data.materials) if m.name == 'port'][0]
uvl = rk.data.uv_layers.active.data; tilted = total = 0
for poly in rk.data.polygons:
    if poly.material_index != pi: continue
    u = sum(uvl[li].uv[0] for li in poly.loop_indices) / poly.loop_total; v = sum(uvl[li].uv[1] for li in poly.loop_indices) / poly.loop_total
    c = npx[min(nh - 1, int(v * nh)), min(nw - 1, int(u * nw))] * 2 - 1
    total += 1; tilted += float(np.hypot(c[0], c[1])) > 0.2
print(f'PORT faces {total}: {tilted} with a normal tilted over 0.2')
