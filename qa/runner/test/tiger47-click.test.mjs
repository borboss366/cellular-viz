// 47 · Tiger in the Leaves in Chromium, box only (Playwright from the runner settings' QA_HOME, as
// nobeat-smoke.test.mjs; skipped anywhere else). The scene's two click checks (its plan): the leaves hide the tiger by
// their order in depth, never by a see-through mix, and each button (Z, X, C on the keyboard) has its visible result.
// The checks themselves are clickChecks in experiments/47-tiger-leaves-check.mjs, which runs them on the Mac too
// (--click); here they run on software WebGL at 1280x720, on stepped time.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as S from '../../conduct-serve.mjs';
import { heavyLock, SMOKE_TIMEOUT_MS } from './fixtures/heavy-lock.mjs';
import { notTheBox } from './fixtures/box-only.mjs';
import { clickChecks, CLICK_INIT } from '../../../experiments/47-tiger-leaves-check.mjs';
// closed when the file ends, even if the test timed out first (#231: a timed-out test's late t.after never ran)
const atEnd = [];
after(async () => { for (const f of atEnd.splice(0).reverse()) { try { await f(); } catch {} } });

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
function qaHome() {
  const files = [process.env.RUNNER_ENV, path.join(os.homedir(), '.config/cellular-viz-runner.env'), path.join(os.homedir(), '.cache/cellular-viz-runner/runner.env')].filter(Boolean);
  const file = files.find(f => fs.existsSync(f));
  if (!file) return null;
  const line = fs.readFileSync(file, 'utf8').split('\n').filter(l => /^QA_HOME=/.test(l)).pop();
  return line ? line.slice('QA_HOME='.length).trim().replace(/^(['"])(.*)\1$/, '$2') : null;
}
function headlessShell(fullExe) {
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, path.dirname(path.dirname(path.dirname(fullExe || ''))), path.join(os.homedir(), '.cache', 'ms-playwright')].filter(Boolean);
  for (const r of roots) {
    let ds = [];
    try { ds = fs.readdirSync(r).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse(); } catch { continue; }
    for (const d of ds) { const p = path.join(r, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell'); if (fs.existsSync(p)) return p; }
  }
  return null;
}

// the lock's wait, then the run: 220 s of SMOKE_TIMEOUT_MS plus 180 s, for about 1750 stepped frames of software WebGL
// (about 2.5 min on the box), with room left for a box still busy when the lock is given up after its 200 s
test('47 in Chromium: leaves hide the tiger by depth (no see-through mix); Z, X and C each show their result (box only)', { timeout: SMOKE_TIMEOUT_MS + 180e3 }, async t => {
  { const why = notTheBox(); if (why) { t.skip(why); return; } }
  const home = qaHome();
  if (!home) { t.skip('no runner settings here (not the box)'); return; }
  let pw;
  try { pw = createRequire(path.join(home, 'qa', 'x.cjs'))('playwright'); } catch (e) { t.skip(`no Playwright under QA_HOME/qa: ${e.message}`); return; }
  const release = await heavyLock('tiger47-click', { signal: t.signal });
  if (t.signal.aborted) { release(); return; }
  t.after(release);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tiger47-click-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'tracks')); fs.mkdirSync(path.join(root, 'sessions'));
  const srv = http.createServer(S.createHandler({ tracksDir: path.join(root, 'tracks'), sessionsDir: path.join(root, 'sessions'), repo: REPO }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const closeSrv = () => new Promise(r => { if (srv.closeAllConnections) srv.closeAllConnections(); srv.close(() => r()); });
  t.after(closeSrv); atEnd.push(closeSrv);
  const env = { ...process.env }, libRoot = path.join(os.homedir(), 'qa-libs/root');
  const libs = [path.join(libRoot, 'usr/lib/x86_64-linux-gnu'), path.join(libRoot, 'lib/x86_64-linux-gnu')].filter(p => fs.existsSync(p));
  if (libs.length) env.LD_LIBRARY_PATH = [...libs, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  const SHELL = headlessShell(pw.chromium.executablePath());
  const browser = await pw.chromium.launch({ headless: true, env, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], ...(SHELL ? { executablePath: SHELL } : {}) });
  t.after(() => browser.close().catch(() => {})); atEnd.push(() => browser.close());
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await page.addInitScript(CLICK_INIT);   // stepped time: the checks move the page's clock (47-tiger-leaves-check.mjs)
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  const P = { goto: url => page.goto(url, { timeout: 30e3 }), key: k => page.keyboard.press(k), evaluate: e => page.evaluate(e), wait: ms => page.waitForTimeout(ms) };
  const res = await clickChecks(P, `http://127.0.0.1:${srv.address().port}/experiments`);
  for (const r of res) t.diagnostic(`${r.ok ? 'ok' : 'FAIL'} ${r.name}: ${r.line}`);
  assert.deepEqual(errors, [], 'no page errors');
  for (const r of res) assert.ok(r.ok, `${r.name}: ${r.line}`);
});
