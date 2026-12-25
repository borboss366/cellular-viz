#!/usr/bin/env node
// tools/flow-lab-kick-mean.mjs: does Flow Lab's frame brighten on the kick? (the user, 25 Dec: "The whole frame
// brightness bump is disturbing. Let's remove it.") The display shader of this checkout against the one at --base, on
// the same frames: the hosted scene runs in headless Chrome on the stepped clock (flow-lab-proof-lib.mjs STEPPER:
// 1000/60 ms a frame, 120 BPM on the metronome, seed 7), and every time the page draws its display pass onto the
// canvas, this tool reads the canvas back, draws the same dye again with --base's display shader (the same uniforms,
// copied from the page's program; uHat from __qa.beat, as this checkout's shader no longer reads it), reads that back,
// and draws the page's own pass once more so the canvas is as the page left it. So "before" and "after" are the same
// sim state, frame for frame; only the display text differs.
//
//   node tools/flow-lab-kick-mean.mjs [--recipes vortex,ink,kh] [--kicks 20] [--warm 10] [--base origin/main]
//        [--port 8792] [--out dir] [--still 10] [--json file] [--extra '&k=v'] [--plain N] [--chrome path]
//
// Per recipe, after --warm seconds, over --kicks kicks (a kick: the frame where __qa.beat.kick rises; at 120 BPM one a
// beat): the frame mean (the mean of R, G and B over the whole canvas, 0..255) at the frame just before each kick
// ("between") and at the kick's own frame, before (--base's shader) and after (this checkout's), the rise (kick minus
// between, averaged over the kicks, and its largest), and per frame class whether the two renders are equal byte for
// byte (frames equal, pixels differing, the largest channel difference). --still N writes the Nth kick's frame, before
// and after, as PNGs into --out (only then is ffmpeg needed); images never go into the repo. --extra adds to the scene's query.
// --plain N: no kicks looked for; N frames after the warm-up, and whether before and after are equal byte for byte on
// each (with --extra '&beatGain=0' the kick and hat terms are 0: the two displays must then be equal everywhere).
// Nothing here is a gate.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';
import { PASSES } from '../experiments/13-flow-lab-shaders.mjs';

