# Six snow crystals, drawn from a few branch rules each, 512 px a cell, 3 x 2. R the ice, G its ridges (what glints).
# python flakes.py OUT.jpg
import sys, math, random, numpy as np; from PIL import Image, ImageDraw, ImageFilter
S, K = 512, 3; out = Image.new('RGB', (S * 3, S * 2))
def rotd(p, a): return (p[0] * math.cos(a) - p[1] * math.sin(a), p[0] * math.sin(a) + p[1] * math.cos(a))
def cell(kind):
    R = random.Random(kind * 7 + 5); ice, rid = Image.new('L', (S * K,) * 2), Image.new('L', (S * K,) * 2); A, B = ImageDraw.Draw(ice), ImageDraw.Draw(rid); C, U = S * K / 2, S * K * .455
    def seg(p, q, w0, w1, lum=150):   # along the arm (x), mirrored, six times
        for k in range(6):
            for m in (1, -1):
                P, Q = [rotd((x, y * m), k * math.pi / 3 + math.pi / 6) for x, y in (p, q)]; P, Q = [(C + U * x, C + U * y) for x, y in (P, Q)]; d = math.hypot(Q[0] - P[0], Q[1] - P[1]) + 1e-6; n = (-(Q[1] - P[1]) / d, (Q[0] - P[0]) / d)
                poly = lambda s: [(P[0] + n[0] * w0 * U * s, P[1] + n[1] * w0 * U * s), (Q[0] + n[0] * w1 * U * s, Q[1] + n[1] * w1 * U * s), (Q[0] - n[0] * w1 * U * s, Q[1] - n[1] * w1 * U * s), (P[0] - n[0] * w0 * U * s, P[1] - n[1] * w0 * U * s)]
                A.polygon(poly(1), fill=lum); B.polygon(poly(.30), fill=255)
    def hexa(r, lum, w=0, a0=0):
        p = [(C + U * r * math.cos(a0 + k * math.pi / 3), C + U * r * math.sin(a0 + k * math.pi / 3)) for k in range(6)]
        if lum: A.polygon(p, fill=lum)
        if w: B.line(p + p[:1], fill=230, width=int(w * U))
    def branch(u, L, w, sub=0): d = (math.cos(math.pi / 3), math.sin(math.pi / 3)); q = (u + d[0] * L, d[1] * L); seg((u, 0), q, w, w * .55, 185); [seg((u + d[0] * L * s, d[1] * L * s), (u + d[0] * L * s + L * .34 * (1.15 - s), d[1] * L * s), w * .7, w * .35, 170) for s in [(i + 1) / (sub + 1) for i in range(sub)]]
    if kind in (0, 1, 5):      # a fern-like star: many branches, longest in the middle
        seg((0, 0), (1, 0), .030, .012, 210); n = (7, 9, 6)[(0, 1, 5).index(kind)]
        for i in range(n): u = .20 + .72 * i / n; L = (.50 * math.sin(math.pi * min(1, (i + 1.2) / (n + .6))) ** .8 + .05) * (1, .72 + .3 * (i % 2), .9)[(0, 1, 5).index(kind)] * min(1, (u * .62) / .42); branch(u, L, .019, 3 if L > .25 else 1 if L > .14 else 0)
        hexa(.17, 200, .014); hexa(.09, 235, .012, math.pi / 6)
    elif kind == 2:            # a plate with arms and plates at the tips
        hexa(.36, 120, .016, math.pi / 6); hexa(.24, 160, .014, math.pi / 6); hexa(.12, 215, .012); seg((0, 0), (.80, 0), .030, .024, 215); branch(.50, .20, .022); branch(.64, .15, .02)
        seg((.72, 0), (.86, 0), .03, .13, 190); seg((.86, 0), (.99, 0), .13, .02, 190)
    elif kind == 3:            # a star with broad arms
        for w, l in ((.115, 120), (.07, 175), (.03, 230)): seg((.05, 0), (.62, 0), w * .6, w, l); seg((.62, 0), (1, 0), w, .008, l)
        hexa(.24, 190, .016); hexa(.13, 230, .012, math.pi / 6); branch(.30, .22, .018); branch(.44, .13, .015)
    else:                      # few long branches, forked ends
        seg((0, 0), (1, 0), .026, .014, 215); branch(.34, .32, .022, 2); branch(.60, .27, .020, 1); branch(.80, .15, .016); hexa(.22, 150, .015, math.pi / 6); hexa(.11, 225, .012)
    f = lambda im: im.filter(ImageFilter.GaussianBlur(2.2)).resize((S, S), Image.LANCZOS); a, b = np.asarray(f(ice)).astype('f4') / 255, np.asarray(f(rid)).astype('f4') / 255
    return Image.fromarray((np.clip(np.stack([np.maximum(a, b * .9), b * a, a], -1), 0, 1) * 255).astype('uint8'))
for k in range(6): out.paste(cell(k), (S * (k % 3), S * (k // 3)))
out.save(sys.argv[1], quality=86, subsampling=0)
