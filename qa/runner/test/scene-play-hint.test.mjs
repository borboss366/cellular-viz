// scene.html's "▶ Play starts the clock" line (#583, experiments/scene-play-hint.js): shown while the clock is stopped,
// gone once it runs, never under ?capture=1 nor on a page whose scene failed; and scene.html carries it hidden from the
// start, wired after bootHost without a top-level await.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playHintShown, wirePlayHint } from '../../../experiments/scene-play-hint.js';

test('the rule: only outside capture, on a running scene, while the clock is stopped', () => {
  assert.equal(playHintShown({}), true);
  assert.equal(playHintShown({ playing: true }), false);
  assert.equal(playHintShown({ capture: true }), false);
  assert.equal(playHintShown({ capture: true, playing: true }), false);
  assert.equal(playHintShown({ failed: true }), false);
});

function fakeButton(clock) {
  const fns = [];
  // host/controls.js's own listener comes first, as bootHost wires it before scene.html wires the line
  fns.push(() => { if (clock.playing) clock.playing = false; else clock.playing = true; });
  return { fns, addEventListener(t, f) { if (t === 'click') fns.push(f); }, click() { for (const f of fns) f(); } };
}

test('wired: shows while stopped, goes on Play, back on Stop', () => {
  const clock = { playing: false }, hint = { hidden: true }, play = fakeButton(clock);
  wirePlayHint({ win: {}, host: { clock }, hint, play });
  assert.equal(hint.hidden, false);
  play.click(); assert.equal(clock.playing, true); assert.equal(hint.hidden, true);
  play.click(); assert.equal(clock.playing, false); assert.equal(hint.hidden, false);
});

test('wired under ?capture=1: never shown, and no listener on Play', () => {
  const clock = { playing: false }, hint = { hidden: true }, play = fakeButton(clock);
  wirePlayHint({ win: { __capture: { on: true } }, host: { clock }, hint, play });
  assert.equal(hint.hidden, true);
  assert.equal(play.fns.length, 1);
  play.click(); play.click(); assert.equal(hint.hidden, true);
});

test('wired on a failed scene (bootHost\'s fail path, no clock) or an already running clock: hidden', () => {
  const hint = { hidden: true };
  wirePlayHint({ win: {}, host: { failed: true, errors: ['x'], dispose() {} }, hint, play: null });
  assert.equal(hint.hidden, true);
  wirePlayHint({ win: {}, host: { clock: { playing: true } }, hint, play: null });
  assert.equal(hint.hidden, true);
  assert.doesNotThrow(() => wirePlayHint({ win: {}, host: undefined, hint: null, play: null }));
});

test('scene.html: the line starts hidden, outside the stage, and is wired after bootHost without a top-level await', () => {
  const html = readFileSync(new URL('../../../experiments/scene.html', import.meta.url), 'utf8');
  const line = html.match(/<p id="playHint"([^>]*)>([^<]*)<\/p>/);
  assert.ok(line, 'a #playHint line');
  assert.match(line[1], /\bhidden\b/);
  assert.match(line[2], /▶ Play starts/);
  const wrap = html.slice(html.indexOf('<div id="wrap">'), html.indexOf('<div id="panel">'));
  assert.doesNotMatch(wrap, /playHint/, 'not over the canvas');
  assert.match(html, /bootHost\(\{ window, document \}\)\.then\(host => wirePlayHint\(/);
  assert.doesNotMatch(html, /await bootHost/);
});
