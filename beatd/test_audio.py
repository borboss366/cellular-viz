"""beatd's audio checks, standard library only, no device opened: python3 -m beatd.test_audio (the box runs it too).

The file input plays a click track (beatd/pins/click.py, 6 s at 120 bpm, 44100 Hz, written to a temporary folder)
through core.run into a test source and a fake source. Tolerances:
  - continuity: consecutive block times differ by block / rate * 1000 ms (10 ms) within 0.01 ms
  - correct times: every click is found, and its onset as wall time (block t_ms + index / rate * 1000) equals
    start_ms + beat_time * 1000 within 0.1 ms (the onset is the first sample above 0.02 after 0.1 s of quiet: the click
    track's second sample, 0.023 ms after the beat)
  - pacing: no block is fed before its last sample is due (t_ms + length / rate * 1000), none later than 50 ms after
    it; the whole file takes its own length within 0.2 s
  - the core: at most 20 messages a second per source while audio is fed (20.2 allowed: 1 %, over the span of its
    messages), no two closer than 45 ms (0.9 of a period), and a source that raises in feed stops alone
  - the live-time conversion (StreamClock), on fake time_info numbers: callbacks 5-20 ms late (single, and runs of
    them), stream clock drift of +-50 ppm, a wall clock step: block times stay on the ADC times within 0.1 ms
  - the silence warning: once after 2 s of exact zeros (not at 1.99 s), never on the noise floor
  - the device match and the mono mixes: exact
  - the timing test's check (beatd.timing, on fake blocks): PASS on 1000 blocks 10 ms apart within 0.5 ms; FAIL on a
    gap 0.6 ms off, on one dropped block, on all exact zeros (naming the permission setting) and on no block
Exit 0 and one line 'beatd test_audio: ok (N checks)', else the first failure.
"""
import array
import importlib.util
import os
import random
import shutil
import struct
import sys
import tempfile

from . import audio, core, sources, timing

checks = 0
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BPM, SECONDS = 120.0, 6.0
THRESHOLD, QUIET_S = 0.02, 0.1


def ok(cond, what):
    global checks
    if not cond:
        print(f'beatd test_audio: FAIL {what}')
        sys.exit(1)
    checks += 1


def load_click():
    spec = importlib.util.spec_from_file_location('click', os.path.join(ROOT, 'beatd', 'pins', 'click.py'))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class ClickSource:
    """for these tests only: records every block (t_ms, length, wall time fed) and every click onset as wall time"""
    kind = 'test'
    needs_audio = True

    def __init__(self, id='test'):
        self.id, self.blocks, self.onsets, self.rate = id, [], [], None

    def start(self, rate):
        self.rate, self.quiet, self.n = rate, 0, 0

    def feed(self, samples, t_wall_ms):
        self.blocks.append((t_wall_ms, len(samples), core.wall_ms()))
        need = int(QUIET_S * self.rate)
        for i, v in enumerate(samples):
            if abs(v) > THRESHOLD:
                if self.quiet >= need:
                    self.onsets.append(t_wall_ms + i / self.rate * 1000.0)
                self.quiet = 0
            else:
                self.quiet += 1

    def read(self, now_ms):
        return {'t': now_ms, 'beats': float(len(self.onsets)), 'bpm': BPM, 'confidence': 1.0, 'state': 'locked'}


class Broken(ClickSource):
    def feed(self, samples, t_wall_ms):
        self.blocks.append(t_wall_ms)
        raise RuntimeError('boom')

    def read(self, now_ms):
        return None


