# 52 Falling Leaves, the forest's second step (after tools/blender/52-forest.py; plain Python, no Blender): haze from
# the mist pass, warm near the sun; a soft shoulder; the picture is stored at half its light, the scene doubles it.
#   python3 tools/blender/52-haze.py out/52/forest.exr experiments/assets/52/forest.jpg -1.17 0.52
#   (the last two: where the sun glows in the picture; needs numpy, OpenEXR, pillow)
import sys, OpenEXR, numpy as np; from PIL import Image
f = OpenEXR.File(sys.argv[1]); ch = {}
for p in f.parts:
    for k, c in p.channels.items(): ch[k] = c.pixels
print([(k, v.shape) for k, v in ch.items()][:8])
rgb = next(v for k, v in ch.items() if 'Combined' in k); rgb = np.maximum(rgb[..., :3].astype('f4'), 0); m = next(v for k, v in ch.items() if 'Mist' in k).astype('f4'); m = m[..., 0] if m.ndim == 3 else m
h, w = m.shape; y, x = np.mgrid[0:h, 0:w]; a = w / h; px = (x / w * 2 - 1) * a; py = 1 - y / h * 2; sx, sy = float(sys.argv[3]), float(sys.argv[4]); r = np.hypot(px - sx, py - sy)
g = np.exp(-(r / .42) ** 1.3)[..., None]; haze = np.array([.055, .050, .048]) * (1 - g) + np.array([1.05, .52, .19]) * g
k = np.clip(m, 0, 1)[..., None] ** .9 * .80; o = rgb * (1 - k) + haze * k + g ** 2.2 * np.array([.9, .45, .16]) * .5
o = o / (1 + o * .35); s = np.clip(o, 0, 1); s = np.where(s < .0031308, s * 12.92, 1.055 * s ** (1 / 2.4) - .055)
Image.fromarray((np.clip(s, 0, 1) * 255 + .5).astype('uint8')).save(sys.argv[2], quality=90)
