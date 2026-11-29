"""The aubio source through beatd's own path, in aubio's env: beatd/.venv-aubio/bin/python -m beatd.test_aubio (the Mac
run; beatd/test-mac.sh runs it with BEATD_VENV_AUBIO=.venv, the env it built for the smoke script).

It proves beatd's path, not aubio: aubio misses beats on the click track (beatd/pins/aubio.md: 116/119 at 120 bpm), and
that is neither fixed nor tuned here, only logged.

Each click track (beatd/pins/click.py, 120 and 128 bpm, its -60 dBFS noise floor, 44100 Hz, shortened to CLICK_S = 30 s)
gets NOISE_S = 4 s of the noise floor alone appended, is written to a temporary folder, and goes audio.FileInput at
real-time pace -> core.run -> the aubio source in its child (ChildSource, env_python('aubio')). The child runs the
source's AubioTracker unchanged, plus a record of its beats and feed times that rides along in each answer (core's
message drops it). Tolerances:
  - same beats: the beats of the child's last answer are those of aubio.tempo('default', 1024, 512, 44100) run here,
    in-process, on the same wav's samples in 512-sample hops, up to the samples the child had fed by that answer, no
    beatd involved: the same count, and each one equal as wall time (start_ms + get_last_s() * 1000) within
    SAME_MS = 0.1 ms
  - logged, not asserted: against the click times, how many clicks have a beat within MATCH_MS = 35 ms (and within
    70 ms, aubio.md's window), the worst and the median error, and the bpm in the last message of the click part
  - nothing raises; at most TIMEOUTS = 2 % of the reads time out (READ_TIMEOUT_S: the child answers no read before its
    start has run, after it has imported aubio), the count logged
  - every read() result passes core.message (core.run checks each one; none may be refused); the state goes waiting,
    then locked (waiting until the first locked message). The states while the clicks play and during the NOISE_S of
    noise floor alone are logged, no state asserted there
  - CPU: every feed of a 441-frame block takes at most FEED_MS = 5 ms of the child's feeding thread's CPU time, half
    of the block's 10 ms; the worst (CPU and wall) is logged
  - registry: sources.make('aubio') is a ChildSource running beatd.sources.aubio:AubioTracker in env_python('aubio');
    plain python3 (in a subprocess, in a copy of beatd/ without any env, no BEATD_VENV_AUBIO): sources.make('aubio')
    fails with one line naming beatd/.venv-aubio and the build command from aubio.txt's "# build:" lines
Exit 0 and one line 'beatd test_aubio: ok (N checks)', else the first failure.
"""
import os
import random
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import wave

from . import audio, core, sources
from .sources import aubio as aubio_source
from .sources import child
from .test_audio import load_click

checks = 0
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLICK_S, NOISE_S = 30.0, 4.0
SAME_MS, MATCH_MS, WIDE_MS, FEED_MS, TIMEOUTS = 0.1, 35.0, 70.0, 5.0, 0.02
BUILD = ('conda create -y -p beatd/.venv-aubio python=3.10.22 && beatd/.venv-aubio/bin/python -m pip install '
         'numpy==1.26.4 && beatd/.venv-aubio/bin/python -m pip install --no-build-isolation -r beatd/pins/aubio.txt')


def log(m):
    print(m, file=sys.stderr, flush=True)


def ok(cond, what):
    global checks
    if not cond:
        print(f'beatd test_aubio: FAIL {what}', flush=True)
        sys.exit(1)
    checks += 1


class RecordedTracker(aubio_source.AubioTracker):
    """runs in the child: the aubio tracker, unchanged, plus its beats, the samples fed and every feed's time"""

    def start(self, rate):
        super().start(rate)
        self.beat_ms, self.feed_cpu, self.feed_wall, self.first_cpu = [], 0.0, 0.0, None

    def feed(self, samples, t_wall_ms):
        t0, w0, n = time.thread_time(), time.perf_counter(), self.seen
        super().feed(samples, t_wall_ms)
        cpu, wall = (time.thread_time() - t0) * 1000.0, (time.perf_counter() - w0) * 1000.0
        self.feed_cpu, self.feed_wall = max(self.feed_cpu, cpu), max(self.feed_wall, wall)
        if self.first_cpu is None:
            self.first_cpu = cpu
        if self.seen != n:
            self.beat_ms.append(self.last_ms)

    def read(self, now_ms):
        r = super().read(now_ms)
        if r is not None:
            r.update(beat_ms=list(self.beat_ms), fed=self.total, feed_cpu=self.feed_cpu, feed_wall=self.feed_wall,
                     first_cpu=self.first_cpu)
        return r


