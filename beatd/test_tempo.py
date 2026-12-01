"""beatd/tempo.py's checks, standard library only: python3 -m beatd.test_tempo (the box runs it too, beatd.test.mjs).

Made-up beat times, each rounded to a 10 ms grid as madmom places its beats (round(t / 10) * 10), every case run at
the 10 sub-grid starts 1000.0, 1000.1, ... 1000.9 ms after the first beat's grid point so the rounding falls every
way. The reading after beat n is Tempo.bpm once beat n is added. Tolerances, the brief's (task 6):
  - steady 128 bpm, 40 beats: every reading from the 8th beat on is within 0.3 % of 128
  - a single doubled gap (beat 20 of a steady 128 dropped) and a single halved gap (a beat added after beat 20 at 0.2,
    0.35, 0.5, 0.65 or 0.8 of a period) change nothing: the readings on the fault's beats equal the reading before it,
    the fit never restarts, and from the 7th beat after the fault (the fault out of the window) every reading equals
    the run without the fault; the largest distance from 128 in between is logged (the fit then spans the gaps on
    both sides of the hole, so the grid's rounding enters at four ends instead of two)
  - two dropped beats in a row (half tempo, an odd step that agrees) and a step from 128 to 100 bpm (period 22 % longer):
    followed within 3 beats, i.e. the reading on the second beat after the step's first new gap is within 0.3 % of
    the new tempo (and the fit restarted once)
  - a step from 120 to 128 bpm: by the brief's own rule this is not a tempo change (6.25 % in period, under the 12 %
    odd line), so it enters the fit as normal gaps. Checked: no restart, the readings never move away from 128, and
    every reading from the 7th beat after the step (the window all new gaps) is within 0.3 % of 128. The reading 3
    beats after the step is logged: the brief's "followed within 3 beats" is not met by its rule for this step (the
    report says so)
  - a 2 % ramp over 16 beats (8 beats at 128, then gap k = 60000 / (128 * (1 + 0.02 * k / 16)), k = 1..16): lag is
    (true - reading) / true, true being the ramp's tempo of the newest gap; at most 1 % on every ramp beat
Exit 0 and one line 'beatd test_tempo: ok (N checks)', else the first failure.
"""
import sys

from .tempo import Tempo

checks = 0
PHASES = [k / 10 for k in range(10)]
TOL = 0.003


def log(m):
    print(m, file=sys.stderr, flush=True)


def ok(cond, what):
    global checks
    if not cond:
        print(f'beatd test_tempo: FAIL {what}', flush=True)
        sys.exit(1)
    checks += 1


def grid(ts):
    return [round(t / 10) * 10 for t in ts]


def readings(ts):
    t = Tempo()
    out = []
    for x in ts:
        t.add(x)
        out.append(t.bpm)
    return t, out


def steady(bpm, n, start):
    return [start + k * 60000.0 / bpm for k in range(n)]


def off(bpm, want):
    return abs(bpm / want - 1)


