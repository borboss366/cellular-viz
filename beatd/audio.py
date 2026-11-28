"""beatd's audio inputs: blocks of mono float samples, each stamped with the wall time its first sample was heard.

  inp = LiveInput('M-Track', log)   or   FileInput('click.wav')
  inp.rate, inp.block               frames per second, frames per block (the last block of a file may be shorter)
  inp.start()                       opens the device / starts playback
  inp.get(timeout_s) -> Block|None  the next block in order, or None if none came within the timeout
  inp.finished                      True once a file has ended and every block was taken (a live input never ends)
  inp.stop()

Block.t_ms is wall time in ms (core.wall_ms(), the pages' clock) of the block's first sample; sample i was heard at
t_ms + i / rate * 1000. The live input needs sounddevice (beatd/pins/beatd.txt), imported only when --in opens a
device; everything else here is the standard library, so the box tests it with plain python3.
"""
import array
import collections
import queue
import sys
import threading
import time
import wave

from . import core

# 441 frames = 10 ms at 44100 Hz: short enough that a tracker sees fresh audio every 10 ms, and a whole number of ms,
# so block times are exact and easy to read in logs.
BLOCK = 441
# The trackers' rate (madmom, BeatNet and aubio all run at 44.1 kHz); PortAudio converts on macOS when the device
# runs at another rate, so we always ask for this one.
RATE = 44100
SILENCE_S = 2.0         # this long of exact zeros on the live input -> one warning (permission denied, or muted)

Block = collections.namedtuple('Block', 'samples t_ms')
_END = object()


class AudioError(Exception):
    """the input cannot be opened or read; the message says why"""


# ---- pure parts (tested with fake numbers in beatd.test_audio)

def mix_float32(raw, channels):
    """interleaved float32 bytes -> array('f') mono, the mean of the channels"""
    a = array.array('f')
    a.frombytes(raw)
    if channels == 1:
        return a
    n = len(a) // channels
    return array.array('f', (sum(a[i * channels:(i + 1) * channels]) / channels for i in range(n)))


def mix_pcm16(raw, channels):
    """interleaved little-endian 16-bit PCM bytes (as in a wav) -> array('f') mono in [-1, 1), the mean"""
    a = array.array('h')
    a.frombytes(raw)
    if sys.byteorder == 'big':
        a.byteswap()
    if channels == 1:
        return array.array('f', (v / 32768.0 for v in a))
    n = len(a) // channels
    k = 32768.0 * channels
    return array.array('f', (sum(a[i * channels:(i + 1) * channels]) / k for i in range(n)))


def find_device(devices, part):
    """devices: sounddevice.query_devices() (dicts with 'name', 'max_input_channels'). -> (index, device) of the one
    input whose name contains part (any case); no match or several -> AudioError naming every input device"""
    ins = [(i, d) for i, d in enumerate(devices) if d.get('max_input_channels', 0) > 0]
    hits = [(i, d) for i, d in ins if part.lower() in d['name'].lower()]
    if len(hits) == 1:
        return hits[0]
    names = ', '.join(repr(d['name']) for _, d in ins) or 'none'
    why = 'no input device matches' if not hits else f'{len(hits)} input devices match'
    raise AudioError(f'{why} {part!r}; the input devices are: {names}')


class StreamClock:
    """the stream clock (PortAudio seconds) -> wall ms, from each callback's time_info and a time.time() read with it.

    offset = wall_ms - currentTime * 1000. A callback whose code runs late reads the wall clock late, so its offset is
    too large, never too small: the estimate falls at once to any lower reading and rises by at most RISE_MS_PER_S
    (clock drift between the two clocks is well under 0.1 ms/s). A reading more than STEP_MS above the estimate is a
    wall clock step (NTP) and is taken as it is. So block times follow inputBufferAdcTime, not when the code ran."""
    RISE_MS_PER_S = 0.5
    STEP_MS = 1000.0

    def __init__(self):
        self.offset_ms = None
        self.last_s = None

    def update(self, current_s, wall_ms):
        obs = wall_ms - current_s * 1000.0
        if self.offset_ms is None or obs - self.offset_ms > self.STEP_MS:
            self.offset_ms = obs
        else:
            rise = max(0.0, current_s - self.last_s) * self.RISE_MS_PER_S
            self.offset_ms = min(self.offset_ms + rise, obs)
        self.last_s = current_s
        return self.offset_ms

    def wall_ms(self, adc_s, current_s, wall_ms):
        """one callback's numbers -> the wall time in ms of its first sample"""
        return adc_s * 1000.0 + self.update(current_s, wall_ms)


class SilenceWatch:
    """push(samples) -> True once, the first time SILENCE_S in a row of exact zeros has arrived"""

    def __init__(self, rate, seconds=SILENCE_S):
        self.need, self.run, self.warned = int(seconds * rate), 0, False

    def push(self, samples):
        if self.warned:
            return False
        trailing = 0    # zeros at the end of this block continue into the next one
        for v in reversed(samples):
            if v != 0.0:
                break
            trailing += 1
        self.run = self.run + trailing if trailing == len(samples) else trailing
        if self.run >= self.need:
            self.warned = True
            return True
        return False


SILENCE_WARNING = (f'beatd: the audio input has given only exact zeros for {SILENCE_S:g} s: macOS may have denied '
                   'microphone permission (System Settings > Privacy & Security > Microphone), or the input is muted')