class Kept(child.ChildSource):
    """the parent side, keeping every answer it returned"""

    def start(self, rate=None):
        self.answers = []
        super().start(rate)

    def read(self, now_ms):
        r = super().read(now_ms)
        if r is not None:
            self.answers.append(r)
        return r


def registry():
    s = sources.make('aubio')
    ok(isinstance(s, child.ChildSource) and s.target == 'beatd.sources.aubio:AubioTracker' and s.id == 'aubio'
       and s.kind == 'aubio' and s.needs_audio and s.python == child.env_python('aubio'),
       f'sources.make(\'aubio\'): the tracker in its own env ({vars(s)})')
    s = sources.make('aubio@aub-b')
    ok(s.id == 'aub-b', 'sources.make(\'aubio@aub-b\'): the id')


def no_env(tmp):
    root = os.path.join(tmp, 'repo')
    shutil.copytree(os.path.join(ROOT, 'beatd'), os.path.join(root, 'beatd'),
                    ignore=shutil.ignore_patterns('.venv*', '__pycache__'))
    py = shutil.which('python3', path=os.defpath + os.pathsep + os.environ.get('PATH', ''))
    env = {k: v for k, v in os.environ.items() if not k.startswith('BEATD_VENV_')}
    r = subprocess.run([py, '-S', '-c', "from beatd import sources\ntry:\n    sources.make('aubio')\n"
                        "except ValueError as e:\n    print(e)\nelse:\n    print('made')"],
                       cwd=root, env=env, capture_output=True, text=True, timeout=30)
    out = r.stdout.strip()
    ok(r.returncode == 0 and '\n' not in out and 'beatd/.venv-aubio' in out and BUILD in out,
       f'plain python3 without the env: one line with the build command ({r.returncode}, {out!r}, '
       f'{r.stderr.strip()[-200:]!r})')


