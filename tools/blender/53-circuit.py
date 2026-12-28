# 53 Cyber Leaves: the circuit atlas for the leaves (plain Python, no Blender). The outlines are 52's own, read from
# tools/blender/52-leaves.py (its SPEC), so the atlas fits 52's models (experiments/assets/52/leaves.json, shared).
#   python3 tools/blender/53-circuit.py tools/blender/52-leaves.py experiments/assets/53/circuit.jpg   (numpy, scipy, pillow)
#   seed 5; 5 tiles of 512, 2560x512
# The circuit atlas for the cyber leaves: the outlines and models are 52-leaves.py's own, the veins become printed traces.
# R the traces, G how far along from the stem (light runs by it), B how deep inside the outline (0 at the edge).
# python 53-circuit.py ../52-falling-leaves/52-leaves.py OUT.jpg
import sys, math, random, numpy as np
from PIL import Image, ImageDraw, ImageFilter; from scipy.ndimage import distance_transform_edt, maximum_filter
src = open(sys.argv[1]).read(); env = {'math': math, 'S': math.sin, 'P': math.pi}; exec(src[src.index('def pinnate'):src.index('def act')], env); SPEC = env['SPEC']
R = random.Random(5); T = 1024; tiles = []
for s in SPEC:
    ring = s['half'] + [(-x, y) for x, y in reversed(s['half'])]; px = lambda p: ((p[0] + .5) * T, (.5 - p[1]) * T)
    m = Image.new('L', (T, T)); ImageDraw.Draw(m).polygon([px(p) for p in ring], fill=255); inside = np.asarray(m) > 127; dist = distance_transform_edt(inside) / T
    ok = lambda p, d=.018: 0 <= int(px(p)[1]) < T and 0 <= int(px(p)[0]) < T and dist[int(px(p)[1]), int(px(p)[0])] > d
    L = Image.new('L', (T, T)); G = Image.new('L', (T, T)); dl, dg = ImageDraw.Draw(L), ImageDraw.Draw(G); used = np.zeros((T, T), bool)
    def seg(a, b, w, k, ga, gb):
        n = max(1, int(math.dist(a, b) * 60))
        for i in range(n):
            p, q = [(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u) for u in (i / n, (i + 1) / n)]; dg.line([px(p), px(q)], fill=int(255 * min(1, ga + (gb - ga) * i / n)), width=int((w + .02) * T))
        dl.line([px(a), px(b)], fill=k, width=max(2, int(w * T))); r = w * T / 2
        for p in (a, b): x, y = px(p); dl.ellipse([x - r, y - r, x + r, y + r], fill=k)
    def pad(p, r, k=255): x, y = px(p); r *= T; dl.ellipse([x - r, y - r, x + r, y + r], fill=k); q = r * .45; dl.ellipse([x - q, y - q, x + q, y + q], fill=0)
    fan = s['n'] == 'ginkgo'; y0 = -.12 if fan else -.3 if s['n'] != 'maple' else -.2; top = max(y for x, y in s['half']) - .05
    seg((0, -.5), (0, y0), .015, 255, 0, .15)
    if fan:
        for j in range(-6, 7):       # straight rays that step sideways once, like a bus of traces
            a = j / 6 * 1.12; r1, r2 = .13 + .03 * (j % 3), .46 - .05 * (j % 2); b = a + (.07 if j % 2 else -.07); f = lambda r, t: (r * math.sin(t), y0 + r * math.cos(t)); seg(f(0, 0), f(r1, a), .008, 255, .15, .35); e = f(r2, b)
            while not ok(e, .03) and r2 > .2: r2 -= .01; e = f(r2, b)
            seg(f(r1, a), f(r2 - .06, b), .008, 255, .35, .85); seg(f(r2 - .06, b), e, .008, 255, .85, .95); pad(e, .014)
    else:
        seg((0, y0), (0, top), .012, 255, .15, .95); pad((0, top), .016); n = 9 if s['n'] != 'maple' else 8; ys = [y0 + .04 + (top - y0 - .12) * i / n for i in range(n)]
        for i, y in enumerate(ys):
            for sg in (1, -1):
                p = (0, y + (.022 if sg < 0 else 0)); g = .15 + .8 * (p[1] - y0) / (top - y0); d = .05 + .035 * (i % 3); q = (sg * d, p[1] + d)      # 45 degrees out, then along or straight up
                if not ok(q): continue
                seg(p, q, .0085, 230, g, g + .1); e = q; flat = i % 2 == 0; k = 0
                while ok((e[0] + sg * .01 * flat, e[1] + .01 * (not flat)), .032) and k < 40: e = (e[0] + sg * .01 * flat, e[1] + .01 * (not flat)); k += 1; 
                if k > 24 and flat: e2 = (e[0] - sg * .05, e[1]); seg(q, e2, .0085, 230, g + .1, g + .3); e3 = (e2[0] + sg * .035, e2[1] + .035); (ok(e3, .02) and (seg(e2, e3, .0085, 230, g + .3, g + .35), pad(e3, .0135)))
                else: e = e if flat or k < 14 else (q[0], q[1] + .01 * 14); seg(q, e, .0085, 230, g + .1, g + .1 + .012 * k); pad(e, .0135)
        if s['n'] == 'maple':
            for sg in (1, -1):
                for a, r in ((.94, .47), (1.38, .27)):
                    f = lambda u, o=0: (sg * (u * math.sin(a) + o * math.cos(a)), y0 + u * math.cos(a) - o * math.sin(a)); seg((0, y0), f(r), .010, 255, .15, .9); pad(f(r), .014)
                    for u in (.16, .25, .34):
                        for o in (.05, -.05):
                            if u < r - .04 and ok(f(u + .04, o), .02): seg(f(u), f(u + .04, o), .007, 220, .15 + u * 1.6, .3 + u * 1.6); pad(f(u + .04, o), .011)
    line = np.asarray(L).astype('f4') / 255 * inside; g = np.asarray(G.filter(ImageFilter.GaussianBlur(3))).astype('f4') / 255; g = np.where(np.asarray(G) > 0, g, .5)
    tiles.append(np.stack([line, g, np.clip(dist / .10, 0, 1)], -1))
im = Image.fromarray((np.concatenate(tiles, 1) * 255).astype('uint8')).resize((2560, 512), Image.LANCZOS); im.save(sys.argv[2], quality=92, subsampling=0)
