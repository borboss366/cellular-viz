// The browser net of Flow Lab's split (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "The proof, zero tolerance",
// stage 1): what only the GPU computes, compared on the same machine in the same run. It lives until stage 5, when
// Flow Lab moves onto the scene host and the port's own frozen records replace it.
//
// "Before" is experiments/ at the commit the node net's record names (qa/runner/test/fixtures/frozen/flow-lab.json,
// recordedAt: the full sha of main when stage 1 began), taken out of git into a temp folder for this run (git
// archive) and removed after it, also on a failure; nothing of it is in the branch. A clone without that commit (a
// shallow one) fails here with that reason. "After" is this checkout's experiments/ (FLOW_LAB_AFTER=<dir> points it at
// another folder: the red-check of a changed shader runs from a scratch copy so).
//
// Both are served by one local server (port 0, 127.0.0.1) and opened in one headless Chrome, one case after the other,
// each page in its own context: 960x540, ?capture=1 (so a 1920x1080 canvas), muted, on the GPU (the Mac's Metal; on
// the box ANGLE over EGL with the runner's Mesa, as qa/check-13.mjs). Time is the node net's (flow-lab-proof-lib.mjs
// STEPPER, injected before the page's scripts): performance.now, Date.now, AudioContext.currentTime, the timers and
// requestAnimationFrame move only when the test steps them, 1000/60 ms a frame; Play is pressed once, by panic.js.
// Per case (every recipe and the morph ink -> vortex, 600 frames): the canvas read back (readPixels, RGBA8, the whole
// 1920x1080 drawing buffer, in the same task as the frame that drew it) at frames 60, 300 and 600 is the same byte for
// byte, and divergenceRMS() and dyeMass() at frame 600 are exactly equal (the user's rule, 21 Dec: no tolerance).
// The GL calls, __qa's keys and strouhal do not depend on the GPU: the node net compares those with its record, on
// every machine.
//
// Playwright as the box's browser tests find it (QA_HOME in the runner settings, RUNNER_ENV=<file> elsewhere). No
// Playwright, no Chrome or no pinned commit is a failure with the reason, never a skip (the user, 21 Dec).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { heavyLock, LOCK_WAIT_MS } from './fixtures/heavy-lock.mjs';
import { STEPPER, PAGE, FRAMES, STILLS, MORPH_AT, CASES } from './flow-lab-proof-lib.mjs';

const atEnd = [];
after(async () => { for (const f of atEnd.splice(0).reverse()) { try { await f(); } catch {} } });

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const RECORD = JSON.parse(fs.readFileSync(path.join(REPO, 'qa/runner/test/fixtures/frozen/flow-lab.json'), 'utf8'));
const PINNED = RECORD.recordedAt;

