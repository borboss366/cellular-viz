// The shared clock through the beat relay in two separate browser processes (docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md
// task 2): conduct-serve with its relay (makeServer: the pages get the cookie cvrelay=1, so clock.js loads
// shared-link.js and opens /relay). Browser A: the publisher page (clock-publish.html, a silent metronome at 128 that
// publishes as the conductor does) and a scene on ?clock=shared, one context, so A's scene hears the channel AND the
// socket. Browser B: another process with a scene on ?clock=shared; the channel does not reach it, only the socket
// does (what a page in OBS's browser gets). Checks: B locks through the relay; a hand jump on the publisher (a nudge
// of half a beat: the metronome has no flip, the shared path is the same) lands once on both scenes at the same
// beat; panic reaches both and its release too; B measured its offset to the publisher once (report only).
// Box only (Playwright from the runner settings' QA_HOME, as clock-shared-smoke.test.mjs; skipped anywhere else).
// Every step waits for the state it checks, never a fixed time (docs/TEAMS.md "The gate must mean something", step 3:
// 2 of 5 idle runs failed on 29 Nov when it slept 6 s / 2 s / 0.8 s and asserted whatever was there by then). The one
// "nothing more happens" check (a jump must not land twice) waits for a count of relay messages, not for seconds.
// The scene is 27 EQ calibrate (a 2D canvas: the same clock.js, audio-in.js, panic.js, #play and __qa.sharedClock as
// every scene), not 13 Flow Lab (WebGL). QA box, 29 Nov: with two 13s and the publisher on SwiftShader (software GL),
// 3 of 5 idle runs failed with scene B starved: 1 relay message in 30 s, its conductor ping stuck at 'pinging' (its
// 100 ms timers never ran), or '#play' never stable for the click. This test checks the relay, not rendering; the GL
// scenes have their own smokes. Every failure now shows the page's frame count, to tell a starved page from a
// quiet socket.
//   node --test qa/runner/test/*.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as S from '../../conduct-serve.mjs';
import { heavyLock, SMOKE_TIMEOUT_MS } from './fixtures/heavy-lock.mjs';
import { notTheBox } from './fixtures/box-only.mjs';
// closed when the file ends, even if the test timed out first (#231)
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
// what a scene page shows of its shared clock, its link, its jumps and its panic mode
const sceneState = () => {
  const qa = window.__qa || {}, sh = qa.sharedClock || null;
  return { frame: qa.frame, shared: sh && { state: sh.state, msgs: sh.msgs, lastErrMs: sh.lastErrMs, bpm: sh.bpm, link: sh.link },
    jumps: (qa.events || []).filter(e => e && e.type === 'jump').map(j => ({ kind: j.kind, origin: j.origin, fromBeats: j.fromBeats, toBeats: j.toBeats })),
    panic: window.__panic ? window.__panic.mode : null };
};
// wait until fn(arg) holds on the page and return its value (so a check reads the state at the moment it held, not a
// later one); on a timeout, fail with what the page showed (not Playwright's bare timeout)
async function until(page, fn, arg, what, ms = 20e3) {
  try { const h = await page.waitForFunction(fn, arg, { timeout: ms, polling: 50 }); return await h.jsonValue(); }
  catch (e) {
    const seen = await page.evaluate(sceneState).catch(err => `(no state: ${err.message})`);
    assert.fail(`${what}: not within ${ms / 1000} s; the page showed ${JSON.stringify(seen).slice(0, 900)}`);
  }
}
// in the page: how many nudge jumps it has logged, and its shared clock's message count
const nudgeCount = () => ((window.__qa && window.__qa.events) || []).filter(e => e && e.type === 'jump' && e.kind === 'nudge').length;
const msgCount = () => (window.__qa && window.__qa.sharedClock ? window.__qa.sharedClock.msgs : 0);

