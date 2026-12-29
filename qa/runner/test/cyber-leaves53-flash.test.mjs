// 53 Cyber Leaves: the flash rows on stepped frames, the numbers the pull request gives for the user's four cases (27 Dec:
// the general flash notice in the normal fall, in the drop, and at both ends of the Neon knob). The box's own flash tap
// (qa/check-shared.mjs FLASH) and worker (qa/flash-worker.mjs WORKER) are fed one stepped frame at a time at 2560x1440,
// each frame analysed before the next (stepped frames come faster than the worker, which skips a frame when behind).
// The box takes at most 2 shared variants (g1 and drop in 674.json), so the Neon ends are measured here.
//   CL53_FLASH=1 node --test --test-reporter=spec qa/runner/test/cyber-leaves53-flash.test.mjs   (about a minute on this Mac)
// Skipped without CL53_FLASH=1 (too slow for the suite) and where there is no Chrome at DEFAULT_CHROME. The module
// itself on its own server, seed 1, 60 frames a second, 120 bpm, a kick each beat; the music as energy (52's frames
// test's signal with a beat's wobble): loud level .85 / bass .7, the breakdown level .27 / bass .03.
//   fall      10 s warm (not analysed, as the box's flashWarm), 20 s analysed, loud
//   neon 0/1  the same at light 0 and light 1
//   drop      10 s warm, 40 s analysed: loud, the breakdown at 12-20 s, loud again from 20 s (the drop: its glitch, then
//             the whirl)
// The general flash row has been a notice since the user's ruling of 1 Dec: it is printed, not asserted. The red flash
// and the comfort rows bind: they must have no failing frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';
// its Chrome is killed past this and the test fails with its name, never hangs the suite (#707); 3x its time alone, 180 s at least
const CHROME_LIMIT_MS = 300e3;   // about a minute alone (its skip line)
import { WORKER } from '../../flash-worker.mjs';

const hasChrome = fs.existsSync(DEFAULT_CHROME), on = process.env.CL53_FLASH === '1';
const W = 2560, H = 1440;
// the tap's source as check-shared.mjs has it (a template literal there: evaluated to the same string); read only when
// the test runs, so an edit there never breaks the suite's import
function flashTap() {
  const cs = fs.readFileSync(new URL('../../check-shared.mjs', import.meta.url), 'utf8'), i = cs.indexOf('const FLASH = `'), j = i < 0 ? -1 : cs.indexOf('})();`;', i);
  assert.ok(i >= 0 && j > i, 'qa/check-shared.mjs still has its FLASH tap as a template literal (const FLASH = `...})();`;)');
  return eval(cs.slice(i + 14, j + 5) + '`');
}

const PAGE = `window.__qaShared = { all: [] };
window.__setup = async (W, H) => {
  const { createScene } = await import('/53-cyber-leaves.mjs');
  const c = document.createElement('canvas'); c.id = 'c'; c.width = W; c.height = H; document.body.style.margin = 0; document.body.appendChild(c);
  const gl = c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }), S = window.__scene = createScene();
  S.init(gl, { width: W, height: H, seed: 1 });
  for (let i = 0; i < 900 && !S.qa.ready; i++) { S.frame({ t: 0, beats: 0, energy: { level: 0 } }); await new Promise(r => setTimeout(r, 10)); }
  if (!S.qa.ready) throw new Error('not ready: ' + JSON.stringify(S.qa.view.model));
  window.__qaShared.all = [c]; return true; };
const MUSIC = { hot: [.85, .7], break: [.27, .03] };
window.__D = { t: 0, beats: 0, step(o) {
  const S = window.__scene, was = Math.floor(this.beats + 1e-9); this.t += 1 / 60; this.beats += 2 / 60;
  const kicks = Math.floor(this.beats + 1e-9) > was ? [0] : [], mu = MUSIC[o.song && this.t > 22 && this.t <= 30 ? 'break' : 'hot'], w = 1 + .15 * Math.sin(this.beats * Math.PI * 2);
  S.frame({ t: this.t, beats: this.beats, bpb: 4, kicks, beatWeight: 1, energy: { level: mu[0] * w, bands: { sub: mu[1] * w, kick: mu[1] * w } }, controls: { beatGain: 1, intensity: 1, opacity: 1, ...(o.c || {}) } });
  if (o.tap && window.__qaShared.tap) window.__qaShared.tap(this.t * 1000);
  return S.qa.metrics.glitchNow; } };`;