function qaHome() {
  const files = [process.env.RUNNER_ENV, path.join(os.homedir(), '.config/cellular-viz-runner.env'), path.join(os.homedir(), '.cache/cellular-viz-runner/runner.env')].filter(Boolean);
  const file = files.find(f => fs.existsSync(f));
  if (!file) return null;
  const line = fs.readFileSync(file, 'utf8').split('\n').filter(l => /^QA_HOME=/.test(l)).pop();
  return line ? line.slice('QA_HOME='.length).trim().replace(/^(['"])(.*)\1$/, '$2') : null;
}

// one folder per side, served under /before/ and /after/; files by name, flat (the show's server serves experiments/ so)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
function serve(roots) {
  const srv = http.createServer((q, res) => {
    const m = /^\/(\w+)\/([^/]+)$/.exec(new URL(q.url, 'http://x').pathname), dir = m && roots[m[1]];
    const p = dir && path.join(dir, path.basename(m[2]));
    if (!p || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

// in the page: step to frame `to` (the morph's call before its frame), then, at a still, the drawing buffer's hash
const STEP_TO = ({ from, to, morph, morphAt, still }) => {
  for (let i = from + 1; i <= to; i++) {
    if (morph && i === morphAt) (0, eval)(morph);   // the page's own globals (applyPreset, PRESETS)
    __flowStep.advance(); __flowStep.frame();
  }
  if (!still) return null;
  const g = gl, w = g.drawingBufferWidth, h = g.drawingBufferHeight, px = new Uint8Array(w * h * 4);
  const fb = g.getParameter(g.FRAMEBUFFER_BINDING);
  g.bindFramebuffer(g.FRAMEBUFFER, null); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, px); g.bindFramebuffer(g.FRAMEBUFFER, fb);
  let lit = 0; for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 24) lit++;
  return crypto.subtle.digest('SHA-256', px).then(d => ({ size: [w, h], lit, sha: [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('') }));
};

async function runSide(browser, base, c, side) {
  try { return await runSide1(browser, base, c); } catch (e) { e.message = `${c.name}, ${side}: ${e.message}`; throw e; }
}
async function runSide1(browser, base, c) {
  const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  try {
    await context.addInitScript(STEPPER);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e && e.message || e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/${PAGE}${c.query}`, { timeout: 30e3 });
    const start = await page.evaluate(() => ({ pending: __flowStep.pending, renderer: (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })() }));
    assert.ok(start.pending, `the frame loop started (${errors.join('; ')})`);
    assert.doesNotMatch(start.renderer, /SwiftShader|llvmpipe|software/i, `on the GPU, not a software renderer (${start.renderer})`);
    const stills = {};
    let at = 0;
    for (const f of STILLS) { stills[f] = await page.evaluate(STEP_TO, { from: at, to: f, morph: c.morph || null, morphAt: MORPH_AT, still: true }); at = f; }
    assert.equal(at, FRAMES);
    const end = await page.evaluate(() => ({ divergenceRMS: __qa.divergenceRMS(), dyeMass: __qa.dyeMass(), preset: __qa.preset, morphing: __qa.morphing,
      errors: __qa.errors.slice(), played: !!(window.__capture && window.__capture.played), canvas: [gl.canvas.width, gl.canvas.height] }));
    return { stills, ...end, renderer: start.renderer, pageErrors: errors };
  } finally { await context.close().catch(() => {}); }
}

// the headless shell Playwright installs, as the box's other browser tests launch it (scene-capture-smoke.test.mjs)
function headlessShell(fullExe) {
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, path.dirname(path.dirname(path.dirname(fullExe || ''))), path.join(os.homedir(), '.cache', 'ms-playwright')].filter(Boolean);
  for (const r of roots) {
    let ds = [];
    try { ds = fs.readdirSync(r).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse(); } catch { continue; }
    for (const d of ds) { const p = path.join(r, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell'); if (fs.existsSync(p)) return p; }
  }
  return null;
}
// Chrome on the GPU, set up as the runner's own GPU runs in the same container (qa/runner/exp-run.mjs): on Linux ANGLE
// over EGL when the render node is there, the qa-libs paths only where they exist; on the Mac ANGLE over Metal
// (headless Chrome's default there is SwiftShader, ~15x slower: the 14 runs would take ~17 min instead of ~1)
const RENDER_NODE = '/dev/dri/renderD128';
function chromeSetup(pw) {
  if (process.platform !== 'linux') return { env: process.env, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'], exe: null, notes: [] };
  const env = { ...process.env }, libRoot = path.join(os.homedir(), 'qa-libs/root'), notes = [];
  const libs = [path.join(libRoot, 'usr/lib/x86_64-linux-gnu'), path.join(libRoot, 'lib/x86_64-linux-gnu')].filter(fs.existsSync);
  if (libs.length) env.LD_LIBRARY_PATH = [...libs, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  if (fs.existsSync(path.join(libRoot, 'usr/share/glvnd/egl_vendor.d'))) {
    env.__EGL_VENDOR_LIBRARY_DIRS = path.join(libRoot, 'usr/share/glvnd/egl_vendor.d');
    env.LIBGL_DRIVERS_PATH = path.join(libRoot, 'usr/lib/x86_64-linux-gnu/dri');
  } else notes.push('no qa-libs EGL vendor folder: the system EGL');
  const fontsConf = path.join(os.homedir(), 'qa-libs/fonts.conf');
  if (!env.FONTCONFIG_FILE && fs.existsSync(fontsConf)) env.FONTCONFIG_FILE = fontsConf;
  notes.push(`LD_LIBRARY_PATH from qa-libs: ${libs.length ? 'yes' : 'no'}`, `render node ${RENDER_NODE}: ${fs.existsSync(RENDER_NODE) ? 'yes' : 'NO'}`);
  return { env, args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'], exe: headlessShell(pw.chromium.executablePath()), notes };
}

// ---------------------------------------------------------------- [DEBUG-fl58] the box's before != after
// A debug step for box runs, not part of the net, never failing the test; "# [DEBUG-fl58]" lines.
// bded5a4 on the box: with STEPPER's per-frame sync vortex, kh and plume repeat; ink still differs at frame 60. Ink is
// the only recipe that splats into the dye (kick: splat, downbeat: 3 big splats), with mixFade's pass and the curl wind.
// Hypotheses (report ~/cv-phone/hc-tasks/flowlab1-report.md) and what tells them apart here:
//   1 a race inside a frame (a pass reads what the previous one still writes): the per-draw sync pairs are equal, the
//     per-frame ones are not; the calls equal
//   2 a pass samples the texture it renders to (a feedback loop; tile order decides): "feedback draws" > 0 at the first
//     differing frame; the per-draw sync does not help
//   3 a target read before it is written in an ink-only path: no sync helps; differs from that target's first use
//   4 NaN in ink's passes: NaN in the velocity read-back
//   5 a real-time path left: the call streams differ
// Runs, ink 1920x1080 frames 1..60, every frame read back (calls, canvas, velocity, its NaN count): s1 s2 before and
// t1 t2 after with the per-frame sync; d1 d2 before and e1 e2 after with a sync after every draw as well (a 1x1
// readPixels of the canvas through the original methods, the bindings put back). Then every case of the net, before
// against after, without stopping at a failure.
const DEBUG_GL = String.raw`(() => {
  const P = WebGL2RenderingContext.prototype, O = {}, ids = new WeakMap();
  for (const k of Object.getOwnPropertyNames(P)) { const d = Object.getOwnPropertyDescriptor(P, k); if (d && typeof d.value === 'function') O[k] = d.value; }
  let nid = 0;
  const fnv = u8 => { let h = 0x811c9dc5; for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const id = x => { if (!ids.has(x)) ids.set(x, (x.constructor && x.constructor.name || 'o') + '#' + (++nid)); return '@' + ids.get(x); };
  const ser = x => {
    if (x === null || x === undefined) return String(x);
    const t = typeof x;
    if (t === 'number') return Object.is(x, -0) ? '-0' : String(x);
    if (t === 'boolean') return String(x);
    if (t === 'string') return x.length > 48 ? 'str[' + x.length + ']#' + fnv(new TextEncoder().encode(x)) : JSON.stringify(x);
    if (ArrayBuffer.isView(x)) return x.constructor.name + '[' + x.length + ']#' + fnv(new Uint8Array(x.buffer, x.byteOffset, x.byteLength));
    if (Array.isArray(x)) return '[' + x.map(ser).join(',') + ']';
    return id(x);
  };
  // the state a feedback check needs: textures per unit, each framebuffer's colour texture, each program's samplers
  const S = { unit: 0, units: [], fb: null, att: new Map(), prog: null, locName: new WeakMap(), ints: new Map(), samplers: new Map() };
  const D = window.__dbg = { on: true, frames: [[]], feedback: [], mark() { this.frames.push([]); }, fnv, drawSync: !!window.__dbgDrawSync };
  const samplersOf = (gl, p) => {
    if (!S.samplers.has(p)) {
      const n = O.getProgramParameter.call(gl, p, gl.ACTIVE_UNIFORMS), out = [];
      for (let i = 0; i < n; i++) { const u = O.getActiveUniform.call(gl, p, i); if (u.type === gl.SAMPLER_2D) out.push(u.name); }
      S.samplers.set(p, out);
    }
    return S.samplers.get(p);
  };
  const track = (gl, k, a) => {
    if (k === 'activeTexture') S.unit = a[0] - gl.TEXTURE0;
    else if (k === 'bindTexture' && a[0] === gl.TEXTURE_2D) S.units[S.unit] = a[1];
    else if (k === 'bindFramebuffer' && (a[0] === gl.FRAMEBUFFER || a[0] === gl.DRAW_FRAMEBUFFER)) S.fb = a[1];
    else if (k === 'framebufferTexture2D' && a[1] === gl.COLOR_ATTACHMENT0) S.att.set(S.fb, a[3]);
    else if (k === 'useProgram') S.prog = a[0];
    else if (k === 'uniform1i' && a[0]) { const nm = S.locName.get(a[0]); if (nm) S.ints.set(nm, a[1]); }
  };
  const feedbackCheck = (gl, k) => {
    const dst = S.fb && S.att.get(S.fb);
    if (!dst || !S.prog) return;
    for (const name of samplersOf(gl, S.prog)) {
      const u = S.ints.get(id(S.prog) + ':' + name.replace('[0]', '')) || 0;
      if (S.units[u] === dst) { D.feedback.push({ frame: D.frames.length - 1, call: D.frames[D.frames.length - 1].length, sampler: name, unit: u, tex: id(dst) }); return; }
    }
  };
  const syncNow = gl => {
    const fb = S.fb, px = new Uint8Array(4);
    O.bindFramebuffer.call(gl, gl.FRAMEBUFFER, null); O.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); O.bindFramebuffer.call(gl, gl.FRAMEBUFFER, fb);
  };
  for (const k of Object.keys(O)) {
    if (k === 'constructor') continue;
    const f = O[k];
    P[k] = function (...a) {
      if (k === 'drawArrays' || k === 'drawElements') feedbackCheck(this, k);
      const r = f.apply(this, a);
      if (k === 'getUniformLocation' && r) S.locName.set(r, id(a[0]) + ':' + a[1]);
      track(this, k, a);
      if (D.on) D.frames[D.frames.length - 1].push(k + '(' + a.map(ser).join(',') + ')' + (r && typeof r === 'object' && !ArrayBuffer.isView(r) ? '=' + id(r) : ''));
      if (D.drawSync && (k === 'drawArrays' || k === 'drawElements')) syncNow(this);
      return r;
    };
  }
})();`;
// in the page: one frame at a time to frame `to`, each read back (canvas, velocity, its NaN count), recording off
const DBG_STEP = ({ to }) => {
  const out = [];
  for (let i = __dbg.frames.length; i <= to; i++) {
    __dbg.mark(); __flowStep.advance(); __flowStep.frame();
    __dbg.on = false;
    const g = gl, fb = g.getParameter(g.FRAMEBUFFER_BINDING), w = g.drawingBufferWidth, h = g.drawingBufferHeight, px = new Uint8Array(w * h * 4);
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, px);
    const vel = readTarget(F.vel.a);
    g.bindFramebuffer(g.FRAMEBUFFER, fb);
    let nan = 0; for (let j = 0; j < vel.length; j++) if (vel[j] !== vel[j]) nan++;
    out.push({ canvas: __dbg.fnv(px), vel: __dbg.fnv(new Uint8Array(vel.buffer)), nan, size: [w, h] });
    __dbg.on = true;
  }
  return out;
};
async function dbgRun(browser, url, drawSync) {
  const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  try {
    await context.addInitScript(STEPPER);
    if (drawSync) await context.addInitScript('window.__dbgDrawSync = true;');
    await context.addInitScript(DEBUG_GL);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e && e.message || e)));
    await page.goto(url, { timeout: 30e3 });
    const reads = await page.evaluate(DBG_STEP, { to: 60 });
    const calls = await page.evaluate(() => __dbg.frames.map(f => f.map(c => (c.length > 240 ? c.slice(0, 240) + '…' : c))));
    const feedback = await page.evaluate(() => __dbg.feedback);
    return { reads, calls, feedback, errors };
  } finally { await context.close().catch(() => {}); }
}
async function debugSelfCheck(browser, base, say) {
  const D = m => say(`[DEBUG-fl58] ${m}`), c = CASES.find(x => x.name === 'ink'), R = {};
  for (const [k, side, drawSync] of [['s1', 'before', false], ['s2', 'before', false], ['t1', 'after', false], ['t2', 'after', false], ['d1', 'before', true], ['d2', 'before', true], ['e1', 'after', true], ['e2', 'after', true]]) {
    const t0 = Date.now();
    try { R[k] = await dbgRun(browser, `${base(side)}/${PAGE}${c.query}`, drawSync); } catch (e) { D(`${k}: the run failed: ${String(e.message).split('\n')[0]}`); continue; }
    const r = R[k], fb = r.feedback;
    D(`${k} (ink, ${side}, ${drawSync ? 'sync after every draw' : 'sync per frame'}): ${r.reads[59].size.join('x')}, ${((Date.now() - t0) / 1000).toFixed(1)} s, errors ${r.errors.length}, calls per frame 1..4 ${r.calls.slice(1, 5).map(f => f.length).join('/')}, NaN in vel at frames ${r.reads.map((x, i) => (x.nan ? `${i + 1}:${x.nan}` : '')).filter(Boolean).slice(0, 6).join(' ') || 'none'}, feedback draws ${fb.length}${fb.length ? ' first ' + JSON.stringify(fb[0]) + ' frames ' + [...new Set(fb.map(x => x.frame))].slice(0, 10).join(',') : ''}`);
  }
  const first = (X, Y, f) => { for (let i = 1; i <= 60; i++) if (f(X, i) !== f(Y, i)) return i; return 'none'; };
  for (const [x, y] of [['s1', 's2'], ['t1', 't2'], ['s1', 't1'], ['d1', 'd2'], ['e1', 'e2'], ['d1', 'e1'], ['s1', 'd1']]) {
    const X = R[x], Y = R[y];
    if (!X || !Y) continue;
    const init = X.calls[0].join('\n') === Y.calls[0].join('\n');
    const fc = first(X, Y, (r, i) => r.calls[i].join('\n')), fv = first(X, Y, (r, i) => r.reads[i - 1].vel), fcv = first(X, Y, (r, i) => r.reads[i - 1].canvas);
    D(`${x} vs ${y}: init calls ${init ? 'same' : 'DIFFER'}; first frame whose calls differ ${fc}; vel differs ${fv}; canvas differs ${fcv}`);
    const fi = !init ? 0 : fc;
    if (fi !== 'none') { const a = X.calls[fi], b = Y.calls[fi], j = a.findIndex((v, k) => v !== b[k]); D(`${x} vs ${y}: frame ${fi}, call #${j}: ${JSON.stringify(a[j])} | ${JSON.stringify(b[j])}`); }
  }
  // the net's cases, before against after, none stopping the rest
  for (const cc of CASES) {
    const t0 = Date.now();
    try {
      const b = await runSide(browser, base('before'), cc, 'before'), a = await runSide(browser, base('after'), cc, 'after');
      const diff = [...STILLS.filter(f => a.stills[f].sha !== b.stills[f].sha).map(f => `still ${f}`), ...(JSON.stringify(a.divergenceRMS) !== JSON.stringify(b.divergenceRMS) ? ['divergenceRMS'] : []), ...(a.dyeMass !== b.dyeMass ? ['dyeMass'] : [])];
      D(`net ${cc.name}: ${diff.length ? 'DIFFERS: ' + diff.join(', ') : 'before = after'} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    } catch (e) { D(`net ${cc.name}: failed: ${String(e.message).split('\n')[0]}`); }
  }
}

// every step and every failure as a "# " line: the box's test-pr shows only those of a failing file
const say = msg => console.log(`# flow-lab-proof-smoke: ${msg}`);

test(`Flow Lab net (browser): the stills at frames ${STILLS.join(', ')}, divergenceRMS() and dyeMass() at ${FRAMES}, before (${PINNED.slice(0, 7)}) and after, on this machine`, { timeout: LOCK_WAIT_MS + 1200e3 }, async t => {
  const t0 = Date.now();
  try { await proof(t, t0); } catch (e) {
    say(`FAILED after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${String(e && e.message || e).split('\n').filter(Boolean).slice(0, 12).join(' | ')}`);
    throw e;
  }
});

async function proof(t, t0) {
  // before: the pinned commit, out of git (never a re-recording)
  assert.match(PINNED, /^[0-9a-f]{40}$/, 'the record names the full sha of the pinned commit');
  try { execFileSync('git', ['cat-file', '-e', `${PINNED}^{commit}`], { cwd: REPO, stdio: 'pipe' }); } catch {
    assert.fail(`the pinned commit ${PINNED} is not in this clone (a shallow clone?): "before" cannot be rendered`);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-lab-before-'));
  const clean = () => fs.rmSync(tmp, { recursive: true, force: true });
  t.after(clean); atEnd.push(clean);
  execFileSync('sh', ['-c', `git archive "${PINNED}" experiments | tar -x -C "${tmp}"`], { cwd: REPO, stdio: 'pipe' });
  const before = path.join(tmp, 'experiments'), afterDir = path.resolve(process.env.FLOW_LAB_AFTER || path.join(REPO, 'experiments'));
  assert.ok(fs.existsSync(path.join(before, PAGE)), `${PAGE} at ${PINNED.slice(0, 7)}`);
  say(`before: ${PINNED.slice(0, 7)} from git archive; after: ${path.relative(REPO, afterDir) || afterDir}`);

  const home = qaHome();
  assert.ok(home, 'no runner settings (QA_HOME) here: Playwright cannot be found. On the Mac: RUNNER_ENV=<a file with QA_HOME=<a folder with qa/node_modules/playwright>>');
  let pw;
  try { pw = createRequire(path.join(home, 'qa', 'x.cjs'))('playwright'); } catch (e) { assert.fail(`no Playwright under QA_HOME/qa (${home}/qa): ${e.message}`); }
  say(`Playwright from ${home}/qa`);
  const release = await heavyLock('flow-lab-proof-smoke', { signal: t.signal });
  if (t.signal.aborted) { release(); return; }
  t.after(release);

  const srv = await serve({ before, after: afterDir });
  const closeSrv = () => new Promise(r => { if (srv.closeAllConnections) srv.closeAllConnections(); srv.close(() => r()); });
  t.after(closeSrv); atEnd.push(closeSrv);
  const base = side => `http://127.0.0.1:${srv.address().port}/${side}`;
  const cs = chromeSetup(pw);
  say(`Chrome: ${cs.exe || 'Playwright\'s default'}, ${cs.args.join(' ')}${cs.notes.length ? '; ' + cs.notes.join('; ') : ''}`);
  assert.ok(process.platform !== 'linux' || fs.existsSync(RENDER_NODE), `no GPU render node (${RENDER_NODE}): this net needs the GPU (on SwiftShader it would take ~20 min or more)`);
  let browser;
  try {
    browser = await pw.chromium.launch({ headless: true, env: cs.env, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', ...cs.args], ...(cs.exe ? { executablePath: cs.exe } : {}) });
  } catch (e) { assert.fail(`headless Chrome did not start: ${String(e.message).split('\n').slice(0, 6).join(' | ')}`); }
  t.after(() => browser.close().catch(() => {})); atEnd.push(() => browser.close());
  say(`Chrome ${browser.version()} started at ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  try { await debugSelfCheck(browser, base, say); } catch (e) { say(`[DEBUG-fl58] the debug step itself failed: ${String(e && e.message || e).split('\n').slice(0, 4).join(' | ')}`); }   // never the net's verdict

  const rows = [];
  for (const c of CASES) {
    const tc = Date.now();
    const b = await runSide(browser, base('before'), c, 'before'), a = await runSide(browser, base('after'), c, 'after');
    const label = `${c.name} (${c.query})`;
    say(`${c.name}: rendered in ${((Date.now() - tc) / 1000).toFixed(1)} s on ${b.renderer}`);
    for (const s of [b, a]) {
      assert.deepEqual(s.pageErrors, [], `${label}: no page errors`); assert.deepEqual(s.errors, [], `${label}: __qa.errors`);
      assert.equal(s.played, true, `${label}: Play pressed once, by panic.js`);
      assert.deepEqual(s.canvas, [1920, 1080], `${label}: ?capture=1's canvas`);
      if (c.morph) assert.equal(s.preset, 'vortex', `${label}: the morph arrived`);
    }
    // the net is not blind: the picture is there and moves
    assert.ok(STILLS.every(f => b.stills[f].lit > 1000), `${label}: the stills show something: ${STILLS.map(f => b.stills[f].lit)}`);
    assert.notEqual(b.stills[STILLS[0]].sha, b.stills[STILLS[2]].sha, `${label}: the picture moves`);
    for (const f of STILLS) assert.equal(a.stills[f].sha, b.stills[f].sha, `${label}: the still at frame ${f} differs from ${PINNED.slice(0, 7)}'s (byte for byte, ${b.stills[f].size.join('x')})`);
    assert.deepEqual(a.divergenceRMS, b.divergenceRMS, `${label}: divergenceRMS() at frame ${FRAMES}`);
    assert.equal(a.dyeMass, b.dyeMass, `${label}: dyeMass() at frame ${FRAMES}`);
    assert.ok(b.dyeMass > 0, `${label}: dye in the read-back`);
    rows.push(`${c.name}: rms ${b.divergenceRMS.rms.toExponential(3)} mass ${b.dyeMass.toFixed(4)} ${((Date.now() - tc) / 1000).toFixed(1)} s`);
    say(`${c.name}: ${JSON.stringify({ renderer: b.renderer, stills: Object.fromEntries(STILLS.map(f => [f, b.stills[f].sha.slice(0, 12)])), divergenceRMS: b.divergenceRMS.rms, dyeMass: b.dyeMass })}`);
  }
  say(`${CASES.length} cases, before ${PINNED.slice(0, 7)} = after (${path.relative(REPO, afterDir) || afterDir}); ${rows.join('; ')}; ${((Date.now() - t0) / 1000).toFixed(1)} s in all`);
}
