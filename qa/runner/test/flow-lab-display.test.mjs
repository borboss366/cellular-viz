// Flow Lab's display pass (experiments/13-flow-lab-shaders.mjs PASSES.display): no whole-frame reaction to the beat.
// The user, 25 Dec: "The whole frame brightness bump is disturbing. Let's remove it." The tone curve's gain was
// 1.4 + 0.4·uKick and the frame got + uHat·0.01; both lifted every pixel. What stays local stays: the obstacles' rims
// flash with the kick. tools/flow-lab-kick-mean.mjs measures the frames themselves in Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PASSES } from '../../../experiments/13-flow-lab-shaders.mjs';

const src = PASSES.display;
const main = src.slice(src.indexOf('void main()'));
// the code only: comments name the old terms
const code = main.replace(/\/\/[^\n]*/g, '');

test('Flow Lab display: the tone curve has no kick in it, its gain is 1.4', () => {
  const curve = code.split('\n').filter(l => /exp\(-c/.test(l));
  assert.equal(curve.length, 1, curve.join('\n'));
  assert.match(curve[0], /exp\(-c \* 1\.4\)/);
  assert.doesNotMatch(curve[0], /uKick/);
});

test('Flow Lab display: no hat in what it draws (uHat is declared and set, unused)', () => {
  assert.doesNotMatch(code, /uHat/);
  assert.match(src, /uniform float uKick, uHat, uExposure, uTone;/, 'declared, so the page\'s GL calls stay the old page\'s');
});

test('Flow Lab display: the kick lights the obstacles\' rims only', () => {
  const uses = code.split('\n').filter(l => /uKick/.test(l));
  assert.equal(uses.length, 2, uses.join('\n'));
  assert.ok(uses.every(l => /\* rim \* \(0\.\d \+ 0\.6 \* uKick\)/.test(l)), uses.join('\n'));
});
