"""The madmom source through beatd's own path, in the live env: .venv/bin/python -m beatd.test_madmom (the Mac run).

Each click track (beatd/pins/click.py, 120 and 128 bpm, its -60 dBFS noise floor, 44100 Hz, shortened to CLICK_S = 30 s)
gets NOISE_S = 4 s of the noise floor alone appended, is written to a temporary folder, and goes audio.FileInput at
real-time pace -> core.run -> the madmom source. Expected beat k is heard at start_ms + beat_time * 1000. Tolerances:
  - after WARMUP_S = 4 s, every expected beat has exactly one reported beat within MATCH_MS = 35 ms (the brief's own
    scoring window, task 4), and no reported beat from then until half a period after the last click is further than
    35 ms from every expected beat; the worst and the median error go to stderr
  - bpm in the last message of the click part (t up to start_ms + 30 s, where the noise alone begins) is within
    BPM_TOL = 0.3 % of the track's tempo (the brief's task 6 bound). The source reports beatd/tempo.py's fit, the mean
    gap of the last 8 beats: at 128 bpm 7 gaps of 46 or 47 frames span 328 or 329, 128.05 or 127.66, where the DBN's
    own last gap read 127.7 or 130.4 from beat to beat; every reading of the click part's last 10 s is logged to stderr
  - every read() result passes core.message (core.run checks each one; none may be refused); the state goes waiting,
    then locked, and stays locked from the first locked message to the end of the click part
  - CPU, in the feeding thread's CPU time per block's feed, after the first: the 99th percentile at most P99_FEED_MS =
    5 ms (half of beatd's budget, 10 ms = one block: the headroom in normal running), and every feed at most
    MAX_FEED_MS = 10 ms (the budget itself). Not the worst single feed against 5 ms: on the Mac one scheduling spike in
    3400 blocks reached 5.14 and 6.50 ms on otherwise quiet runs (99th percentile 3.0-3.6 ms; #402, the user, 30 Nov).
    The first feed of a fresh source, which pays madmom's one-time setup (measured 9.6 to
    10 ms), at most FIRST_FEED_MS = 20 ms: the input's queue absorbs one late block
  - after the clicks, 4 s of the noise floor alone: reported as madmom does (user decision, 29 Nov). madmom's online DBN
    has no threshold and may keep beating on a noise floor, so no state is asserted there; the states seen, the bpm and
    the confidence of the beats reported on noise alone go to stderr. Asserted: every message stays valid, and each
    beat's confidence (on clicks and on noise alike) is the RNN's activation at that beat's frame, read independently
    from the RNN's output
  - plain python3 without madmom (python3 -S, no site-packages): making the source fails with one line naming
    beatd/.venv and beatd/pins/beatd.txt
Exit 0 and one line 'beatd test_madmom: ok (N checks)', else the first failure.
"""
import importlib.util
import os
import random
import shutil
import statistics
import subprocess
import sys
import tempfile
import time

from . import audio, core
from .sources import madmom as madmom_source

checks = 0
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLICK_S, NOISE_S, WARMUP_S = 30.0, 4.0, 4.0
MATCH_MS, BPM_TOL, P99_FEED_MS, MAX_FEED_MS, FIRST_FEED_MS = 35.0, 0.003, 5.0, 10.0, 20.0


def log(m):
    print(m, file=sys.stderr, flush=True)


def ok(cond, what):
    global checks
    if not cond:
        print(f'beatd test_madmom: FAIL {what}', flush=True)
        sys.exit(1)
    checks += 1


def load_click():
    spec = importlib.util.spec_from_file_location('click', os.path.join(ROOT, 'beatd', 'pins', 'click.py'))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class Recorded(madmom_source.MadmomSource):
    """the madmom source, unchanged, plus a record of every beat it takes and every feed's CPU time"""

    def start(self, rate):
        super().start(rate)
        self.beats, self.feed_ms, self.feed_wall_ms = [], [], []
        self.acts, rnn = [], self.rnn

        def rnn_seen(sig, **kw):    # the RNN's own output, frame by frame, to check confidence against
            act = rnn(sig, **kw)
            self.acts.append(float(self.np.asarray(act).ravel()[-1]))
            return act
        self.rnn = rnn_seen

    def feed(self, samples, t_wall_ms):
        t0, w0, n = time.thread_time(), time.perf_counter(), self.seen
        super().feed(samples, t_wall_ms)
        self.feed_ms.append((time.thread_time() - t0) * 1000.0)
        self.feed_wall_ms.append((time.perf_counter() - w0) * 1000.0)
        if self.seen != n:
            r = self.read(t_wall_ms)
            self.beats.append((self.last_ms, r['confidence'], round(self.acts[-1], 4), r['bpm']))


