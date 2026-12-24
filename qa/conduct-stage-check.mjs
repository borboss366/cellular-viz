#!/usr/bin/env node
// The conductor's Stage button in headless Chrome (#584, PR #587): the numbers of the PR come from this script.
//
//   node qa/conduct-stage-check.mjs [--port 8797] [--wait 15] [--json out.json]
//
// It serves this working copy with its own qa/conduct-serve.mjs --guest on 127.0.0.1:<port> (never the show's port,
// conduct-serve's SHOW_PORT: refused), sessions in a temporary folder, and runs Playwright's Chromium with a fake microphone (Chrome's
// beeping fake device) and a fake Launch Control XL 3 (navigator.requestMIDIAccess replaced by an init script). Cases:
//   open     conductor ?clock=line&in=<label>&rec=0, /api/pin as served (pinned: false): the button shows; a press opens
//            this port's stage.html?in=<label>; a second press opens no window and does not load the stage again
//            (a mark on its window and its performance.timeOrigin stay); faders 1 -> 0 and 5 -> 127 reach the stage's
//            target; slot A's scene's shared clock locks to the conductor's tempo within --wait seconds
//   other    a stage opened by hand after the conductor (its mix-ask heard): the first press only shows the warning
//            and opens nothing; a second press within 3 s opens the conductor's own stage
//   blocked  window.open returns null: the conductor's message line says so
//   hidden   /api/pin answering pinned: true, or 404: the button stays hidden
// The server and Chrome are stopped on every exit (a failure, Ctrl-C, SIGTERM, SIGHUP). Exit 0 when every check holds, 1 when
// one fails, 2 for a bad option or no Playwright. Playwright comes from this checkout's qa/node_modules, else
// QA_HOME/qa, else PLAYWRIGHT_FROM=<a folder with node_modules/playwright>.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SHOW_PORT } from './conduct-serve.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LABEL = 'Fake In';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function options(argv) {
  const o = { port: 8797, wait: 15, json: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--port') { o.port = Number(v); i++; }
    else if (k === '--wait') { o.wait = Number(v); i++; }
    else if (k === '--json') { o.json = v; i++; }
    else throw new Error(`unknown option ${k}`);
  }
  if (!Number.isInteger(o.port) || o.port < 1024 || o.port > 65535) throw new Error('--port: a port number');
  if (o.port === SHOW_PORT) throw new Error(`--port ${SHOW_PORT} is the show's: use 8791 and up`);
  if (!(o.wait > 0)) throw new Error('--wait: seconds');
  return o;
}
function playwright() {
  const from = [path.join(REPO, 'qa'), process.env.QA_HOME && path.join(process.env.QA_HOME, 'qa'), process.env.PLAYWRIGHT_FROM].filter(Boolean);
  for (const d of from) { try { return createRequire(path.join(d, 'x.cjs'))('playwright'); } catch (e) { /* the next */ } }
  throw new Error(`no Playwright in ${from.join(', ')}`);
}
const portFree = port => new Promise(r => { const s = net.connect({ port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); r(false); }); s.once('error', () => r(true)); });

// the page side of a fake LCXL3 on its DAW port (midi-controller.js finds the ports by name)
function fakeMidi() {
  const port = (id, name) => ({ id, name, state: 'connected', connection: 'open', onmidimessage: null, send() {}, open() { return Promise.resolve(this); }, addEventListener() {} });
  const a = { sysexEnabled: false, inputs: new Map([['in-daw', port('in-daw', 'LCXL3 1 DAW Out')]]), outputs: new Map([['out-daw', port('out-daw', 'LCXL3 1 DAW In')]]), onstatechange: null, addEventListener() {} };
  window.__fakeMidi = a;
  navigator.requestMIDIAccess = () => Promise.resolve(a);
}

let server = null, browser = null, tmp = null;
async function cleanup() {
  if (browser) { const b = browser; browser = null; try { await b.close(); } catch (e) { /* gone */ } }
  // still running: no exit code and no signal yet (after a SIGTERM signalCode is set and exitCode stays null; review 2)
  const running = s => s.exitCode === null && s.signalCode === null;
  if (server) { const s = server; server = null; if (running(s)) { s.kill('SIGTERM'); await Promise.race([new Promise(r => s.once('exit', r)), sleep(3000)]); if (running(s)) s.kill('SIGKILL'); } }
  if (tmp) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* left */ } tmp = null; }
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { cleanup().finally(() => process.exit(130)); });

