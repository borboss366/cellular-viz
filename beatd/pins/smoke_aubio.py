"""Smoke test for the aubio pin: click tracks at 120 and 128 bpm fed to aubio.tempo one hop at a time, in time order.

  .venv/bin/python beatd/pins/smoke_aubio.py        (from the worktree root, no arguments)

Settings are the authors' `aubio tempo` defaults (python/lib/aubio/cmd.py: method 'default', buf 1024, hop 512, the
file's own rate, here click.py's 44100 Hz). Beat times are the tracker's own get_last_s(), which already subtracts its
look-back. Wav files go in .venv/ only.
"""
import os
import statistics
import subprocess
import sys
import time
import wave

import aubio
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from click import beat_times  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
WAV_DIR = os.path.join(ROOT, '.venv')
METHOD = 'default'
BUF_SIZE = 1024
HOP_SIZE = 512
MATCH_S = 0.070


def make_click(bpm):
    path = os.path.join(WAV_DIR, f'click-{bpm}.wav')
    subprocess.run([sys.executable, os.path.join(HERE, 'click.py'), str(bpm), path], check=True, stdout=subprocess.DEVNULL)
    return path


def read_wav(path):
    with wave.open(path, 'rb') as w:
        rate = w.getframerate()
        raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0, rate


def run(bpm):
    """feeds the track hop by hop; returns [(beat_s, reported_at_s)], the final tempo and CPU seconds in the tracker"""
    samples, rate = read_wav(make_click(bpm))
    tracker = aubio.tempo(METHOD, BUF_SIZE, HOP_SIZE, rate)
    reports = []
    cpu = 0.0
    for start in range(0, len(samples), HOP_SIZE):
        block = samples[start:start + HOP_SIZE]
        if len(block) < HOP_SIZE:
            block = np.concatenate([block, np.zeros(HOP_SIZE - len(block), dtype=np.float32)])
        t0 = time.process_time()
        is_beat = tracker(block)
        beat_s = tracker.get_last_s() if is_beat[0] else None
        cpu += time.process_time() - t0
        if beat_s is not None:
            reports.append((beat_s, (start + HOP_SIZE) / rate))
    return reports, tracker.get_bpm(), cpu


def score(bpm, reports):
    """matches each reported beat to its nearest expected beat within ±70 ms; one match per expected beat"""
    expected = beat_times(bpm)
    hits = {}  # expected index -> list of (|error|, reported_at)
    for beat_s, at_s in reports:
        k = min(range(len(expected)), key=lambda i: abs(expected[i] - beat_s))
        if abs(expected[k] - beat_s) <= MATCH_S:
            hits.setdefault(k, []).append((abs(expected[k] - beat_s), at_s))
    errors = [min(e for e, _ in h) for h in hits.values()]
    delays = [min(a for _, a in h) - expected[k] for k, h in hits.items()]
    return len(hits), len(expected), errors, delays


def main():
    delay = speed = None
    for bpm in (120, 128):
        reports, tempo, cpu = run(bpm)
        found, n, errors, delays = score(bpm, reports)
        med = f'{statistics.median(errors) * 1000:.1f}' if errors else '-'
        print(f'{bpm} bpm: beats {found}/{n}, median error {med}, tempo {tempo:.1f}')
        if bpm == 120:
            delay = round(statistics.median(delays) * 1000) if delays else '-'
            speed = f'{60.0 / cpu:.1f}' if cpu > 0 else '-'
    print(f'delay: {delay}')
    print(f'speed: {speed}')


if __name__ == '__main__':
    main()
