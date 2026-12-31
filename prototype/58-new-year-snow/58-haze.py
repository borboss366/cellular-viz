# Haze and the wide glow of lamps in snowy air. python comp.py DIR OUTDIR -> night.jpg warm.jpg fairy.jpg, fire.jpg
# (R the light of fireworks on the town, G where the sky is). Pictures are light * gain, stored as sRGB.
import sys, OpenEXR, numpy as np; from PIL import Image; from scipy.ndimage import gaussian_filter
D, OUT = sys.argv[1:3]
def read(p):
    ch = {k: c.pixels for q in OpenEXR.File(f'{D}/{p}.exr').parts for k, c in q.channels.items()}; m = next(v for k, v in ch.items() if 'Mist' in k)
    return np.maximum(next(v for k, v in ch.items() if 'Combined' in k)[..., :3].astype('f4'), 0), (m[..., 0] if m.ndim == 3 else m).astype('f4')
enc = lambda c: (np.clip(np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055), 0, 1) * 255 + .5).astype('uint8')
blur = lambda c, s: np.stack([gaussian_filter(c[..., j], s, mode='nearest', truncate=3) for j in range(3)], -1)
_, m = read('mask'); sky = np.clip((m - .45) / .5, 0, 1); far = np.clip(m / .45, 0, 1); k = (1 - np.exp(-np.clip(m, 0, .45) * 6.0))[..., None] * (1 - sky[..., None])
G = {'night': .85, 'warm': .62, 'fairy': .8, 'fire': 1.}
for p in sys.argv[3].split(',') if len(sys.argv) > 3 else G:
    c, _ = read(p); H = c.shape[0]; s = np.minimum(c, 5.); air = np.array([.055, .075, .165], 'f4') if p == 'night' else np.zeros(3, 'f4')
    o = c * (1 - .75 * k) + air * k * .8
    if p in ('warm', 'fairy'): o = o + blur(s, H * .010) * .10 + blur(s, H * .045) * (.05 + .16 * k) + blur(s, H * .13) * .05
    o = o * G[p]; t = o.max(-1, keepdims=True) + 1e-6; q = np.where(t > .5, .5 + .5 * (1 - np.exp(-(t - .5) / .5)), t); o = o * q / t * .85 + .15 * np.minimum(o, 1); print(p, o.mean(), c.max(), np.percentile(o, (50, 90, 99)))
    if p == 'fire': g = o.mean(-1) * (1 - sky); Image.fromarray(np.stack([enc(g), (sky * 255).astype('uint8'), enc(g)], -1)).save(f'{OUT}/fire.jpg', quality=88, subsampling=0)
    else: Image.fromarray(enc(o)).save(f'{OUT}/{p}.jpg', quality=88)
