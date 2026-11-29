"""The BeatNet source through beatd's own path, in its env: beatd/.venv-beatnet/bin/python -m beatd.test_beatnet
(the Mac run; beatd/test-mac.sh runs it with BEATD_VENV_BEATNET=.venv, the env it has just built from
beatd/pins/beatnet.txt).

It proves beatd's path, not BeatNet: BeatNet misses beats at 128 bpm (beatd/pins/beatnet.md: 100/127), which is not
fixed or tuned, so its score is logged, not asserted.

Each click track (beatd/pins/click.py, 120 and 128 bpm, its -60 dBFS noise floor, 44100 Hz, CLICK_S = 30 s) gets
NOISE_S = 4 s of the noise floor alone appended, is written to a temporary folder, and goes audio.FileInput at real-time
pace -> core.run -> the BeatNet source in its child (sources/child.py, in env_python('beatnet')). Expected beat k is
heard at start_ms + beat_time * 1000. Tolerances:
  - the registry entry: sources.make('beatnet') is a ChildSource of beatd.sources.beatnet:BeatNetTracker in
    env_python('beatnet')
  - same beats: the beats the child reports (wall ms and confidence) equal those of the same class run in this process
    on the same 44100 Hz samples (the wav as FileInput reads it), fed in 441-frame blocks with FileInput's block times,
    no beatd involved: the same count, every beat within SAME_MS = 0.1 ms, the same confidence. Compared up to the
    audio the child had fed by its last answer
  - the resampler mapping: in the in-process run, every click onset in the 22050 Hz stream BeatNet is fed (the first
    sample above 0.02 after 0.1 s below it), mapped back to wall time through the source's own mapping, is on the
    click's time within SAME_MS = 0.1 ms
  - every read() result passes core.message (core.run checks each one; none may be refused), the child is never
    stopped and never falls behind the audio (sources/child.py's warning; its stop line at the file's end is logged), and the state goes waiting, then locked.
    A read that gets no answer within 20 ms (the child in one of BeatNet's slow feeds, about 45 ms near a beat) skips
    that tick, as sources/child.py intends: counted and logged, not asserted
  - plain python3 without the env (python3 -S, no site-packages, a root with no beatd/.venv-beatnet): making the source
    fails with env_python's one line, naming beatd/.venv-beatnet and its build command
Logged to stderr, not asserted: against the click times, the count of beats within MATCH_MS = 35 ms (one reported beat
per click at most), the worst and median error, the bpm in the last message of the click part; the child's CPU lines
(wall time per block, torch's threads); the states during the 4 s of noise floor alone, and the beats reported there.
Exit 0 and one line 'beatd test_beatnet: ok (N checks)', else the first failure.
"""
import os
import random
import shutil
import statistics
import subprocess
import sys
import tempfile
import wave

from . import audio, core, sources
from .sources import beatnet, child
from .test_audio import load_click

checks = 0
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLICK_S, NOISE_S = 30.0, 4.0
SAME_MS, MATCH_MS = 0.1, 35.0
THRESHOLD, QUIET_S = 0.02, 0.1


def log(m):
    print(m, file=sys.stderr, flush=True)


def ok(cond, what):
    global checks
    if not cond:
        print(f'beatd test_beatnet: FAIL {what}', flush=True)
        sys.exit(1)
    checks += 1


class Recorded(beatnet.BeatNetTracker):
    """the BeatNet tracker, unchanged, plus a record of every beat it takes: (wall ms, confidence, 44100 Hz frames fed
    when it came). In the child the record rides along in each answer (core's message drops it)."""

    def start(self, rate):
        super().start(rate)
        self.record = []

    def beat(self, t):
        super().beat(t)
        self.record.append((self.last_ms, self.last_act, self.pos))

    def read(self, now_ms):
        r = super().read(now_ms)
        return r if r is None else dict(r, record=self.record, fed=self.pos)


class Probe(Recorded):
    """in this process only: also keeps the 22050 Hz stream BeatNet is fed"""

    def start(self, rate):
        super().start(rate)
        self.stream = []

    def feed_hop(self, block):
        self.stream.extend(float(v) for v in block)
        return super().feed_hop(block)


class Last:
    """a ChildSource that keeps its last answer"""

    def __init__(self, src):
        self.src, self.last = src, None

    def __getattr__(self, k):
        return getattr(self.src, k)

    def read(self, now_ms):
        st = self.src.read(now_ms)
        if st is not None:
            self.last = st
        return st


