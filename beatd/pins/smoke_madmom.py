"""Smoke test for madmom's online beat tracker on click tracks, fed hop by hop as a live stream would be.

  .venv/bin/python beatd/pins/smoke_madmom.py

The processors are built exactly as madmom's own `DBNBeatTracker online` program builds them (bin/DBNBeatTracker,
io_arguments(online=True) in madmom/processors.py): the same argument parser, parsed with just `online`, so every
setting is the authors' default. Audio goes in the way madmom.audio.signal.Stream delivers it live: 441 new samples
(fps 100 at 44.1 kHz) appended to a 2048-sample buffer, the last 2048 samples wrapped as a Signal, reset=False.
Click wavs are written into .venv/ only. The tempo line is the tempo the madmom source reports: the reported beats fitted
by beatd/tempo.py (beat sources task 6), read after the last beat.
"""
import argparse
import os
import statistics
import sys
import time
import wave

import numpy as np
from madmom.audio import SignalProcessor
from madmom.audio.signal import FRAME_SIZE, Signal
from madmom.features import ActivationsProcessor, DBNBeatTrackingProcessor, RNNBeatProcessor
from madmom.ml.nn import NeuralNetworkEnsemble
from madmom.processors import BufferProcessor, io_arguments

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from click import beat_times, render, write_wav  # noqa: E402
from beatd.tempo import Tempo  # noqa: E402

WAV_DIR = os.path.join(ROOT, '.venv')
MATCH_S = 0.070


def online_args():
    """the argument namespace of `DBNBeatTracker online`, built with the program's own parser calls"""
    p = argparse.ArgumentParser()
    io_arguments(p, output_suffix='.beats.txt', online=True)
    ActivationsProcessor.add_arguments(p)
    SignalProcessor.add_arguments(p, norm=False, gain=0)
    DBNBeatTrackingProcessor.add_arguments(p)
    NeuralNetworkEnsemble.add_arguments(p, nn_files=None)
    args = p.parse_args(['online'])
    args.fps = 100  # set as immutable by bin/DBNBeatTracker
    return args


def read_wav(path):
    with wave.open(path, 'rb') as w:
        rate = w.getframerate()
        data = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2')
    return (data.astype(np.float32) / 32768.0), rate


def run(bpm):
    """feed one click track hop by hop; returns (reported beats with the audio time they were reported at, CPU s, tempo)"""
    path = os.path.join(WAV_DIR, f'click-{bpm}.wav')
    write_wav(path, render(bpm, 60.0, 44100), 44100)
    audio, rate = read_wav(path)

    args = online_args()
    kw = vars(args)
    rnn = RNNBeatProcessor(**kw)
    dbn = DBNBeatTrackingProcessor(**kw)
    hop = int(rate / args.fps)
    frame_size = FRAME_SIZE  # what process_online and Stream use when no frame_size is given; RNN online uses 2048
    buf = BufferProcessor(frame_size)

    reported = []  # (beat time the tracker reports, audio time at the end of the block that reported it)
    cpu = 0.0
    for i in range(len(audio) // hop):
        block = audio[i * hop:(i + 1) * hop]
        data = buf(block)
        sig = Signal(data[-frame_size:], sample_rate=rate, dtype=np.float32, num_channels=1, start=i * hop / rate)
        t0 = time.process_time()
        act = rnn(sig, reset=False)
        beats = dbn(act, reset=False)
        cpu += time.process_time() - t0
        for b in np.atleast_1d(beats):
            reported.append((float(b), (i + 1) * hop / rate))
    return reported, cpu, getattr(dbn, 'tempo', None)


def score(bpm, reported):
    expected = beat_times(bpm)
    used = set()
    matched = []  # (expected time, error s, reported-at audio time)
    for b, at in reported:
        k = min(range(len(expected)), key=lambda j: abs(expected[j] - b))
        if k not in used and abs(expected[k] - b) <= MATCH_S:
            used.add(k)
            matched.append((expected[k], abs(b - expected[k]), at))
    return expected, matched


def tempo_of(reported):
    """the tempo the madmom source reports after the last beat: every reported beat through beatd/tempo.py"""
    tempo = Tempo()
    for b, _ in reported:
        tempo.add(b * 1000.0)
    return tempo.bpm or float('nan')


def main():
    delay = speed = None
    for bpm in (120, 128):
        reported, cpu, _ = run(bpm)
        expected, matched = score(bpm, reported)
        err = statistics.median(e for _, e, _ in matched) * 1000 if matched else float('nan')
        print(f'{bpm} bpm: beats {len(matched)}/{len(expected)}, median error {err:.1f}, '
              f'tempo {tempo_of(reported):.1f}')
        if bpm == 120:
            delay = statistics.median((at - t) * 1000 for t, _, at in matched) if matched else float('nan')
            speed = 60.0 / cpu
    print(f'delay: {delay:.0f}')
    print(f'speed: {speed:.1f}')


if __name__ == '__main__':
    main()
