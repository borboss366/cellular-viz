#!/usr/bin/env python3
"""Checks analyse.py on a made-up dance where every swap, jump and gap is known."""
import json, math, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import analyse as A
N = ["nose", "left eye", "right eye", "left ear", "right ear", "neck", "left shoulder", "right shoulder", "left elbow", "right elbow",
     "left wrist", "right wrist", "body centre", "left hip", "right hip", "left knee", "right knee", "left ankle", "right ankle"]
def body(cx, mm, angle=0.0, swap=False, number=1, move={}, drop=()):
    k = 504 / (mm / 1000); out = [number, mm]
    for n in N:
        part = n.split()[-1]; side = 1 if n.startswith("left") else -1 if n.startswith("right") else 0
        if swap and part in ("shoulder", "hip"): side = -side
        half = dict(shoulder=.2, hip=.14, elbow=.3, wrist=.35, knee=.14, ankle=.14, eye=.03, ear=.07).get(part, 0)
        up = dict(nose=.65, eye=.68, ear=.66, neck=.5, shoulder=.45, elbow=.2, wrist=-.05, centre=0, hip=0, knee=-.45, ankle=-.85)[part]
        x = cx + k * half * side * math.cos(angle) + k * move.get(n, 0); y = 280 - k * up
        out += [0, 0, 0, 0] if n in drop else [round(x * 10), round(y * 10), mm, 800]
    return out
rows = []
for f in range(900):
    p = []; a = 0
    if f >= 30:
        mm = round(1400 + 1300 * min(1, max(0, (f - 200) / 60)))   # walks back in 2 s
        if 300 <= f < 360: a = (f - 300) / 60 * 2 * math.pi * 2.0    # two turns in 2 s: no swap
        x = 320
        if 700 <= f: x = 320 + (f - 700) * 4                          # walks out on the right
        kw = {}
        if 400 <= f < 410: kw["swap"] = True                          # swaps at 400 and 410
        if f == 500: kw["move"] = {"left wrist": 0.8}                 # out and back: 2 jumps
        if f < 205: kw["drop"] = ("left ankle",)
        if not (600 <= f < 645) and f != 550 and x < 600: p = [body(x, mm, a, **kw)]
    rows.append({"t": 1000 + f / 30, "n": f, "p": p})
with tempfile.NamedTemporaryFile("w", suffix=".jsonl", delete=False) as t:
    t.write(json.dumps({"format": "bolt-joints-1", "joints": N}) + "\n" + "".join(json.dumps(r) + "\n" for r in rows) + '{"t":1030.0,"n":90')
r = A.analyse(t.name); os.unlink(t.name)
def check(what, got, want): print(("ok   " if got == want else "WRONG"), what, got); return got == want
ok = [check("broken last line", r["bad"], 1),
      check("swaps at pictures", [round(s[0] * 30) for s in r["swaps"]], [400, 410]), check("both pairs", all(len(s[2]) == 2 for s in r["swaps"]), True),
      check("jumps", [(round(j[0] * 30), j[2]) for j in r["jumps"] if not j[4]], [(500, "left wrist"), (501, "left wrist")]),
      check("nobody at first, pictures", round(r["before"] * 30), 30), check("short gaps", r["short"], 1),
      check("gap", [(round(g["at"] * 30), round(g["length"], 1), g["where"]) for g in r["gaps"]], [(599, 1.5, "middle")]),
      check("end", r["end"]["where"], "edge, right"),
      check("left ankle under 1.5 m", r["share"][0]["left ankle"], 0), check("left ankle at 2.3-2.8 m", r["share"][3]["left ankle"], r["frames_at"][3])]
sys.exit(0 if all(ok) else 1)