async function measure(C, base, FLASH, { frames, song = false, c = {} }) {
  const p = await C.openPage({ url: `${base}/53-cyber-leaves.mjs`, width: W, height: H, init: PAGE });
  try {
    await p.evaluate(`window.__setup(${W}, ${H})`);
    await p.evaluate(`window.__qaShared.workerSrc = ${JSON.stringify(WORKER)};` + FLASH);
    const o = JSON.stringify({ song, c });
    await p.evaluate(`(() => { for (let i = 0; i < 600; i++) window.__D.step(${o}); })()`);
    await p.evaluate('window.__qaShared.flashStart(40)');
    const tapped = JSON.stringify({ song, c, tap: true }), glitch = [];
    for (let k = 0; k < frames; k++) {
      const g = await p.evaluate(`window.__D.step(${tapped})`); if (g > 0) glitch.push(10 + (k + 1) / 60);
      for (let w = 0; w < 400 && await p.evaluate('window.__qaShared.flash.inflight') > 2; w++) await new Promise(r => setTimeout(r, 5));
    }
    const r = await p.evaluate('window.__qaShared.flashStop()');
    return { ...r, glitch };
  } finally { await p.close(); }
}

test('53: the flash rows on stepped frames, the fall, Neon 0 and 1, and the drop', { skip: !on ? 'set CL53_FLASH=1 (about a minute)' : !hasChrome && `no Chrome at ${DEFAULT_CHROME}`, timeout: 40 * 60e3 }, async t => {
  let srv = null, C = null;
  try {
    const FLASH = flashTap(); srv = await serveExperiments({ port: 0 }); C = await launchChrome({ prefix: 'cl53-flash-', name: 'cyber-leaves53-flash.test.mjs', limitMs: CHROME_LIMIT_MS });
    for (const [name, o] of [['the normal fall', { frames: 1200 }], ['Neon 0', { frames: 1200, c: { light: 0 } }], ['Neon 1', { frames: 1200, c: { light: 1 } }], ['the drop', { frames: 2400, song: true }]]) {
      const r = await measure(C, srv.base, FLASH, o), wf = r.worst.flash, wr = r.worst.red;
      // the worker's t: seconds from flashStart (the analysed part); the glitch's: page seconds less the 10 s warm
      t.diagnostic(`${name}: general flash notice ${r.flashFail} of ${r.frames} frames, worst window ${(100 * wf.v).toFixed(1)} % at ${wf.t.toFixed(1)} s of the analysed part, at ${wf.at}; red ${r.redFail} frames (worst ${(100 * wr.v).toFixed(1)} %); comfort rows ${r.meanFail + r.winFail + r.riseFail + r.whiteFail} frames; skipped ${r.skipped}` +
        (r.glitch.length ? `; the glitch from ${(r.glitch[0] - 10).toFixed(2)} to ${(r.glitch.at(-1) - 10).toFixed(2)} s` : ''));
      assert.equal(r.frames, o.frames, `${name}: every frame analysed`); assert.equal(r.skipped, 0);
      assert.equal(r.redFail, 0, `${name}: red flash`); for (const k of ['meanFail', 'winFail', 'riseFail', 'whiteFail']) assert.equal(r[k], 0, `${name}: ${k}`);
      if (o.song) assert.ok(r.glitch.length > 40 && r.glitch.length < 50, `${name}: the glitch ran (${r.glitch.length} frames)`);
    }
  } finally { if (C) await C.close(); if (srv) srv.close(); }
});
