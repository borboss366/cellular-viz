"""The BeatNet source: BeatNet's online mode (CRNN + particle filter) on beatd's audio blocks (beat sources task 2).

BeatNet's pins cannot share beatd's live env (numpy 1.23.5, torch), so it runs in its own, beatd/.venv-beatnet (built
from the "# build:" lines of beatd/pins/beatnet.txt), as a child process (sources/child.py): make() is the registry's
entry, BeatNetTracker the class the child runs. BeatNet, torch, numpy and soxr are imported in BeatNetTracker's
constructor, so plain python3 imports beatd.sources without them.

The tracker is beatd/pins/smoke_beatnet.py's BlockFeeder, moved here with its logic unchanged: BeatNet(1,
mode='online', inference_model='PF', plot=[], thread=False), the authors' documented online usage, with its own
constants (22050 Hz, hop 20 ms, window 64 ms, fps 50); its LOG_SPECT, BDA CRNN and particle filter driven in time
order, one 441-sample hop at a time; np.random.seed(1) as BeatNet does at import. Nothing is tuned. The only change is
that the audio before the next slice's start is dropped (the smoke script kept the whole track), which feeds the same
samples to every call, so the same beats, without the buffer growing through a set. torch's thread count is left as
torch sets it and logged.

Rate: beatd delivers 44100 Hz; anything else is refused (core then stops this source alone). BeatNet wants 22050:
soxr's ResampleStream at 'HQ' quality, what BeatNet's own file loading uses (librosa.load's default res_type
'soxr_hq', i.e. soxr.resample(quality='soxr_hq') in librosa 0.11.0). The stream holds back up to about 25 ms of output
(its delay(), pending output, not a shift): its output equals soxr.resample on the whole signal sample for sample, so
22050 Hz sample j is the 44100 Hz input at sample 2j, measured with click onsets (beatd/test_beatnet.py checks it within
0.1 ms). A 44100 Hz sample position becomes wall time through the block it came in: t_wall_ms + (pos - block's first
position) / 44.1.

read(now_ms) -> None before the first beat, else { t, beats, bpm, confidence, state }:
  t           now_ms
  bpm         BeatNet gives no tempo: 60 / the interval between its last two beats (in its own 22050 Hz stream
              seconds), not smoothed (the conductor's flywheel smooths). 0 while only one beat has been seen: there is
              no interval yet (the conductor takes no tempo from a bpm <= 0; the row shows waiting)
  beats       fractional beats since this source's first beat, extrapolated to now_ms:
              (beats seen - 1) + (now_ms - last beat) / period, the period from that bpm (no extrapolation at one beat)
  confidence  BeatNet's own number: the CRNN's beat activation (0-1) at the frame of the last beat, as its particle
              filter reads it: the larger of the beat and downbeat outputs (its classes are exclusive, a downbeat is a
              beat). The frame of a beat at PF time t is round(t * fps) - 1 (the filter counts frame k as (k + 1) / fps)
  state       'waiting' until two beats have been seen; then 'locked' while the last beat is less than 2 periods old,
              'lost' after that (the madmom source's rule)
A beat is the particle filter's beat time t (s of the 22050 Hz stream) -> 44100 Hz position 2 * 22050 * t -> wall
time, plus DELAY_MS.

CPU: every LOG_EVERY_S of audio the child logs the median and the worst wall time per beatd block (10 ms of audio;
most only buffer, every other one runs a hop) and torch's thread count.
"""
import collections
import statistics
import sys
import time

# The source's look-back constant, added to every beat: to be measured in brief task 4 on the calibration page, never
# tuned per track.
DELAY_MS = 0.0

