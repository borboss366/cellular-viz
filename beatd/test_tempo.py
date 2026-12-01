"""beatd/tempo.py's checks, standard library only: python3 -m beatd.test_tempo (the box runs it too, beatd.test.mjs).

Made-up beat times, each rounded to a 10 ms grid as madmom places its beats (round(t / 10) * 10), every case run at
100 starts 1000.0, 1000.1, ... 1009.9 ms after the first beat's grid point, so the rounding falls every way across a
whole grid step. The reading after beat n is Tempo.bpm once beat n is added; Tempo.restarts counts window restarts.
Tolerances, the brief's (task 6, and "Task 6, corrected": odd is a gap more than 15 ms from the period):
  - steady 128 bpm, 40 beats: every reading from the 8th beat on is within 0.3 % of 128
  - a single doubled gap (beat 20 of a steady 128 dropped) and a single halved gap (a beat added after beat 20 at 0.2,
    0.35, 0.5, 0.65 or 0.8 of a period) change nothing: the readings on the fault's beats equal the reading before it,
    the fit never restarts, and from the 7th beat after the fault (the fault out of the window) every reading equals
    the run without the fault; with an added beat every reading also stays within 0.3 % of 128 (the corrected
    brief's check); with a dropped beat the largest distance from 128 is logged (the fit then spans the gaps on both
    sides of the hole, so the grid's rounding enters at four ends instead of two)
  - a late beat then an on-time one (beat 20 placed 40 or 80 ms late): both gaps left out, the readings on them equal
    the reading before, no restart; the largest distance from 128 is logged
  - two dropped beats in a row (half tempo) and a step from 128 to 100 bpm (odd steps that agree): followed within 3
    beats, i.e. the reading on the second beat after the step's first new gap is within 0.3 % of the new tempo (and
    the fit restarted once); a run of added beats (double tempo): no restart on the first two halves (a split period),
    one on the third; the reading there is logged
  - a step from 120 to 128 bpm and from 128 to 120: one restart, and the reading on the 3rd beat after the step (the
    third new gap) is within 0.5 % of the new tempo
  - a 2 % ramp over 16 beats (8 beats at 128, then gap k = 60000 / (128 * (1 + 0.02 * k / 16)), k = 1..16): lag is
    (true - reading) / true, true being the ramp's tempo of the newest gap; under 1 % on every ramp beat, no restart
  - 1000 steady beats at 90, 128 and 180 bpm: no restart
Exit 0 and one line 'beatd test_tempo: ok (N checks)', else the first failure.
"""
import sys

from .tempo import Tempo

