"""A source that runs in its own env, as a child process (beat sources task 2): the parent side of beatd/child.py,
whose docstring states the protocol.

The trackers' pins cannot share beatd's live env (numpy 2.2.6 there, 1.26.4 for aubio, 1.23.5 for BeatNet), so each
keeps its own env, beatd/.venv-<pin id>, and beatd runs that source in that env's python:

  ChildSource(env_python('aubio'), 'beatd.sources.aubio:AubioTracker', 'aubio')

BEATD_VENV_<PIN ID> overrides that path (env_path), for beatd/test-mac.sh, which has the env at .venv already.

It has the three calls of every source (see fake.py) and a fourth, stop(), which core.run calls at its end.
  start(rate)   spawns the child (cwd the repo root) and sends start. Never raises: a child that cannot start raises
                on the next feed or read, so core stops this source alone.
  feed()        never blocks on the pipe: the block goes on a queue, which a writer thread writes in order. No block
                is dropped; beats keep their block times, so a late beat is still stamped right. When the blocks the
                child has not fed yet (in the queue, the pipe or the child's own queue) stand for more than BEHIND_S of
                audio, one warning, at most once per LOG_EVERY_S.
  read(now_ms)  sends read and waits READ_TIMEOUT_S for the answer; on a timeout, None for this tick (core sends
                nothing for None), logged at most once per LOG_EVERY_S. A late answer is dropped (each read has a
                sequence number).
  stop()        closes the child's stdin, waits STOP_WAIT_S for it to exit, then kills it.
When the child has died or reported an error, the next feed or read raises ChildError with the child's error text and
exit code (core then stops this source alone). No restart.
The child's stderr goes to the log line by line, prefixed with the source id.
"""
import json
import os
import queue
import signal
import subprocess
import sys
import threading
import time

from .. import child as proto

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# 20 ms, 0.4 of a 50 ms tick: the child answers at once unless a feed is in progress (one 10 ms block, a few ms for a
# tracker), so a healthy child is far inside it; core reads its sources one after another inside one tick, so even
# two stalled children leave room for the rest and the 20 a second holds.
READ_TIMEOUT_S = 0.020
BEHIND_S = 1.0
LOG_EVERY_S = 10.0
STOP_WAIT_S = 1.0
_NO_REPLY = object()


class ChildError(Exception):
    """the child died or its source raised; the message has the child's error and exit code"""


def env_path(pin_id):
    """the env's folder: beatd/.venv-<pin_id>, or BEATD_VENV_<PIN_ID> (upper case, - as _) when set, relative to the
    repo root or absolute. beatd/test-mac.sh sets it (BEATD_VENV_BEATNET=.venv) to run a source's test in the env it
    has just built from the pins, so it builds no second env"""
    return os.environ.get('BEATD_VENV_' + pin_id.upper().replace('-', '_')) or f'beatd/.venv-{pin_id}'


def env_python(pin_id, root=ROOT):
    """<env_path(pin_id)>/bin/python3; when missing, ValueError with the command that builds it: the "# build:"
    lines of beatd/pins/<pin_id>.txt with .venv changed to that folder, as tools/start-beatd.sh does"""
    env = env_path(pin_id)
    py = os.path.join(root, env, 'bin', 'python3')
    if os.path.isfile(py):
        return py
    pins = os.path.join(root, 'beatd', 'pins', f'{pin_id}.txt')
    try:
        with open(pins) as f:
            steps = [ln[len('# build: '):].strip() for ln in f if ln.startswith('# build: ')]
    except OSError:
        steps = []
    how = (' && '.join(s.replace('.venv', env) for s in steps) if steps
           else f'no "# build:" lines in beatd/pins/{pin_id}.txt')
    raise ValueError(f'the {pin_id} source needs its own env {env} (no {env}/bin/python3); build it from the repo '
                     f'root: {how}')


def exit_text(code):
    if code is None:
        return 'still running'
    if code < 0:
        try:
            return f'exit code {code}, {signal.Signals(-code).name}'
        except ValueError:
            return f'exit code {code}'
    return f'exit code {code}'


