"""beatd's child-process source checks, standard library only, no device opened: python3 -m beatd.test_child (the box
can run it too). The child runs in sys.executable, so no tracker env is needed; its source is OnsetSource below.

A click track (beatd/pins/click.py, 120 bpm, 44100 Hz, written to a temporary folder) plays through audio.FileInput
and core.run into ChildSource. Tolerances:
  - same answers (6 s): the same source in-process and in the child, in one run on the same blocks. The source's own
    beat list (its onsets, from the last answer of the run) is the same list, exactly, and every onset is on the
    click track's beat times within 0.1 ms. Messages are compared tick by tick (core reads both at the same t): equal
    on every tick where the child had fed the same blocks; on at most 5 % of the ticks the child is behind by one onset
    (a block still in the pipe at the tick), never ahead
  - a slow child (3 s, its feed sleeps 30 ms a 10 ms block): core sends at most 20 a second for it and for a fake in
    the same run (20.2 allowed, as in test_audio), no two closer than 45 ms; the fake keeps at least 18 a second; at
    least 30 % of the reads get an answer, None or not (a read waits at most the one feed in progress, 30 ms and more
    as macOS stretches the sleep; the timeout is 20 ms, so about half time out); the
    timeout and the falling-behind warnings each come exactly once; the onsets the child did feed are on the beat times
    within 0.1 ms
  - if it dies (3 s each): a child that raises in feed after 50 blocks, and a child killed with SIGKILL after 1 s. The
    source stops with exactly one line naming the error and exit code (exit code 1, or -9 SIGKILL), and a fake source
    in the same run sends to within 0.2 s of the end
  - no orphan: after every run, and 0.5 s after the parent process is killed with SIGKILL, the child's pid is gone
    (within 2 s)
  - the child's prints (stdout and stderr) reach the log line by line, prefixed with the source id
  - env_python: the path when the env is there; else the error names the build command with beatd/.venv-<id>
Exit 0 and one line 'beatd test_child: ok (N checks)', else the first failure.
"""
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time

from . import audio, core, sources
from .sources import child
from .test_audio import load_click

checks = 0
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BPM = 120.0
THRESHOLD, QUIET_S = 0.02, 0.1


def ok(cond, what):
    global checks
    if not cond:
        print(f'beatd test_child: FAIL {what}')
        sys.exit(1)
    checks += 1


class OnsetSource:
    """for these tests only: finds click onsets (the first sample above 0.02 after 0.1 s of quiet) as wall time and
    reports them; 'onsets' rides along in the answer for the checks (core's message drops it)"""
    kind = 'onset'
    needs_audio = True

    def __init__(self, arg='', id='onset'):
        self.id, self.arg, self.onsets, self.rate = id, arg, [], None

    def start(self, rate):
        self.rate, self.quiet, self.blocks = rate, 0, 0

    def feed(self, samples, t_wall_ms):
        need = int(QUIET_S * self.rate)
        for i, v in enumerate(samples):
            if abs(v) > THRESHOLD:
                if self.quiet >= need:
                    self.onsets.append(t_wall_ms + i / self.rate * 1000.0)
                self.quiet = 0
            else:
                self.quiet += 1
        self.blocks += 1

    def read(self, now_ms):
        if not self.onsets:
            return None
        n, last = len(self.onsets), self.onsets[-1]
        bpm = 60000.0 / (last - self.onsets[-2]) if n > 1 else BPM
        return {'t': round(now_ms, 3), 'beats': round((n - 1) + (now_ms - last) * bpm / 60000.0, 6),
                'bpm': round(bpm, 3), 'confidence': 1.0, 'state': 'locked' if n > 1 else 'waiting',
                'onsets': list(self.onsets)}


class SlowOnset(OnsetSource):
    def feed(self, samples, t_wall_ms):
        time.sleep(0.030)
        super().feed(samples, t_wall_ms)


class RaiseAfter(OnsetSource):
    def feed(self, samples, t_wall_ms):
        if self.blocks == int(self.arg):
            raise RuntimeError(f'boom at block {self.blocks}')
        super().feed(samples, t_wall_ms)


class Chatty(OnsetSource):
    def start(self, rate):
        super().start(rate)
        print('hello on stdout')
        print('hello on stderr', file=sys.stderr, flush=True)


class Recorder:
    """a ChildSource that keeps every answer it returned"""

    def __init__(self, src):
        self.src, self.answers = src, []

    def __getattr__(self, k):
        return getattr(self.src, k)

    def read(self, now_ms):
        st = self.src.read(now_ms)
        if st is not None:
            self.answers.append(st)
        return st