def in_process(path, fed, start_ms):
    """aubio.tempo on the wav's samples in 512-sample hops, up to fed samples, no beatd: -> beats as wall ms"""
    import aubio
    import numpy as np
    with wave.open(path, 'rb') as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float32) / 32768.0
    t = aubio.tempo(aubio_source.METHOD, aubio_source.BUF, aubio_source.HOP, aubio_source.RATE)
    hop = aubio_source.HOP
    out = []
    for k in range(0, fed // hop * hop, hop):
        if t(np.ascontiguousarray(x[k:k + hop]))[0]:
            out.append(start_ms + t.get_last_s() * 1000.0)
    return out


def score(beats, want, window):
    """per click, the nearest beat within window ms -> signed errors"""
    errs = []
    for w in want:
        near = [b - w for b in beats if abs(b - w) <= window]
        if near:
            errs.append(min(near, key=abs))
    return errs


def track(click, bpm, tmp):
    rate = 44100
    samples = click.render(bpm, CLICK_S, rate)
    rng = random.Random(1)
    sigma = 10.0 ** (click.NOISE_DBFS / 20.0)
    samples += [rng.gauss(0.0, sigma) for _ in range(int(NOISE_S * rate))]
    path = os.path.join(tmp, f'click-{bpm}.wav')
    click.write_wav(path, samples, rate)

    inp = audio.FileInput(path)
    logs = []
    src = Kept(child.env_python('aubio'), 'beatd.test_aubio:RecordedTracker', 'aubio', kind='aubio',
               log=logs.append)
    sent = []
    core.run([src], lambda m: sent.append(m) or True, seconds=CLICK_S + NOISE_S + 5, audio=inp, log=logs.append)
    ok(inp.finished, f'{bpm} bpm: the whole file was fed')
    late = [m for m in logs if 'no answer from the child' in m]
    ok(len(late) == len(logs), f'{bpm} bpm: no read or feed refused or raised ({logs})')
    reads = src.answered + src.timeouts
    ok(src.timeouts <= TIMEOUTS * reads, f'{bpm} bpm: {src.timeouts} of {reads} reads timed out (at most '
                                         f'{TIMEOUTS:.0%})')
    log(f'beatd test_aubio: {bpm} bpm: {src.timeouts} of {reads} reads timed out (the child answers no read before '
        'its start has run, after its imports)')
    ok(sent and all(m == core.message(src, m) for m in sent), f'{bpm} bpm: every message valid')
    ok(src.answers, f'{bpm} bpm: answers from the child')

    start = inp.start_ms
    last = src.answers[-1]
    got, fed = last['beat_ms'], last['fed']
    ok(fed >= int((CLICK_S + NOISE_S - 1.0) * rate), f'{bpm} bpm: the child had fed {fed / rate:.2f} s by its last '
                                                     'answer')
    ref = in_process(path, fed, start)
    ok(len(got) == len(ref), f'{bpm} bpm: same beats: {len(got)} from beatd\'s path, {len(ref)} in-process')
    diff = max((abs(a - b) for a, b in zip(got, ref)), default=0.0)
    ok(diff <= SAME_MS, f'{bpm} bpm: same beats within {SAME_MS:g} ms (worst {diff:.4f} ms)')
    log(f'beatd test_aubio: {bpm} bpm: same beats: {len(got)} beats, beatd\'s path against in-process, worst '
        f'difference {diff:.6f} ms (up to {fed} samples fed)')

    end_ms = start + CLICK_S * 1000.0
    want = [start + t * 1000.0 for t in click.beat_times(bpm, CLICK_S)]
    clicks = [b for b in got if b <= end_ms + MATCH_MS]
    errs, wide = score(clicks, want, MATCH_MS), score(clicks, want, WIDE_MS)
    playing = [m for m in sent if m['t'] <= end_ms]
    a = [abs(e) for e in errs]
    log(f'beatd test_aubio: {bpm} bpm: {len(errs)} of {len(want)} clicks with a beat within {MATCH_MS:g} ms '
        f'({len(wide)} within {WIDE_MS:g} ms), worst {max(a):.1f} ms, median {statistics.median(a):.1f} ms (signed '
        f'median {statistics.median(errs):+.1f}); {len(clicks)} beats on the clicks; bpm at the end '
        f'{playing[-1]["bpm"]}, confidence {playing[-1]["confidence"]}')

    states = [m['state'] for m in playing]
    ok(states[0] == 'waiting' and 'locked' in states, f'{bpm} bpm: the state starts waiting, then locks ({states[:3]})')
    first = states.index('locked')
    ok(all(s == 'waiting' for s in states[:first]), f'{bpm} bpm: waiting until the first locked')
    runs = []
    for s in states[first:]:
        if not runs or runs[-1][0] != s:
            runs.append([s, 0])
        runs[-1][1] += 1
    log(f'beatd test_aubio: {bpm} bpm: first locked at {(playing[first]["t"] - start) / 1000:.2f} s; states from '
        f'then while the clicks play (state, messages): {runs}')

    ok(last['feed_cpu'] <= FEED_MS, f'{bpm} bpm: every feed takes at most {FEED_MS:g} ms CPU '
                                    f'(worst {last["feed_cpu"]:.2f})')
    log(f'beatd test_aubio: {bpm} bpm: feed per 441-frame block in the child, worst CPU {last["feed_cpu"]:.3f} ms, '
        f'worst wall {last["feed_wall"]:.3f} ms, first CPU {last["first_cpu"]:.3f} ms')
    noise = [m for m in sent if m['t'] > end_ms]
    noise_beats = [round((b - end_ms) / 1000, 2) for b in got if b > end_ms + MATCH_MS]
    return last['feed_cpu'], last['feed_wall'], noise, noise_beats


def main():
    registry()
    click = load_click()
    tmp = tempfile.mkdtemp(prefix='beatd-test-aubio-')
    tails, cpu, wall = [], 0.0, 0.0
    try:
        no_env(tmp)
        for bpm in (120, 128):
            c, w, noise, noise_beats = track(click, bpm, tmp)
            cpu, wall = max(cpu, c), max(wall, w)
            tails.append((bpm, noise, noise_beats))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    log(f'beatd test_aubio: worst feed {cpu:.3f} ms CPU, {wall:.3f} ms wall (a block is 10 ms)')
    for bpm, noise, noise_beats in tails:
        ok(noise, f'{bpm} bpm: messages during the {NOISE_S:g} s of noise alone')
        states = []
        for m in noise:
            if not states or states[-1] != m['state']:
                states.append(m['state'])
        log(f'beatd test_aubio: {bpm} bpm: {NOISE_S:g} s of the noise floor alone: states {" -> ".join(states)}; '
            f'{len(noise_beats)} beats reported there (s after the clicks): {noise_beats}; bpm at the end '
            f'{noise[-1]["bpm"]}, confidence {noise[-1]["confidence"]}')
    print(f'beatd test_aubio: ok ({checks} checks, worst feed {cpu:.2f} ms)', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
