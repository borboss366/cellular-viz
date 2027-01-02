#!/usr/bin/env python3
"""How well the skeleton followed the dancer, from a joints file of the viewer.
  analyse.py [sessions/joints-....jsonl]     without a file: the newest one
Metres sideways use a focal length of 504 pixels (the nominal value for this picture size, not measured on this camera).
"""
import glob, json, math, os, sys
from collections import defaultdict
from statistics import median

FOCAL = 504.0
FOUND = 300                # confidence in thousandths, the same limit as in the viewer
BINS = [0, 1.5, 2.0, 2.3, 2.8, 3.3, 99]
SWAP_SIDE = 0.10           # m: both sides must be this far apart before and after; a slow turn passes through zero
SWAP_PICTURES = 2
JUMP_SPEED = 10.0          # m/s
GAP_SECONDS = 0.1          # shorter ones are only counted
EDGE = 45                  # pixels from the border of the camera's view
# The camera sees a hexagon inside the 640x576 picture: its corners (read off a saved infrared picture, about 5 pixels)
VIEW = [(135, 0), (505, 0), (640, 235), (640, 345), (505, 576), (135, 576), (0, 345), (0, 235)]
SIDES = ["top", "right", "right", "right", "bottom", "left", "left", "left"]
TORSO = ["neck", "left shoulder", "right shoulder", "body centre", "left hip", "right hip"]

def border(x, y):
    """Distance in pixels to the nearest border of the view, and which one."""
    best = []
    for i, (ax, ay) in enumerate(VIEW):
        bx, by = VIEW[(i + 1) % len(VIEW)]
        best.append((((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / math.hypot(bx - ax, by - ay), SIDES[i]))
    return min(best)

class Person:
    def __init__(self, raw, names):
        self.number, self.mm = raw[0], raw[1] or None
        self.j = {}
        for i, name in enumerate(names):
            x, y, mm, c = raw[2 + 4 * i:6 + 4 * i]
            if c > FOUND: self.j[name] = (x / 10, y / 10, mm if mm > 0 else None)
        pts = [self.j[n] for n in TORSO if n in self.j] or list(self.j.values())
        self.centre = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)) if pts else None

def load(path):
    frames, bad = [], 0
    with open(path) as f:
        head = json.loads(f.readline())
        if head.get("format") != "bolt-joints-1": sys.exit("not a joints file: " + path)
        for line in f:
            try:
                d = json.loads(line)
                frames.append((d["t"], d["n"], [Person(p, head["joints"]) for p in d["p"]]))
            except (ValueError, KeyError, IndexError, TypeError): bad += 1   # a crash can cut the last line
    return head["joints"], frames, bad

def analyse(path):
    names, frames, bad = load(path)
    if len(frames) < 2: sys.exit("too few pictures in " + path)
    steps = [b[0] - a[0] for a, b in zip(frames, frames[1:]) if b[1] == a[1] + 1]
    period = median(steps) if steps else 1 / 30
    t0 = frames[0][0]
    r = dict(skipped=sum(max(0, b[1] - a[1] - 1) for a, b in zip(frames, frames[1:])), names=names, pictures=len(frames), bad=bad, period=period, seconds=frames[-1][0] - t0, weak=0, people=defaultdict(int),
             share=defaultdict(lambda: defaultdict(int)), nodepth=defaultdict(int), frames_at=defaultdict(int), numbers=set(),
             swaps=[], jumps=[], depth_jumps=defaultdict(int), gaps=[], short=0, before=0.0, after=0.0)
    last, sides = {}, {}          # per person number: the last picture; per (number, pair): last clear side
    prev_seen, prev_n, missing = None, None, 0
    for t, n, all_people in frames:
        if prev_n is not None and n <= prev_n: last, sides = {}, {}     # the camera was started again
        prev_n = n
        people = [p for p in all_people if p.number > 0 and p.j]
        r["people"][len(people)] += 1
        if not people and all_people: r["weak"] += 1
        if people:
            if missing and prev_seen:
                length = t - prev_seen[0]
                if length < GAP_SECONDS: r["short"] += 1
                else: r["gaps"].append(gap(prev_seen, length, people, t0))
            elif missing: r["before"] = t - t0
            missing = 0
            prev_seen = (t, people)
        else: missing += 1
        for p in people:
            r["numbers"].add(p.number)
            b = next(i for i in range(len(BINS) - 1) if p.mm is None or p.mm / 1000 < BINS[i + 1]) if p.mm else -1
            r["frames_at"][b] += 1
            for name, (x, y, mm) in p.j.items():
                r["share"][b][name] += 1
                if mm is None: r["nodepth"][name] += 1
            swapped = []
            for pair in ("shoulder", "hip"):
                a, c = p.j.get("left " + pair), p.j.get("right " + pair)
                if not (a and c and p.mm): continue
                side = (a[0] - c[0]) * p.mm / 1000 / FOCAL
                if abs(side) < SWAP_SIDE: continue
                old = sides.get((p.number, pair))
                if old and old[1] * side < 0 and n - old[0] <= SWAP_PICTURES: swapped.append(pair)
                sides[(p.number, pair)] = (n, side)
            if swapped: r["swaps"].append((t - t0, p.number, swapped))
            before = last.get(p.number)
            if before and p.mm and n - before[0] <= 2:
                dt = (n - before[0]) * period
                for name, (x, y, mm) in p.j.items():
                    old = before[1].j.get(name)
                    if not old: continue
                    v = math.hypot(x - old[0], y - old[1]) * p.mm / 1000 / FOCAL / dt
                    if v > JUMP_SPEED: r["jumps"].append((t - t0, p.number, name, v, bool(swapped)))
                    elif mm and old[2] and abs(mm - old[2]) / 1000 / dt > JUMP_SPEED: r["depth_jumps"][name] += 1
            last[p.number] = (n, p)
    if missing and prev_seen: r["after"] = frames[-1][0] - prev_seen[0]; r["end"] = gap(prev_seen, r["after"], [], t0)
    return r