test('the shared clock through the relay in two browser processes: the socket-only scene locks, a jump lands once on both, panic reaches both (box only)', { timeout: SMOKE_TIMEOUT_MS }, async t => {
  { const why = notTheBox(); if (why) { t.skip(why); return; } }
  const home = qaHome();
  if (!home) { t.skip('no runner settings here (not the box)'); return; }
  let pw;
  try { pw = createRequire(path.join(home, 'qa', 'x.cjs'))('playwright'); } catch (e) { t.skip(`no Playwright under QA_HOME/qa: ${e.message}`); return; }
  if (!fs.existsSync('/etc/fonts/fonts.conf')) assert.fail('fontconfig missing in the runner container (see #205)');
  const release = await heavyLock('relay-smoke', { signal: t.signal });
  if (t.signal.aborted) { release(); return; }
  t.after(release);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-smoke-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'tracks')); fs.mkdirSync(path.join(root, 'sessions'));
  const { server: srv, relay } = S.makeServer({ tracksDir: path.join(root, 'tracks'), sessionsDir: path.join(root, 'sessions'), repo: REPO });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const closeSrv = () => new Promise(r => { relay.close(); if (srv.closeAllConnections) srv.closeAllConnections(); srv.close(() => r()); });
  t.after(closeSrv); atEnd.push(closeSrv);
  const base = `http://127.0.0.1:${srv.address().port}/experiments`;
  const env = { ...process.env }, libRoot = path.join(os.homedir(), 'qa-libs/root');
  const libs = [path.join(libRoot, 'usr/lib/x86_64-linux-gnu'), path.join(libRoot, 'lib/x86_64-linux-gnu')].filter(p => fs.existsSync(p));
  if (libs.length) env.LD_LIBRARY_PATH = [...libs, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  const SHELL = headlessShell(pw.chromium.executablePath());
  const launch = () => pw.chromium.launch({ headless: true, env, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], ...(SHELL ? { executablePath: SHELL } : {}) });
  const browserA = await launch(), browserB = await launch();   // two processes: no BroadcastChannel between them
  for (const b of [browserA, browserB]) { t.after(() => b.close().catch(() => {})); atEnd.push(() => b.close()); }
  const ctxA = await browserA.newContext({ viewport: { width: 960, height: 540 } }), ctxB = await browserB.newContext({ viewport: { width: 960, height: 540 } });
  const errors = [];
  const pub = await ctxA.newPage(), sceneA = await ctxA.newPage(), sceneB = await ctxB.newPage();
  for (const [p, tag] of [[pub, 'publisher'], [sceneA, 'sceneA'], [sceneB, 'sceneB']]) p.on('pageerror', e => errors.push(`${tag}: ${String(e && e.message || e)}`));
  await pub.goto(`${base}/clock-publish.html?bpm=128`, { timeout: 20e3 });
  await pub.waitForFunction(() => window.__qa && window.__qa.publisher && window.__qa.publisher.state().sent > 5 && window.__qa.publisher.publisher.link && window.__qa.publisher.publisher.link.socket === 'open', null, { timeout: 15e3 });
  for (const s of [sceneA, sceneB]) {
    await s.goto(`${base}/27-eq-calibrate.html?clock=shared`, { timeout: 30e3 });
    await s.click('#play', { timeout: 5000 });
  }
  for (const s of [sceneA, sceneB]) {
    await until(s, () => { const sh = window.__qa && window.__qa.sharedClock; return sh && sh.state === 'locked' && sh.link && sh.link.socket === 'open'; }, null, 'locked with the socket open');
  }
  // B settled on the socket alone: 50+ messages through it, on the publisher's phase, its offset ping done; A has taken
  // the channel's copy and dropped the socket's at least once (the states the checks below read)
  const settledB = await until(sceneB, () => {
    const sh = window.__qa.sharedClock, l = sh && sh.link;
    const ok = sh.state === 'locked' && l && l.fromSocket >= 50 && Math.abs(sh.lastErrMs) < 10 && l.conductorPing === 'done' && l.conductorOffset && Number.isFinite(l.conductorOffset.ms);
    return ok && { state: sh.state, msgs: sh.msgs, lastErrMs: sh.lastErrMs, bpm: sh.bpm, link: JSON.parse(JSON.stringify(l)) };
  }, null, 'scene B settled on the socket (50 messages, error < 10 ms, offset measured)', 30e3);
  const settledA = await until(sceneA, () => {
    const sh = window.__qa.sharedClock, l = sh && sh.link;
    return l && l.fromChannel > 0 && l.dropped && l.dropped.copy > 0 && { state: sh.state, msgs: sh.msgs, lastErrMs: sh.lastErrMs, bpm: sh.bpm, link: JSON.parse(JSON.stringify(l)) };
  }, null, 'scene A took the channel copy and dropped the socket copy');
  const before = { a: { shared: settledA }, b: { shared: settledB } };   // the states at the moment each held
  // a hand jump on the publisher: half a beat back. Each scene has landed it once it logs the nudge; then 10 more clock
  // messages (half a second of the publisher's 20 a second) on each, so a second copy of the jump would have landed too
  await pub.evaluate(() => window.__qa.publisher.clock.fix('nudge', -1000 * 30 / 128, { origin: 'qa' }));
  for (const s of [sceneA, sceneB]) await until(s, nudgeCount, null, 'the jump landed', 10e3);
  const seen = { a: await sceneA.evaluate(msgCount), b: await sceneB.evaluate(msgCount) };
  await until(sceneA, n => window.__qa.sharedClock.msgs >= n, seen.a + 10, 'ten clock messages after the jump (A)', 10e3);
  await until(sceneB, n => window.__qa.sharedClock.msgs >= n, seen.b + 10, 'ten clock messages after the jump (B)', 10e3);
  const afterJump = { a: await sceneA.evaluate(sceneState), b: await sceneB.evaluate(sceneState) };
  // panic and its release, from the publisher through Clock.publish (channel and socket): each scene in that mode
  const mode = () => window.__panic && window.__panic.mode;
  await pub.evaluate(() => window.__qa.publisher.publisher.panic('blackout'));
  for (const s of [sceneA, sceneB]) await until(s, () => window.__panic && window.__panic.mode === 'blackout', null, 'the blackout arrived', 10e3);
  const black = { a: await sceneA.evaluate(mode), b: await sceneB.evaluate(mode) };
  await pub.evaluate(() => window.__qa.publisher.publisher.panic('clear'));
  for (const s of [sceneA, sceneB]) await until(s, () => window.__panic && window.__panic.mode === 'off', null, 'the release arrived', 10e3);
  const clear = { a: await sceneA.evaluate(mode), b: await sceneB.evaluate(mode) };
  const stats = relay.stats();
  const nudges = s => s.jumps.filter(j => j.kind === 'nudge');
  const summary = { b: before.b.shared, aLink: before.a.shared && before.a.shared.link, nudgesA: nudges(afterJump.a), nudgesB: nudges(afterJump.b), black, clear,
    relay: { clients: stats.clients, in: stats.in, out: stats.out, duplicates: stats.duplicates }, errors: errors.length };
  t.diagnostic(`corpus: report: relay smoke ${JSON.stringify(summary).slice(0, 1200)}`);
  const off = before.b.shared && before.b.shared.link && before.b.shared.link.conductorOffset;
  t.diagnostic(`corpus: report: relay offset scene B to the publisher (report only): ${JSON.stringify(off)}`);
  assert.deepEqual(errors, [], 'no page errors');
  // B hears the socket only, and is locked through it
  const lb = before.b.shared.link;
  assert.equal(before.b.shared.state, 'locked', `scene B is locked: ${JSON.stringify(before.b.shared)}`);
  assert.equal(lb.fromChannel, 0, 'nothing reaches B by the channel (another process)');
  assert.ok(lb.fromSocket >= 50, `B's messages came by the socket: ${lb.fromSocket}`);
  assert.ok(Math.abs(before.b.shared.lastErrMs) < 10, `B's last error ${before.b.shared.lastErrMs} ms`);
  assert.equal(before.b.shared.bpm, 128);
  // A hears both, each message once
  const la = before.a.shared.link;
  assert.ok(la.fromChannel > 0 && la.dropped.copy > 0, `A takes the channel's copy and drops the socket's: ${JSON.stringify(la)}`);
  // the jump: once on each, at the same beat
  const na = nudges(afterJump.a), nb = nudges(afterJump.b);
  assert.equal(na.length, 1, `one jump on A: ${JSON.stringify(afterJump.a.jumps)}`);
  assert.equal(nb.length, 1, `one jump on B: ${JSON.stringify(afterJump.b.jumps)}`);
  assert.equal(na[0].origin, 'shared:qa'); assert.equal(nb[0].origin, 'shared:qa');
  assert.ok(Math.abs(na[0].toBeats - nb[0].toBeats) < 1e-6, `to the same beat: ${na[0].toBeats} / ${nb[0].toBeats}`);
  // fromBeats is where each page's own clock stood when it applied the jump, so it holds each page's arrival time: A by
  // the channel, B by the socket, each on its own frame. 0.02 beats (9.4 ms at 128) was under one frame (16.7 ms): the
  // box failed it at 0.0204 (A later) and 0.0251 (B later) on 29 Nov with toBeats equal to 1e-15. FROM_TOL is one
  // frame plus a socket hop; toBeats (where the jump lands, from the message) stays exact above.
  const FROM_TOL = 0.05;   // beats: 23 ms at 128 bpm
  const dFrom = Math.abs(na[0].fromBeats - nb[0].fromBeats);
  assert.ok(dFrom < FROM_TOL, `from the same beat (one frame + the socket): ${na[0].fromBeats} / ${nb[0].fromBeats}, ${(dFrom * 60000 / 128).toFixed(1)} ms apart`);
  // panic and its release reach both
  assert.deepEqual(black, { a: 'blackout', b: 'blackout' }, 'the blackout reaches both (B by the socket)');
  assert.deepEqual(clear, { a: 'off', b: 'off' }, 'and its release');
  // the offset to the conductor (here the publisher): measured once on B, report only
  assert.ok(lb.conductorPing === 'done' && off && Number.isFinite(off.ms), `B measured its offset to the publisher: ${lb.conductorPing} ${JSON.stringify(off)}`);
});
