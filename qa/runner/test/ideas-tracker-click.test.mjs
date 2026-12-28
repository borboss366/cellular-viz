// "My visuals" in Chromium, box only (Playwright from the runner settings' QA_HOME, as tiger47-click.test.mjs; skipped
// anywhere else). The page's click test (docs/ideas-workspace/TRACKER_BRIEF.md, PR 1): every button pushed and its
// visible result checked, on the friend's link and the user's, at 390 px and 1280 px, in light and dark, and both
// links opened from a page on another site (localhost against 127.0.0.1). The checks
// themselves are clickChecks in tools/ideas-tracker/click-checks.mjs, which runs them on the Mac too.
//   node --test qa/runner/test/ideas-tracker-click.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { heavyLock, SMOKE_TIMEOUT_MS } from './fixtures/heavy-lock.mjs';
import { notTheBox } from './fixtures/box-only.mjs';
import { clickChecks, seed, startOtherSite, startPlaySite, makePoke } from '../../../tools/ideas-tracker/click-checks.mjs';
import { startServer } from '../../../tools/ideas-tracker/server.mjs';
// closed when the file ends, even if the test timed out first (#231)
const atEnd = [];
after(async () => { for (const f of atEnd.splice(0).reverse()) { try { await f(); } catch {} } });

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

test('My visuals in Chromium: every button on both links, 390 and 1280 px, light and dark (box only)', { timeout: SMOKE_TIMEOUT_MS + 60e3 }, async t => {
  { const why = notTheBox(); if (why) { t.skip(why); return; } }
  const home = qaHome();
  if (!home) { t.skip('no runner settings here (not the box)'); return; }
  let pw;
  try { pw = createRequire(path.join(home, 'qa', 'x.cjs'))('playwright'); } catch (e) { t.skip(`no Playwright under QA_HOME/qa: ${e.message}`); return; }
  const release = await heavyLock('ideas-tracker-click', { signal: t.signal });
  if (t.signal.aborted) { release(); return; }
  t.after(release);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-click-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const play = await startPlaySite();
  t.after(() => play.close()); atEnd.push(() => play.close());   // stopped on a timeout too (review #675)
  seed(dataDir, { playPort: play.port });
  const srv = await startServer({ dataDir, address: '127.0.0.1', port: 0 });
  t.after(() => srv.close()); atEnd.push(() => srv.close());
  const env = { ...process.env }, libRoot = path.join(os.homedir(), 'qa-libs/root');
  const libs = [path.join(libRoot, 'usr/lib/x86_64-linux-gnu'), path.join(libRoot, 'lib/x86_64-linux-gnu')].filter(p => fs.existsSync(p));
  if (libs.length) env.LD_LIBRARY_PATH = [...libs, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  const SHELL = headlessShell(pw.chromium.executablePath());
  const browser = await pw.chromium.launch({ headless: true, env, args: ['--mute-audio'], ...(SHELL ? { executablePath: SHELL } : {}) });
  t.after(() => browser.close().catch(() => {})); atEnd.push(() => browser.close());
  // one context for every page: the cookie the links set is shared, as in one browser on the phone
  const ctx = await browser.newContext();
  const errors = [];
  const other = await startOtherSite(srv.links);
  t.after(() => other.close()); atEnd.push(() => other.close());
  const open = async ({ width, height, dark, fresh }) => {
    if (fresh) await ctx.clearCookies();
    const page = await ctx.newPage();
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    page.on('pageerror', e => errors.push(String(e && e.message || e)));
    // a real click on the other site's link, so the browser treats the visit as coming from that site
    // it waits for the navigation itself, started before the click: a load state asked for after the click can be
    // the other site's own, already loaded (review #665, round 4)
    const clickNav = async (sel, origin) => { await Promise.all([
      page.waitForURL(u => u.origin === origin, { waitUntil: 'load', timeout: 30e3 }),
      page.click(sel, { timeout: 30e3 })]); };
    // a real press and release, as a person's (review #675 round 3)
    const clickReal = sel => page.click(sel, { timeout: 30e3, position: undefined });
    return { goto: url => page.goto(url, { timeout: 30e3 }), evaluate: e => page.evaluate(e), clickNav, clickReal, close: () => page.close() };
  };
  const res = await clickChecks(open, srv.links, other.url, makePoke(dataDir));
  for (const r of res) t.diagnostic(`${r.ok ? 'ok' : 'FAIL'} ${r.name}: ${r.line}`);
  assert.deepEqual(errors, [], 'no page errors');
  for (const r of res) assert.ok(r.ok, `${r.name}: ${r.line}`);
});