# ---- the inputs

class FileInput:
    """a 16-bit PCM wav (mono or stereo), mixed to mono, delivered at real-time pace: block k has
    t_ms = start_ms + k * block / rate * 1000 (start_ms: wall time at start()), and is put in the queue only once its
    last sample has been heard (t_ms + its length has passed), never earlier. Ends at the end of the file."""

    def __init__(self, path, block=BLOCK, now=core.wall_ms, sleep=time.sleep):
        try:
            self.w = wave.open(path, 'rb')
        except (OSError, wave.Error, EOFError) as e:
            raise AudioError(f'{path}: {e}') from None
        if self.w.getsampwidth() != 2 or self.w.getnchannels() not in (1, 2):
            raise AudioError(f'{path}: {self.w.getnchannels()} channels of {8 * self.w.getsampwidth()} bits '
                             '(16-bit PCM, mono or stereo only)')
        self.path, self.rate, self.block, self.channels = path, self.w.getframerate(), block, self.w.getnchannels()
        self.now, self.sleep = now, sleep
        self.start_ms, self.finished = None, False
        self.q, self.halt, self.thread = queue.Queue(), threading.Event(), None

    def describe(self):
        return f'{self.path}, {self.channels} ch -> mono, {self.rate} Hz, blocks of {self.block}, at real-time pace'

    def start(self):
        self.start_ms = self.now()
        self.thread = threading.Thread(target=self._play, name='beatd-file', daemon=True)
        self.thread.start()

    def _play(self):
        k = 0
        try:
            while not self.halt.is_set():
                raw = self.w.readframes(self.block)
                if not raw:
                    break
                samples = mix_pcm16(raw, self.channels)
                t_ms = self.start_ms + k * self.block / self.rate * 1000.0
                due = t_ms + len(samples) / self.rate * 1000.0
                while not self.halt.is_set():
                    wait = due - self.now()
                    if wait <= 0:
                        break
                    self.sleep(min(wait, 100.0) / 1000.0)
                else:
                    break
                self.q.put(Block(samples, t_ms))
                k += 1
        finally:
            self.q.put(_END)

    def get(self, timeout_s):
        if self.finished:
            return None
        try:
            b = self.q.get(timeout=timeout_s)
        except queue.Empty:
            return None
        if b is _END:
            self.finished = True
            return None
        return b

    def stop(self):
        self.halt.set()
        if self.thread is not None:
            self.thread.join(1.0)
        self.w.close()


class LiveInput:
    """an audio input found by part of its name, opened at RATE with all its input channels, mixed to mono.
    The PortAudio callback only copies the bytes and the time_info numbers into a queue; get() mixes and stamps them
    (StreamClock) outside it, in order."""
    QUEUE_BLOCKS = 500      # 5 s of blocks; if the consumer stalls longer, newer blocks are dropped and counted

    def __init__(self, part, log=lambda m: print(m, file=sys.stderr, flush=True), block=BLOCK):
        try:
            import sounddevice as sd
        except (ImportError, OSError) as e:
            raise AudioError(f'--in needs the live env (sounddevice): build beatd/.venv from the "# build:" lines of '
                             f'beatd/pins/beatd.txt ({e})') from None
        self.sd, self.log, self.rate, self.block = sd, log, RATE, block
        self.index, dev = find_device(sd.query_devices(), part)    # listing only: no device is opened here
        self.name, self.channels = dev['name'], int(dev['max_input_channels'])
        self.q = queue.Queue(maxsize=self.QUEUE_BLOCKS)
        self.clock, self.silence = StreamClock(), SilenceWatch(RATE)
        self.stream, self.finished, self.dropped, self.flagged = None, False, 0, 0

    def describe(self):
        return f'{self.name!r}, {self.channels} ch -> mono, {self.rate} Hz, blocks of {self.block}'

    def _callback(self, indata, frames, time_info, status):
        try:
            self.q.put_nowait((bytes(indata), time_info.inputBufferAdcTime, time_info.currentTime, core.wall_ms(),
                               frames, bool(status)))
        except queue.Full:
            self.dropped += 1

    def start(self):
        try:
            self.stream = self.sd.RawInputStream(device=self.index, samplerate=RATE, blocksize=self.block,
                                                 channels=self.channels, dtype='float32', callback=self._callback)
            self.stream.start()
        except Exception as e:   # PortAudioError and friends: the device is gone, busy or refuses the rate
            raise AudioError(f'cannot open {self.name!r} at {RATE} Hz: {e}') from None

    def get(self, timeout_s):
        try:
            raw, adc_s, current_s, wall, frames, flagged = self.q.get(timeout=timeout_s)
        except queue.Empty:
            return None
        if adc_s <= 0:      # a host that gives no ADC time: the block ended at currentTime
            adc_s = current_s - frames / self.rate
        if flagged:
            self.flagged += 1
        samples = mix_float32(raw, self.channels)
        if self.silence.push(samples):
            self.log(SILENCE_WARNING)
        return Block(samples, self.clock.wall_ms(adc_s, current_s, wall))

    def stop(self):
        if self.stream is not None:
            self.stream.stop()
            self.stream.close()
            self.stream = None
        if self.dropped or self.flagged:
            self.log(f'beatd: audio: {self.dropped} blocks dropped (beatd fell behind), {self.flagged} flagged by '
                     'PortAudio (overflow)')