checks = 0
PHASES = [k / 10 for k in range(100)]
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

    worst_steady = worst_fault = worst_other = 0.0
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
        worst_other = max(worst_other, max(off(b, 128) for b in out[7:]))
        for x in (0.2, 0.35, 0.5, 0.65, 0.8):
            t, out = readings(grid(base[:j] + [base[j - 1] + x * 60000.0 / 128] + base[j:]))  # out[j] the added beat
            ok(t.restarts == 0 and out[j] == out[j - 1] and out[j + 1] == out[j - 1],
               f'halved gap at {x} of a period, start +{ph}: tempo unchanged on both short gaps, no restart '
               f'({out[j - 1:j + 2]}, {t.restarts} restarts)')
            ok(out[j + 8:] == clean[j + 7:], f'halved gap at {x}, start +{ph}: the run without it from the 7th beat '
                                             f'after')
            e = max(off(b, 128) for b in out[7:])
            worst_fault = max(worst_fault, e)
            ok(e <= TOL, f'halved gap at {x}, start +{ph}: within 0.3 % of 128 ({e * 100:.3f} %)')
        for d in (40.0, 80.0):
            t, out = readings(grid(base[:j] + [base[j] + d] + base[j + 1:]))  # out[j] late, out[j + 1] on time
            ok(t.restarts == 0 and out[j] == out[j - 1] and out[j + 1] == out[j - 1],
               f'beat {d:.0f} ms late then on time, start +{ph}: tempo unchanged on both gaps, no restart '
               f'({out[j - 1:j + 2]}, {t.restarts} restarts)')
            worst_other = max(worst_other, max(off(b, 128) for b in out[7:]))
    log(f'beatd test_tempo: steady 128 bpm: largest distance from 128 from the 8th beat {worst_steady * 100:.3f} %; '
        f'with one added beat {worst_fault * 100:.3f} %; with one dropped or late beat {worst_other * 100:.3f} % (only '
        f'while the fault is in the window: the fit then spans a hole, so the grid rounding enters at four ends); '
        f'0 restarts')

    # odd steps that agree: two dropped beats in a row (half tempo), 128 -> 100; every gap halved (double tempo)
    dbl = []
    for ph in PHASES:
        a = steady(128, 20, 1000.0 + ph)
        n = len(a) - 1   # out[n] the last old beat; out[n + k] the k-th new beat
        for name, after in (('half tempo', 64), ('128 -> 100', 100)):
            b = [a[-1] + k * 60000.0 / after for k in range(1, 20)]
            t, out = readings(grid(a + b))
            ok(t.restarts == 1 and off(out[n + 2], after) <= TOL,
               f'{name}, start +{ph}: followed within 3 beats ({out[n + 2]:.2f} on the second new gap, '
               f'{t.restarts} restarts)')
        b = [a[-1] + k * 60000.0 / 256 for k in range(1, 20)]
        t2, _ = readings(grid(a + b[:2]))
        t, out = readings(grid(a + b))
        ok(t2.restarts == 0 and t.restarts == 1, f'double tempo, start +{ph}: the first two halves wait as a split '
                                                 f'period, the third restarts ({t2.restarts}, {t.restarts} restarts)')
        dbl.append(off(out[n + 3], 256))
    log(f'beatd test_tempo: double tempo: restarts on the 3rd new beat, largest distance from 256 there '
        f'{max(dbl) * 100:.3f} % (3 gaps of 234 ms on the grid)')

    # 120 -> 128 and 128 -> 120: 31 ms a gap, odd, so a change taken in one restart
    for old, new in ((120, 128), (128, 120)):
        at = [[], [], []]
        for ph in PHASES:
            a = steady(old, 20, 1000.0 + ph)
            b = [a[-1] + k * 60000.0 / new for k in range(1, 20)]
            t, out = readings(grid(a + b))
            n = len(a) - 1
            ok(t.restarts == 1, f'{old} -> {new}, start +{ph}: one restart ({t.restarts})')
            ok(off(out[n + 3], new) <= 0.005, f'{old} -> {new}, start +{ph}: within 0.5 % of {new} by the 3rd beat '
                                              f'after the step ({[round(v, 2) for v in out[n:n + 4]]})')
            for k in range(3):
                at[k].append(off(out[n + 1 + k], new))
        log(f'beatd test_tempo: {old} -> {new}: largest distance from {new} on the 1st, 2nd, 3rd beat after the step '
            + ', '.join(f'{max(v) * 100:.3f} %' for v in at) + '; 1 restart')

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
        ok(t.restarts == 0 and max(lag) < 0.01, f'2 % ramp, start +{ph}: lag under 1 % ({max(lag) * 100:.3f} %, '
                                                f'{t.restarts} restarts)')
    log(f'beatd test_tempo: 2 % ramp over 16 beats: largest lag {worst_lag * 100:.3f} % (lag = (true - reading) / '
        f'true, true = the ramp tempo of the newest gap); 0 restarts')

    # steady tempo never restarts: the grid alone cannot reach 15 ms
    for bpm in (90, 128, 180):
        n = 0
        for ph in PHASES:
            t, _ = readings(grid(steady(bpm, 1000, 1000.0 + ph)))
            ok(t.restarts == 0, f'{bpm} bpm, 1000 beats, start +{ph}: no restart ({t.restarts})')
            n += t.restarts
        log(f'beatd test_tempo: {bpm} bpm, 1000 beats at {len(PHASES)} starts: {n} restarts')
    print(f'beatd test_tempo: ok ({checks} checks)', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
