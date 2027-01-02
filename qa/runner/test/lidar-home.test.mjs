// The lidar's people for the home (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, stage 1, lidar/home.mjs), on fake walkers only:
// the show's `bodies` the same byte for byte with the home side on and off and as on main; someone still for 20 minutes
// stays occupied, also across a restart; no scans is never "nobody"; the empty room, the zones, the settling, the HTTP
// routes of the viewer; c1.py switching the motor off on every way it stops, on a made-up port.
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { createHash } from 'node:crypto';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawn } from 'node:child_process';
import { createBridge, serve } from '../../../lidar/bridge.mjs'; import { createHome, createSettle, roomFile, roomOf, zonesOf, HOME } from '../../../lidar/home.mjs';
import { learnRoom } from '../../../experiments/bodies-scan.mjs'; import { fakeScans } from '../../../experiments/bodies-fake-scan.mjs';

const W0 = 1.7e12;   // a wall time (ms): any will do
const ROOMS = {}; const roomFor = (walks = 'empty') => ROOMS[walks] ??= roomFile(learnRoom(Array.from({ length: 300 }, (_, i) => fakeScans({ walks: walks === 'door' ? 'empty' : walks }).at(i / 10))));
const AREAS = { room: { x0: -3, x1: 6, y0: 0, y1: 5, turn: 0 }, turned: { x0: -2.5, x1: 2.5, y0: 0.3, y1: 4, turn: 30 } };

// the show's `bodies` from the bridge on main (6f7a2731), sha256 of the 300 messages of 30 s of each fake walk, its first
// 16 hex digits: the same scans through the bridge before and after, with the home side on and off
const MAIN = {"empty/room":"a0c93085ba8ef688","empty/turned":"a0c93085ba8ef688","empty+legs/room":"a0c93085ba8ef688","empty+legs/turned":"a0c93085ba8ef688","one/room":"502585f115b0b2b9","one/turned":"6deec7987e184346","one+legs/room":"65eff1ffb39c54ef","one+legs/turned":"dd92c7272d431b2f","cross/room":"73737b3b60b4e36c","cross/turned":"3e2e20c10bf52b60","cross+legs/room":"6f1235c8c32f1aa3","cross+legs/turned":"49b10570e96deec2","stand/room":"9b5c61dca128bee9","stand/turned":"d5e2c1124117ee19","stand+legs/room":"6452ca50666f71d1","stand+legs/turned":"da119f911817be86","door/room":"06f9eec785b74421","door/turned":"a0c93085ba8ef688","door+legs/room":"7bdfc6c9e27e078f","door+legs/turned":"a0c93085ba8ef688","pair/room":"9ab319c98052a786","pair/turned":"6566f3e9174e21f8","pair+legs/room":"8e0ab77b122a92d7","pair+legs/turned":"82f0ad55e14bdb8b","seam/room":"4807b42f39880afd","seam/turned":"a0c93085ba8ef688","seam+legs/room":"e179d8f544a6e90c","seam+legs/turned":"a0c93085ba8ef688","leave/room":"8c9919a791620147","leave/turned":"3ee2982dcba6dac8","leave+legs/room":"fda74eeb9bc35294","leave+legs/turned":"69b31db40f326c39"};

test('the show\'s bodies are byte for byte main\'s, for every fake walk, with the home side off and on', () => {
  for (const [key, want] of Object.entries(MAIN)) {
    const [name, an] = key.split('/'), [walks, legs] = [name.replace('+legs', ''), name.endsWith('+legs')];
    for (const on of [false, true]) {
      let sent = 0; const home = on ? createHome({ room: roomFor(walks), zones: [{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }] }) : null;
      const b = createBridge({ area: AREAS[an], home, send: m => { sent += m.length; } }), f = fakeScans({ walks, legs }), h = createHash('sha256');
      for (let i = 0; i < 300; i++) h.update(JSON.stringify(b.scan({ t: i / 10, mm: f.at(i / 10).mm, wall: W0 + i * 100 })) + '\n');
      assert.equal(h.digest('hex').slice(0, 16), want, `${key}, home ${on ? 'on' : 'off'}`);
      if (on) { assert.ok(sent > 250, `${key}: the home side sent ${sent}`); assert.equal(b.view.homeFaults, 0); }
    }
  }
});

