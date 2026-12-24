// scene.html's "▶ Play starts the clock" line (#583, experiments/scene-play-hint.js): shown while the clock is stopped,
// gone once it runs, never under ?capture=1 nor on a page whose scene does not run (bootHost's fail path, no WebGL2, an
// init that throws); and scene.html carries it hidden from the start, wired after bootHost without a top-level await.
// The same in a real browser, clicks and all: tools/play-hint-check.mjs (run on the Mac, not here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playHintShown, wirePlayHint } from '../../../experiments/scene-play-hint.js';

test('the rule: only outside capture, on a running scene, while the clock is stopped', () => {
  assert.equal(playHintShown({}), true);
  assert.equal(playHintShown({ playing: true }), false);
  assert.equal(playHintShown({ capture: true }), false);
  assert.equal(playHintShown({ capture: true, playing: true }), false);
  assert.equal(playHintShown({ running: false }), false);
});

function fakeButton(clock) {
  const fns = [];
  // host/controls.js's own listener comes first, as bootHost wires it before scene.html wires the line
  fns.push(() => { if (clock.playing) clock.playing = false; else clock.playing = true; });
  return { fns, addEventListener(t, f) { if (t === 'click') fns.push(f); }, click() { for (const f of fns) f(); } };
}

test('wired: shows while stopped, goes on Play, back on Stop', () => {
  const clock = { playing: false }, hint = { hidden: true }, play = fakeButton(clock);
  wirePlayHint({ win: {}, host: { clock, state: { ready: true } }, hint, play });
  assert.equal(hint.hidden, false);
  play.click(); assert.equal(clock.playing, true); assert.equal(hint.hidden, true);
  play.click(); assert.equal(clock.playing, false); assert.equal(hint.hidden, false);
});

test('wired under ?capture=1: never shown, and no listener on Play', () => {
  const clock = { playing: false }, hint = { hidden: true }, play = fakeButton(clock);
  wirePlayHint({ win: { __capture: { on: true } }, host: { clock, state: { ready: true } }, hint, play });
  assert.equal(hint.hidden, true);
  assert.equal(play.fns.length, 1);
  play.click(); play.click(); assert.equal(hint.hidden, true);
});

test('wired on a scene that does not run: bootHost\'s fail path, no WebGL2 or an init that throws (state.ready false): hidden, Play or not', () => {
  const hint = { hidden: true };
  wirePlayHint({ win: {}, host: { failed: true, errors: ['x'], dispose() {} }, hint, play: null });
  assert.equal(hint.hidden, true);
  // startHost's calm path: the host comes back with its clock and state.ready false; Play still works the clock
  const clock = { playing: false }, play = fakeButton(clock);
  wirePlayHint({ win: {}, host: { clock, state: { ready: false }, errors: ['no WebGL2'] }, hint, play });
  assert.equal(hint.hidden, true);
  play.click(); play.click(); assert.equal(clock.playing, false); assert.equal(hint.hidden, true);
  wirePlayHint({ win: {}, host: { clock: { playing: true }, state: { ready: true } }, hint, play: null });
  assert.equal(hint.hidden, true);
  assert.doesNotThrow(() => wirePlayHint({ win: {}, host: undefined, hint: null, play: null }));
  assert.doesNotThrow(() => wirePlayHint({ win: {}, host: undefined, hint, play: null }));
  assert.equal(hint.hidden, true);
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