def no_env():
    py = shutil.which('python3', path=os.defpath + os.pathsep + os.environ.get('PATH', ''))
    r = subprocess.run([py, '-S', '-c', "from beatd import sources\ntry:\n    sources.make('madmom')\n"
                        "except ValueError as e:\n    print(e)\nelse:\n    print('made')"],
                       cwd=ROOT, capture_output=True, text=True, timeout=30)
    out = r.stdout.strip()
    ok(r.returncode == 0 and '\n' not in out and 'beatd/.venv' in out and 'beatd/pins/beatd.txt' in out,
       f'plain python3 without madmom: one clear line ({r.returncode}, {out!r}, {r.stderr.strip()[-200:]!r})')


def track(click, bpm, tmp):
    rate = 44100
    samples = click.render(bpm, CLICK_S, rate)
    rng = random.Random(1)
    sigma = 10.0 ** (click.NOISE_DBFS / 20.0)
    samples += [rng.gauss(0.0, sigma) for _ in range(int(NOISE_S * rate))]
    path = os.path.join(tmp, f'click-{bpm}.wav')
    click.write_wav(path, samples, rate)

    inp = audio.FileInput(path)
    src = Recorded()
    sent, logs = [], []
    core.run([src], lambda m: sent.append(m) or True, seconds=CLICK_S + NOISE_S + 5, audio=inp, log=logs.append)
    ok(inp.finished, f'{bpm} bpm: the whole file was fed')
    ok(not logs, f'{bpm} bpm: no read or feed refused or raised ({logs})')
    ok(sent and all(m == core.message(src, m) for m in sent), f'{bpm} bpm: every message valid')

    times = click.beat_times(bpm, CLICK_S)
    period = 60000.0 / bpm
    start = inp.start_ms
    want = [start + t * 1000.0 for t in times if t >= WARMUP_S]
    last_click = start + times[-1] * 1000.0
    ok(src.beats and all(c == a for _, c, a, _ in src.beats),
       f'{bpm} bpm: every beat\'s confidence is the RNN activation at its frame '
       f'({[(round(t - start), c, a) for t, c, a, _ in src.beats if c != a][:3]})')
    got = [b for b, _, _, _ in src.beats if start + WARMUP_S * 1000.0 - MATCH_MS <= b <= last_click + period / 2]
    errs = []
    for w in want:
        near = [b - w for b in got if abs(b - w) <= MATCH_MS]
        ok(len(near) == 1, f'{bpm} bpm: the beat at {(w - start) / 1000:.3f} s has {len(near)} reported beats within '
                           f'{MATCH_MS:g} ms')
        errs.append(near[0])
    stray = [b for b in got if min(abs(b - w) for w in want) > MATCH_MS]
    ok(not stray, f'{bpm} bpm: reported beats further than {MATCH_MS:g} ms from every expected beat at '
                  f'{[round((b - start) / 1000, 3) for b in stray]} s')
    worst, median = max(abs(e) for e in errs), statistics.median(abs(e) for e in errs)
    log(f'beatd test_madmom: {bpm} bpm: {len(errs)} of {len(want)} beats after {WARMUP_S:g} s within {MATCH_MS:g} ms, '
        f'worst {worst:.1f} ms, median {median:.1f} ms (signed median {statistics.median(errs):+.1f})')

    end_ms = start + CLICK_S * 1000.0
    playing = [m for m in sent if m['t'] <= end_ms]
    seen = sorted(set(m['bpm'] for m in playing if m['t'] > end_ms - 10000.0))
    log(f'beatd test_madmom: {bpm} bpm: bpm readings in the click part\'s last 10 s: {seen}')
    ok(abs(playing[-1]['bpm'] / bpm - 1) <= BPM_TOL, f'{bpm} bpm: bpm at the end {playing[-1]["bpm"]} (within '
                                                    f'{BPM_TOL * 100:g} %)')
    states = [m['state'] for m in playing]
    ok(states[0] == 'waiting' and 'locked' in states, f'{bpm} bpm: the state starts waiting, then locks '
                                                      f'({states[:3]})')
    first_locked = states.index('locked')
    ok(all(s == 'waiting' for s in states[:first_locked]) and all(s == 'locked' for s in states[first_locked:]),
       f'{bpm} bpm: waiting, then locked while the clicks play ({sorted(set(states[first_locked:]))})')
    fm = src.feed_ms
    top = sorted(range(len(fm)), key=lambda k: -fm[k])[:5]
    log(f'beatd test_madmom: {bpm} bpm: slowest feeds (block, CPU ms, wall ms): '
        f'{[(k, round(fm[k], 2), round(src.feed_wall_ms[k], 2)) for k in top]}; '
        f'CPU 99th percentile {sorted(fm)[int(0.99 * len(fm))]:.2f} ms, wall median {statistics.median(src.feed_wall_ms):.2f} ms')
    log(f'beatd test_madmom: {bpm} bpm: feed CPU per block median {statistics.median(fm):.2f} ms, worst after the first '
        f'{max(fm[1:]):.2f} ms, first {fm[0]:.2f} ms ({len(fm)} blocks); bpm at the end {playing[-1]["bpm"]}; first '
        f'locked at {(playing[first_locked]["t"] - start) / 1000:.2f} s')
    p99 = sorted(fm[1:])[int(0.99 * (len(fm) - 1))]
    ok(p99 <= P99_FEED_MS, f'{bpm} bpm: the feeds after the first take at most {P99_FEED_MS:g} ms CPU at the 99th '
                           f'percentile ({p99:.2f})')
    ok(max(fm[1:]) <= MAX_FEED_MS, f'{bpm} bpm: every feed after the first takes at most {MAX_FEED_MS:g} ms CPU '
                                   f'(worst {max(fm[1:]):.2f})')
    ok(fm[0] <= FIRST_FEED_MS, f'{bpm} bpm: the first feed takes at most {FIRST_FEED_MS:g} ms CPU ({fm[0]:.2f})')
    clicks = [c for t, c, _, _ in src.beats if start + WARMUP_S * 1000.0 <= t <= end_ms]
    log(f'beatd test_madmom: {bpm} bpm: confidence of the beats on clicks after {WARMUP_S:g} s: median '
        f'{statistics.median(clicks):.3f}, range {min(clicks):.3f} to {max(clicks):.3f}')
    noise = [m for m in sent if m['t'] > end_ms]
    noise_beats = [(round((t - end_ms) / 1000, 2), bp, c) for t, c, _, bp in src.beats if t > end_ms]
    return worst, noise, noise_beats


def main():
    no_env()
    click = load_click()
    tmp = tempfile.mkdtemp(prefix='beatd-test-madmom-')
    tails, worst = [], 0.0
    try:
        for bpm in (120, 128):
            w, noise, noise_beats = track(click, bpm, tmp)
            worst = max(worst, w)
            tails.append((bpm, noise, noise_beats))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    log(f'beatd test_madmom: worst {worst:.1f} ms')
    # the noise floor alone: reported as madmom does, logged, no state asserted (user decision, 29 Nov)
    for bpm, noise, noise_beats in tails:
        ok(noise, f'{bpm} bpm: messages during the {NOISE_S:g} s of noise alone')
        states = []
        for m in noise:
            if not states or states[-1] != m['state']:
                states.append(m['state'])
        log(f'beatd test_madmom: {bpm} bpm: {NOISE_S:g} s of the noise floor alone: states {" -> ".join(states)}; '
            f'{len(noise_beats)} beats reported there (s after the clicks, bpm, confidence): {noise_beats}')
    print(f'beatd test_madmom: ok ({checks} checks)', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
