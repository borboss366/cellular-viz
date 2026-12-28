// 53 Cyber Leaves: the pure arithmetic of tools/53-clip.mjs (the clipped share, the box's window, the sliding windows).
// The tool's own runs need Chrome and the prototype's folder; their numbers are on docs/scenes/53-cyber-leaves.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clipShare, worstIn, windows, sectionsOf } from '../../../tools/53-clip.mjs';

const px = (...rgb) => Uint8ClampedArray.from(rgb.flatMap(c => [...c, 255]));

test('53-clip: a pixel is clipped when any channel is >= 254, as the box counts (every 2nd pixel)', () => {
  const d = px([254, 0, 0], [10, 10, 10], [0, 255, 0], [253, 253, 253], [0, 0, 254], [1, 2, 3]);
  assert.equal(clipShare(d), 3 / 6);
  assert.equal(clipShare(d, 2), 3 / 3, 'stride 2 reads pixels 0, 2, 4');
  assert.equal(clipShare(new Uint8ClampedArray(0)), 0);
});

test('53-clip: the worst sample of a window, and every window a second apart', () => {
  const s = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(t => ({ t, clip: t === 3 ? .05 : t === 9 ? .02 : .01 }));
  assert.deepEqual(worstIn(s, 0, 8), { t: 3, clip: .05 });
  assert.deepEqual(worstIn(s, 4, 8), { t: 9, clip: .02 });
  assert.equal(worstIn(s, 4, 6).t, 9, 'the window is [from, from + len)');
  assert.equal(worstIn(s, 20, 8), null);
  const w = windows(s, 8);
  assert.deepEqual(w.map(x => x.from), [0, 1, 2]);
  assert.deepEqual(w.map(x => x.worst), [.05, .05, .05]);
  assert.deepEqual(windows(s, 4).map(x => x.worst), [.05, .05, .05, .05, .01, .01, .02]);
});

test('53-clip: the sections, from hang and storm', () => {
  const s = [[0, .01, 0, 0], [1, .02, 1, 0], [2, .005, .6, .4], [3, .015, 0, 1], [4, .012, 0, .99], [5, .03, 0, .5], [6, .025, 0, .01], [7, .02, 0, 0]]
    .map(([t, clip, hang, storm]) => ({ t, clip, hang, storm }));
  const x = sectionsOf(s);
  assert.equal(x.before.t, 0); assert.equal(x.breakdown.t, 1); assert.equal(x.whirl.t, 3); assert.equal(x.fade.t, 5); assert.equal(x.after.t, 7);
  assert.equal(sectionsOf(s.slice(0, 2)).whirl, null);
  assert.equal(sectionsOf([{ t: 0, clip: .1, hang: 0, storm: .4 }]).before.t, 0, 'a storm rising before any whirl is not its fade');
});
