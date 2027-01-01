// 58 New Year Snow on this machine's GPU (headless Chrome, tools/headless-lib.mjs), as 53's cyber-leaves53-gpu.test.mjs:
//   - the motion after 12 s (the experiment's warmup 4 + seconds 8) at the defaults, at amount 0, at fall 1 (the
//     fewest in the air) and in the drop: how many flakes fly, their mean speed, no NaN; checked against the motion
//     gates of qa/experiments/746.json, read from the file, so the two cannot drift apart
//   - the drop (?dropDemo=1) strikes twelve and fires shells; the metronome alone fires none
// Its diagnostics are the numbers #746 quotes for those gates. Skipped where Chrome is not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const EXP = JSON.parse(fs.readFileSync(path.join(REPO, 'qa/experiments/746.json'), 'utf8'));
const hasChrome = fs.existsSync(DEFAULT_CHROME), SECS = EXP.warmup + EXP.seconds, CHROME_LIMIT_MS = 240e3;
/** the file's lowest bound for a value on a variant */
const minOf = (metric, variant) => EXP.gates.find(g => g.metric === metric && g.variant.includes(variant)).min;

async function run(C, base, query) {
  const p = await C.openPage({ url: `${base}/scene.html?s=58-new-year-snow&clock=metronome&audio=clock&capture=1&labels=0&seed=1${query}`, width: 960, height: 540 });
  await new Promise(r => setTimeout(r, SECS * 1000));
  const r = JSON.parse(await p.evaluate(`JSON.stringify({ motion: window.__qa.newYearSnowMotion, errors: window.__qa.errors, ready: window.__qa.newYearSnow && window.__qa.newYearSnow.ready,
    frames: window.__qa.newYearSnow && window.__qa.newYearSnow.frames, fired: window.__qa.newYearSnow && window.__qa.newYearSnow.fired, struck: window.__qa.newYearSnow && window.__qa.newYearSnow.struck })`));
  await p.close();
  return r;
}

test('58 on a GPU: the snow falls and moves at the experiment\'s worst knob ends; the drop strikes twelve', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async t => {
  let srv = null, C = null;
  try {
    srv = await serveExperiments({ port: 0 }); C = await launchChrome({ prefix: 'snow58-gpu-', name: 'new-year-snow58-gpu.test.mjs', limitMs: CHROME_LIMIT_MS });
    for (const [name, variant, q] of [['defaults', 'g1', ''], ['amount 0', 'amount0', '&amount=0'], ['fall 1', 'fall1', '&fall=1'], ['drop', 'drop', '&dropDemo=1']]) {
      const r = await run(C, srv.base, q), fly = minOf('value.flying', variant), speed = minOf('value.speed', variant);
      assert.deepEqual(r.errors, [], name); assert.equal(r.ready, true, `${name}: ready`); assert.ok(r.motion, `${name}: the motion check answered`);
      t.diagnostic(`motion after ${SECS} s, ${name}: ${r.motion.flying} flying, mean speed ${r.motion.speed.toFixed(3)} m/s, nan ${r.motion.nan}, shells ${r.fired}, struck ${r.struck} (${r.frames} frames)`);
      assert.equal(r.motion.nan, false, name);
      assert.ok(r.motion.flying > fly, `${name}: over the gate's ${fly} flying`); assert.ok(r.motion.speed > speed, `${name}: over the gate's ${speed} m/s`);
      if (variant === 'drop') { assert.equal(r.struck, true, 'the drop strikes twelve'); assert.ok(r.fired >= minOf('value.fired', 'drop'), 'and fires its shells'); }
      if (variant === 'g1') assert.equal(r.fired, 0, 'no drop on the metronome: no fireworks');
    }
  } finally { if (C) await C.close(); if (srv) srv.close(); }
});