test('a home side that throws never changes the show\'s bodies', () => {
  const bad = { setTurn() {}, scan() { throw new Error('boom'); }, tick() { throw new Error('boom'); }, look: () => ({}) }, f = fakeScans({ walks: 'one' });
  const a = createBridge({ area: AREAS.room }), b = createBridge({ area: AREAS.room, home: bad }), err = console.error; console.error = () => {};
  try { for (let i = 0; i < 100; i++) { const s = f.at(i / 10); assert.deepEqual(b.scan({ ...s, wall: W0 + i * 100 }), a.scan(s)); b.tick(W0 + i * 100); } } finally { console.error = err; }
  assert.ok(b.view.homeFaults >= 100);
});

// 7 scans a second, as an A1: `all` and the zone it sits in from its first value on, for 20 minutes and after a restart
function sitting(home, f, from, to, hz, onMsg) { for (let i = Math.round(from * hz); i < to * hz; i++) { const t = i / hz; for (const m of home.scan({ t, mm: f.at(t).mm, wall: W0 + t * 1000 })) onMsg(m, t); } }
test('someone still for 20 minutes stays occupied, also across a restart', () => {
  const f = fakeScans({ walks: 'sit' }), zones = [{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }], room = roomFor('empty');
  const seen = { all: [], sofa: [] }, first = {}, on = (m, t) => { const z = m.topic.split('/')[1]; if (m.topic.startsWith('zones/')) { seen[z].push(m.payload.occupied); first[z] ??= t; } };
  sitting(createHome({ room, zones }), f, 0, 1200, 7, on);
  assert.deepEqual([...new Set(seen.all)], [true], 'all: only occupied in 20 minutes'); assert.deepEqual([...new Set(seen.sofa)], [true], 'sofa: only occupied');
  assert.ok(first.all < 1.5, `occupied after ${first.all} s`);
  // the restart: a new process, the same saved room, the person still there; its first value is occupied, none is false
  const again = { all: [], sofa: [] };
  sitting(createHome({ room, zones }), f, 1200, 1260, 7, m => { if (m.topic.startsWith('zones/')) again[m.topic.split('/')[1]].push(m.payload.occupied); });
  assert.deepEqual(again, { all: [true], sofa: [true] });
});

test('no scans for 2 s: no-scans and null, never occupied false; scans again: ready and settled again', () => {
  const h = createHome({ room: roomFor(), zones: [{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }] }), f = fakeScans({ walks: 'sit' }), out = [];
  const run = (a, b) => { for (let t = a; t < b; t += 0.1) out.push(...h.scan({ t, mm: f.at(t).mm, wall: W0 + t * 1000 })); };
  run(0, 20); const n0 = out.length;
  for (let t = 20; t < 24; t += 0.25) out.push(...h.tick(W0 + t * 1000));
  const gap = out.slice(n0);
  assert.equal(gap.find(m => m.topic === 'status')?.payload.state, 'no-scans');
  const z = gap.filter(m => m.topic.startsWith('zones/') || m.topic === 'count');
  assert.deepEqual(z.map(m => m.topic).sort(), ['count', 'zones/all', 'zones/sofa']);
  for (const m of z) { assert.equal(m.payload.n, null); assert.equal(m.payload.moving, null); if (m.topic !== 'count') assert.equal(m.payload.occupied, null); assert.ok(m.retain); }
  assert.ok(gap.every(m => m.payload?.occupied !== false));
  const t0 = h.tick(W0 + 24000).length; assert.equal(t0, 0, 'said once');
  run(24, 30); const back = out.slice(n0 + gap.length);
  assert.equal(back[0].topic, 'status'); assert.equal(back[0].payload.state, 'ready');
  assert.deepEqual(back.filter(m => m.topic === 'zones/all').map(m => m.payload.occupied), [true]);
  // at the start too: no scan in 2 s is no-scans
  const s = createHome({ room: roomFor() }); assert.deepEqual(s.tick(W0), []); assert.equal(s.tick(W0 + 2100).find(m => m.topic === 'status').payload.state, 'no-scans');
});