const USAGE = 'usage: node tools/flow-lab-kick-mean.mjs [--recipes vortex,ink,kh] [--kicks 20] [--warm 10] [--base origin/main] [--port 8792] [--out dir] [--still 10] [--json file] [--extra \'&k=v\'] [--plain N] [--chrome path]';
const fail = why => { console.error(`flow-lab-kick-mean: ${why}`); console.error(USAGE); process.exit(2); };
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); if (i < 0) return d; const v = process.argv[i + 1]; if (v === undefined || v.startsWith('--')) fail(`--${k} needs a value`); return v; };
const int = (k, d, lo) => { const v = Number(arg(k, d)); if (!Number.isInteger(v) || v < lo) fail(`--${k}: a whole number from ${lo}`); return v; };
const RECIPES = arg('recipes', 'vortex,ink,kh').split(',').filter(Boolean);
const KICKS = int('kicks', '20', 1), WARM = int('warm', '10', 0), STILL = int('still', '10', 0), PORT = int('port', '8792', 0);
const BASE = arg('base', 'origin/main'), JSON_OUT = arg('json', null), EXTRA = arg('extra', ''), PLAIN = int('plain', '0', 0);
// the stills' folder: --out, else a temp folder made only when a still is written (a --plain run, or --still 0, makes
// none and needs no ffmpeg)
const OUT_ARG = arg('out', null);
let OUT = OUT_ARG ? path.resolve(OUT_ARG) : null;
const outDir = () => { if (!OUT) OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-lab-kick-mean-')); fs.mkdirSync(OUT, { recursive: true }); return OUT; };
const STILLS = STILL > 0 && !PLAIN;
if (STILLS) { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { fail('--still needs ffmpeg on PATH (or --still 0)'); } }
if (STILLS && STILL > KICKS) fail(`--still ${STILL} is past --kicks ${KICKS}`);   // a --plain run takes no still

// --base's display text: its shaders module, written out with its one import made absolute
let OLD;
{
  let src;
  try { src = execFileSync('git', ['show', `${BASE}:experiments/13-flow-lab-shaders.mjs`], { cwd: ROOT, encoding: 'utf8' }); } catch { fail(`--base ${BASE}: no experiments/13-flow-lab-shaders.mjs there`); }
  const set = pathToFileURL(path.join(ROOT, 'experiments', '13-flow-lab-set.mjs')).href;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-lab-base-')), tmp = path.join(dir, 'shaders.mjs');
  try {
    fs.writeFileSync(tmp, src.replace("from './13-flow-lab-set.mjs'", `from '${set}'`));
    OLD = (await import(pathToFileURL(tmp).href)).PASSES.display;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }   // the temp copy goes on every path
}
const NEW = PASSES.display;
if (OLD === NEW) console.log(`flow-lab-kick-mean: the display at ${BASE} is this checkout's: before and after will be equal`);

// in the page, after STEPPER: the hook on the display pass. It wraps the prototype's calls the page makes (STEPPER keeps
// the originals for its own sync, so its 1x1 read is not seen here).
const HOOK = String.raw`(() => {
  const NEW = ${JSON.stringify(NEW)}, OLD = ${JSON.stringify(OLD)};
  const P = WebGL2RenderingContext.prototype, o = { shaderSource: P.shaderSource, attachShader: P.attachShader, useProgram: P.useProgram, drawArrays: P.drawArrays };
  const K = window.__km = { on: false, frames: [], keep: new Set(), kept: {}, err: null, prog: null, alt: null, cur: null, n: 0 };
  const isNew = new WeakSet();
  P.shaderSource = function (sh, src) { if (src === NEW) isNew.add(sh); return o.shaderSource.call(this, sh, src); };
  P.attachShader = function (p, sh) { if (isNew.has(sh)) K.prog = p; return o.attachShader.call(this, p, sh); };
  P.useProgram = function (p) { K.cur = p; return o.useProgram.call(this, p); };
  const px = gl => { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
  const mean = a => { let s = 0; for (let i = 0; i < a.length; i += 4) s += a[i] + a[i + 1] + a[i + 2]; return s / (a.length / 4 * 3); };
  function altProgram(gl) {
    const vs = gl.getAttachedShaders(K.prog).find(s => gl.getShaderParameter(s, gl.SHADER_TYPE) === gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER); o.shaderSource.call(gl, fs, OLD); gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error('base display: ' + gl.getShaderInfoLog(fs));
    const p = gl.createProgram(); o.attachShader.call(gl, p, vs); o.attachShader.call(gl, p, fs); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('base display: ' + gl.getProgramInfoLog(p));
    return p;
  }
  // the page's uniform values, onto the base program: every active uniform (array elements one by one), by type
  function copyUniforms(gl, from, to) {
    const n = gl.getProgramParameter(from, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const u = gl.getActiveUniform(from, i), base = u.name.replace(/\[0\]$/, '');
      for (let k = 0; k < u.size; k++) {
        const name = u.size > 1 ? base + '[' + k + ']' : u.name, v = gl.getUniform(from, gl.getUniformLocation(from, name)), at = gl.getUniformLocation(to, name);
        if (at === null) continue;
        switch (u.type) {
          case gl.FLOAT: gl.uniform1f(at, v); break;
          case gl.FLOAT_VEC2: gl.uniform2fv(at, v); break;
          case gl.FLOAT_VEC3: gl.uniform3fv(at, v); break;
          case gl.FLOAT_VEC4: gl.uniform4fv(at, v); break;
          case gl.INT: case gl.SAMPLER_2D: case gl.BOOL: gl.uniform1i(at, +v); break;
          default: throw new Error('uniform ' + name + ': type ' + u.type + ' not copied');
        }
      }
    }
  }
  P.drawArrays = function (...a) {
    const r = o.drawArrays.apply(this, a);
    if (!K.on || K.err || !K.prog || K.cur !== K.prog || this.getParameter(this.FRAMEBUFFER_BINDING) !== null) return r;
    try {
      const gl = this, after = px(gl), b = window.__qa.beat;
      if (!K.alt) K.alt = altProgram(gl);
      o.useProgram.call(gl, K.alt); copyUniforms(gl, K.prog, K.alt);
      const hat = gl.getUniformLocation(K.alt, 'uHat'); if (hat !== null) gl.uniform1f(hat, b.hat);
      o.drawArrays.apply(gl, a); const before = px(gl);
      o.useProgram.call(gl, K.prog); o.drawArrays.apply(gl, a);   // the canvas as the page drew it
      let diff = 0, max = 0;
      for (let i = 0; i < after.length; i += 4) {
        const d = Math.max(Math.abs(after[i] - before[i]), Math.abs(after[i + 1] - before[i + 1]), Math.abs(after[i + 2] - before[i + 2]));
        if (d) { diff++; if (d > max) max = d; }
      }
      const f = K.n++;
      K.frames.push({ f, kick: b.kick, hat: b.hat, before: mean(before), after: mean(after), diff, max, w: gl.drawingBufferWidth, h: gl.drawingBufferHeight });
      if (K.keep.has(f)) K.kept[f] = { before, after };
    } catch (e) { K.err = String(e && e.stack || e); }
    return r;
  };
})();`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const srv = await serveExperiments({ port: PORT });
const chrome = await launchChrome({ path: arg('chrome', DEFAULT_CHROME), prefix: 'kick-mean-', name: 'flow-lab-kick-mean' });
const fmt = (x, n = 2) => (x == null || Number.isNaN(x) ? '-' : x.toFixed(n));
const avg = xs => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const results = { about: 'tools/flow-lab-kick-mean.mjs', base: BASE, warm: WARM, kicks: KICKS, recipes: {} };
let bad = 0;
try {
  for (const recipe of RECIPES) {
    const page = await chrome.openPage({ url: `${srv.base}/scene.html?s=13-flow-lab&capture=1&seed=7&recipe=${recipe}${EXTRA}`, width: 1920, height: 1080, init: STEPPER + '\n' + HOOK });
    const step = n => page.evaluate(`(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); } return true; })()`);
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) { await sleep(100); ready = await page.evaluate('!!(window.__flowStep && window.__flowStep.pending > 0 && window.__qa && window.__qa.flow)'); }
    if (!ready) throw new Error(`${recipe}: the scene did not start`);
    await step(WARM * 60);
    // the kicks: measure frames until KICKS + 1 rises are seen (the last bounds the last "between"); the still's frame
    // is the STILLth rise, known only once reached, so its pixels are kept by asking for it ahead: one pass to find the
    // frames, then, if a still is wanted, the same run again keeping that frame (the stepped clock repeats it exactly)
    const measure = async keep => {
      await page.evaluate(`(() => { const K = __km; K.on = true; K.frames = []; K.n = 0; K.keep = new Set(${JSON.stringify(keep)}); K.kept = {}; })()`);
      for (let i = 0; i < 120; i++) {
        await step(30);
        const r = await page.evaluate('(() => { const K = __km; let n = 0; for (let i = 1; i < K.frames.length; i++) if (K.frames[i].kick > K.frames[i - 1].kick + 0.05) n++; return { n, err: K.err }; })()');
        if (r.err) throw new Error(`${recipe}: ${r.err}`);
        if (r.n >= KICKS + 1) break;
      }
      return page.evaluate('__km.frames');
    };
    if (PLAIN) {
      await page.evaluate('(() => { const K = __km; K.on = true; K.frames = []; K.n = 0; })()');
      await step(PLAIN);
      const r = await page.evaluate('({ frames: __km.frames, err: __km.err })'); await page.close();
      if (r.err) throw new Error(`${recipe}: ${r.err}`);
      const fr = r.frames, eq = fr.filter(x => x.diff === 0).length;
      const R = { plain: true, extra: EXTRA, frames: fr.length, equal: eq, pixelsMax: Math.max(...fr.map(x => x.diff)), channelMax: Math.max(...fr.map(x => x.max)),
        kickMax: Math.max(...fr.map(x => x.kick)), hatMax: Math.max(...fr.map(x => x.hat)), meanBefore: avg(fr.map(x => x.before)), meanAfter: avg(fr.map(x => x.after)) };
      results.recipes[recipe] = R;
      console.log(`${recipe}${EXTRA} (${fr.length} frames from ${WARM} s): equal byte for byte ${eq}/${fr.length} (pixels differing up to ${R.pixelsMax}, by up to ${R.channelMax}) · kick up to ${fmt(R.kickMax, 3)}, hat up to ${fmt(R.hatMax, 3)} · mean before ${fmt(R.meanBefore)} after ${fmt(R.meanAfter)}`);
      if (eq !== fr.length) bad = 1;
      continue;
    }
    const frames = await measure([]);
    const rises = []; for (let i = 1; i < frames.length; i++) if (frames[i].kick > frames[i - 1].kick + 0.05) rises.push(i);
    if (rises.length < KICKS + 1) throw new Error(`${recipe}: ${rises.length} kicks seen, ${KICKS + 1} wanted`);
    const kicks = rises.slice(0, KICKS).map(i => {
      const peak = frames.slice(i, i + 6).reduce((a, b) => (b.kick > a.kick ? b : a));   // the envelope's top, a frame or two after the hit
      return { between: frames[i - 1], kick: peak };
    });
    const rise = side => kicks.map(k => k.kick[side] - k.between[side]);
    const cls = xs => ({ frames: xs.length, equal: xs.filter(x => x.diff === 0).length, pixelsMax: Math.max(...xs.map(x => x.diff)), channelMax: Math.max(...xs.map(x => x.max)), kickMax: Math.max(...xs.map(x => x.kick)), hatMax: Math.max(...xs.map(x => x.hat)) });
    const R = {
      size: [frames[0].w, frames[0].h], measuredFrames: frames.length,
      between: { before: avg(kicks.map(k => k.between.before)), after: avg(kicks.map(k => k.between.after)), ...cls(kicks.map(k => k.between)) },
      kick: { before: avg(kicks.map(k => k.kick.before)), after: avg(kicks.map(k => k.kick.after)), ...cls(kicks.map(k => k.kick)) },
      rise: { before: avg(rise('before')), after: avg(rise('after')), beforeMax: Math.max(...rise('before')), afterMax: Math.max(...rise('after')) },
      allFrames: cls(frames), kicksAt: kicks.map(k => k.kick.f),
    };
    if (STILLS) {
      const f = kicks[STILL - 1].kick.f;
      await page.close();
      const again = await chrome.openPage({ url: `${srv.base}/scene.html?s=13-flow-lab&capture=1&seed=7&recipe=${recipe}${EXTRA}`, width: 1920, height: 1080, init: STEPPER + '\n' + HOOK });
      for (let i = 0; i < 100; i++) { await sleep(100); if (await again.evaluate('!!(window.__flowStep && window.__flowStep.pending > 0 && window.__qa && window.__qa.flow)')) break; }
      await again.evaluate(`(() => { for (let i = 0; i < ${WARM * 60}; i++) { __flowStep.advance(); __flowStep.frame(); } })()`);
      await again.evaluate(`(() => { const K = __km; K.on = true; K.frames = []; K.n = 0; K.keep = new Set([${f}]); K.kept = {}; })()`);
      while (!(await again.evaluate(`!!__km.kept[${f}] || !!__km.err || __km.n > ${f + 5}`))) await again.evaluate('(() => { for (let i = 0; i < 30; i++) { __flowStep.advance(); __flowStep.frame(); } })()');
      const k = await again.evaluate(`(() => { const K = __km, x = K.kept[${f}], fr = K.frames[${f}]; const b64 = a => { let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s); };
        return x ? { before: b64(x.before), after: b64(x.after), fr, err: K.err } : { err: K.err || 'frame not kept' }; })()`);
      await again.close();
      if (k.err) throw new Error(`${recipe} still: ${k.err}`);
      // the same frame as the first pass, or the run did not repeat
      if (Math.abs(k.fr.after - frames[f].after) > 1e-9 || Math.abs(k.fr.before - frames[f].before) > 1e-9) throw new Error(`${recipe} still: frame ${f} did not repeat (${k.fr.after} vs ${frames[f].after})`);
      outDir();
      R.still = {};
      for (const side of ['before', 'after']) {
        const raw = path.join(OUT, `${recipe}-kick${STILL}-${side}.rgba`), png = path.join(OUT, `${recipe}-kick${STILL}-${side}.png`);
        fs.writeFileSync(raw, Buffer.from(k[side], 'base64'));
        try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${R.size[0]}x${R.size[1]}`, '-i', raw, '-vf', 'vflip', png]); }
        finally { fs.rmSync(raw, { force: true }); }
        R.still[side] = png;
      }
      R.still.frame = f;
    } else await page.close();
    results.recipes[recipe] = R;
    const B = R.between, Kk = R.kick, Q = R.rise;
    console.log(`${recipe} (${R.size.join('x')}, ${KICKS} kicks, ${R.measuredFrames} frames from ${WARM} s):`);
    console.log(`  between kicks  mean before ${fmt(B.before)}  after ${fmt(B.after)}  · equal byte for byte ${B.equal}/${B.frames} (pixels differing up to ${B.pixelsMax}, by up to ${B.channelMax}) · kick there up to ${fmt(B.kickMax, 3)}, hat up to ${fmt(B.hatMax, 3)}`);
    console.log(`  kick frames    mean before ${fmt(Kk.before)}  after ${fmt(Kk.after)}  · equal ${Kk.equal}/${Kk.frames}`);
    console.log(`  rise on kick   before ${fmt(Q.before)} (largest ${fmt(Q.beforeMax)})  after ${fmt(Q.after)} (largest ${fmt(Q.afterMax)})  [0..255]`);
    console.log(`  every frame    equal ${R.allFrames.equal}/${R.allFrames.frames}`);
    if (R.still) console.log(`  still (kick ${STILL}, frame ${R.still.frame}): ${R.still.before} · ${R.still.after}`);
  }
} catch (e) { console.error(`flow-lab-kick-mean: ${e.message}`); bad = 1; }
finally { await chrome.close(); srv.close(); }
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
process.exit(bad);
