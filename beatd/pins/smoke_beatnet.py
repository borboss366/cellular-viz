"""Smoke test for BeatNet in its online (causal) mode, fed block by block from click tracks.

  .venv/bin/python beatd/pins/smoke_beatnet.py        (from the worktree root, no arguments)

BeatNet(1, mode='online', inference_model='PF') is the authors' documented online usage (README "Usage example 3").
Its process() takes the whole file at once, so this script drives its own pieces in time order instead: the LOG_SPECT
feature pipe, the BDA CRNN (unidirectional LSTM whose state persists between calls) and the particle filter (which
keeps its counter and path between calls). Nothing in the library is changed. Sample rate 22050 Hz, hop 20 ms,
window 64 ms and fps 50 are BeatNet's own constants; a block is one hop, as in its 'stream' mode buffer.
"""
import os
import statistics
import sys
import time
import wave

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
from click import beat_times, render, write_wav  # noqa: E402

from BeatNet.BeatNet import BeatNet  # noqa: E402

WAV_DIR = os.path.join(ROOT, '.venv', 'clicks')
MATCH_S = 0.070
CONTEXT_FRAMES = 4    # frames recomputed at the start of each slice: half a window of left context plus the diff frame


def click_wav(bpm, rate):
    os.makedirs(WAV_DIR, exist_ok=True)
    path = os.path.join(WAV_DIR, f'click-{bpm}.wav')
    write_wav(path, render(bpm, 60.0, rate), rate)
    return path


def read_wav(path):
    with wave.open(path, 'rb') as w:
        raw = w.readframes(w.getnframes())
        return np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0, w.getframerate()


class BlockFeeder:
    """feeds BeatNet's own classes in time order; a feature frame is computed once its whole window has arrived"""

    def __init__(self):
        np.random.seed(1)  # the particle filter draws from numpy's global generator; BeatNet seeds it with 1 at import
        self.net = BeatNet(1, mode='online', inference_model='PF', plot=[], thread=False)
        self.hop = self.net.log_spec_hop_length
        self.win = self.net.log_spec_win_length
        self.audio = np.zeros(0, dtype=np.float32)
        self.next_frame = 0
        self.reported = 0

    def feed(self, block):
        """append one block; returns the beat times (s) reported because of it"""
        self.audio = np.concatenate([self.audio, block])
        # madmom frames are centred: frame i covers [i*hop - win//2, i*hop - win//2 + win)
        last = (len(self.audio) - (self.win - self.win // 2)) // self.hop
        if last < self.next_frame:
            return []
        first_ctx = max(0, self.next_frame - CONTEXT_FRAMES)
        start = first_ctx * self.hop
        end = last * self.hop + (self.win - self.win // 2)
        feats = self.net.proc.process_audio(self.audio[start:end]).T
        feats = feats[self.next_frame - first_ctx:last - first_ctx + 1]
        with torch.no_grad():
            x = torch.from_numpy(np.ascontiguousarray(feats)).unsqueeze(0).to(self.net.device)
            preds = self.net.model.final_pred(self.net.model(x)[0]).cpu().numpy()
        path = self.net.estimator.process(np.transpose(preds[:2, :]))
        self.next_frame = last + 1
        new = [float(t) for t in path[self.reported:, 0]]
        self.reported = len(path)
        return new


def run(bpm):
    """returns (reported beats as (beat time, audio time when reported), CPU seconds inside the tracker)"""
    audio, rate = read_wav(click_wav(bpm, 22050))
    feeder = BlockFeeder()
    assert rate == feeder.net.sample_rate
    out, cpu = [], 0.0
    for pos in range(0, len(audio), feeder.hop):
        block = audio[pos:pos + feeder.hop]
        c0 = time.process_time()
        new = feeder.feed(block)
        cpu += time.process_time() - c0
        out += [(t, (pos + len(block)) / rate) for t in new]
    return out, cpu


def score(bpm, reported):
    expected = beat_times(bpm)
    used, errors, delays = set(), [], []
    for t, heard in reported:
        k = min(range(len(expected)), key=lambda j: abs(expected[j] - t))
        if abs(expected[k] - t) <= MATCH_S and k not in used:
            used.add(k)
            errors.append(abs(t - expected[k]))
            delays.append(heard - expected[k])
    times = [t for t, _ in reported if t >= 30.0]
    gaps = [b - a for a, b in zip(times, times[1:])]
    tempo = f'{60.0 / statistics.median(gaps):.1f}' if gaps else '-'
    err = f'{statistics.median(errors) * 1000:.1f}' if errors else '-'
    return f'{bpm} bpm: beats {len(used)}/{len(expected)}, median error {err}, tempo {tempo}', delays


def main():
    lines = []
    for bpm in (120, 128):
        reported, cpu = run(bpm)
        line, delays = score(bpm, reported)
        lines.append(line)
        if bpm == 120:
            delay = f'{round(statistics.median(delays) * 1000)}' if delays else '-'
            speed = f'{60.0 / cpu:.1f}'
    print('\n'.join(lines + [f'delay: {delay}', f'speed: {speed}']))


if __name__ == '__main__':
    main()