class ChildSource:
    def __init__(self, python, target, id, arg='', needs_audio=True, kind=None, log=None, cwd=ROOT):
        self.python, self.target, self.id, self.arg, self.cwd = python, target, id, arg, cwd
        self.needs_audio = needs_audio
        self.kind = kind or target.partition(':')[0].rpartition('.')[2]
        self.log = log or (lambda m: print(m, file=sys.stderr, flush=True))
        self.proc = None

    # ---- the three calls

    def start(self, rate=None):
        self.rate, self.error, self.child_error, self.eof = rate, None, None, False
        self.q, self.wlock, self.cond = queue.Queue(), threading.Lock(), threading.Condition()
        self.seq, self.want, self.reply = 0, 0, _NO_REPLY
        self.queued, self.fed = 0, 0            # frames handed to feed(), frames the child says it has fed
        self.stopping, self.last_timeout, self.timeouts, self.answered, self.last_behind = False, None, 0, 0, None
        argv = [self.python, '-m', 'beatd.child', self.target, self.id] + ([self.arg] if self.arg else [])
        try:
            self.proc = subprocess.Popen(argv, cwd=self.cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         stderr=subprocess.PIPE)
        except OSError as e:
            self.error = f'cannot start the child ({self.python}): {e}'
            return
        self._write(proto.pack(proto.START, json.dumps({'rate': rate}).encode()))
        for fn, name in ((self._writer, 'write'), (self._reader, 'read'), (self._stderr, 'stderr')):
            t = threading.Thread(target=fn, name=f'beatd-{self.id}-{name}', daemon=True)
            t.start()
            setattr(self, f'_t_{name}', t)

    def feed(self, samples, t_wall_ms):
        self._check()
        body = proto.FEED.pack(t_wall_ms) + proto.samples_bytes(samples)
        self.queued += len(samples)
        self.q.put(body)
        if self.rate:
            behind = (self.queued - self.fed) / self.rate
            if behind > BEHIND_S and self._due('last_behind'):
                self.log(f'beatd: {self.id}: the child is {behind:.1f} s of audio behind (nothing is dropped; '
                         'beats keep their block times)')

    def read(self, now_ms):
        self._check()
        deadline = time.monotonic() + READ_TIMEOUT_S
        with self.cond:
            self.seq += 1
            self.want, self.reply = self.seq, _NO_REPLY
        # the writer may be in the middle of one feed frame; never wait past the deadline for it
        if self.wlock.acquire(timeout=READ_TIMEOUT_S):
            try:
                self.proc.stdin.write(proto.pack(proto.READ_K, proto.READ.pack(self.seq, now_ms)))
                self.proc.stdin.flush()
            except (OSError, ValueError):
                pass                            # the child is gone; the reader sees its end
            finally:
                self.wlock.release()
        with self.cond:
            while self.reply is _NO_REPLY and not self.eof and not self.child_error:
                left = deadline - time.monotonic()
                if left <= 0:
                    break
                # macOS stretches a wait by up to half its length (core.sleep_until): half of what is left at a time
                self.cond.wait(left / 2 if left > 0.001 else left)
            reply = self.reply
        if reply is not _NO_REPLY:
            self.answered += 1
            return reply
        self._check()
        self.timeouts += 1
        if self._due('last_timeout'):
            self.log(f'beatd: {self.id}: no answer from the child within {READ_TIMEOUT_S * 1000:g} ms, nothing sent '
                     f'this tick ({self.timeouts} so far; logged once per {LOG_EVERY_S:g} s at most)')
        return None

    def stop(self):
        if self.proc is None:
            return
        self.stopping = True
        self.q.put(None)
        self._t_write.join(0.2)
        behind = (self.queued - self.fed) / self.rate if self.rate else 0.0
        if self.proc.poll() is None and behind > 0.05:
            self.log(f'beatd: {self.id}: stopped with {behind:.1f} s of audio the child had not fed yet')
        if not self._t_write.is_alive():
            try:
                self.proc.stdin.close()
            except OSError:
                pass
        try:
            self.proc.wait(STOP_WAIT_S)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        self._t_read.join(0.5)
        self._t_stderr.join(0.5)

    # ---- inside

    def _due(self, attr):
        now = time.monotonic()
        last = getattr(self, attr)
        if last is not None and now - last < LOG_EVERY_S:
            return False
        setattr(self, attr, now)
        return True

    def _check(self):
        if self.error:
            raise ChildError(self.error)
        if self.proc is None:
            raise ChildError('not started')
        if not (self.child_error or self.eof or self.proc.poll() is not None):
            return
        self._t_read.join(1.0)                  # an error frame in the pipe is read before the end
        try:
            code = self.proc.wait(1.0)
        except subprocess.TimeoutExpired:
            code = None
        e = self.child_error
        what = (f'{e.get("type")} in {e.get("call")}: {e.get("text")}' if e else 'the child ended without an error')
        self.error = f'child {self.target}: {what} ({exit_text(code)})'
        raise ChildError(self.error)

    def _write(self, frame):
        with self.wlock:
            try:
                self.proc.stdin.write(frame)
                self.proc.stdin.flush()
                return True
            except (OSError, ValueError):
                return False

    def _writer(self):
        while True:
            body = self.q.get()
            if body is None or self.stopping:
                return
            if not self._write(proto.pack(proto.FEED_K, body)):
                return

    def _reader(self):
        f = self.proc.stdout
        while True:
            try:
                fr = proto.read_frame(f)
            except (OSError, ValueError):
                fr = None
            if fr is None:
                with self.cond:
                    self.eof = True
                    self.cond.notify_all()
                return
            kind, body = fr
            with self.cond:
                if kind == proto.ANSWER_K:
                    seq, fed = proto.ANSWER.unpack_from(body)
                    self.fed = fed
                    if seq == self.want:
                        self.reply = json.loads(body[proto.ANSWER.size:])
                        self.cond.notify_all()
                elif kind == proto.ERROR_K:
                    self.child_error = json.loads(body)
                    self.cond.notify_all()

    def _stderr(self):
        for raw in iter(self.proc.stderr.readline, b''):
            self.log(f'{self.id}: {raw.decode("utf-8", "replace").rstrip()}')
