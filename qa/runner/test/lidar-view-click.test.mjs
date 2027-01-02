// The lidar viewer's two home additions, clicked in a headless Chrome (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, stage 1):
// "The room is empty now" takes the room, a zone is drawn by name and a drag, shows who is in it, and is taken away
// again; drawing a zone leaves the picture's rectangle where it was. Fake walkers only.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { createBridge, serve } from '../../../lidar/bridge.mjs'; import { createHome } from '../../../lidar/home.mjs';
import { fakeScans } from '../../../experiments/bodies-fake-scan.mjs'; import { DEFAULT_CHROME, launchChrome } from '../../../tools/headless-lib.mjs';

const hasChrome = fs.existsSync(DEFAULT_CHROME), sleep = ms => new Promise(r => setTimeout(r, ms));
test('the viewer: the room is empty now, a zone drawn, lit by someone in it, taken away (headless Chrome)', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async () => {
  let saved = null, zones = null, walk = fakeScans({ walks: 'empty' }), n = 0;
  const area = { x0: -3, x1: 6, y0: 0, y1: 5, turn: 0 }, home = createHome({ opts: { CAPTURE: 1, CAPTURE_MIN: 5 }, saveRoom: f => { saved = f; } });
  const b = createBridge({ area, home, saveZones: z => { zones = z; } }), srv = await serve(b, 0), port = srv.address().port;
  const feed = setInterval(() => { n++; b.scan({ t: n / 20, mm: walk.at((n / 20) % 30).mm, wall: Date.now() }); }, 50);
  let chrome = null;
  try {
    chrome = await launchChrome({ prefix: 'lidar-view-', name: 'lidar-view-click.test.mjs', limitMs: 120e3 });
    const page = await chrome.openPage({ url: `http://127.0.0.1:${port}/` }), ev = e => page.evaluate(e);
    const until = async (expr, what, ms = 15000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await ev(expr).catch(e => { if (chrome.failed) throw chrome.failed; return null; }); if (v) return v; await sleep(100); } assert.fail(`${what}: ${await ev(`document.getElementById('hs')?.textContent`).catch(() => '?')}`); };
    const text = id => ev(`document.getElementById('${id}').textContent`);
    await until(`!document.getElementById('h').hidden && /no empty room/.test(document.getElementById('hs').textContent)`, 'the home bar, no room yet');
    await ev(`document.getElementById('e').click()`);
    await until(`/Taking the room/.test(document.getElementById('e').textContent) && document.getElementById('e').disabled`, 'the button says it is taking the room');
    await until(`/Home: ready/.test(document.getElementById('hs').textContent) && !document.getElementById('e').disabled`, 'ready after the room is taken');
    assert.ok(saved && saved.mm.length === 500, 'the room was saved');
    // a zone: a name, the button, a drag over the floor from (1, 2) to (2, 3) m
    await ev(`document.getElementById('zn').value = 'sofa'; document.getElementById('zd').click()`);
    assert.match(await text('zd'), /Drag the zone "sofa"/);
    const px = await ev(`(() => { const c = document.getElementById('c'), r = c.getBoundingClientRect(), k = Math.min(r.width, r.height) / 11; return [[1, 2], [2, 3]].map(([x, y]) => [r.left + r.width / 2 + x * k, r.top + r.height / 2 - y * k]); })()`);
    const mouse = (type, [x, y]) => chrome.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }, page.sessionId);
    await mouse('mousePressed', px[0]); await mouse('mouseMoved', [(px[0][0] + px[1][0]) / 2, (px[0][1] + px[1][1]) / 2]); await mouse('mouseMoved', px[1]); await mouse('mouseReleased', px[1]);
    await until(`[...document.querySelectorAll('#zl button')].map(b => b.textContent).join() === 'sofa ✕'`, 'the zone is listed');
    assert.equal(zones.length, 1); assert.equal(zones[0].name, 'sofa');
    for (const [k, v] of Object.entries({ x0: 1, x1: 2, y0: 2, y1: 3 })) assert.ok(Math.abs(zones[0][k] - v) < 0.1, `${k} ${zones[0][k]}`);
    assert.deepEqual(b.area, area, 'the picture\'s rectangle is where it was');
    // someone standing in it (1.5, 2.5): the zone comes on
    walk = fakeScans({ walks: 'sit' });
    await until(`/sofa on \\(1\\)/.test(document.getElementById('hs').textContent)`, 'the sofa on');
    await ev(`document.querySelector('#zl button').click()`);
    await until(`document.querySelectorAll('#zl button').length === 0 && !/sofa/.test(document.getElementById('hs').textContent)`, 'the zone taken away');
    assert.deepEqual(zones, []);
    // a bad name is refused on the page, with a word why
    await ev(`document.getElementById('zn').value = 'all'; document.getElementById('zd').click()`);
    assert.match(await text('hs'), /zone name/);
    await page.close();
  } finally { clearInterval(feed); if (chrome) await chrome.close(); srv.closeAllConnections(); srv.close(); }
});