def onsets(samples, rate):
    need, quiet, out = int(QUIET_S * rate), 0, []
    for i, v in enumerate(samples):
        if abs(v) > THRESHOLD:
            if quiet >= need:
                out.append(i)
            quiet = 0
        else:
            quiet += 1
    return out


def no_env(tmp):
    root = os.path.join(tmp, 'root')
    os.makedirs(os.path.join(root, 'beatd', 'pins'))
    shutil.copy(os.path.join(ROOT, 'beatd', 'pins', 'beatnet.txt'), os.path.join(root, 'beatd', 'pins'))
    py = shutil.which('python3', path=os.defpath + os.pathsep + os.environ.get('PATH', ''))
    code = ('from beatd import sources\nfrom beatd.sources import child\n'
            f'child.env_python.__defaults__ = ({root!r},)\n'
            "try:\n    sources.make('beatnet')\nexcept ValueError as e:\n    print(e)\nelse:\n    print('made')")
    env = {k: v for k, v in os.environ.items() if not k.startswith('BEATD_VENV_')}
    r = subprocess.run([py, '-S', '-c', code], cwd=ROOT, env=env, capture_output=True, text=True, timeout=30)
    out = r.stdout.strip()
    ok(r.returncode == 0 and '\n' not in out and 'beatd/.venv-beatnet (no beatd/.venv-beatnet/bin/python3)' in out
       and 'conda create -y -p beatd/.venv-beatnet python=3.10.22 portaudio' in out
       and 'beatd/.venv-beatnet/bin/python -m pip install --no-build-isolation -r beatd/pins/beatnet.txt' in out,
       f'plain python3 without the env: env_python\'s one line with the build command ({r.returncode}, {out!r}, '
       f'{r.stderr.strip()[-200:]!r})')


def registry():
    s = sources.make('beatnet')
    ok(isinstance(s, child.ChildSource) and s.target == 'beatd.sources.beatnet:BeatNetTracker' and s.id == 'beatnet'
       and s.kind == 'beatnet' and s.python == child.env_python('beatnet') and s.needs_audio,
       f'the registry entry: a ChildSource of BeatNetTracker in env_python(\'beatnet\') ({s.target}, {s.python})')


def read_wav(path):
    with wave.open(path, 'rb') as w:
        return audio.mix_pcm16(w.readframes(w.getnframes()), w.getnchannels())