def gone(pid, within_s=2.0):
    end = time.monotonic() + within_s
    while True:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return True
        except PermissionError:
            pass
        if time.monotonic() > end:
            return False
        time.sleep(0.02)


def wav(tmp, seconds):
    click = load_click()
    path = os.path.join(tmp, f'click-{seconds:g}.wav')
    if not os.path.exists(path):
        click.write_wav(path, click.render(BPM, seconds, 44100), 44100)
    return path, click.beat_times(BPM, seconds)


def run(path, srcs, logs, seconds):
    inp = audio.FileInput(path)
    sent = []
    core.run(srcs, lambda m: sent.append(m) or True, seconds=seconds + 3, audio=inp, log=logs.append)
    return inp, sent, core.wall_ms()


def make(name, sid, logs, arg=''):
    return child.ChildSource(sys.executable, f'beatd.test_child:{name}', sid, arg, log=logs.append)


def rate_ok(sent, sid, at_least=None):
    ts = [m['t'] for m in sent if m['id'] == sid]
    per_s = (len(ts) - 1) / ((ts[-1] - ts[0]) / 1000.0) if len(ts) > 1 else 0.0
    ok(len(ts) > 1 and per_s <= 20.2, f'{sid}: {per_s:.2f} messages a second (at most 20)')
    ok(all(q - p >= 44.9 for p, q in zip(ts, ts[1:])), f'{sid}: no two messages closer than 45 ms')
    if at_least is not None:
        ok(per_s >= at_least, f'{sid}: {per_s:.2f} messages a second (at least {at_least})')
    return ts


def on_beats(onsets, inp, beats, what):
    want = [inp.start_ms + t * 1000.0 for t in beats][:len(onsets)]
    err = [abs(g - w) for g, w in zip(onsets, want)]
    ok(onsets and max(err) <= 0.1, f'{what}: onsets on the beat times within 0.1 ms (worst {max(err or [0]):.4f} ms)')


def same_answers(tmp):
    path, beats = wav(tmp, 6.0)
    logs = []
    here, there = Recorder(OnsetSource(id='here')), Recorder(make('OnsetSource', 'there', logs))
    inp, sent, _ = run(path, [here, there], logs, 6.0)
    ok(there.answers, 'the child answered')
    ok(there.answers[-1]['onsets'] == here.onsets, f'the child found the same onsets ({len(there.answers[-1]["onsets"])} '
                                                   f'and {len(here.onsets)})')
    ok(len(here.onsets) == len(beats), f'every click found ({len(here.onsets)} of {len(beats)})')
    on_beats(there.answers[-1]['onsets'], inp, beats, 'in the child')
    a = {m['t']: m for m in sent if m['id'] == 'here'}
    b = {m['t']: m for m in sent if m['id'] == 'there'}
    both = sorted(set(a) & set(b))
    na = {st['t']: len(st['onsets']) for st in here.answers}
    nb = {st['t']: len(st['onsets']) for st in there.answers}
    behind = 0
    for t in both:
        if dict(a[t], id=None) != dict(b[t], id=None):
            behind += 1
            ok(nb[t] + 1 == na[t], f'a differing tick has the child one onset behind ({na[t]} and {nb[t]} at {t})')
    ok(len(both) >= 0.9 * len(a), f'the child answered on {len(both)} of {len(a)} ticks')
    ok(behind <= 0.05 * len(both), f'the child one onset behind on {behind} of {len(both)} ticks (at most 5 %)')
    ok(gone(there.proc.pid, 0.0), 'no orphan after run returns')
    ok(not [m for m in logs if 'stopped' in m], f'no source stopped: {logs}')


def slow(tmp):
    path, beats = wav(tmp, 3.0)
    logs = []
    s = Recorder(make('SlowOnset', 'slow', logs))
    fake = sources.make('fake:128')
    inp, sent, _ = run(path, [s, fake], logs, 3.0)
    rate_ok(sent, 'fake', at_least=18.0)
    rate_ok(sent, 'slow')
    reads = s.answered + s.timeouts
    ok(s.answered >= 0.3 * reads, f'the slow child answered {s.answered} of {reads} reads (at least 30 %)')
    timeouts = [m for m in logs if 'no answer from the child within 20 ms' in m]
    ok(len(timeouts) == 1, f'one timeout line (once per 10 s): {timeouts}')
    behind = [m for m in logs if 'of audio behind' in m]
    ok(len(behind) == 1, f'one falling-behind warning: {behind}')
    on_beats(s.answers[-1]['onsets'], inp, beats, 'the slow child')
    ok(gone(s.proc.pid, 0.0), 'no orphan after run returns (slow child)')


