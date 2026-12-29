// 53 Cyber Leaves on a real GPU (headless Chrome on the Mac; skipped where there is no Chrome at DEFAULT_CHROME, so on
// the box), as 52's test does for 52: the pow trap and the motion check.
//   - the pow-NaN run: every pow() in every shader the page compiles is replaced, in the shader's text, by one that
//     gives NaN for a negative base (what Apple's GPUs did with the prototype's pow(x, 2.)); the leaves must still fall
//   - the motion after 8 s at the defaults, at amount 0 and at fall 0: how many leaves fly, their mean speed, no NaN
//     (the numbers the PR gives; the experiment file's gate is 0.3 m/s)
//   node --test qa/runner/test/cyber-leaves53-gpu.test.mjs
// Its own muted headless Chrome over this checkout's experiments/, the metronome clock, seed 1, ?capture=1.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';
// its Chrome is killed past this and the test fails with its name, never hangs the suite (#707); 3x its time alone, 180 s at least
const CHROME_LIMIT_MS = 180e3;

const hasChrome = fs.existsSync(DEFAULT_CHROME), SECS = 8;
// pnan: pow, but NaN for a negative base; defined after the shader's last precision line, overloaded for vec2..vec4
const PNAN = `window.__pnan = { shaders: 0, calls: 0 };
(() => { const src = WebGL2RenderingContext.prototype.shaderSource;
  const defs = '\\nfloat pnan(float x, float y) { return x < 0. ? intBitsToFloat(0x7fc00000) : pow(x, y); }\\n'
    + 'vec2 pnan(vec2 x, vec2 y) { return vec2(pnan(x.x, y.x), pnan(x.y, y.y)); }\\n'
    + 'vec3 pnan(vec3 x, vec3 y) { return vec3(pnan(x.x, y.x), pnan(x.y, y.y), pnan(x.z, y.z)); }\\n'
    + 'vec4 pnan(vec4 x, vec4 y) { return vec4(pnan(x.x, y.x), pnan(x.y, y.y), pnan(x.z, y.z), pnan(x.w, y.w)); }\\n';
  WebGL2RenderingContext.prototype.shaderSource = function (sh, s) {
    const n = (s.replace(/\\/\\/[^\\n]*/g, '').match(/\\bpow\\s*\\(/g) || []).length;   // live calls: a comment that names pow is not one
    if (n) { const body = s.replace(/\\bpow\\s*\\(/g, 'pnan('), m = [...body.matchAll(/precision\\s+\\w+\\s+\\w+\\s*;/g)].pop();
      if (m) { s = body.slice(0, m.index + m[0].length) + defs + body.slice(m.index + m[0].length); window.__pnan.shaders++; window.__pnan.calls += n; } }
    return src.call(this, sh, s); }; })();`;

async function run(C, base, query, init) {
  const p = await C.openPage({ url: `${base}/scene.html?s=53-cyber-leaves&clock=metronome&audio=clock&capture=1&seed=1${query}`, width: 960, height: 540, init });
  await new Promise(r => setTimeout(r, SECS * 1000));
  const r = JSON.parse(await p.evaluate(`JSON.stringify({ motion: window.__qa.cyberLeavesMotion, errors: window.__qa.errors, ready: window.__qa.cyberLeaves && window.__qa.cyberLeaves.ready, frames: window.__qa.cyberLeaves && window.__qa.cyberLeaves.frames, pnan: window.__pnan || null })`));
  await p.close();
  return r;
}

test('53 on a GPU: with pow giving NaN for a negative base the leaves still fall; the motion after 8 s', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async t => {
  let srv = null, C = null;
  try {
    srv = await serveExperiments({ port: 0 }); C = await launchChrome({ prefix: 'cl53-gpu-', name: 'cyber-leaves53-gpu.test.mjs', limitMs: CHROME_LIMIT_MS });
    const nan = await run(C, srv.base, '', PNAN);
    t.diagnostic(`pow-NaN run: ${nan.pnan.calls} pow calls in ${nan.pnan.shaders} shaders replaced; ${JSON.stringify(nan.motion)}`);
    assert.ok(nan.pnan.shaders >= 4 && nan.pnan.calls >= 4, 'the replacement reached the shaders (53 has 4 live pow calls in 4: the flight\'s place, the leaves\' and the shadows\' size, the final tone)');
    assert.equal(nan.ready, true); assert.deepEqual(nan.errors, []);
    assert.equal(nan.motion.nan, false); assert.ok(nan.motion.flying > 200, 'leaves in the air'); assert.ok(nan.motion.speed > 0.3, 'and they move');
    for (const [name, q, min] of [['defaults', '', 200], ['amount 0', '&amount=0', 40], ['fall 0', '&fall=0', 200]]) {
      const r = await run(C, srv.base, q, null);
      t.diagnostic(`motion after ${SECS} s, ${name}: ${r.motion.flying} flying, mean speed ${r.motion.speed.toFixed(3)} m/s, nan ${r.motion.nan} (${r.frames} frames)`);
      assert.deepEqual(r.errors, []); assert.equal(r.motion.nan, false); assert.ok(r.motion.flying > min, name); assert.ok(r.motion.speed > 0.3, `${name}: over the gate's 0.3 m/s`);
    }
  } finally { if (C) await C.close(); if (srv) srv.close(); }
});
