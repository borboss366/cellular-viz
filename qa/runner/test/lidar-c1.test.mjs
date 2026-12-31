// The lidar's bridge without the lidar: c1.py's reading of the device's bytes against made-up ones, the bridge's area and
// turn, and people from fake scans through the bridge, over HTTP, into the bodies adapter (docs/scenes/58-new-year-snow.md).
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { execFileSync } from 'node:child_process';
import { createBridge, serve, areaOf, turned, AREA } from '../../../lidar/bridge.mjs'; import { fakeScans } from '../../../experiments/bodies-fake-scan.mjs';
import { liveBodies, portOf } from '../../../experiments/host/bodies-live.js'; import { createBodiesAdapter } from '../../../experiments/host/bodies.js';

test('c1.py: the device\'s bytes become the scan they were made from, also when the first bytes are noise', () => {
  const py = `
import sys, json; sys.path.insert(0, 'lidar'); import c1
mm = [int(1000 + 5 * i) for i in range(500)]; raw = bytearray(b'\\x00\\x00\\x02')
for i in range(500):
    q = int(round(((180 - i * .72) % 360) * 64)) % 23040; d = mm[i] * 4; raw += bytes(((1 if i == 0 else 2) | 60, (q & 127) << 1 | 1, q >> 7, d & 255, d >> 8))
n = c1.nodes(raw); got = c1.scan_of([(a, m) for _, a, m in n]); print(json.dumps([len(n), n[0][0], sum(x[0] for x in n), max(abs(a - b) for a, b in zip(got, mm)), len(raw)]))`;
  assert.deepEqual(JSON.parse(execFileSync('python3', ['-c', py], { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' })), [500, true, 1, 0, 0]);
});
test('the area: a bad one is refused, turning keeps every beam, only a local port is taken', () => {
  assert.equal(areaOf({ ...AREA, x1: AREA.x0 }), null); assert.equal(areaOf({ x0: 0 }), null); assert.ok(areaOf(AREA));
  const mm = Array.from({ length: 500 }, (_, i) => i); assert.equal(turned(mm, 90)[125], 0); assert.equal(turned(mm, -90)[375], 0); assert.deepEqual(turned(mm, 360), mm);
  assert.equal(portOf('1'), 8794); assert.equal(portOf('8801'), 8801); for (const v of ['0', 'x', 'http://a', '80']) assert.equal(portOf(v), null, v);
});
test('a person in fake scans goes over HTTP to the adapter and makes strokes; another site is refused', async () => {
  const b = createBridge({ area: { x0: -3, x1: 6, y0: 0, y1: 5, turn: 0 } }), srv = await serve(b, 0), port = srv.address().port;
  class Source { constructor(u) { this.r = http.get(u, res => { let t = ''; res.on('data', d => { t += d; let i; while ((i = t.indexOf('\n\n')) >= 0) { const l = t.slice(0, i); t = t.slice(i + 2); if (l.startsWith('data: ')) this.onmessage({ data: l.slice(6) }); } }); }); } close() { this.r.destroy(); } }
  try {
    const code = h => new Promise(ok => http.get({ port, path: '/area', headers: h }, r => { r.resume(); ok(r.statusCode); }));
    assert.equal(await code({}), 200); assert.equal(await code({ origin: 'https://example.com' }), 403); assert.equal(await code({ host: 'example.com' }), 403);
    const live = liveBodies({ port, Source }), ev = [], ad = createBodiesAdapter({ event: e => { ev.push(e); return true; } }), f = fakeScans({ walks: 'one' }); await new Promise(r => setTimeout(r, 100));
    for (let i = 0; i < 150; i++) { b.scan(f.at(i / 10)); await new Promise(r => setImmediate(r)); if (i % 5 === 4) await new Promise(r => setTimeout(r, 5)); live.frame(ad, i / 10); }
    live.close(); ad.releaseAll(); const n = p => ev.filter(e => e.phase === p).length; assert.ok(live.view.heard > 140, `heard ${live.view.heard}`); assert.ok(n('start') >= 1 && n('move') > 10, JSON.stringify(ad.view)); assert.equal(n('start'), n('end'));
  } finally { srv.closeAllConnections(); srv.close(); }
});
