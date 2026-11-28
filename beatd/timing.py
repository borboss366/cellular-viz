"""The timing test against the real audio interface (beatd/test-mac.sh): open it with audio.LiveInput for 10 s and check
the blocks.

  .venv/bin/python -m beatd.timing '<interface name>'      prints one line 'timing test: PASS | ...' or 'FAIL ...'

This opens a real device, so macOS may ask for microphone permission the first time. check() is the pure part: the
box and beatd.test_audio test it with fake blocks, no device.
  - continuity: consecutive block t_ms are block / rate * 1000 ms (10 ms) apart within GAP_TOL_MS (ADC-derived times)
  - no block dropped (LiveInput.dropped == 0)
  - not all exact zeros (that is what a denied microphone permission gives)
"""
import sys

from . import audio

SECONDS = 10.0
GAP_TOL_MS = 0.5
PERMISSION = 'System Settings > Privacy & Security > Microphone'


def check(name, blocks, dropped, seconds=SECONDS, rate=audio.RATE, block=audio.BLOCK, tol_ms=GAP_TOL_MS):
    """blocks: audio.Block (samples, t_ms) in order; dropped: LiveInput.dropped -> (passed, the one summary line)"""
    if not blocks:
        return False, f'timing test: FAIL {name}: no block arrived in {seconds:g} s'
    step = block / rate * 1000.0
    errs = [abs(q.t_ms - p.t_ms - step) for p, q in zip(blocks, blocks[1:])]
    worst = max(errs) if errs else 0.0
    if dropped:
        return False, f'timing test: FAIL {name}: {dropped} blocks dropped ({len(blocks)} arrived)'
    if worst > tol_ms:
        k = errs.index(worst)
        return False, (f'timing test: FAIL {name}: blocks {k} and {k + 1} are {blocks[k + 1].t_ms - blocks[k].t_ms:.3f} ms '
                       f'apart, not {step:g} within {tol_ms:g} ms')
    if not any(v != 0.0 for b in blocks for v in b.samples):
        return False, (f'timing test: FAIL {name}: the input gave only exact zeros: allow beatd\'s terminal in '
                       f'{PERMISSION}, or unmute the input')
    return True, (f'timing test: PASS | {name}: {len(blocks)} blocks in {seconds:g} s, worst gap error '
                  f'{worst:.3f} ms')


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 1:
        print('usage: python -m beatd.timing <interface name>', file=sys.stderr)
        return 2
    name = argv[0]
    print(f'beatd timing: opening {name!r} for {SECONDS:g} s (macOS may ask for microphone permission)',
          file=sys.stderr, flush=True)
    try:
        inp = audio.LiveInput(name)
        inp.start()
    except audio.AudioError as e:
        print(f'timing test: FAIL {e}')
        return 1
    blocks = []
    try:
        first = None
        while True:
            b = inp.get(0.5)
            if b is None:
                break   # nothing for 0.5 s: the device stopped delivering
            first = b.t_ms if first is None else first
            if b.t_ms - first >= SECONDS * 1000.0:
                break
            blocks.append(b)
    finally:
        inp.stop()
    passed, line = check(name, blocks, inp.dropped)
    print(line)
    return 0 if passed else 1


if __name__ == '__main__':
    sys.exit(main())