def file_run(tmp):
    click = load_click()
    path = os.path.join(tmp, 'click-120.wav')
    click.write_wav(path, click.render(BPM, SECONDS, 44100), 44100)
    inp = audio.FileInput(path)
    test, fake, broken = ClickSource(), sources.make('fake:128'), Broken('broken')
    sent, logs = [], []
    n = core.run([test, fake, broken], lambda m: sent.append(m) or True, seconds=SECONDS + 3, audio=inp,
                 log=logs.append)
    end = core.wall_ms()
    rate, step = inp.rate, inp.block / inp.rate * 1000.0
    ok(inp.finished and end - inp.start_ms < (SECONDS + 1) * 1000, f'the run ends at the end of the file ({(end - inp.start_ms) / 1000:.2f} s)')

    # continuity
    b = test.blocks
    ok(sum(x[1] for x in b) == int(SECONDS * rate), f'every frame fed once ({sum(x[1] for x in b)})')
    ok(all(x[1] == inp.block for x in b[:-1]), 'every block but the last is a full block')
    gaps = [q[0] - p[0] for p, q in zip(b, b[1:])]
    ok(all(abs(g - step) <= 0.01 for g in gaps), f'consecutive block times {step} ms apart (worst {max(abs(g - step) for g in gaps):.4f})')
    ok(abs(b[0][0] - inp.start_ms) <= 1e-6, 'the first block starts at start_ms')

    # correct times
    want = [inp.start_ms + t * 1000.0 for t in click.beat_times(BPM, SECONDS)]
    ok(len(test.onsets) == len(want), f'every click found ({len(test.onsets)} of {len(want)})')
    err = [abs(g - w) for g, w in zip(test.onsets, want)]
    ok(max(err) <= 0.1, f'click onsets on the beat times within 0.1 ms (worst {max(err):.4f} ms)')

    # pacing
    late = [fed - (t + n / rate * 1000.0) for t, n, fed in b]
    ok(min(late) >= 0, f'no block fed before its last sample is due ({min(late):.3f} ms)')
    ok(max(late) <= 50, f'every block fed within 50 ms of its last sample ({max(late):.2f} ms)')
    took = b[-1][2] - inp.start_ms
    ok(abs(took - SECONDS * 1000) <= 200, f'the file takes its own length within 0.2 s ({took / 1000:.3f} s)')

    # the core: 20 a second, the broken source stops alone
    for sid in ('test', 'fake'):
        ts = [m['t'] for m in sent if m['id'] == sid]
        per_s = (len(ts) - 1) / ((ts[-1] - ts[0]) / 1000.0) if len(ts) > 1 else 0.0
        ok(len(ts) > 1 and per_s <= 20.2, f'{sid}: {per_s:.2f} messages a second (at most 20)')
        ok(all(q - p >= 44.9 for p, q in zip(ts, ts[1:])), f'{sid}: no two messages closer than 45 ms ({min(q - p for p, q in zip(ts, ts[1:])):.2f})')
    ok(n == len(sent) and len(broken.blocks) == 1, f'the broken source was fed once, then stopped ({len(broken.blocks)} feeds)')
    ok(len(logs) == 1 and 'broken: stopped' in logs[0] and 'feed' in logs[0], f'one line for the broken source: {logs}')


