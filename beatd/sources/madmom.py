"""The madmom source: madmom's online beat tracker (RNN + DBN) on beatd's audio blocks (beat sources task 2).

The tracker is the one pinned in beatd/pins/smoke_madmom.py: the processors built from `DBNBeatTracker online`'s own
argument defaults (fps 100, frame 2048, hop 441, 44.1 kHz), fed as madmom.audio.signal.Stream feeds them live: each
441-sample block appended to a 2048-sample BufferProcessor, the last 2048 samples wrapped as a Signal, reset=False.
The authors' live settings; nothing is tuned to a signal. beatd's blocks are exactly one madmom hop, so the source
refuses any other rate or block length (core then stops it alone); it never resamples.

madmom and numpy are imported in the constructor, so plain python3 imports beatd.sources without them.

read(now_ms) -> None before the first beat, else { t, beats, bpm, confidence, state }:
  t           now_ms
  bpm         fitted over the recent beats by beatd/tempo.py (the mean gap of the last 8 beats, one odd gap left out;
              brief task 6), fed each beat's reported time; before the second beat, the DBN's own tempo as before
  beats       fractional beats since this source's first beat, extrapolated to now_ms:
              (beats seen - 1) + (now_ms - last beat) / period, the period from the DBN's own tempo (60 / the
              interval between its last two beats), as before task 6: the brief keeps the beat count and the state
              exactly as they were, so they do not take the fitted tempo
  confidence  madmom's own number: the RNN's beat activation (0-1) at the frame of the last beat. No other score.
  state       'waiting' until two beats have been seen; then 'locked' while the last beat is less than 2 periods old,
              'lost' after that (2 of the DBN's own periods, as beats)
madmom's online DBN has no threshold and may keep reporting beats on a noise floor; the state can stay 'locked' then,
and the low confidence is what shows it: 0.006-0.023 on noise against a median of 0.29 on the 128 bpm clicks (but 0.023
on the 120 bpm clicks, where its beat lands one frame before the activation peak; beatd/test_madmom.py logs both).
A beat madmom reports on a block's frame gets that block's t_wall_ms (madmom's own frame time, the convention of the
smoke script's numbers), plus DELAY_MS.
"""
from ..tempo import Tempo

# The source's look-back constant, added to every beat (t_wall_ms + DELAY_MS), one for every track, never tuned per
# track. From the QA box's click-delay step (#401, qa/bakeoff.sh) on the click sections of session mac-3 (30 Nov,
# #389): live madmom's beats come about 18 ms before the click, so +18 moves them onto it. (The first estimate, from
# the box's own tooling before #401, was 13 ms.)
DELAY_MS = 18.0  # from click-track sections 30 Nov, mac-3

RATE = 44100
HOP = 441               # fps 100 at 44.1 kHz: one madmom frame per beatd block
LOST_PERIODS = 2.0

NO_ENV = ('the madmom source needs the live env: build beatd/.venv from the "# build:" lines of '
          'beatd/pins/beatd.txt')


def online_args():
    """the argument namespace of `DBNBeatTracker online`, built with the program's own parser calls (as the smoke
    script does)"""
    import argparse
    from madmom.audio import SignalProcessor
    from madmom.features import ActivationsProcessor, DBNBeatTrackingProcessor
    from madmom.ml.nn import NeuralNetworkEnsemble
    from madmom.processors import io_arguments
    p = argparse.ArgumentParser()
    io_arguments(p, output_suffix='.beats.txt', online=True)
    ActivationsProcessor.add_arguments(p)
    SignalProcessor.add_arguments(p, norm=False, gain=0)
    DBNBeatTrackingProcessor.add_arguments(p)
    NeuralNetworkEnsemble.add_arguments(p, nn_files=None)
    args = p.parse_args(['online'])
    args.fps = 100  # set as immutable by bin/DBNBeatTracker
    return args


class MadmomSource:
    kind = 'madmom'
    needs_audio = True

    def __init__(self, arg='', id='madmom'):
        if arg:
            raise ValueError(f'madmom takes no argument ({arg!r})')
        try:
            import numpy as np
            from madmom.audio.signal import FRAME_SIZE, Signal
            from madmom.features import DBNBeatTrackingProcessor, RNNBeatProcessor
            from madmom.processors import BufferProcessor
        except ImportError as e:
            raise ValueError(f'{NO_ENV} ({e})') from None
        self.id = id
        self.np, self.Signal, self.frame_size = np, Signal, FRAME_SIZE
        self._Rnn, self._Dbn, self._Buffer = RNNBeatProcessor, DBNBeatTrackingProcessor, BufferProcessor
        self.rnn = self.dbn = self.buf = None

    def start(self, rate):
        if rate != RATE:
            raise ValueError(f'madmom runs at {RATE} Hz, not {rate} (no resampling)')
        kw = vars(online_args())
        self.rnn, self.dbn = self._Rnn(**kw), self._Dbn(**kw)
        self.buf = self._Buffer(self.frame_size)
        self.frames = 0
        self.seen, self.last_ms, self.last_act = 0, None, 0.0
        self.tempo = Tempo()

    def feed(self, samples, t_wall_ms):
        if len(samples) != HOP:
            raise ValueError(f'a block of {len(samples)} frames (madmom needs exactly {HOP}, one hop)')
        np = self.np
        data = self.buf(np.asarray(samples, dtype=np.float32))
        sig = self.Signal(data[-self.frame_size:], sample_rate=RATE, dtype=np.float32, num_channels=1,
                          start=self.frames * HOP / RATE)
        act = self.rnn(sig, reset=False)
        beats = np.atleast_1d(self.dbn(act, reset=False))
        self.frames += 1
        if len(beats):      # one frame in, so at most one beat out, on this frame
            self.seen += 1
            self.last_ms = t_wall_ms + DELAY_MS
            self.tempo.add(self.last_ms)
            self.last_act = float(np.asarray(act).ravel()[-1])

    def read(self, now_ms):
        if not self.seen:
            return None
        own = float(self.dbn.tempo)
        period = 60000.0 / own   # beats and state: the DBN's last gap, unchanged by task 6
        bpm = own if self.tempo.bpm is None else self.tempo.bpm
        since = now_ms - self.last_ms
        if self.seen < 2:
            state = 'waiting'
        else:
            state = 'locked' if since < LOST_PERIODS * period else 'lost'
        beats = (self.seen - 1) + since / period
        return {'t': round(now_ms, 3), 'beats': round(beats, 6), 'bpm': round(bpm, 3),
                'confidence': round(self.last_act, 4), 'state': state}

