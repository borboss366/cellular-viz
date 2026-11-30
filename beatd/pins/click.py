"""A click track for pinning the trackers: mono 16-bit wav, one click per beat, standard library only.

  python3 beatd/pins/click.py 120 /tmp/click-120.wav            60 s at 120 bpm, 44100 Hz
  python3 beatd/pins/click.py 128 out.wav --seconds 30 --rate 22050

Beat k (k = 0, 1, ...) starts at OFFSET_S + k * 60 / bpm: the click's first sample is the beat time. The smoke scripts
import beat_times() for the expected beats rather than reading anything back from the file. No real music is used.
White noise at -60 dBFS RMS runs under the whole track, clicks included: real input has a noise floor, and digital
silence between clicks trips silence gates (one tracker's -90 dB gate dropped most beats, 28 Nov). It is seeded, the same for every run.
"""
import argparse
import math
import random
import struct
import wave

OFFSET_S = 0.5        # only noise before the first click, so a tracker sees an onset rather than a start-of-file edge
CLICK_S = 0.03        # 30 ms: long enough for 1024-sample blocks at 44.1 kHz to see energy, short enough to stay a click
CLICK_HZ = 1000.0
AMPLITUDE = 0.5       # -6 dBFS peak
NOISE_DBFS = -60.0    # white noise floor, RMS: real audio is never digitally silent, and silence gates must not decide the count
NOISE_SEED = 0        # fixed seed: every run and every tracker gets the same noise samples


def beat_times(bpm, seconds=60.0, offset_s=OFFSET_S):
    """the expected beat times in seconds, every click that starts inside the track"""
    period = 60.0 / bpm
    n = int(math.floor((seconds - offset_s) / period)) + 1
    return [offset_s + k * period for k in range(n) if offset_s + k * period < seconds]


def render(bpm, seconds=60.0, rate=44100, offset_s=OFFSET_S):
    """the track as a list of floats in [-1, 1]: a decaying sine burst at each beat, over a seeded white noise floor"""
    if not (20.0 <= bpm <= 300.0):
        raise ValueError(f'tempo {bpm}: 20-300 bpm')
    out = [0.0] * int(round(seconds * rate))
    n_click = int(CLICK_S * rate)
    # exponential decay to ~1% by the end of the click: a sharp onset, no ringing into the next block
    burst = [AMPLITUDE * math.exp(-4.6 * i / n_click) * math.sin(2 * math.pi * CLICK_HZ * i / rate) for i in range(n_click)]
    for t in beat_times(bpm, seconds, offset_s):
        start = int(round(t * rate))
        for i, v in enumerate(burst[:len(out) - start]):
            out[start + i] = v
    rng = random.Random(NOISE_SEED)
    sigma = 10.0 ** (NOISE_DBFS / 20.0)
    return [s + rng.gauss(0.0, sigma) for s in out]


def write_wav(path, samples, rate):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b''.join(struct.pack('<h', int(round(max(-1.0, min(1.0, s)) * 32767))) for s in samples))


def main():
    ap = argparse.ArgumentParser(description='write a mono click track at a given tempo')
    ap.add_argument('bpm', type=float)
    ap.add_argument('out', help='wav file to write')
    ap.add_argument('--seconds', type=float, default=60.0)
    ap.add_argument('--rate', type=int, default=44100)
    a = ap.parse_args()
    write_wav(a.out, render(a.bpm, a.seconds, a.rate), a.rate)
    print(f'{a.out}: {a.seconds:g} s at {a.bpm:g} bpm, {a.rate} Hz, {len(beat_times(a.bpm, a.seconds))} clicks, first at {OFFSET_S:g} s')


if __name__ == '__main__':
    main()
