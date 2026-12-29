// 52 Falling Leaves, the smoothstep fix on a real GPU (headless Chrome on the Mac; skipped where there is no Chrome at
// DEFAULT_CHROME, so on the box). The flight's three smoothsteps are written 1. - smoothstep(b, a, x) since 27 Dec
// (GLSL leaves a reversed one undefined). This takes the 11 stepped frames of the strip's moments (falling; 0, 3, 8
// frames after a kick; a stroke through the air and along the ground at 0.5 s and 1 s; still air at 5 s; the whirl at
// 2 s and 6 s) twice: as built, and with the reversed form put back into the shader text. It prints each frame's mean
// luminance (0..255, R 0.299 + G 0.587 + B 0.114) both ways and how many pixels differ.
//   node --test --test-reporter=spec qa/runner/test/falling-leaves52-frames.test.mjs
// The module itself on its own server, 960x540, seed 1, 60 frames a second, 120 bpm, a run starting 10 s in, a steady
// signal (follow() reads it at about 0.87), still air and the whirl from the music (a breakdown, then the drop).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';
// its Chrome is killed past this and the test fails with its name, never hangs the suite (#707); 3x its time alone, 180 s at least
const CHROME_LIMIT_MS = 180e3;

const hasChrome = fs.existsSync(DEFAULT_CHROME);
// the form before 27 Dec, put back when window.__oldSmooth is set (checked as each shader is given)
const FIXED = [['1. - smoothstep(1.5, 9., R)', 'smoothstep(9., 1.5, R)'], ['(1. - smoothstep(3.2, 6.4, p.y))', 'smoothstep(6.4, 3.2, p.y)'], ['1. - smoothstep(.05, .42, s.y - .0)', 'smoothstep(.42, .05, s.y - .0)']];
const INIT = `window.__oldSmooth = false; window.__putBack = 0;
(() => { const src = WebGL2RenderingContext.prototype.shaderSource, F = ${JSON.stringify(FIXED)};
  WebGL2RenderingContext.prototype.shaderSource = function (sh, s) {
    if (window.__oldSmooth) for (const [a, b] of F) if (s.includes(a)) { s = s.split(a).join(b); window.__putBack++; }
    return src.call(this, sh, s); }; })();`;

// in the page: one run of a moment from a fresh scene; the frames asked for, as pixels
const PAGE = `(() => {
  const music = { loud: t => ({ level: .6, bass: .6 }), break: t => (t < 8 ? { level: .6, bass: .6 } : { level: .27, bass: .03 }),
    drop: t => (t < 6 ? { level: .6, bass: .6 } : t < 20 ? { level: .27, bass: .03 } : { level: .6, bass: .6 }) };
  const stroke = y => t => { const x = .15 + (t - 10) * 1.4; return x > .95 ? null : { phase: t < 10.02 ? 'start' : 'move', id: 'm', x, y }; };
  window.__moment = async (M, old) => {
    window.__oldSmooth = old;
    const { createScene } = await import('/52-falling-leaves.mjs');
    const c = document.createElement('canvas'); c.width = 960; c.height = 540; document.body.appendChild(c);
    const gl = c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }), S = createScene();
    S.init(gl, { width: 960, height: 540, seed: 1 });
    for (let i = 0; i < 600 && !S.qa.ready; i++) { S.frame({ t: 0, beats: 0, energy: { level: 0 } }); await new Promise(r => setTimeout(r, 10)); }
    if (!S.qa.ready) throw new Error('not ready');
    let t = 0, beats = 0; const shots = [];
    const run = (n, o, at = []) => { for (let i = 0; i < n; i++) {
      const was = Math.floor(beats); t += 1 / 60; beats += 2 / 60;
      const mu = music[o.music || 'loud'](t), w = 1 + .15 * Math.sin(beats * Math.PI * 2);
      if (o.stroke !== undefined) { const p = stroke(o.stroke)(t); if (p) S.gesture('wind', { ...p, t }); }
      S.frame({ t, beats, bpb: 4, kicks: Math.floor(beats) > was && o.kicks !== false ? [0] : [], beatWeight: 1, energy: { level: mu.level * w, bands: { sub: mu.bass * w, kick: mu.bass * w } }, controls: { intensity: 1, opacity: 1, beatGain: 1 } });
      if (at.includes(i)) { const px = new Uint8Array(960 * 540 * 4); gl.readPixels(0, 0, 960, 540, gl.RGBA, gl.UNSIGNED_BYTE, px); shots.push(px); } } };
    run(M.pre, M.preO || {}); run(M.n, M.o || {}, M.at);
    S.dispose(); c.remove(); window.__oldSmooth = false;
    return shots;
  };
  window.__compare = async M => {
    const a = await window.__moment(M, false), b = await window.__moment(M, true), out = [];
    const lum = p => { let s = 0; for (let i = 0; i < p.length; i += 4) s += .299 * p[i] + .587 * p[i + 1] + .114 * p[i + 2]; return s / (p.length / 4); };
    for (let k = 0; k < a.length; k++) { let n = 0, max = 0;
      for (let i = 0; i < a[k].length; i += 4) { const d = Math.max(Math.abs(a[k][i] - b[k][i]), Math.abs(a[k][i + 1] - b[k][i + 1]), Math.abs(a[k][i + 2] - b[k][i + 2])); if (d) { n++; if (d > max) max = d; } }
      out.push({ frame: M.at[k], fixed: lum(a[k]), old: lum(b[k]), differ: n, max }); }
    return out;
  };
})();`;

