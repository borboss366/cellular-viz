# 53 Cyber Leaves, the street's second step (after tools/blender/53-street.py; plain Python, no Blender): distance fades
# each light's picture into that light's colour, blurred wide, as neon does in rain; a soft shoulder; wet.jpg at 960x540.
#   python3 tools/blender/53-haze.py out/53 experiments/assets/53 GAIN   (needs numpy, scipy, OpenEXR, pillow)
#   GAIN: the light's scale before the shoulder; the committed pictures are the prototype's bake, unchanged
# The haze: distance fades each light's picture into the colour of that light, blurred wide, as neon does in rain.
# python 53-haze.py DIR OUTDIR GAIN  -> pink.jpg cyan.jpg warm.jpg (square-root-ish sRGB of light * GAIN) and wet.jpg
import sys, OpenEXR, numpy as np; from PIL import Image; from scipy.ndimage import gaussian_filter, zoom
D, OUT, G = sys.argv[1], sys.argv[2], float(sys.argv[3])
def read(p):
    ch = {k: c.pixels for q in OpenEXR.File(f'{D}/{p}.exr').parts for k, c in q.channels.items()}
    m = next(v for k, v in ch.items() if 'Mist' in k); return np.maximum(next(v for k, v in ch.items() if 'Combined' in k)[..., :3].astype('f4'), 0), (m[..., 0] if m.ndim == 3 else m).astype('f4')
enc = lambda c: (np.clip(np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055), 0, 1) * 255 + .5).astype('uint8')
def blur(c, s, k=4):
    h, w = c.shape[:2]; h -= h % k; w -= w % k; a = c[:h, :w].reshape(h // k, k, w // k, k, 3).mean((1, 3)); a = gaussian_filter(a, (s / k, s / k, 0), mode='nearest'); i = Image.new('RGB', (1, 1))
    return np.stack([np.asarray(Image.fromarray(a[..., j]).resize((c.shape[1], c.shape[0]), Image.BICUBIC)) for j in range(3)], -1)
for p in ('pink', 'cyan', 'warm'):
    c, m = read(p); H = c.shape[0]; m = np.clip(m, 0, 1)[..., None]; s = np.minimum(c, 6.)
    veil = .55 * blur(s, H * .10, 8) + .45 * blur(s, H * .035); air = {'pink': (.050, .010, .034), 'cyan': (.006, .034, .052), 'warm': (.010, .012, .022)}[p]
    k = 1 - np.exp(-m * 2.1); o = c * (1 - .72 * k) + veil * (.05 + .36 * k) + np.array(air, 'f4') * k * .55 + .12 * blur(s, H * .008, 2)
    o = o * G; o = np.where(o > .5, .5 + .5 * (1 - np.exp(-(o - .5) / .5)), o); print(p, o.mean(), c.max()); Image.fromarray(enc(o)).save(f'{OUT}/{p}.jpg', quality=88)
try: Image.fromarray((np.clip(read('wet')[0][..., 0], 0, 1) * 255).astype('uint8')).resize((960, 540), Image.BOX).save(f'{OUT}/wet.jpg', quality=88)
except Exception as e: print('no wet', e)