RATE = 44100
NET_RATE = 22050        # BeatNet's own; 2:1, so a 22050 Hz sample is exactly every other 44100 Hz position
LOST_PERIODS = 2.0
CONTEXT_FRAMES = 4      # smoke_beatnet.py's: half a window of left context plus the diff frame
KEEP_BLOCKS = 1000      # 10 s of block times: a beat comes out well under a second after its audio
KEEP_FRAMES = 500       # 10 s of activations at 50 fps
LOG_EVERY_S = 30.0
TARGET = 'beatd.sources.beatnet:BeatNetTracker'


def make(arg='', id='beatnet', log=None):
    """the registry's entry: a ChildSource running BeatNetTracker in beatd/.venv-beatnet (ValueError with the build
    command when the env is missing)"""
    from .child import ChildSource, env_python
    if arg:
        raise ValueError(f'beatnet takes no argument ({arg!r})')
    return ChildSource(env_python('beatnet'), TARGET, id, kind='beatnet', log=log)


def log(m):
    print(m, file=sys.stderr, flush=True)


class BeatNetTracker:
    """runs inside the child, in beatd/.venv-beatnet"""
    kind = 'beatnet'
    needs_audio = True

    def __init__(self, arg='', id='beatnet'):
        if arg:
            raise ValueError(f'beatnet takes no argument ({arg!r})')
        try:
            import numpy as np
            import soxr
            import torch
            from BeatNet.BeatNet import BeatNet
        except ImportError as e:
            raise ValueError(f'the beatnet source needs beatd/.venv-beatnet, built from the "# build:" lines of '
                             f'beatd/pins/beatnet.txt ({e})') from None
        self.id, self.np, self.torch, self.soxr = id, np, torch, soxr
        np.random.seed(1)  # the particle filter draws from numpy's global generator; BeatNet seeds it with 1 at import
        self.net = BeatNet(1, mode='online', inference_model='PF', plot=[], thread=False)
        self.hop = self.net.log_spec_hop_length
        self.win = self.net.log_spec_win_length
        self.fps = round(NET_RATE / self.hop)
        log(f'torch {torch.__version__}, {torch.get_num_threads()} threads (torch\'s own setting)')

    def start(self, rate):
        if rate != RATE:
            raise ValueError(f'beatnet takes {RATE} Hz, not {rate} (it resamples 44100 -> {NET_RATE} only)')
        np = self.np
        self.rs = self.soxr.ResampleStream(RATE, NET_RATE, 1, dtype='float32', quality='HQ')
        self.pending = np.zeros(0, dtype=np.float32)        # resampled, not yet a whole hop
        self.blocks = collections.deque(maxlen=KEEP_BLOCKS)  # (first 44100 Hz position, t_wall_ms, frames)
        self.pos = 0
        # BlockFeeder's state; self.audio starts at 22050 Hz sample self.base
        self.audio, self.base = np.zeros(0, dtype=np.float32), 0
        self.next_frame, self.reported = 0, 0
        self.acts = collections.deque(maxlen=KEEP_FRAMES)    # (frame, activation)
        self.seen, self.last_ms, self.last_t, self.prev_t, self.last_act = 0, None, None, None, 0.0
        self.block_ms, self.hop_ms, self.logged_at = [], [], 0

    # ---- the three calls

    def feed(self, samples, t_wall_ms):
        w0 = time.perf_counter()
        np = self.np
        x = np.asarray(samples, dtype=np.float32)
        self.blocks.append((self.pos, t_wall_ms, len(x)))
        self.pos += len(x)
        y = self.rs.resample_chunk(x)
        if len(y):
            self.pending = np.concatenate([self.pending, y])
        hops = 0
        while len(self.pending) >= self.hop:
            hop, self.pending = self.pending[:self.hop], self.pending[self.hop:]
            hops += 1
            for t in self.feed_hop(hop):
                self.beat(t)
        ms = (time.perf_counter() - w0) * 1000.0
        self.block_ms.append(ms)
        if hops:
            self.hop_ms.append(ms / hops)
        if self.pos - self.logged_at >= LOG_EVERY_S * RATE:
            self.logged_at = self.pos
            self.log_cpu()

    def read(self, now_ms):
        if not self.seen:
            return None
        if self.seen < 2:
            return {'t': round(now_ms, 3), 'beats': 0.0, 'bpm': 0.0, 'confidence': round(self.last_act, 4),
                    'state': 'waiting'}
        bpm = 60.0 / (self.last_t - self.prev_t)
        period = 60000.0 / bpm
        since = now_ms - self.last_ms
        state = 'locked' if since < LOST_PERIODS * period else 'lost'
        beats = (self.seen - 1) + since / period
        return {'t': round(now_ms, 3), 'beats': round(beats, 6), 'bpm': round(bpm, 3),
                'confidence': round(self.last_act, 4), 'state': state}

    # ---- inside

    def log_cpu(self):
        ms, hm = self.block_ms, self.hop_ms
        self.block_ms, self.hop_ms = [], []
        log(f'wall time per block over the last {LOG_EVERY_S:g} s of audio: median '
            f'{statistics.median(ms):.2f} ms, worst {max(ms):.2f} ms ({len(ms)} blocks of 10 ms; the soxr stream '
            f'hands out audio in bursts, so most blocks only buffer); per 20 ms hop of BeatNet: median '
            f'{statistics.median(hm) if hm else 0:.2f} ms ({len(hm)} hops); {self.torch.get_num_threads()} torch '
            'threads')

    def feed_hop(self, block):
        """smoke_beatnet.py's BlockFeeder.feed: append one block; returns the beat times (s) reported because of it.
        Frame indices and slice bounds are in samples of the whole stream; self.audio holds it from self.base on."""
        np, torch = self.np, self.torch
        self.audio = np.concatenate([self.audio, block])
        total = self.base + len(self.audio)
        # madmom frames are centred: frame i covers [i*hop - win//2, i*hop - win//2 + win)
        last = (total - (self.win - self.win // 2)) // self.hop
        if last < self.next_frame:
            return []
        first_ctx = max(0, self.next_frame - CONTEXT_FRAMES)
        start = first_ctx * self.hop
        end = last * self.hop + (self.win - self.win // 2)
        feats = self.net.proc.process_audio(self.audio[start - self.base:end - self.base]).T
        feats = feats[self.next_frame - first_ctx:last - first_ctx + 1]
        with torch.no_grad():
            x = torch.from_numpy(np.ascontiguousarray(feats)).unsqueeze(0).to(self.net.device)
            preds = self.net.model.final_pred(self.net.model(x)[0]).cpu().numpy()
        for k in range(preds.shape[1]):
            self.acts.append((self.next_frame + k, float(max(preds[0, k], preds[1, k]))))
        path = self.net.estimator.process(np.transpose(preds[:2, :]))
        self.next_frame = last + 1
        new = [float(t) for t in path[self.reported:, 0]]
        self.reported = len(path)
        # the next call starts at (next_frame - CONTEXT_FRAMES) * hop; nothing before it is read again
        keep = max(0, self.next_frame - CONTEXT_FRAMES) * self.hop
        if keep > self.base:
            self.audio, self.base = self.audio[keep - self.base:], keep
        return new

    def wall_ms(self, pos):
        """a 44100 Hz stream position -> wall ms, through the block it came in (the nearest block, extrapolated, when
        it is outside the ones kept)"""
        for first, t_ms, n in reversed(self.blocks):
            if first <= pos:
                return t_ms + (pos - first) / RATE * 1000.0
        first, t_ms, _ = self.blocks[0]
        return t_ms + (pos - first) / RATE * 1000.0

    def activation(self, t):
        frame = round(t * self.fps) - 1
        for f, a in reversed(self.acts):
            if f == frame:
                return a
        return 0.0

    def beat(self, t):
        self.seen += 1
        self.prev_t, self.last_t = self.last_t, t
        self.last_ms = self.wall_ms(t * NET_RATE * (RATE // NET_RATE)) + DELAY_MS
        self.last_act = self.activation(t)