async function main() {
  let o, pw;
  try { o = options(process.argv.slice(2)); pw = playwright(); } catch (e) { console.error(`conduct-stage-check: ${e.message}`); return 2; }
  if (!(await portFree(o.port))) { console.error(`conduct-stage-check: ${o.port} is taken`); return 2; }
  const base = `http://localhost:${o.port}`, conductor = `${base}/experiments/clock-conductor.html?clock=line&in=${encodeURIComponent(LABEL)}&rec=0`;
  const checks = [], out = { port: o.port };
  const check = (name, ok, got) => { checks.push({ name, ok: !!ok, got }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(got)}`); };
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'conduct-stage-check-'));
  server = spawn(process.execPath, [path.join(REPO, 'qa', 'conduct-serve.mjs'), '--guest', '--sessions', path.join(tmp, 'sessions'), '--port', String(o.port), '--host', '127.0.0.1'], { cwd: REPO, stdio: 'ignore' });   // never a pipe nobody reads (a full one stalls the server; review 2)
  let pin = null;
  for (const t0 = Date.now(); Date.now() - t0 < 10000 && !pin;) { try { const r = await fetch(`${base}/api/pin`); if (r.ok) pin = await r.json(); } catch (e) { await sleep(200); } }
  if (!pin) throw new Error(`the server did not answer /api/pin on ${o.port}`);
  out.pin = { pinned: pin.pinned };
  browser = await pw.chromium.launch({ headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const context = async () => { const c = await browser.newContext({ permissions: ['microphone'] }); await c.addInitScript(fakeMidi); return c; };
  const ready = p => p.waitForFunction(() => window.__qa && window.__qa.conductor, null, { timeout: 15000 });
  const shown = p => p.evaluate(() => !document.getElementById('stageOpen').hidden);

  { // open
    const ctx = await context(), page = await ctx.newPage();
    await page.goto(conductor); await ready(page);
    await page.waitForFunction(() => !document.getElementById('stageOpen').hidden, null, { timeout: 5000 }).catch(() => {});
    check('open: the button shows off a pin', await shown(page), { pinned: pin.pinned });
    await page.click('#start');
    const [stage] = await Promise.all([ctx.waitForEvent('page'), page.click('#stageOpen')]);
    await stage.waitForFunction(() => window.__qa && window.__qa.stage && window.__qa.stage.asks >= 1, null, { timeout: 10000 });
    const want = `${base}/experiments/stage.html?in=${encodeURIComponent(LABEL)}`;
    check('open: the press opens this port\'s stage with the page\'s in=', stage.url() === want, stage.url());
    const before = await stage.evaluate(() => { window.__stageCheckMark = 1; return performance.timeOrigin; });
    const pages = ctx.pages().length;
    await page.click('#stageOpen'); await sleep(800);
    const after = await stage.evaluate(() => ({ mark: window.__stageCheckMark === 1, timeOrigin: performance.timeOrigin, url: location.href }));
    check('open: a second press opens no window', ctx.pages().length === pages, { pages: ctx.pages().length });
    check('open: a second press does not load the stage again', after.mark && after.timeOrigin === before && after.url === want, { mark: after.mark, sameTimeOrigin: after.timeOrigin === before });
    const src = await stage.evaluate(() => window.__qa.stage.src);
    check('open: the slots get the same in=', src.A === `${base}/experiments/slot.html?slot=A&in=${encodeURIComponent(LABEL)}` && src.B === `${base}/experiments/slot.html?slot=B&in=${encodeURIComponent(LABEL)}`, src);
    await page.waitForFunction(() => window.__qa.conductor.controller.status === 'connected', null, { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => { const i = window.__fakeMidi.inputs.get('in-daw'); for (const [cc, v] of [[5, 0], [9, 127]]) i.onmidimessage({ data: Uint8Array.from([0xBF, cc, v]), timeStamp: performance.now() }); });
    await stage.waitForFunction(() => window.__qa.stage.target.a === 0 && window.__qa.stage.target.b === 1, null, { timeout: 5000 }).catch(() => {});
    const mix = await stage.evaluate(() => ({ target: window.__qa.stage.target, mixes: window.__qa.stage.mixes }));
    check('open: faders 1 -> 0 and 5 -> 127 reach the stage', mix.target.a === 0 && mix.target.b === 1, mix);
    const clockA = () => stage.evaluate(() => { try { const s = document.getElementById('layerA').contentWindow.document.querySelector('iframe.scene'); const c = s && s.contentWindow.__qa && s.contentWindow.__qa.sharedClock; return c ? { state: c.state, msgs: c.msgs, bpm: c.bpm } : null; } catch (e) { return null; } });
    let c = null;
    for (const t0 = Date.now(); Date.now() - t0 < o.wait * 1000;) { c = await clockA(); if (c && c.state === 'locked') break; await sleep(500); }
    const cb = await page.evaluate(() => window.__qa.conductor.clock.read({ raw: true }).bpm);
    check('open: slot A\'s scene locks to the conductor\'s clock', !!c && c.state === 'locked' && c.msgs > 0 && Math.abs(c.bpm - cb) < 0.5, { scene: c, conductorBpm: cb });
    await ctx.close();
  }
  { // other
    const ctx = await context(), page = await ctx.newPage();
    await page.goto(conductor); await ready(page);
    const byHand = await ctx.newPage();
    await byHand.goto(`${base}/experiments/stage.html?in=${encodeURIComponent(LABEL)}`);
    await byHand.waitForFunction(() => window.__qa && window.__qa.stage && window.__qa.stage.asks >= 1, null, { timeout: 10000 });
    await sleep(300);
    const pages = ctx.pages().length;
    await page.click('#stageOpen'); await sleep(500);
    const text = await page.evaluate(() => document.getElementById('stageOpen').textContent);
    check('other: a stage by hand: the first press only warns', text === 'a stage is open: press again' && ctx.pages().length === pages, { text, pages: ctx.pages().length });
    const [own] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }), page.click('#stageOpen')]);
    // the page event fires on the blank window openStage names; the stage comes with its location.replace (review 2)
    await own.waitForFunction(() => window.__qa && window.__qa.stage && window.__qa.stage.asks >= 1, null, { timeout: 10000 });
    const text2 = await page.evaluate(() => document.getElementById('stageOpen').textContent);
    check('other: a press within 3 s opens its own stage', own.url().endsWith('/experiments/stage.html?in=Fake%20In') && text2 === 'Stage', { url: own.url(), text: text2 });
    await ctx.close();
  }
  { // blocked
    const ctx = await context();
    await ctx.addInitScript(() => { window.open = () => null; });
    const page = await ctx.newPage();
    await page.goto(conductor); await ready(page);
    await page.click('#stageOpen'); await sleep(300);
    const msg = await page.evaluate(() => document.getElementById('msg').textContent);
    check('blocked: the message line says so', msg === 'the browser blocked the stage window: let this site open pop-ups', { msg });
    await ctx.close();
  }
  for (const [name, status, body] of [['pinned', 200, '{"pinned":true,"name":"party-dec","date":"2026-12-14","commit":"a1b2c3d"}'], ['404', 404, 'no']]) { // hidden
    const ctx = await context(), page = await ctx.newPage();
    await page.route('**/api/pin', r => r.fulfill({ status, contentType: 'application/json', body }));
    await page.goto(conductor); await ready(page); await sleep(1500);
    check(`hidden: /api/pin ${name}: no button`, !(await shown(page)), { shown: await shown(page) });
    await ctx.close();
  }
  out.checks = checks;
  const failed = checks.filter(c => !c.ok).length;
  console.log(`${checks.length - failed}/${checks.length} checks hold`);
  if (o.json) fs.writeFileSync(o.json, JSON.stringify(out, null, 2) + '\n');
  return failed ? 1 : 0;
}

let code = 1;
try { code = await main(); } catch (e) { console.error(`conduct-stage-check: ${e.stack || e.message}`); code = 1; } finally { await cleanup(); }
process.exitCode = code;