const MOMENTS = [
  { name: 'falling', pre: 600, n: 1, at: [0] },
  { name: 'a kick', pre: 599, n: 12, at: [0, 3, 8] },
  { name: 'stroke, air', pre: 600, n: 60, o: { kicks: false, stroke: .42 }, at: [30, 59], still: true },
  { name: 'stroke, ground', pre: 600, n: 60, o: { kicks: false, stroke: .9 }, at: [30, 59], still: true },
  { name: 'still air', pre: 600, preO: { music: 'break' }, n: 300, o: { kicks: false, music: 'break' }, at: [299], still: true },
  { name: 'the whirl', pre: 1200, preO: { music: 'drop', kicks: false }, n: 361, o: { music: 'drop' }, at: [120, 360] },
];

test('52 on a GPU: the smoothstep fix leaves the 11 stepped frames the same look (mean luminance, pixels that differ)', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async t => {
  let srv = null, C = null;
  try {
    srv = await serveExperiments({ port: 0 }); C = await launchChrome({ prefix: 'fl52-frames-', name: 'falling-leaves52-frames.test.mjs', limitMs: CHROME_LIMIT_MS });
    const p = await C.openPage({ url: `${srv.base}/52-falling-leaves.mjs`, width: 960, height: 540, init: INIT });
    await p.evaluate(PAGE);
    let rows = 0;
    for (const M of MOMENTS) {
      const r = await p.evaluate(`window.__compare(${JSON.stringify(M)})`);
      for (const x of r) {
        rows++;
        t.diagnostic(`${M.name}, frame ${x.frame}: mean luminance ${x.old.toFixed(2)} before, ${x.fixed.toFixed(2)} fixed; ${x.differ} pixels differ (at most ${x.max}/255)`);
        assert.ok(Math.abs(x.fixed - x.old) < 1, `${M.name} ${x.frame}: the same brightness`);
        if (M.still) assert.ok(x.differ < 960 * 540 * .001, `${M.name} ${x.frame}: no kick lifts the leaves, so (next to) no pixel moves`);
      }
    }
    assert.equal(rows, 11);
    assert.ok(await p.evaluate('window.__putBack') >= 12, 'the old form went into the flight shader of every second run');
    await p.close();
  } finally { if (C) await C.close(); if (srv) srv.close(); }
});