def main():
    t, out = readings([1000.0])
    ok(out == [None], 'one beat: no tempo yet')
    t, out = readings([1000.0, 1470.0, 1930.0])
    ok(out[1] == 60000.0 / 470 and out[2] == 60000.0 / 465, f'2 beats: the plain gap; 3 beats: the mean gap ({out})')

    worst_steady = worst_fault = 0.0
    for ph in PHASES:
        base = steady(128, 40, 1000.0 + ph)
        _, clean = readings(grid(base))
        e = max(off(b, 128) for b in clean[7:])
        worst_steady = max(worst_steady, e)
        ok(e <= TOL, f'128 bpm, start +{ph} ms: within 0.3 % from the 8th beat ({e * 100:.3f} %)')

        j = 20
        t, out = readings(grid(base[:j] + base[j + 1:]))  # beat j dropped: the gap ending at out[j] is doubled
        ok(t.restarts == 0 and out[j] == out[j - 1], f'doubled gap, start +{ph}: tempo unchanged on it, no restart '
                                                     f'({out[j - 1]:.3f} -> {out[j]:.3f}, {t.restarts} restarts)')
        ok(out[j + 7:] == clean[j + 8:], f'doubled gap, start +{ph}: the run without it from the 7th beat after')
        worst_fault = max(worst_fault, max(off(b, 128) for b in out[7:]))
        for x in (0.2, 0.35, 0.5, 0.65, 0.8):
            t, out = readings(grid(base[:j] + [base[j - 1] + x * 60000.0 / 128] + base[j:]))  # out[j] the added beat
            ok(t.restarts == 0 and out[j] == out[j - 1] and out[j + 1] == out[j - 1],
               f'halved gap at {x} of a period, start +{ph}: tempo unchanged on both short gaps, no restart '
               f'({out[j - 1:j + 2]}, {t.restarts} restarts)')
            ok(out[j + 8:] == clean[j + 7:], f'halved gap at {x}, start +{ph}: the run without it from the 7th beat '
                                             f'after')
            worst_fault = max(worst_fault, max(off(b, 128) for b in out[7:]))
    log(f'beatd test_tempo: steady 128 bpm: largest distance from 128 from the 8th beat {worst_steady * 100:.3f} %; '
        f'with one doubled or halved gap {worst_fault * 100:.3f} % (only while the fault is in the window)')

    # odd steps: two dropped beats in a row (half tempo), and 128 -> 100
    for ph in PHASES:
        a = steady(128, 20, 1000.0 + ph)
        for name, after in (('half tempo', 64), ('128 -> 100', 100)):
            b = [a[-1] + k * 60000.0 / after for k in range(1, 20)]
            t, out = readings(grid(a + b))
            n = len(a) - 1   # out[n] the last old beat; out[n + 1] the first new gap, out[n + 2] the second
            ok(t.restarts == 1 and off(out[n + 2], after) <= TOL,
               f'{name}, start +{ph}: followed within 3 beats ({out[n + 2]:.2f} on the second new gap, '
               f'{t.restarts} restarts)')

    # 120 -> 128: under the odd line, so not a change by the rule; the mean moves over the window
    at3 = []
    for ph in PHASES:
        a = steady(120, 20, 1000.0 + ph)
        b = [a[-1] + k * 60000.0 / 128 for k in range(1, 20)]
        t, out = readings(grid(a + b))
        n = len(a) - 1
        ok(t.restarts == 0, f'120 -> 128, start +{ph}: no restart ({t.restarts})')
        ok(all(y >= x for x, y in zip(out[n:n + 8], out[n + 1:n + 8])),
           f'120 -> 128, start +{ph}: the readings only move toward 128 ({[round(v, 2) for v in out[n:n + 8]]})')
        ok(all(off(v, 128) <= TOL for v in out[n + 7:]), f'120 -> 128, start +{ph}: within 0.3 % of 128 from the 7th '
                                                         f'beat after the step')
        at3.append(out[n + 3])
    log(f'beatd test_tempo: 120 -> 128: the reading 3 beats after the step {min(at3):.2f} to {max(at3):.2f} bpm '
        f'(not followed within 3 beats: 6.25 % is under the 12 % odd line); within 0.3 % of 128 from the 7th beat')

    # a 2 % ramp over 16 beats
    worst_lag = 0.0
    for ph in PHASES:
        ts = steady(128, 8, 1000.0 + ph)
        true = []
        for k in range(1, 17):
            bpm = 128 * (1 + 0.02 * k / 16)
            ts.append(ts[-1] + 60000.0 / bpm)
            true.append(bpm)
        t, out = readings(grid(ts))
        lag = [(tr - r) / tr for tr, r in zip(true, out[8:])]
        worst_lag = max(worst_lag, max(lag))
        ok(t.restarts == 0 and max(lag) < 0.01, f'2 % ramp, start +{ph}: lag under 1 % ({max(lag) * 100:.3f} %)')
    log(f'beatd test_tempo: 2 % ramp over 16 beats: largest lag {worst_lag * 100:.3f} % (lag = (true - reading) / '
        f'true, true = the ramp tempo of the newest gap)')
    print(f'beatd test_tempo: ok ({checks} checks)', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
