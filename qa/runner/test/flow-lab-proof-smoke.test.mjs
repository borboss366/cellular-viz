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
// The machine checks itself (the user, 21 Dec, after the box's runs of ee59a27: with the per-frame GPU sync the box
// still, now and then, renders one commit two ways; #559: on the GPU side, with and without llama-server on the same
// GPU, the mechanism not proven): each case renders four times, interleaved, before, after, before', after', and is
// judged only where the machine repeated itself (flow-lab-proof-verdict.mjs has the rules and their unit test). A case
// not judged says so in a "# ... not judged" line with the GPU's state at each render's start (gpu_busy, VRAM and GTT
// in use) and is a SKIP with that reason, never a pass, never a flaky pass. The Mac repeats itself and is the strict
// gate: each stage's PR shows its Mac run.
// Mode (the user, 22 Dec, after #564's box run): strict on the Mac (any before/after difference FAILS), advisory on
// the box (Linux): there any before/after difference is not judged, named with its hashes, never FAIL, never flaky;
// still, a run with no case compared FAILS on both. process.platform decides, FLOW_LAB_PROOF_MODE=strict|advisory
// overrides (proofMode() in flow-lab-proof-verdict.mjs); the run's first lines and its summary say which ran.
// It runs on every PR (the user, 21 Dec): ~6.5 min on the box (four renders a case since #559), ~1.5 min on the Mac.
// The box's test-pr.sh has no selection by changed files and none was built for this; it stays so until stage 5, when
// this test goes.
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
import { verdict, runVerdict, proofMode, skipReason, gpuState, fmtGpu, llamaSeen } from './flow-lab-proof-verdict.mjs';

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

// every step and every failure as a "# " line: the box's test-pr shows only those of a failing file
const say = msg => console.log(`# flow-lab-proof-smoke: ${msg}`);

test(`Flow Lab net (browser): the stills at frames ${STILLS.join(', ')}, divergenceRMS() and dyeMass() at ${FRAMES}, before (${PINNED.slice(0, 7)}) and after, on this machine`, { timeout: LOCK_WAIT_MS + 1200e3 }, async t => {
  const t0 = Date.now();
  try { await proof(t, t0, proofMode()); } catch (e) {
    say(`FAILED after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${String(e && e.message || e).split('\n').filter(Boolean).slice(0, 12).join(' | ')}`);
    throw e;
  }
});

async function proof(t, t0, { mode, by }) {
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
  say(`mode: ${mode} (${by})${mode === 'advisory' ? ': a before/after difference is not judged here, never FAIL; no case compared still FAILS' : ': any before/after difference FAILS'}`);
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

  // Per case, four renders, interleaved: before, after, before', after'; the verdict (flow-lab-proof-verdict.mjs)
  // compares only where the machine repeated itself (in advisory mode a difference is not judged either). A case not
  // judged: a "# ... not judged" line and the case's subtest is SKIP with that reason (counted under "skipped", never under "pass"; the box's test-pr lists every
  // "# SKIP" line). A run in which no case was compared FAILS.
  const rows = [], unjudged = [];
  say(`${llamaSeen()}; GPU now: ${fmtGpu(gpuState())}`);
  const ORDER = [['b', 'before', 'before'], ['a', 'after', 'after'], ['b2', 'before', "before'"], ['a2', 'after', "after'"]];
  for (const c of CASES) {
    await t.test(c.name, async st => {
      const tc = Date.now();
      try {
        const r = {}, gpu = {};
        for (const [k, side, name] of ORDER) { gpu[k] = fmtGpu(gpuState()); r[k] = await runSide(browser, base(side), c, name); }
        const { b, a, b2, a2 } = r;
        const label = `${c.name} (${c.query})`;
        // the GPU at each render's start (sysfs; none on the Mac)
        const gpuLine = ORDER.some(([k]) => gpu[k] !== fmtGpu(null)) ? `the GPU at each start: ${ORDER.map(([k, , name]) => `${name}: ${gpu[k]}`).join('; ')}` : fmtGpu(null);
        say(`${c.name}: rendered 4 times in ${((Date.now() - tc) / 1000).toFixed(1)} s on ${b.renderer}; ${gpuLine}`);
        for (const s of [b, a, b2, a2]) {
          assert.deepEqual(s.pageErrors, [], `${label}: no page errors`); assert.deepEqual(s.errors, [], `${label}: __qa.errors`);
          assert.equal(s.played, true, `${label}: Play pressed once, by panic.js`);
          assert.deepEqual(s.canvas, [1920, 1080], `${label}: ?capture=1's canvas`);
          if (c.morph) assert.equal(s.preset, 'vortex', `${label}: the morph arrived`);
        }
        // the net is not blind: the picture is there and moves
        assert.ok(STILLS.every(f => b.stills[f].lit > 1000), `${label}: the stills show something: ${STILLS.map(f => b.stills[f].lit)}`);
        assert.notEqual(b.stills[STILLS[0]].sha, b.stills[STILLS[2]].sha, `${label}: the picture moves`);
        assert.ok(b.dyeMass > 0, `${label}: dye in the read-back`);
        const v = verdict({ b, a, b2, a2 }, STILLS, mode);
        const short = s => JSON.stringify({ stills: Object.fromEntries(STILLS.map(f => [f, s.stills[f].sha.slice(0, 12)])), divergenceRMS: s.divergenceRMS.rms, dyeMass: s.dyeMass });
        if (v.verdict !== 'equal') say(`${c.name}: the four renders: ${ORDER.map(([k, , name]) => `${name} ${short(r[k])}`).join('; ')}`);
        if (v.verdict === 'not-judged') {
          say(`${c.name}: ${v.why}; ${llamaSeen()}; ${gpuLine}`);
          unjudged.push(c.name);
          st.skip(skipReason(v.why, ORDER.map(([k, , name]) => [name, r[k]]), ORDER.map(([k, , name]) => [name, gpu[k]]), STILLS));
          return;
        }
        assert.equal(v.verdict, 'equal', `${label}: ${v.why} (${PINNED.slice(0, 7)}'s stills byte for byte, ${b.stills[STILLS[0]].size.join('x')}; divergenceRMS() and dyeMass() at frame ${FRAMES})`);
        rows.push(`${c.name}: rms ${b.divergenceRMS.rms.toExponential(3)} mass ${b.dyeMass.toFixed(4)} ${((Date.now() - tc) / 1000).toFixed(1)} s`);
        say(`${c.name}: before = before' = after = after' ${short(b)}`);
      } catch (e) {
        say(`${c.name}: FAILED: ${String(e && e.message || e).split('\n').filter(Boolean).slice(0, 12).join(' | ')}`);
        throw e;
      }
    });
  }
  say(`mode ${mode}: ${rows.length} of ${CASES.length} cases compared and equal, before ${PINNED.slice(0, 7)} = before' = after = after' (${path.relative(REPO, afterDir) || afterDir})${unjudged.length ? `; NOT JUDGED: ${unjudged.join(', ')}` : ''}${rows.length ? `; ${rows.join('; ')}` : ''}; ${((Date.now() - t0) / 1000).toFixed(1)} s in all`);
  const runFail = runVerdict(unjudged, CASES.length, mode);
  if (runFail) assert.fail(runFail);
}