test('no empty room saved: no-room and null; the room is empty now: 30 s of scans are saved and it is ready', () => {
  let saved = null, done = null; const h = createHome({ saveRoom: f => { saved = f; } }), f = fakeScans({ walks: 'empty' }), out = [];
  out.push(...h.scan({ t: 0, mm: f.at(0).mm, wall: W0 }));
  assert.equal(out[0].payload.state, 'no-room'); assert.ok(out.some(m => m.topic === 'zones/all' && m.payload.occupied === null));
  assert.ok(h.startCapture(W0, r => { done = r; })); assert.equal(h.startCapture(W0), false, 'one at a time');
  for (let i = 1; i <= 310; i++) out.push(...h.scan({ t: i / 10, mm: f.at(i / 10).mm, wall: W0 + i * 100 }));
  assert.equal(done.ok, true); assert.ok(done.scans >= 299, `${done.scans} scans`); assert.ok(roomOf(saved)); assert.equal(saved.mm.length, 500);
  assert.ok(out.some(m => m.topic === 'status' && m.payload.state === 'ready'));
  // the room it took is the room: someone standing in it later is found
  const g = fakeScans({ walks: 'stand' }), later = []; for (let i = 0; i < 80; i++) later.push(...h.scan({ t: 40 + i / 10, mm: g.at(i / 10).mm, wall: W0 + 40000 + i * 100 }));
  assert.ok(later.some(m => m.topic === 'zones/all' && m.payload.occupied === true));
  // too few scans: nothing saved
  let r2 = null; const h2 = createHome({ saveRoom: () => assert.fail('saved') }); h2.startCapture(W0, r => { r2 = r; }); h2.scan({ t: 0, mm: f.at(0).mm, wall: W0 }); h2.scan({ t: 31, mm: f.at(0).mm, wall: W0 + 31000 });
  assert.equal(r2.ok, false);
});

test('the settling: occupied after ON s, empty after OFF s of nobody; nothing before it is known', () => {
  const s = createSettle(0.5, 10), v = w => s.value(W0 + w * 1000), push = (a, b, n) => { for (let w = a; w < b - 1e-9; w += 0.1) s.push(W0 + w * 1000, n, 0); };
  push(0, 0.3, 1); assert.equal(v(0.2), null, 'not yet settled');
  push(0.3, 0.6, 1); assert.equal(v(0.5)?.n, 1, 'someone there for 0.5 s');
  push(0.6, 5, 0); assert.equal(v(4.9)?.n, 1, 'still occupied 4.4 s after');
  push(5, 10.7, 0); assert.equal(v(10.6)?.n, 0, 'empty 10 s after');
  const e = createSettle(0.5, 10); for (let w = 0; w < 9.9; w += 0.1) e.push(W0 + w * 1000, 0, 0); assert.equal(e.value(W0 + 9800), null, 'empty only after 10 s');
  e.push(W0 + 10000, 0, 0); assert.equal(e.value(W0 + 10000).n, 0);
  // a flicker under ON is not someone
  const g = createSettle(0.5, 10); for (let w = 0; w < 12; w += 0.1) g.push(W0 + w * 1000, Math.round(w * 10) % 4 === 0 ? 1 : 0, 0); assert.equal(g.value(W0 + 12000).n, 0);
});

test('zones: who is in which; a zone taken away is cleared; bad zones are refused', () => {
  const zones = [{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }, { name: 'door', x0: -3, x1: -2, y0: 1, y1: 4, on: 0.2, off: 2 }];
  const h = createHome({ room: roomFor(), zones }), f = fakeScans({ walks: 'stand' }), out = [];
  for (let i = 0; i < 200; i++) out.push(...h.scan({ t: i / 10, mm: f.at(i / 10).mm, wall: W0 + i * 100 }));
  const last = z => out.filter(m => m.topic === `zones/${z}`).map(m => m.payload.occupied);
  assert.deepEqual(last('sofa'), [true, false]); assert.deepEqual(last('door'), [false]); assert.deepEqual(last('all'), [true, false]);
  const cleared = h.setZones([zones[0]], W0 + 20000); assert.deepEqual(cleared, [{ topic: 'zones/door', payload: null, retain: true }]);
  for (const z of [[{ name: 'all', x0: 0, x1: 1, y0: 0, y1: 1 }], [{ name: 'Sofa', x0: 0, x1: 1, y0: 0, y1: 1 }], [{ name: 'a/b', x0: 0, x1: 1, y0: 0, y1: 1 }], [{ name: 'a', x0: 0, x1: 0.05, y0: 0, y1: 1 }], [{ name: 'a', x0: 0, x1: 1, y0: 0, y1: 1 }, { name: 'a', x0: 0, x1: 1, y0: 0, y1: 1 }], 'x'])
    assert.equal(zonesOf(z), null, JSON.stringify(z));
  assert.deepEqual(zonesOf([{ name: 'k', x0: 2, x1: 1, y0: 3, y1: 1 }]), [{ name: 'k', x0: 1, x1: 2, y0: 1, y1: 3 }]);
});

