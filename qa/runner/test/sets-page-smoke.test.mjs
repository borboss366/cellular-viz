// The sets page in Chromium (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 4). Box only (Playwright from the runner settings'
// QA_HOME, as slot-smoke.test.mjs; skipped anywhere else). The real page server (temp folders), sets.html, and a
// second page standing in for the stage, listening on the show's clock channel. 40 clicks on the catalogue's cards:
//   - each click waits for its preview's first canvas context; every preview drew, most with WebGL
//   - one preview frame at the end, and at most one live WebGL context (every old one lost on purpose)
//   - every still loaded before the clicks, none broken; no "too many WebGL contexts" warning, no page error
//   - at phone width (390 px) the page has no sideways scroll, on the Scenes tab, the Set tab, and the Set tab with an
//     entry open (stage 5: its controls and the picture)
//   - stage 5: an entry opened, one control moved from its menu, Save as: the server's file has the map the page made;
//     a hand-written clash loaded from the sets folder is marked on the picture and Save is off; a "pad" line (#653) is
//     no problem, and its chip is not red
//   - stage 6: Print on home shows the sheet in place of the page (one step and one table row per scene), at 390 px
//     too, and Back brings the page back; a hand-written "map": null is a problem and Save is off (#549 review)
//   - no WebSocket opened and no message posted on a BroadcastChannel by any preview; the stage page hears nothing
//   - every preview's address carries the preview rig (the metronome, muted, no audio input, no relay)
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as S from '../../conduct-serve.mjs';
import { PREVIEW_RIG } from '../../../experiments/sets-page.mjs';
import { heavyLock, SMOKE_TIMEOUT_MS } from './fixtures/heavy-lock.mjs';
import { CATALOGUE_TEXT } from './fixtures/catalogue.mjs';
import { notTheBox } from './fixtures/box-only.mjs';
const atEnd = [];
after(async () => { for (const f of atEnd.splice(0).reverse()) { try { await f(); } catch {} } });

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CLICKS = 40, PREVIEW_WAIT_MS = 20e3;   // a preview's first canvas context, under SwiftShader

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
// in every frame: count WebGL contexts (kept, to ask isContextLost at the end), WebSockets and channel posts by previews
const PROBE = `(() => { const top = window.top; const iso = top.__iso || (top.__iso = { made: 0, drew: 0, kinds: [], ws: 0, posts: 0, frames: 0, ctx: [] });
  if (window !== top) iso.frames++;
  const g = HTMLCanvasElement.prototype.getContext, seen = new WeakSet();
  HTMLCanvasElement.prototype.getContext = function (t, o) { const c = g.call(this, t, o); if (c && !seen.has(c)) { seen.add(c); if (window !== top && !window.__firstCtx) { window.__firstCtx = true; iso.drew++; iso.kinds.push(String(t)); } if (/webgl/.test(String(t))) { iso.made++; iso.ctx.push(c); } } return c; };
  const W = window.WebSocket; window.WebSocket = function (...a) { iso.ws++; return new W(...a); };
  const p = BroadcastChannel.prototype.postMessage; BroadcastChannel.prototype.postMessage = function (m) { if (window !== top) iso.posts++; return p.call(this, m); };
})();`;