def in_process(path, start_ms):
    """the same class on the same samples, in 441-frame blocks with FileInput's block times, no beatd"""
    x = read_wav(path)
    p = Probe()
    p.start(44100)
    for k, i in enumerate(range(0, len(x), audio.BLOCK)):
        p.feed(x[i:i + audio.BLOCK], start_ms + k * audio.BLOCK / 44100 * 1000.0)
    return p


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
    src = Last(child.ChildSource(child.env_python('beatnet'), 'beatd.test_beatnet:Recorded', 'beatnet',
                                 kind='beatnet', log=logs.append))
    sent = []
    core.run([src], lambda m: sent.append(m) or True, seconds=CLICK_S + NOISE_S + 5, audio=inp, log=logs.append)
    for m in logs:
        log(f'beatd test_beatnet: {bpm} bpm: log: {m}')
    ok(inp.finished, f'{bpm} bpm: the whole file was fed')
    # a read that times out (the child busy with a slow feed) skips one tick by design: counted and logged below.
    # Stopped, or behind the audio, fails. The run ends as soon as the last block is handed over, so a child still in
    # one of its slow feeds then has up to about 0.1 s left; ChildSource's stop line saying so is logged, not a failure.
    bad = [m for m in logs if m.startswith('beatd:') and 'no answer from the child' not in m
           and 'of audio the child had not fed yet' not in m]
    ok(not bad, f'{bpm} bpm: the source never stopped and the child never fell behind ({bad[:2]})')
    ok(sent and all(m == core.message(src, m) for m in sent), f'{bpm} bpm: every message valid')
    ok(src.last is not None, f'{bpm} bpm: the child answered')
    got, fed = src.last['record'], src.last['fed']
    start = inp.start_ms
    log(f'beatd test_beatnet: {bpm} bpm: the child had fed {fed / rate:.2f} s of {len(samples) / rate:.2f} s by its '
        f'last answer; {src.timeouts} reads timed out, {src.answered} answered')

    # same beats: the class in this process, on the same samples and block times
    ref = in_process(path, start)
    want = [(t, c) for t, c, at in ref.record if at <= fed]
    ok(len(got) == len(want), f'{bpm} bpm: the child reports {len(got)} beats, the class in-process {len(want)}')
    diff = max((abs(g[0] - w[0]) for g, w in zip(got, want)), default=0.0)
    ok(diff <= SAME_MS, f'{bpm} bpm: the child\'s beats are the in-process ones within {SAME_MS:g} ms (worst '
                        f'{diff:.6f} ms)')
    ok(all(g[1] == w[1] for g, w in zip(got, want)), f'{bpm} bpm: the same confidence on every beat')
    log(f'beatd test_beatnet: {bpm} bpm: same beats: {len(got)} in the child and in-process, worst difference '
        f'{diff:.6f} ms')

    # the resampler mapping: click onsets in the 22050 Hz stream, mapped back to wall time
    times = click.beat_times(bpm, CLICK_S)
    on = onsets(ref.stream, beatnet.NET_RATE)
    mapped = [ref.wall_ms(2 * j) for j in on]
    clicks = [start + t * 1000.0 for t in times]
    errs = [m - c for m, c in zip(mapped, clicks)]
    ok(len(on) == len(times) and max(abs(e) for e in errs) <= SAME_MS,
       f'{bpm} bpm: {len(on)} onsets in the 22050 Hz stream for {len(times)} clicks, mapped to wall time within '
       f'{SAME_MS:g} ms (worst {max((abs(e) for e in errs), default=0):.4f} ms)')
    log(f'beatd test_beatnet: {bpm} bpm: resampler mapping: {len(on)} click onsets at 22050 Hz -> wall time, error '
        f'{min(errs):+.4f} to {max(errs):+.4f} ms (one 22050 Hz sample is {1000 / beatnet.NET_RATE:.4f} ms)')

    # the score against the clicks: logged, not asserted
    end_ms = start + CLICK_S * 1000.0
    beats = [t for t, _ in want]
    used, err = set(), []
    for b in beats:
        k = min(range(len(clicks)), key=lambda j: abs(clicks[j] - b))
        if abs(clicks[k] - b) <= MATCH_MS and k not in used:
            used.add(k)
            err.append(b - clicks[k])
    playing = [m for m in sent if m['t'] <= end_ms]
    conf = [c for t, c in want if start <= t <= end_ms]
    log(f'beatd test_beatnet: {bpm} bpm: {len(used)} of {len(clicks)} clicks with a beat within {MATCH_MS:g} ms; '
        f'worst {max(abs(e) for e in err):.1f} ms, median {statistics.median(abs(e) for e in err):.1f} ms (signed '
        f'median {statistics.median(err):+.1f}); bpm in the click part\'s last message {playing[-1]["bpm"]}; '
        f'confidence on the clicks median {statistics.median(conf):.3f}, range {min(conf):.3f} to {max(conf):.3f}')

    states = [m['state'] for m in playing]
    ok(states and states[0] == 'waiting' and 'locked' in states
       and all(s == 'waiting' for s in states[:states.index('locked')]),
       f'{bpm} bpm: the state goes waiting, then locked ({runs(states)})')
    log(f'beatd test_beatnet: {bpm} bpm: states while the clicks play: {runs(states)}; first locked at '
        f'{(playing[states.index("locked")]["t"] - start) / 1000:.2f} s')
    noise = [m for m in sent if m['t'] > end_ms]
    noise_beats = [(round((t - end_ms) / 1000, 2), c) for t, c in want if t > end_ms]
    log(f'beatd test_beatnet: {bpm} bpm: {NOISE_S:g} s of the noise floor alone: states '
        f'{runs([m["state"] for m in noise])}; {len(noise_beats)} beats reported there (s after the clicks, '
        f'confidence): {noise_beats}')
    ok(noise, f'{bpm} bpm: messages during the {NOISE_S:g} s of noise alone')
    return max(abs(e) for e in err)


def runs(states):
    out = []
    for s in states:
        if not out or out[-1][0] != s:
            out.append([s, 0])
        out[-1][1] += 1
    return ' -> '.join(f'{s} x{n}' for s, n in out)


def main():
    tmp = tempfile.mkdtemp(prefix='beatd-test-beatnet-')
    try:
        no_env(tmp)
        registry()
        click = load_click()
        worst = 0.0
        for bpm in (120, 128):
            worst = max(worst, track(click, bpm, tmp))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    log(f'beatd test_beatnet: worst {worst:.1f} ms (against the clicks, logged only)')
    print(f'beatd test_beatnet: ok ({checks} checks)', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