test('people: metres, at most 10 a second, moving after 1 s over 0.3 m/s; the message shapes', () => {
  const h = createHome({ room: roomFor() }), f = fakeScans({ walks: 'one' }), out = [];
  for (let i = 0; i < 400; i++) out.push(...h.scan({ t: i / 20, mm: f.at(i / 20).mm, wall: W0 + i * 50 }));
  const people = out.filter(m => m.topic === 'people');
  assert.ok(people.length <= 200 && people.length >= 195, `${people.length} people messages in 20 s of 20 scans a second`);
  assert.ok(people.every(m => m.retain === false && m.payload.v === 1 && Number.isInteger(m.payload.t)));
  const p = people.flatMap(m => m.payload.people); assert.ok(p.length > 50);
  assert.deepEqual(Object.keys(p[0]).sort(), ['age', 'k', 'moving', 'r', 'vx', 'vy', 'x', 'y']);
  const mv = people.find(m => m.payload.people.some(q => q.moving)); assert.ok(mv, 'moving at some point');
  const firstSeen = people.find(m => m.payload.people.length).payload.t; assert.ok(mv.payload.t - firstSeen >= 1000, 'not before 1 s');
  for (const m of out.filter(m => m.retain)) assert.ok(['status', 'count'].includes(m.topic) || m.topic.startsWith('zones/'));
  const c = out.find(m => m.topic === 'count'); assert.deepEqual(Object.keys(c.payload).sort(), ['moving', 'n', 't', 'v']);
  const z = out.find(m => m.topic === 'zones/all'); assert.deepEqual(Object.keys(z.payload).sort(), ['moving', 'n', 'occupied', 'since', 't', 'v']);
  assert.ok(out.some(m => m.topic === 'count' && m.payload.moving === 1));
});

test('the viewer\'s routes: 404 without --home; zones saved, bad ones refused; the room taken once at a time', async () => {
  const req = (port, p, method = 'GET', body) => new Promise(ok => { const r = http.request({ port, path: p, method }, res => { let t = ''; res.on('data', d => { t += d; }); res.on('end', () => ok([res.statusCode, t])); }); if (body !== undefined) r.write(body); r.end(); });
  const plain = await serve(createBridge({ area: AREAS.room }), 0);
  try { assert.equal((await req(plain.address().port, '/home'))[0], 404); } finally { plain.close(); }
  let zs = null; const b = createBridge({ area: AREAS.room, home: createHome({ room: roomFor() }), saveZones: z => { zs = z; } }), srv = await serve(b, 0), port = srv.address().port;
  try {
    const [c, t] = await req(port, '/home'); assert.equal(c, 200); assert.equal(JSON.parse(t).room, true);
    assert.equal((await req(port, '/home/zones', 'POST', JSON.stringify([{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }])))[0], 200); assert.equal(zs[0].name, 'sofa');
    assert.equal((await req(port, '/home/zones', 'POST', '[{"name":"all","x0":0,"x1":1,"y0":0,"y1":1}]'))[0], 400);
    assert.equal((await req(port, '/home/zones', 'POST', 'nope'))[0], 400);
    assert.equal((await req(port, '/home/room', 'POST'))[0], 202); assert.equal((await req(port, '/home/room', 'POST'))[0], 409);
    assert.ok(JSON.parse((await req(port, '/home'))[1]).capture > 0);
  } finally { srv.closeAllConnections(); srv.close(); }
});

test('the bridge run with --home: its files read, zones written whole and private, the area file left alone', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lidar-home-')), room = path.join(d, 'room.json'), zones = path.join(d, 'zones.json'), area = path.join(d, 'area.json');
  fs.writeFileSync(room, JSON.stringify(roomFor()));
  const p = spawn(process.execPath, ['lidar/bridge.mjs', '--from', 'fake:stand', '--home', '--room', room, '--zones', zones, '--area', area, '--port', '0'], { cwd: new URL('../../../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    let text = ''; const port = await new Promise((ok, no) => { p.stdout.on('data', c => { text += c; const m = /localhost:(\d+)\//.exec(text); if (m) ok(+m[1]); }); p.on('exit', () => no(new Error('the bridge stopped: ' + text))); });
    const post = b => new Promise(ok => { const r = http.request({ port, path: '/home/zones', method: 'POST' }, res => { res.resume(); res.on('end', () => ok(res.statusCode)); }); r.end(b); });
    assert.equal(await post(JSON.stringify([{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }])), 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(zones, 'utf8')), [{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }]);
    assert.equal(fs.statSync(zones).mode & 0o777, 0o600);
    await new Promise(r => setTimeout(r, 1500));
    assert.match(text, /home: the empty room from/); assert.match(text, /home: status ready/);
    assert.equal(fs.existsSync(area), false, 'the area file is not written unless the rectangle is moved');
  } finally { p.kill(); fs.rmSync(d, { recursive: true, force: true }); }
});

