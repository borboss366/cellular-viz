// tools/beat-light-clips.mjs (#598, PR #747): its arguments and the page it opens. The clip itself needs a Chrome and
// ffmpeg, so it is not run here; its Chrome's exit paths are headless-tools.test.mjs's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../../../tools/beat-light-clips.mjs';

test('beat-light-clips: the row\'s clock and seed, the scene\'s own query under them, whole bars', () => {
  const a = parseArgs(['26-lattice-gas', '--out', 'x.mp4']);
  assert.deepEqual([a.scene, a.out, a.fromBar, a.bars], ['26-lattice-gas', 'x.mp4', 4, 8]);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(a.query)), { s: '26-lattice-gas', clock: 'metronome', audio: 'clock', capture: '1', seed: '1', bpm: '120' });
  // the scene's own values go through; the row's clock, seed and bpm win (30 frames a beat), and ?muted is dropped
  const b = parseArgs(['45-zeta-canyon?beatGain=0&seed=7&bpm=90&clock=audio&muted=1&w=640&dpr=2', '--from-bar', '2', '--bars', '10', '--out', 'y.mp4']);
  assert.deepEqual([b.fromBar, b.bars], [2, 10]);
  const q = new URLSearchParams(b.query);
  assert.deepEqual([q.get('s'), q.get('beatGain'), q.get('seed'), q.get('bpm'), q.get('clock'), q.get('audio')], ['45-zeta-canyon', '0', '1', '120', 'metronome', 'clock']);
  assert.ok(!q.has('muted'), 'never ?muted=1 (the scene would see no drums)');
  assert.ok(!q.has('w') && !q.has('dpr'), 'the capture layout sizes the stage');
  for (const bad of [[], ['x.mp4'], ['26-lattice-gas'], ['26-lattice-gas', '--out'], ['26-lattice-gas', '--out', 'x', '--bars', '0'],
    ['26-lattice-gas', '--out', 'x', '--from-bar', '1.5'], ['26-lattice-gas', '45-zeta-canyon', '--out', 'x'], ['26-lattice-gas', '--out', 'x', '--port', '8790']])
    assert.throws(() => parseArgs(bad), undefined, JSON.stringify(bad));
});
