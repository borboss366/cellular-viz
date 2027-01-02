#!/usr/bin/env python3
"""Details of one joints file: timeline, bands, jitter, dropouts.  deep.py <file>"""
import sys, math, datetime as dt, numpy as np, analyse as A
names, fr, bad = A.load(sys.argv[1]); t0 = fr[0][0]
T = np.array([f[0] - t0 for f in fr]); print("start", dt.datetime.fromtimestamp(t0), "end", dt.datetime.fromtimestamp(fr[-1][0]), len(fr), "max step ms", 1000 * np.diff(T).max())
P = [next((p for p in f[2] if p.number > 0 and p.j), None) for f in fr]
print("pictures with >1 record (weak included):", sum(len(f[2]) > 1 for f in fr), " weak only:", sum(bool(f[2]) and P[i] is None for i, f in enumerate(fr)))
mm = np.array([p.mm or np.nan if p else np.nan for p in P]); k = np.array([len(p.j) if p else 0 for p in P])
print("\nsec  dist  joints min/med  x y  number")
for s in range(int(T[-1]) + 1):
    i = [j for j in np.where((T >= s) & (T < s + 1))[0] if P[j]]
    if i: print(f"{s:3d} {np.nanmedian(mm[i])/1000:5.2f} {min(k[i]):3d}/{np.median(k[i]):.0f} {np.median([P[j].centre[0] for j in i]):5.0f}{np.median([P[j].centre[1] for j in i]):5.0f} {sorted({P[j].number for j in i})} n={len(i)}")
    else: print(f"{s:3d}   -")
B = [0, 2000, 2500, 3000, 3500, 1e9]; L = ["<2", "2-2.5", "2.5-3", "3-3.5", ">3.5"]
idx = [np.where((mm >= a) & (mm < b))[0] for a, b in zip(B, B[1:])]
print("\nbands", {l: (len(i), round(len(i) / 30, 1), float(np.median(k[i])) if len(i) else None, round(float(np.mean(k[i] == 19)), 2) if len(i) else None) for l, i in zip(L, idx)}, "max", np.nanmax(mm), "no mm", int(sum(P[i] is not None and np.isnan(mm[i]) for i in range(len(P)))))
for n in names: print(f"{n:15}" + "".join(f"{100*np.mean([n in P[j].j for j in i]):7.0f}" if len(i) else "      -" for i in idx))
N = len(fr); raw = {n: np.full((N, 3), np.nan) for n in names}
for i, p in enumerate(P):
    if p and p.mm:
        for n, (x, y, z) in p.j.items(): raw[n][i] = (x * p.mm / 1000 / A.FOCAL * 100, y * p.mm / 1000 / A.FOCAL * 100, z / 10 if z else np.nan)
# cm. x,y use the joint's pixels at a smoothed body distance, so that depth noise does not enter
sm = np.array([np.nanmedian(mm[max(0, i - 7):i + 8]) if P[i] else np.nan for i in range(N)])
print("\njitter, cm, 0.5 s windows starting >=", 0, " slow = under 20 cm/s; residual to a straight line")
main = (mm >= 2000)
print("joint            windows  xy_rms med/p90  worst-in-window med/p90  depth_rms med/p90  step px med | found% depth% (of pictures >=2 m) | longest dropout")
for n in ["left wrist", "right wrist", "left elbow", "right elbow", "left ankle", "right ankle", "left knee", "right knee", "neck"]:
    w = []; dz = []; worst = []
    for s in range(0, N - 15, 5):
        q = slice(s, s + 15); ok = main[q].all()
        if not ok: continue
        px = np.array([P[i].j.get(n, (np.nan,) * 2)[:2] for i in range(s, s + 15)], float)
        if np.isnan(px).any(): continue
        m = px * np.nanmedian(sm[q]) / 1000 / A.FOCAL * 100; t = T[q]; fit = np.polyfit(t, m, 1)
        if np.hypot(*fit[0]) > 20: continue
        e = np.hypot(*(m - (np.outer(t, fit[0]) + fit[1])).T)
        if np.sqrt((e**2).mean()) > 6: continue   # back and forth movement, not stillness
        w.append(np.sqrt((e**2).mean())); worst.append(e.max())
        z = raw[n][q, 2]
        if np.isfinite(z).sum() >= 12:
            g = np.isfinite(z); c = np.polyfit(t[g], z[g], 1); dz.append(np.sqrt(((z[g] - np.polyval(c, t[g]))**2).mean()))
    have = np.array([bool(p and n in p.j) for p in P]); hz = np.array([bool(p and n in p.j and p.j[n][2]) for p in P])
    run = best = 0; cnt = 0
    for i in range(N):
        if main[i] and not have[i]: run += 1; cnt += run == 1; best = max(best, run)
        else: run = 0
    f = lambda v: f"{np.median(v):.1f}/{np.percentile(v, 90):.1f}" if len(v) else "-"
    print(f"{n:15} {len(w):5d}   {f(w):>10} {f(worst):>12} {f(dz):>12} | {100*have[main].mean():.0f} {100*hz[main].mean():.0f} | {best/30:.2f} s, {cnt} dropouts")
print("\njumps / swaps")
r = A.analyse(sys.argv[1])
for j in r["jumps"]: print(f"{j[0]:.2f} {j[2]} {j[3]:.0f} m/s {'swap' if j[4] else ''}")
def sidesep(i, pair): 
    p = P[i]; a = p and p.j.get("left " + pair); b = p and p.j.get("right " + pair); return f"{(a[0]-b[0])*p.mm/A.FOCAL/10:.0f}" if a and b and p.mm else "-"
for c in (24.81, 28.58):
    j = int(np.argmin(abs(T - c))); print([f"{T[i]:.2f}:{sidesep(i,'shoulder')}/{sidesep(i,'hip')}" for i in range(j - 15, j + 16)])