// c1.py on a made-up port: whatever stops it, the scan is ended, the motor switched off by the model's own way, HUPCL off
// and the port closed, in that order
test('c1.py: the motor off on every way it stops (error, SIGTERM, a reader gone, exit), per model', () => {
  const py = `
import sys, json, os, signal; sys.path.insert(0, 'lidar'); import c1
c1.time.sleep = lambda s: None
log = []
class Tty:
    def hupcl_off(self, s): log.append('hupcl_off'); return True
    def dtr(self, s): return s.dtr
class Dev:
    def __init__(self, model, acc, how_end):
        self.model, self.acc, self.end, self.out, self.dtr, self.n, self.timeout = model, acc, how_end, bytearray(), True, 0, 1
    @property
    def in_waiting(self): return min(len(self.out), 50)     # a device's bytes come a few at a time
    def read(self, n):
        self.n += 1
        if self.n > 400: raise RuntimeError('the fake ran dry: nothing stopped it')
        if self.n > 40:
            if self.end == 'error': raise OSError('the cable is out')
            if self.end == 'sigterm': os.kill(os.getpid(), signal.SIGTERM)
        b = bytes(self.out[:max(n, 1)]); del self.out[:max(n, 1)]; return b
    def reset_input_buffer(self): self.out.clear()
    def close(self): log.append('close')
    def write(self, b):
        log.append(bytes(b).hex())
        if b == b'\\xa5\\x50': self.out += c1.INFO_HEAD + bytes((self.model, 0x1d, 0x01, 6)) + bytes(16)
        if b == b'\\xa5\\x52': self.out += c1.HEALTH_HEAD + (bytes((2, 0, 0)) if self.end == 'health' else b'\\x00\\x00\\x00')
        if b[:2] == b'\\xa5\\xff': self.out += c1.ACC_HEAD + bytes((self.acc, 0, 0, 0))
        if b == b'\\xa5\\x20':
            self.out += c1.HEAD
            for t in range(3):
                for i in range(100):
                    q = int(i * 3.6 * 64); self.out += bytes(((1 if i == 0 else 2) | 60, (q & 127) << 1 | 1, q >> 7, 0x40, 0x1f))
class Out:
    def write(self, s):
        if end == 'pipe': raise BrokenPipeError()
        return len(s)
    def flush(self): pass
res = {}
for name, model, acc in (('a1', 0x18, 0), ('a2pwm', 0x28, 1), ('a2dtr', 0x28, 0), ('s2', 0x71, 0)):
    for end in ('error', 'sigterm', 'pipe', 'health'):
        log.clear(); dev = Dev(model, acc, end)
        class serial:
            @staticmethod
            def Serial(p, b, timeout): return dev
        sys.modules['serial'] = serial; c1.Tty = Tty; sys.argv = ['c1.py', '/dev/x']
        real, sys.stdout = sys.stdout, Out(); err, sys.stderr = sys.stderr, open(os.devnull, 'w')
        try: c1.main(); how = 'returned'
        except SystemExit: how = 'exit'
        except OSError: how = 'raised'
        finally: sys.stdout, sys.stderr = real, err
        i = log.index('a525', len(log) - 4) if 'a525' in log[-4:] else -1
        res[name + '/' + end] = [how, log[i:], dev.dtr]
print(json.dumps(res))`;
  const r = JSON.parse(execFileSync('python3', ['-c', py], { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' }));
  const pwm0 = 'a5f0020000' + (0xa5 ^ 0xf0 ^ 0x02).toString(16), speed0 = 'a5a8020000' + (0xa5 ^ 0xa8 ^ 0x02).toString(16).padStart(2, '0');
  for (const end of ['error', 'sigterm', 'pipe']) {
    assert.deepEqual(r[`a1/${end}`].slice(1), [['a525', 'hupcl_off', 'close'], true], `A1, ${end}: the scan ended, DTR set (the motor off), HUPCL off, closed`);
    assert.deepEqual(r[`a2pwm/${end}`][1], ['a525', pwm0, 'hupcl_off', 'close'], `A2 with the PWM board, ${end}: PWM 0`);
    assert.deepEqual(r[`a2dtr/${end}`].slice(1), [['a525', 'hupcl_off', 'close'], true], `A2 with no board, ${end}: DTR set`);
    assert.deepEqual(r[`s2/${end}`][1], ['a525', speed0, 'hupcl_off', 'close'], `S2, ${end}: speed 0`);
  }
  assert.equal(r['a1/error'][0], 'raised'); assert.equal(r['a1/sigterm'][0], 'returned'); assert.equal(r['a1/pipe'][0], 'returned');
  // the lidar reporting an error before the motor is started: DTR set all the same (connect cleared it, which starts an A1)
  for (const m of ['a1', 'a2pwm', 's2']) assert.deepEqual(r[`${m}/health`].slice(0, 2), ['exit', ['a525', 'hupcl_off', 'close']], m);
  assert.equal(r['a1/health'][2], true);
});

test('round 1 of #749: a capture with no scans ends on a tick; a missed scan keeps still and moving; at most 10 people a second', () => {
  let r = null; const h = createHome({ room: roomFor() }); assert.ok(h.startCapture(W0, x => { r = x; }));
  for (let t = 0; t <= 31; t += 0.25) h.tick(W0 + t * 1000);
  assert.deepEqual(r, { ok: false, scans: 0 }); assert.equal(h.look(W0 + 31000).capture, null); assert.ok(h.startCapture(W0 + 31000), 'it may be tried again');
  const g = createHome({ room: roomFor() }), f = fakeScans({ walks: 'sit' }), empty = fakeScans({ walks: 'empty' }); let still = [];
  for (let i = 0; i < 700; i++) { const t = i / 10, s = i === 600 ? empty.at(t) : f.at(t); g.scan({ t, mm: s.mm, wall: W0 + i * 100 }); still.push(g.look(0).people[0]?.still ?? null); }
  assert.ok(still[599] > 55, `still ${still[599]} s before the missed scan`); assert.equal(still[600], null, 'not in the missed scan'); assert.ok(still[601] > 55, `still ${still[601]} s after it`);
  const p = createHome({ room: roomFor() }); let n = 0; for (let i = 0; i < 1000; i++) n += p.scan({ t: i / 100, mm: f.at(i / 100).mm, wall: W0 + i * 10 + (i % 3) }).filter(m => m.topic === 'people').length;
  assert.ok(n <= 100, `${n} people messages in 10 s`);
});

test('round 2 of #749: a second Ctrl-C during the stop does not cut it short; a scan without a time is no sign of life', () => {
  const py = `
import sys, json, os, signal; sys.path.insert(0, 'lidar'); import c1
c1.time.sleep = lambda s: None
log = []
class Tty:
    def hupcl_off(self, s): log.append('hupcl_off'); return True
    def dtr(self, s): return s.dtr
class Dev:
    dtr = False
    def write(self, b):
        log.append(bytes(b).hex())
        if b == b'\\xa5\\x25': os.kill(os.getpid(), signal.SIGINT)     # the bridge's own SIGINT, just after the terminal's
    def close(self): log.append('close')
d = Dev(); c1.stop(d, 'DTR', tty=Tty(), say=lambda m: None); print(json.dumps([log, d.dtr]))`;
  assert.deepEqual(JSON.parse(execFileSync('python3', ['-c', py], { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' })), [['a525', 'hupcl_off', 'close'], true]);
  const h = createHome({ room: roomFor() }), f = fakeScans({ walks: 'empty' }); let out = [];
  for (let i = 0; i < 150; i++) out.push(...h.scan({ t: NaN, mm: f.at(i / 10).mm, wall: W0 + i * 100 }), ...h.tick(W0 + i * 100));
  assert.ok(!out.some(m => m.payload?.occupied === false), 'never occupied false'); assert.equal(out.find(m => m.topic === 'status')?.payload.state, 'no-scans');
});

test('HOME\'s numbers are the brief\'s', () => {
  assert.deepEqual({ ON: HOME.ON, OFF: HOME.OFF, MOVE: HOME.MOVE, MOVE_FOR: HOME.MOVE_FOR, NO_SCANS: HOME.NO_SCANS, PEOPLE_EVERY: HOME.PEOPLE_EVERY, CAPTURE: HOME.CAPTURE }, { ON: 0.5, OFF: 10, MOVE: 0.3, MOVE_FOR: 1, NO_SCANS: 2, PEOPLE_EVERY: 0.1, CAPTURE: 30 });
});
