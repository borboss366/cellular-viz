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

// any RPLIDAR (31 Dec): the speed found by asking for the info, the model and health read, the motor per model, the
// requests' checksums (Slamtec rplidar_sdk sl_lidar_cmd.h / sl_lidar_driver.cpp), all on a made-up device
test('c1.py: finds the speed, reads model and health, starts the motor per model, on a made-up device', () => {
  const py = `
import sys, json; sys.path.insert(0, 'lidar'); import c1
c1.time.sleep = lambda s: None
class Dev:
    def __init__(self, baud, model, at, acc=1):
        self.baud, self.model, self.at, self.acc, self.out, self.wrote, self.dtr = baud, model, at, acc, bytearray(), [], True
    @property
    def in_waiting(self): return len(self.out)
    def read(self, n): b = bytes(self.out[:n]); del self.out[:n]; return b
    def reset_input_buffer(self): self.out.clear()
    def close(self): pass
    def write(self, b):
        self.wrote.append(bytes(b))
        if self.baud != self.at: self.out += b'\\x13\\x37'; return    # the wrong speed: noise
        if b == b'\\xa5\\x50': self.out += c1.INFO_HEAD + bytes((self.model, 0x1d, 0x01, 6)) + bytes(16)
        if b == b'\\xa5\\x52': self.out += c1.HEALTH_HEAD + bytes((2, 0x34, 0x12)) if self.model == 0 else c1.HEALTH_HEAD + b'\\x00\\x00\\x00'
        if b[:2] == b'\\xa5\\xff': self.out += c1.ACC_HEAD + bytes((self.acc, 0, 0, 0))
out = {}
for name, model, at in (('a1', 0x18, 115200), ('a2', 0x28, 256000), ('c1', 0x41, 460800), ('s2', 0x71, 1000000)):
    devs = []
    def opener(p, b):
        d = Dev(b, model, at); devs.append(d); return d
    s, baud, info = c1.connect(opener, '/dev/x', c1.BAUDS)
    how = c1.start_motor(s, info[0])
    out[name] = [baud, c1.model_name(info[0]), info[1], info[2], how, s.dtr, len(devs)]
s, b, i = c1.connect(lambda p, b: Dev(b, 0x18, 9600), '/dev/x', c1.BAUDS)
out['none'] = s is None
out['health'] = list(c1.parse_health(bytes((2, 0x34, 0x12))))
out['pwm'] = c1.packet(0xF0, bytes((660 & 255, 660 >> 8))).hex()
print(json.dumps(out))`;
  const r = JSON.parse(execFileSync('python3', ['-c', py], { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' }));
  assert.deepEqual(r.a1, [115200, 'A1M8', '1.29', 6, 'DTR', false, 2], 'A1: 115200 after 460800 fails, DTR off');
  assert.deepEqual(r.a2.slice(0, 2).concat(r.a2[4]), [256000, 'A2M8', 'the PWM command']);
  assert.deepEqual(r.c1.slice(0, 2).concat(r.c1[4]), [460800, 'C1M1 (C series)', 'the PWM command']);
  assert.deepEqual(r.s2.slice(0, 2).concat(r.s2[4]), [1000000, 'S2M1 (S series)', 'the motor speed command']);
  assert.equal(r.none, true, 'no answer at any speed');
  assert.deepEqual(r.health, [2, 0x1234]);
  assert.equal(r.pwm, 'a5f00294025f'.slice(0, 10) + (0xa5 ^ 0xf0 ^ 0x02 ^ 0x94 ^ 0x02).toString(16).padStart(2, '0'));
});

// an A1's slower turns (about 5.5 a second) with fewer points (every other beam missing): people are still tracked
test('people from slower, sparser scans (an A1): 5 a second, half the beams', async () => {
  const b = createBridge({ area: { x0: -3, x1: 6, y0: 0, y1: 5, turn: 0 } }), f = fakeScans({ walks: 'one' });
  let most = 0, seen = 0;
  for (let i = 0; i < 120; i++) { const t = i / 5, s = f.at(t), mm = s.mm.map((d, k) => k % 2 ? 0 : d); const m = b.scan({ t, mm }); if (m.bodies.length) seen++; most = Math.max(most, m.bodies.length); }
  assert.ok(seen > 20, `scans with a person: ${seen} of 120`); assert.ok(most <= 2, `at most one person (two legs at most): ${most}`);
});