def stream_clock():
    rng = random.Random(1)
    rate, block, latency_s = 44100, 441, 0.012
    for name, ppm, late_at, step_at in (
            ('every 3rd callback 5-20 ms late', 0.0, lambda k: k % 3 == 1, None),
            ('runs of 10 late callbacks', 0.0, lambda k: (k // 10) % 3 == 1, None),
            ('30 % late, +50 ppm drift', 50.0, lambda k: rng.random() < 0.3, None),
            ('30 % late, -50 ppm drift', -50.0, lambda k: rng.random() < 0.3, None),
            ('a +2 s wall clock step', 0.0, lambda k: k % 4 == 2, 300)):
        sc, adc0, off, worst = audio.StreamClock(), 1234.5, 1.7e12, 0.0
        for k in range(1000):   # 10 s of callbacks
            adc = adc0 + k * block / rate
            current = adc + block / rate + latency_s
            def wall_of(s):     # the true wall time of stream time s
                return s * 1000.0 * (1 + ppm * 1e-6) + off + (2000.0 if step_at is not None and k >= step_at else 0.0)
            lag = rng.uniform(5.0, 20.0) if k and late_at(k) else rng.uniform(0.0, 0.02)
            got = sc.wall_ms(adc, current, wall_of(current) + lag)
            if step_at is not None and step_at <= k < step_at + 4:
                continue        # until the first on-time callback after the step
            worst = max(worst, abs(got - wall_of(adc)))
        ok(worst <= 0.1, f'stream clock, {name}: block times on the ADC times within 0.1 ms (worst {worst:.4f} ms)')


def silence():
    rate = 44100
    w = audio.SilenceWatch(rate)
    zero = array.array('f', [0.0] * 441)
    hits = [w.push(zero) for _ in range(199)]
    ok(not any(hits), 'no silence warning at 1.99 s')
    ok(w.push(zero), 'the silence warning at 2 s of exact zeros')
    ok(not any(w.push(zero) for _ in range(500)), 'the warning only once')
    w = audio.SilenceWatch(rate)
    rng = random.Random(2)
    noise = [array.array('f', [rng.gauss(0, 0.001) for _ in range(441)]) for _ in range(10)]
    ok(not any(w.push(noise[k % 10]) for k in range(400)), 'no warning on a noise floor')
    w = audio.SilenceWatch(rate)
    one = array.array('f', [0.0] * 440 + [0.5])
    ok(not any(w.push(zero if k % 150 else one) for k in range(600)), 'a sample now and then resets the count')
    ok('Privacy & Security > Microphone' in audio.SILENCE_WARNING, 'the warning names the permission setting')


def pure():
    devs = [{'name': 'MacBook Pro Microphone', 'max_input_channels': 1}, {'name': 'MacBook Pro Speakers', 'max_input_channels': 0},
            {'name': 'M-Track 2X2', 'max_input_channels': 2}, {'name': 'BlackHole 2ch', 'max_input_channels': 2}]
    ok(audio.find_device(devs, 'm-track')[0] == 2, 'device: a part of the name, any case')
    ok(audio.find_device(devs, 'macbook pro')[0] == 0, 'device: outputs are not counted')
    for part in ('nope', 'b', 'h'):
        try:
            audio.find_device(devs, part)
            ok(False, f'device {part!r} accepted')
        except audio.AudioError as e:
            ok("'M-Track 2X2'" in str(e) and 'Speakers' not in str(e), f'device {part!r}: refused, the inputs listed ({e})')
    raw = struct.pack('<4f', 0.5, -0.25, 1.0, 0.0)
    ok(list(audio.mix_float32(raw, 2)) == [0.125, 0.5] and list(audio.mix_float32(raw, 1)) == [0.5, -0.25, 1.0, 0.0], 'float32 mono mix: the mean')
    pcm = struct.pack('<4h', 16384, -16384, 32767, -32768)
    ok(list(audio.mix_pcm16(pcm, 2)) == [0.0, -1 / 65536] and audio.mix_pcm16(pcm, 1)[0] == 0.5, 'pcm16 mono mix: the mean')


def timing_check():
    rng = random.Random(3)
    def blocks(n=1000, jitter=0.4, zeros=False, gap_at=None):
        out = []
        for k in range(n):
            t = 1.7e12 + k * 10.0 + rng.uniform(-jitter / 2, jitter / 2) + (0.6 if gap_at is not None and k >= gap_at else 0.0)
            out.append(audio.Block(array.array('f', [0.0] * 441 if zeros else [rng.gauss(0, 0.001) for _ in range(4)]), t))
        return out
    passed, line = timing.check('M-Track 2X2', blocks(), 0)
    ok(passed and line.startswith('timing test: PASS | M-Track 2X2: 1000 blocks in 10 s, worst gap error 0.'), f'timing: PASS on good blocks ({line})')
    passed, line = timing.check('M-Track 2X2', blocks(jitter=0.0, gap_at=500), 0)
    ok(not passed and 'blocks 499 and 500' in line and line.startswith('timing test: FAIL'), f'timing: a gap 0.6 ms off fails ({line})')
    passed, line = timing.check('M-Track 2X2', blocks(), 1)
    ok(not passed and '1 blocks dropped' in line, f'timing: a dropped block fails ({line})')
    passed, line = timing.check('M-Track 2X2', blocks(zeros=True), 0)
    ok(not passed and timing.PERMISSION in line and 'Privacy & Security' in line, f'timing: exact zeros fail, naming the setting ({line})')
    passed, line = timing.check('M-Track 2X2', [], 0)
    ok(not passed and 'no block' in line, f'timing: no block fails ({line})')


def main():
    pure()
    timing_check()
    silence()
    stream_clock()
    tmp = tempfile.mkdtemp(prefix='beatd-test-audio-')
    try:
        file_run(tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f'beatd test_audio: ok ({checks} checks)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
