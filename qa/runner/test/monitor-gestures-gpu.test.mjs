// The monitor's mouse on a real stage (controls brief stage 4, #514), in headless Chrome on the Mac (skipped where
// there is no Chrome at DEFAULT_CHROME, so on the box). Its own server over this checkout's experiments/, with a
// test set that holds 52 Falling Leaves only (served in place of test-set.json; nothing on disk changes); the stage on
// ?set=test with the metronome clock; the monitor opened from it as W opens it. Real mouse events in the monitor
// window: a drag across slot A's picture and off its edge, then a short click. The scene must get them as its wind
// gesture: strokes with segments, a puff for the click, every start ended, no jump refused.
//   node --test --test-reporter=spec qa/runner/test/monitor-gestures-gpu.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DEFAULT_CHROME, EXP, launchChrome } from '../../../tools/headless-lib.mjs';
// its Chrome is killed past this and the test fails with its name, never hangs the suite (#707); 3x its time alone, 180 s at least
const CHROME_LIMIT_MS = 180e3;

const hasChrome = fs.existsSync(DEFAULT_CHROME);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// wait for what a step needs, not a fixed time: f() until ok(value), every 50 ms, up to ms (then the last value)
async function until(f, ok, ms = 5000) { let v = await f(); for (const end = Date.now() + ms; !ok(v) && Date.now() < end;) { await sleep(50); v = await f(); } return v; }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.css': 'text/css' };

function serve() {
  const real = JSON.parse(fs.readFileSync(path.join(EXP, 'test-set.json'), 'utf8'));
  const set = JSON.stringify({ ...real, defaults: { clock: 'metronome', audio: 'clock', capture: '1' },
    scenes: [{ name: 'Falling Leaves', page: 'scene.html', query: { s: '52-falling-leaves' } }] });
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    if (u === 'test-set.json') { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(set); }
    if (u.startsWith('api/')) { r.writeHead(404); return r.end(); }   // no conductor or pin server here
    const f = path.join(EXP, u);
    if (!f.startsWith(EXP + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  return new Promise(res => srv.listen(0, '127.0.0.1', () => res({ base: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() })));
}

test('the monitor\'s mouse: a drag on slot A\'s picture is 52\'s wind, a click its puff; every start ends; off the edge holds', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async t => {
  let srv = null, C = null;
  try {
    srv = await serve(); C = await launchChrome({ prefix: 'mon-gest-', name: 'monitor-gestures-gpu.test.mjs', limitMs: CHROME_LIMIT_MS });
    const stage = await C.openPage({ url: `${srv.base}/stage.html?set=test`, width: 960, height: 540 });
    const SCENE = 'window.__stage.layers.A.contentWindow.__slot.frame.contentWindow';
    let ready = false;
    for (let i = 0; i < 150 && !ready; i++) { await sleep(200); ready = await stage.evaluate(`(() => { try { const q = ${SCENE}.__qa; return !!(q.fallingLeaves && q.fallingLeaves.ready); } catch (e) { return false; } })()`); }
    assert.ok(ready, '52 ready in slot A');
    // W's window.open, from a user gesture on the stage
    await C.send('Runtime.evaluate', { expression: "window.open('stage-monitor.html', 'stage-monitor', 'popup,width=1300,height=560')", userGesture: true }, stage.sessionId);
    let mon = null;
    for (let i = 0; i < 50 && !mon; i++) { await sleep(100); mon = (await C.send('Target.getTargets')).targetInfos.find(x => x.type === 'page' && x.url.includes('stage-monitor.html')); }
    assert.ok(mon, 'the monitor opened');
    const { sessionId: ms } = await C.send('Target.attachToTarget', { targetId: mon.targetId, flatten: true });
    await C.send('Target.activateTarget', { targetId: mon.targetId });
    await C.send('Emulation.setFocusEmulationEnabled', { enabled: true }, ms);
    const mev = async expr => { const r = await C.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
    let named = null;
    for (let i = 0; i < 50 && !named; i++) { await sleep(100); named = await mev("window.__qa && window.__qa.monitor && window.__qa.monitor.A.gesture"); }
    assert.equal(named, 'wind', 'slot A\'s picture takes the wind gesture');
    assert.equal(await mev("document.querySelector('#picA .gst').textContent"), 'drag: wind');
    assert.equal(await mev("getComputedStyle(document.querySelector('#picA canvas')).cursor"), 'crosshair');
    // slot B's scene starts on its own time: wait for its inbox too, as for A's (review 2)
    assert.equal(await until(() => mev("window.__qa.monitor.B.gesture"), v => v === 'wind'), 'wind', 'slot B runs 52 too (the set holds only it), each its own');
    const r = await mev("(() => { const b = document.querySelector('#picA canvas').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()");
    const metrics = () => stage.evaluate(`JSON.stringify({ m: ${SCENE}.__qa.metrics, g: ${SCENE}.__qa.gestures })`).then(JSON.parse);
    const before = await metrics();
    const mouse = (type, x, y) => C.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }, ms);
    // a drag across the sky, 0.8 s, then on past the right edge of the picture
    const y = r.y + r.h * .4;
    await mouse('mousePressed', r.x + r.w * .1, y);
    // the input's own pacing: a move every 16 ms (a frame), a click held 60 ms; the waits for its effect poll
    for (let i = 1; i <= 48; i++) { await sleep(16); await mouse('mouseMoved', r.x + r.w * (.1 + i * .02), y); }
    const mid = await until(metrics, x => x.g.moves - before.g.moves >= 20 && x.m.gestures.active === 1);
    await mouse('mouseReleased', r.x + r.w * 1.06, y);
    await until(metrics, x => x.g.ended - before.g.ended >= 1 && x.g.active === 0);
    // a click: a press and a release at one point, quickly
    await mouse('mousePressed', r.x + r.w * .5, r.y + r.h * .5); await sleep(60); await mouse('mouseReleased', r.x + r.w * .5, r.y + r.h * .5);
    const after = await until(metrics, x => x.g.ended - before.g.ended >= 2 && x.m.puffs - before.m.puffs >= 1), sent = await mev('window.__qa.monitor.A.sent');
    t.diagnostic(`host gestures before ${JSON.stringify(before.g)}, after ${JSON.stringify(after.g)}; the monitor sent ${sent}`);
    t.diagnostic(`scene: segments ${before.m.segsTotal} -> ${after.m.segsTotal}, puffs ${before.m.puffs} -> ${after.m.puffs}, gestures ${JSON.stringify(after.m.gestures)}; mid-drag active ${mid.m.gestures.active}`);
    assert.equal(mid.m.gestures.active, 1, 'one stroke held during the drag');
    assert.equal(after.g.started - before.g.started, 2, 'the drag and the click'); assert.equal(after.g.ended - before.g.ended, 2, 'both ended'); assert.equal(after.g.active, 0);
    assert.ok(after.g.moves - before.g.moves >= 20 && after.g.moves - before.g.moves <= 60, 'at most one move a frame');
    assert.ok(after.m.segsTotal - before.m.segsTotal >= 15, 'the drag made wind');
    assert.equal(after.m.puffs - before.m.puffs, 1, 'the click made a puff');
    assert.equal(after.m.gestures.rejected, 0, 'off the edge held there: no jump');
    assert.deepEqual(await stage.evaluate(`JSON.stringify(${SCENE}.__qa.errors)`).then(JSON.parse), []);
  } finally { if (C) await C.close(); if (srv) srv.close(); }
});
