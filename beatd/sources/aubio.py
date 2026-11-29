"""The aubio source: aubio's tempo tracker on beatd's audio blocks, in its own env, as a child process (beat sources
task 2).

  aubio[@id]        the registry entry, source(): a ChildSource running AubioTracker in env_python('aubio'),
                    beatd/.venv-aubio, built from the "# build:" lines of beatd/pins/aubio.txt

The tracker is the one pinned in beatd/pins/smoke_aubio.py: the authors' `aubio tempo` defaults (method 'default',
buf 1024, hop 512, 44100 Hz), fed one hop at a time. Nothing is tuned to a signal. beatd's blocks are 441 frames, so
the tracker collects them into hops of exactly 512 samples, in order, none dropped or padded (re-blocking, not
resampling); any rate but 44100 is refused (core then stops this source alone).

aubio and numpy are imported in AubioTracker's constructor, which runs only in the child, so plain python3 imports
beatd.sources without them.

read(now_ms) -> None before the first beat, else { t, beats, bpm, confidence, state }:
  t           now_ms
  bpm         aubio's own tempo, get_bpm()
  beats       fractional beats since this source's first beat, extrapolated to now_ms:
              (beats seen - 1) + (now_ms - last beat) / period, the period from that bpm
  confidence  aubio's own number, get_confidence(). No other score.
  state       'waiting' until two beats have been seen (or while get_bpm() is still 0); then 'locked' while the last
              beat is less than 2 periods old, 'lost' after that
A beat is the tracker's own get_last_s(), which already removes its look-back: a position in the sample stream, which
may lie a little past the samples fed so far (aubio predicts its beats; aubio.md's delay is -10 ms). It becomes wall
time from the t_ms of the beatd block holding that sample, plus the offset into the block (past the last block fed,
from the last block), plus DELAY_MS.
"""
from .child import ChildSource, env_python

# The source's look-back constant, added to every beat: to be measured in brief task 4 on the calibration page, never
# tuned per track.
DELAY_MS = 0.0

RATE = 44100
METHOD, BUF, HOP = 'default', 1024, 512      # `aubio tempo`'s own defaults (python/lib/aubio/cmd.py)
LOST_PERIODS = 2.0
KEEP_BLOCKS = 500       # 5 s of blocks for sample -> wall time; aubio's look-back is one buf (23 ms)


def source(arg='', id='aubio'):
    """the registry entry: the tracker in its own env's python, as a child process"""
    if arg:
        raise ValueError(f'aubio takes no argument ({arg!r})')
    return ChildSource(env_python('aubio'), 'beatd.sources.aubio:AubioTracker', id, kind='aubio')


class AubioTracker:
    """runs inside the child, in beatd/.venv-aubio"""
    kind = 'aubio'
    needs_audio = True

    def __init__(self, arg='', id='aubio'):
        if arg:
            raise ValueError(f'aubio takes no argument ({arg!r})')
        import aubio
        import numpy as np
        self.id, self.aubio, self.np = id, aubio, np
        self.tracker = None

    def start(self, rate):
        if rate != RATE:
            raise ValueError(f'aubio runs at {RATE} Hz here, not {rate} (no resampling)')
        self.tracker = self.aubio.tempo(METHOD, BUF, HOP, RATE)
        self.pending = self.np.zeros(0, dtype=self.np.float32)
        self.blocks = []        # (first sample's position in the stream, t_ms), oldest first
        self.total = 0          # samples fed so far
        self.seen, self.last_ms = 0, None

    def wall_ms(self, pos):
        """a sample position in the stream -> wall ms, from the last block starting at or before it"""
        first, t_ms = self.blocks[0]
        for b in reversed(self.blocks):
            if b[0] <= pos:
                first, t_ms = b
                break
        return t_ms + (pos - first) * 1000.0 / RATE

    def feed(self, samples, t_wall_ms):
        np = self.np
        self.blocks.append((self.total, t_wall_ms))
        if len(self.blocks) > KEEP_BLOCKS:
            del self.blocks[:len(self.blocks) - KEEP_BLOCKS]
        self.total += len(samples)
        buf = np.concatenate([self.pending, np.asarray(samples, dtype=np.float32)])
        k = 0
        while len(buf) - k >= HOP:
            if self.tracker(buf[k:k + HOP])[0]:
                self.seen += 1
                self.last_ms = self.wall_ms(self.tracker.get_last_s() * RATE) + DELAY_MS
            k += HOP
        self.pending = buf[k:]

    def read(self, now_ms):
        if not self.seen:
            return None
        bpm = float(self.tracker.get_bpm())
        since = now_ms - self.last_ms
        if bpm <= 0:
            beats, state = self.seen - 1.0, 'waiting'
        else:
            period = 60000.0 / bpm
            beats = (self.seen - 1) + since / period
            if self.seen < 2:
                state = 'waiting'
            else:
                state = 'locked' if since < LOST_PERIODS * period else 'lost'
        return {'t': round(now_ms, 3), 'beats': round(beats, 6), 'bpm': round(bpm, 3),
                'confidence': round(float(self.tracker.get_confidence()), 4), 'state': state}