def dies(tmp, how):
    path, _ = wav(tmp, 3.0)
    logs = []
    s = make('RaiseAfter', 'boom', logs, '50') if how == 'raise' else make('OnsetSource', 'killed', logs)
    fake = sources.make('fake:128')
    if how == 'kill':
        def killer():
            time.sleep(1.0)
            os.kill(s.proc.pid, signal.SIGKILL)
        threading.Thread(target=killer, daemon=True).start()
    inp, sent, end = run(path, [s, fake], logs, 3.0)
    stopped = [m for m in logs if 'stopped' in m]
    ok(len(stopped) == 1 and s.id in stopped[0], f'{how}: one line for the dead source: {logs}')
    want = ('RuntimeError in feed: boom at block 50', 'exit code 1') if how == 'raise' else ('exit code -9, SIGKILL',)
    ok(all(w in stopped[0] for w in want), f'{how}: the line names {want}: {stopped[0]}')
    others = [m for m in logs if 'stopped' not in m and 'no answer from the child' not in m]
    ok(not others, f'{how}: no other line: {others}')
    ts = [m['t'] for m in sent if m['id'] == 'fake']
    ok(ts and end - ts[-1] <= 200 and ts[0] - inp.start_ms <= 200, f'{how}: the fake sent to the end ({end - ts[-1]:.0f} ms)')
    rate_ok(sent, 'fake', at_least=18.0)
    ok(gone(s.proc.pid, 0.0), f'{how}: no orphan after run returns')


PARENT = r'''
import sys, threading, time
from beatd import audio, core
from beatd.sources import child
s = child.ChildSource(sys.executable, 'beatd.test_child:OnsetSource', 'orphan')
def tell():
    while s.proc is None:
        time.sleep(0.01)
    print(s.proc.pid, flush=True)
threading.Thread(target=tell, daemon=True).start()
core.run([s], lambda m: True, seconds=30, audio=audio.FileInput(sys.argv[1]))
'''


def parent_killed(tmp):
    path, _ = wav(tmp, 6.0)
    p = subprocess.Popen([sys.executable, '-c', PARENT, path], cwd=ROOT, stdout=subprocess.PIPE,
                         stderr=subprocess.DEVNULL, env=dict(os.environ, PYTHONDONTWRITEBYTECODE='1'))
    try:
        pid = int(p.stdout.readline())
        time.sleep(0.5)
        ok(not gone(pid, 0.0), 'the parent\'s child runs')
        p.kill()
        p.wait()
        ok(gone(pid), 'no orphan after the parent is killed with SIGKILL')
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()


def chatty():
    logs = []
    s = make('Chatty', 'chatty', logs)
    s.start(44100)
    end = time.monotonic() + 2.0
    while time.monotonic() < end and len([m for m in logs if 'hello' in m]) < 2:
        s.read(core.wall_ms())
    s.stop()
    ok(sorted(m for m in logs if 'hello' in m) == ['chatty: hello on stderr', 'chatty: hello on stdout'],
       f'the child\'s prints reach beatd\'s stderr, prefixed with the id: {logs}')
    ok(gone(s.proc.pid, 0.0), 'no orphan after stop')


def env(tmp):
    root = os.path.join(tmp, 'repo')
    os.makedirs(os.path.join(root, 'beatd', 'pins'))
    shutil.copy(os.path.join(ROOT, 'beatd', 'pins', 'aubio.txt'), os.path.join(root, 'beatd', 'pins'))
    try:
        child.env_python('aubio', root=root)
        ok(False, 'env_python: a missing env accepted')
    except ValueError as e:
        m = str(e)
        ok('beatd/.venv-aubio' in m and 'conda create -y -p beatd/.venv-aubio python=3.10.22 && '
           'beatd/.venv-aubio/bin/python -m pip install numpy==1.26.4 && beatd/.venv-aubio/bin/python -m pip install '
           '--no-build-isolation -r beatd/pins/aubio.txt' in m, f'env_python: the build command named ({m})')
    py = os.path.join(root, 'beatd', '.venv-aubio', 'bin', 'python3')
    os.makedirs(os.path.dirname(py))
    open(py, 'w').close()
    ok(child.env_python('aubio', root=root) == py, 'env_python: the env\'s python3 when it is there')


def main():
    tmp = tempfile.mkdtemp(prefix='beatd-test-child-')
    try:
        env(tmp)
        chatty()
        same_answers(tmp)
        slow(tmp)
        dies(tmp, 'raise')
        dies(tmp, 'kill')
        parent_killed(tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f'beatd test_child: ok ({checks} checks)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