test('sets.html: 40 preview clicks, one frame and one live WebGL context at the end, nothing reaches the stage (box only)', { timeout: SMOKE_TIMEOUT_MS }, async t => {
  { const why = notTheBox(); if (why) { t.skip(why); return; } }
  const home = qaHome();
  if (!home) { t.skip('no runner settings here (not the box)'); return; }
  let pw;
  try { pw = createRequire(path.join(home, 'qa', 'x.cjs'))('playwright'); } catch (e) { t.skip(`no Playwright under QA_HOME/qa: ${e.message}`); return; }
  if (!fs.existsSync('/etc/fonts/fonts.conf')) assert.fail('fontconfig missing in the runner container (see #205)');
  const release = await heavyLock('sets-page-smoke', { signal: t.signal });
  if (t.signal.aborted) { release(); return; }
  t.after(release);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sets-page-smoke-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { server, relay } = S.makeServer({ tracksDir: null, sessionsDir: path.join(root, 'sessions'), setsDir: path.join(root, 'sets'), repo: REPO, pin: null, label: 'box', catalogueText: CATALOGUE_TEXT });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const closeSrv = () => new Promise(r => { relay.close(); if (server.closeAllConnections) server.closeAllConnections(); server.close(() => r()); });
  t.after(closeSrv); atEnd.push(closeSrv);
  const base = `http://127.0.0.1:${server.address().port}/experiments`;
  const env = { ...process.env }, libRoot = path.join(os.homedir(), 'qa-libs/root');
  const libs = [path.join(libRoot, 'usr/lib/x86_64-linux-gnu'), path.join(libRoot, 'lib/x86_64-linux-gnu')].filter(p => fs.existsSync(p));
  if (libs.length) env.LD_LIBRARY_PATH = [...libs, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  const SHELL = headlessShell(pw.chromium.executablePath());
  const browser = await pw.chromium.launch({ headless: true, env, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], ...(SHELL ? { executablePath: SHELL } : {}) });
  t.after(() => browser.close().catch(() => {})); atEnd.push(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const errors = [], glWarnings = [];
  const stage = await context.newPage();
  await stage.goto(`${base}/scenes.json`, { timeout: 20e3 });
  await stage.evaluate(() => { window.__heard = 0; new BroadcastChannel('cellular-viz-clock').onmessage = () => { window.__heard++; }; });
  const page = await context.newPage();
  await page.addInitScript(PROBE);
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  page.on('console', m => { const s = m.text(); if (/too many active webgl contexts/i.test(s)) glWarnings.push(s.slice(0, 160)); });
  await page.goto(`${base}/sets.html`, { timeout: 30e3 });
  await page.waitForFunction(() => window.__qa && window.__qa.sets && window.__qa.sets.shown > 0 && window.__qa.sets.set, null, { timeout: 20e3 });
  const n = await page.evaluate(() => document.querySelectorAll('.card').length);
  // every still loaded, not only none broken (#538 review: a still not loaded yet was never counted either way)
  await page.waitForFunction(() => window.__qa.sets.loaded + window.__qa.sets.broken >= window.__qa.sets.shown - window.__qa.sets.plain, null, { timeout: 20e3 });
  const stills = await page.evaluate(() => ({ loaded: window.__qa.sets.loaded, broken: window.__qa.sets.broken, want: window.__qa.sets.shown - window.__qa.sets.plain }));
  const urls = [];
  // each click waits for the thing it needs: that preview's first canvas context, WebGL or 2d (EQ Calibrate draws in
  // 2d) (#538 review: no fixed sleeps, and a run where no preview ever drew cannot pass the context and isolation
  // checks by having nothing to count)
  const drew = () => page.evaluate(() => (window.__iso ? window.__iso.drew : 0));
  const slow = [];
  for (let k = 0; k < CLICKS && !t.signal.aborted; k++) {
    const before = await drew();
    await page.evaluate(i => document.querySelectorAll('.card')[i].click(), k % n);
    urls.push(await page.evaluate(() => window.__qa.sets.preview.url));
    try { await page.waitForFunction(m => window.__iso && window.__iso.drew > m, before, { timeout: PREVIEW_WAIT_MS }); }
    catch (e) { slow.push(urls[urls.length - 1]); }
  }
  const q = await page.evaluate(() => window.__qa.sets);
  const iso = await page.evaluate(() => ({ made: window.__iso.made, drew: window.__iso.drew, webglPreviews: window.__iso.kinds.filter(k => /webgl/.test(k)).length, ws: window.__iso.ws, posts: window.__iso.posts, frames: window.__iso.frames, live: window.__iso.ctx.filter(c => !c.isContextLost()).length }));
  const heard = await stage.evaluate(() => window.__heard);
  // stage 5, at the laptop's width first: open Hodge (the show set has dive on fader4), dive onto knob3 from its menu, save as home
  const hodge = await page.evaluate(() => [...document.querySelectorAll('#setList .nm')].findIndex(n => /Hodge/.test(n.textContent)));
  await page.evaluate(i => document.querySelectorAll('#setList .nm')[i].click(), hodge);
  await page.waitForFunction(() => window.__qa.sets.entry && window.__qa.sets.entry.menus > 0, null, { timeout: 10e3 });
  await page.evaluate(() => { const s = document.querySelector('#ctls select[data-control=dive]'); s.value = 'knob3'; s.dispatchEvent(new Event('change')); });
  const opened = await page.evaluate(() => window.__qa.sets.entry);
  await page.evaluate(() => { document.getElementById('asName').value = 'home'; document.getElementById('saveAs').click(); });
  await page.waitForFunction(() => window.__qa.sets.set === 'home' && !window.__qa.sets.dirty, null, { timeout: 10e3 });
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'sets', 'home.json'), 'utf8')).scenes[hodge];
  await page.setViewportSize({ width: 390, height: 800 });
  // both tabs: at this width each hides the other's part (#545 review: the Set tab, with Clear and the list, too)
  const width = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => r({ tab: document.body.dataset.tab, scroll: document.documentElement.scrollWidth, view: window.innerWidth }))));
  const wide = [await width()];
  await page.evaluate(() => document.getElementById('tabSet').click());
  wide.push(await width());
  await page.evaluate(i => document.querySelectorAll('#setList .nm')[i].click(), hodge);   // home's Hodge, open in the Set tab
  await page.waitForFunction(() => window.__qa.sets.entry && window.__qa.sets.entry.menus > 0, null, { timeout: 10e3 });
  wide.push({ ...(await width()), tab: 'set+entry' });
  // stage 6: home's sheet, at this width
  await page.evaluate(() => document.getElementById('print').click());
  await page.waitForFunction(() => window.__qa.sets.sheet, null, { timeout: 10e3 });
  wide.push({ ...(await width()), tab: 'sheet' });
  const sheet = await page.evaluate(() => ({ ...window.__qa.sets.sheet, entries: window.__qa.sets.entries, header: getComputedStyle(document.querySelector('header')).display }));
  await page.evaluate(() => document.getElementById('sheetBack').click());
  const back = await page.evaluate(() => ({ sheet: window.__qa.sets.sheet, main: getComputedStyle(document.querySelector('main')).display }));
  fs.writeFileSync(path.join(root, 'sets', 'nullmap.json'), JSON.stringify({ name: 'nullmap', scenes: [{ s: '16-neon-lines', map: null }] }));
  await page.goto(`${base}/sets.html?set=nullmap`, { timeout: 30e3 });
  await page.waitForFunction(() => window.__qa && window.__qa.sets && window.__qa.sets.set === 'nullmap', null, { timeout: 20e3 });
  await page.evaluate(() => { const n = document.getElementById('name'); n.value = 'nullmap2'; n.dispatchEvent(new Event('input')); });
  const nullmap = await page.evaluate(() => ({ mapProblems: window.__qa.sets.mapProblems, save: document.getElementById('save').disabled, saveAs: document.getElementById('saveAs').disabled }));
  // a hand-written clash in the sets folder (the page never writes one): marked on the picture, Save off
  fs.writeFileSync(path.join(root, 'sets', 'clash.json'), JSON.stringify({ name: 'clash', scenes: [{ s: '16-hodge-kaleidoscope', map: { knob2: 'dive', fader4: 'dive' } }] }));
  await page.goto(`${base}/sets.html?set=clash&open=1`, { timeout: 30e3 });
  await page.waitForFunction(() => window.__qa && window.__qa.sets && window.__qa.sets.entry, null, { timeout: 20e3 });
  const clash = await page.evaluate(() => ({ entry: window.__qa.sets.entry, mapProblems: window.__qa.sets.mapProblems, bad: [...document.querySelectorAll('#pic .cell.bad')].map(c => c.dataset.place),
    save: document.getElementById('save').disabled, saveAs: document.getElementById('saveAs').disabled, use: document.getElementById('use').disabled }));
  // #653: a good "pad" line (52's wind) is no problem: drawn beside the picture plainly, not as a red chip; Save as and Use stay on
  fs.writeFileSync(path.join(root, 'sets', 'pad.json'), JSON.stringify({ name: 'pad', scenes: [{ s: '52-falling-leaves', map: { pad: 'wind' } }] }));
  // review 2: a bad pad line is red, but the pad is this slot's: no "not this slot's"
  fs.writeFileSync(path.join(root, 'sets', 'badpad.json'), JSON.stringify({ name: 'badpad', scenes: [{ s: '52-falling-leaves', map: { pad: 'gust' } }] }));
  await page.goto(`${base}/sets.html?set=pad&open=1`, { timeout: 30e3 });
  await page.waitForFunction(() => window.__qa && window.__qa.sets && window.__qa.sets.entry, null, { timeout: 20e3 });
  const pad = await page.evaluate(() => ({ entry: window.__qa.sets.entry, mapProblems: window.__qa.sets.mapProblems, chips: [...document.querySelectorAll('#outside .chip')].map(c => [c.textContent, c.className]),
    saveAs: document.getElementById('saveAs').disabled, use: document.getElementById('use').disabled }));
  await page.goto(`${base}/sets.html?set=badpad&open=1`, { timeout: 30e3 });
  await page.waitForFunction(() => window.__qa && window.__qa.sets && window.__qa.sets.entry, null, { timeout: 20e3 });
  const badpad = await page.evaluate(() => ({ mapProblems: window.__qa.sets.mapProblems, chips: [...document.querySelectorAll('#outside .chip')].map(c => [c.textContent, c.className]) }));
  t.diagnostic(`corpus: report: sets page smoke ${JSON.stringify({ clicks: urls.length, cards: n, stills, q, iso, heard, wide, opened, saved, clash, pad, badpad, sheet: { steps: sheet.steps.length, rows: sheet.rows.length }, back, nullmap, slow, glWarnings: glWarnings.slice(0, 3), errors: errors.slice(0, 3) })}`);
  assert.deepEqual(errors, [], 'no page errors');
  assert.equal(urls.length, CLICKS);
  assert.deepEqual(slow, [], `every preview made its canvas context within ${PREVIEW_WAIT_MS / 1000} s`);
  assert.equal(iso.drew, CLICKS, 'one preview drew per click: the previews really ran');
  assert.ok(iso.webglPreviews >= CLICKS / 2 && iso.made >= iso.webglPreviews, `the previews drew with WebGL (${iso.webglPreviews} of ${CLICKS} first contexts; ${iso.made} made in all)`);
  assert.equal(stills.broken, 0, 'no broken still');
  assert.equal(stills.loaded, stills.want, `every still loaded (${stills.loaded} of ${stills.want})`);
  assert.deepEqual(wide.map(w => w.tab), ['scenes', 'set', 'set+entry', 'sheet'], 'both tabs, the open entry and the sheet measured');
  assert.ok(sheet.entries > 1 && sheet.steps.length === sheet.entries && sheet.rows.length === sheet.entries, 'the sheet: a step and a row per scene');
  assert.equal(sheet.header, 'none', 'the sheet in place of the page');
  assert.deepEqual([back.sheet, back.main], [null, 'grid'], 'Back: the page again');
  assert.deepEqual(nullmap, { mapProblems: 1, save: true, saveAs: true }, 'a "map": null is a problem: Save is off');
  assert.equal(opened.s, '16-hodge-kaleidoscope'); assert.equal(opened.layout.knob3, 'dive', 'the picture: dive on knob3'); assert.equal(opened.layout.fader4, null);
  assert.equal(opened.labeled, opened.placed, 'every placed control\'s label written on its place');
  assert.deepEqual(saved, { s: '16-hodge-kaleidoscope', map: { knob3: 'dive' } }, 'the server\'s file: the map as the page made it');
  assert.deepEqual(clash.bad, ['knob2', 'fader4'], 'the clash on both its places');
  assert.ok(clash.entry.problems >= 1 && clash.mapProblems === 1, 'one entry with a problem');
  assert.deepEqual([clash.save, clash.saveAs, clash.use], [true, true, true], 'Save, Save as and Use it now are off while it stands');
  assert.deepEqual([pad.mapProblems, pad.entry.problems, pad.entry.outside, pad.entry.outsideBad], [0, 0, 1, 0], 'the pad line: no problem, beside the picture, not red');
  assert.deepEqual(badpad, { mapProblems: 1, chips: [['pad -> gust', 'chip bad']] }, 'a bad pad line: red, and named as the slot\'s');
  assert.deepEqual(pad.chips, [['pad -> wind', 'chip']]); assert.deepEqual([pad.saveAs, pad.use], [false, false], 'Save as and Use it now on');
  for (const w of wide) assert.ok(w.scroll <= w.view, `no sideways scroll at 390 px on the ${w.tab} tab (${w.scroll} > ${w.view})`);
  assert.equal(q.preview.frames, 1, 'one preview frame');
  assert.ok(iso.live <= 1, `at most one live WebGL context after ${CLICKS} clicks: ${iso.live} of ${iso.made}`);
  assert.deepEqual(glWarnings, [], 'no WebGL context warnings');
  assert.equal(iso.ws, 0, 'no WebSocket from any preview');
  assert.equal(iso.posts, 0, 'no preview posted on a channel');
  assert.equal(heard, 0, 'the stage heard nothing');
  for (const u of urls) { const p = new URLSearchParams(u.split('?')[1]); for (const [k, v] of Object.entries(PREVIEW_RIG)) assert.equal(p.get(k), v, `${u}: ${k}`); }
});