def gap(seen, length, people, t0):
    t, before = seen
    p = max(before, key=lambda p: len(p.j))
    near = min((border(x, y) for x, y, _ in p.j.values()), default=(999, ""))
    # A joint at the left or right border: walked out. Only feet or head at the top or bottom: too close.
    sideways = [border(x, y) for x, y, _ in p.j.values()]
    where = "middle"
    if any(d < EDGE and s in ("left", "right") for d, s in sideways): where = "edge, " + next(s for d, s in sorted(sideways) if s in ("left", "right"))
    elif near[0] < EDGE: where = "middle, but touching the " + near[1]
    return dict(at=t - t0, length=length, x=p.centre[0], y=p.centre[1], metres=p.mm / 1000 if p.mm else None, joints=len(p.j), where=where,
                same=any(q.number == p.number for q in people))

def show(r):
    label = lambda i: "no dist." if i < 0 else f"<{BINS[1]} m" if i == 0 else f">{BINS[i]} m" if i == len(BINS) - 2 else f"{BINS[i]}-{BINS[i + 1]}"
    print(f"{r['pictures']} pictures in {r['seconds']:.0f} s, {1 / r['period']:.0f} a second, {r['skipped']} skipped" + (f", {r['bad']} broken lines skipped" if r["bad"] else ""))
    print("people per picture: " + ", ".join(f"{k}: {v / r['pictures']:.0%}" for k, v in sorted(r["people"].items())) + f"; {len(r['numbers'])} person numbers used")
    cols = sorted(r["frames_at"])
    print("\nJoint found, % of a person's pictures, by distance")
    print(f"{'':15}" + "".join(f"{label(c):>10}" for c in cols) + "  no depth")
    print(f"{'(pictures)':15}" + "".join(f"{r['frames_at'][c]:>10}" for c in cols))
    for name in r["names"]:
        total = sum(r["share"][c][name] for c in cols)
        print(f"{name:15}" + "".join(f"{100 * r['share'][c][name] / r['frames_at'][c]:>10.0f}" for c in cols) + (f"{100 * r['nodepth'][name] / total:>9.0f}%" if total else "        -"))
    both = sum(len(s[2]) == 2 for s in r["swaps"])
    print(f"\nLeft/right swaps: {len(r['swaps'])} ({both} with shoulders and hips together)")
    for t, number, pairs in r["swaps"][:15]: print(f"  {t:7.2f} s  person {number}: {' and '.join(pairs)}")
    own = [j for j in r["jumps"] if not j[4]]
    print(f"\nJumps faster than {JUMP_SPEED:.0f} m/s: {len(own)}, plus {len(r['jumps']) - len(own)} in the moment of a swap")
    count = defaultdict(int)
    for j in own: count[j[2]] += 1
    if count: print("  " + ", ".join(f"{k} {v}" for k, v in sorted(count.items(), key=lambda k: -k[1])))
    if r["depth_jumps"]: print("  only the depth jumped: " + ", ".join(f"{k} {v}" for k, v in sorted(r["depth_jumps"].items(), key=lambda k: -k[1])))
    print(f"\nNobody found: first {r['before']:.1f} s, last {r['after']:.1f} s, {len(r['gaps'])} gaps between ({sum(g['length'] for g in r['gaps']):.1f} s), {r['short']} shorter than {GAP_SECONDS} s")
    for g in r["gaps"][:30] + ([dict(r["end"], end=True)] if "end" in r else []):
        m = f"{g['metres']:.2f} m" if g["metres"] else "no distance"
        print(f"  {g['at']:7.2f} s  {'until the end' if g.get('end') else '%.2f s' % g['length']:>13}  last at x {g['x']:.0f} y {g['y']:.0f}, {m}, {g['joints']} joints: {g['where']}" + ("" if g.get("end") or g["same"] else "; new person number after"))
    if r["weak"]: print(f"  in {r['weak']} of the pictures with nobody, the detector had a body but was unsure of every joint")

if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    files = sys.argv[1:] or sorted(glob.glob(here + "/sessions/joints-*.jsonl"), key=os.path.getmtime)[-1:]
    if not files: sys.exit("no joints file yet")
    print(files[0]); show(analyse(files[0]))
