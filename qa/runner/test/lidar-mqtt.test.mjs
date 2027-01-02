// The home's messages over MQTT (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, stage 2, lidar/mqtt.mjs) with a made-up client:
// the box's test run installs no packages. Topics, retained or not, the last will, nothing queued while the broker is
// away and everything again when it is back, and the show's bodies the same whatever the broker does. The run against a
// real broker is lidar/mqtt-broker-check.mjs, on the Mac.
import test from 'node:test'; import assert from 'node:assert/strict'; import { EventEmitter } from 'node:events'; import { createHash } from 'node:crypto';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createMqttOut, mqttOptions, readAuth, prefixOf } from '../../../lidar/mqtt.mjs'; import { createBridge } from '../../../lidar/bridge.mjs';
import { createHome, roomFile } from '../../../lidar/home.mjs'; import { learnRoom } from '../../../experiments/bodies-scan.mjs'; import { fakeScans } from '../../../experiments/bodies-fake-scan.mjs';

const W0 = 1.7e12, room = roomFile(learnRoom(Array.from({ length: 300 }, (_, i) => fakeScans({ walks: 'empty' }).at(i / 10))));
// a made-up client: connected or not, a socket buffer of a given size (a slow broker: a full one), publishes recorded
class Client extends EventEmitter {
  constructor({ connected = true, buffered = 0, throws = false } = {}) { super(); Object.assign(this, { connected, throws, sent: [] }); this.stream = { writableLength: buffered }; }
  publish(topic, body, o, cb) { if (this.throws) throw new Error('down'); this.sent.push({ topic, body, ...o }); cb?.(); }
  up() { this.connected = true; this.emit('connect'); } down() { this.connected = false; this.emit('offline'); }
  end(force, o, cb) { this.ended = true; cb?.(); }
}
const run = (walks, secs, out, from = 0) => { const h = out.home ??= createHome({ room, zones: [{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }] }), f = fakeScans({ walks }); for (let i = from * 10; i < secs * 10; i++) out.send(h.scan({ t: i / 10, mm: f.at(i / 10).mm, wall: W0 + i * 100 })); };

test('topics under cv/lidar/<name>/, JSON; status, count and zones retained at QoS 1, people not retained at QoS 0', () => {
  const c = new Client(), out = createMqttOut({ client: c, name: 'room' }); run('stand', 25, out);
  const topics = new Set(c.sent.map(m => m.topic));
  for (const t of ['status', 'people', 'count', 'zones/all', 'zones/sofa']) assert.ok(topics.has('cv/lidar/room/' + t), t);
  for (const m of c.sent) { const p = JSON.parse(m.body); assert.equal(p.v, 1); assert.ok(p.t > W0 - 1); assert.equal(m.retain, !m.topic.endsWith('/people'), m.topic); assert.equal(m.qos, m.retain ? 1 : 0); }
  assert.deepEqual(c.sent.filter(m => m.topic.endsWith('/status')).map(m => JSON.parse(m.body).state), ['ready']);
  assert.deepEqual(c.sent.filter(m => m.topic.endsWith('/zones/sofa')).map(m => JSON.parse(m.body).occupied), [true, false]);
  for (const bad of ['', 'Room', 'a/b', 'a+b', '#']) assert.throws(() => prefixOf(bad), bad);
});

test('the last will: offline, retained, on status; a clean stop says offline itself', async () => {
  const o = mqttOptions({ name: 'room', auth: { username: 'u', password: 'p' }, now: W0 });
  assert.deepEqual(o.will, { topic: 'cv/lidar/room/status', payload: JSON.stringify({ v: 1, t: W0, state: 'offline' }), qos: 1, retain: true });
  assert.equal(o.username, 'u'); assert.equal(o.password, 'p'); assert.equal(o.queueQoSZero, false); assert.equal(o.clean, true);
  const c = new Client(), out = createMqttOut({ client: c, name: 'room' }); await out.close(W0);
  assert.deepEqual(c.sent.at(-1), { topic: 'cv/lidar/room/status', body: JSON.stringify({ v: 1, t: W0, state: 'offline' }), qos: 1, retain: true }); assert.ok(c.ended);
  const n = c.sent.length; out.send([{ topic: 'status', payload: { v: 1, t: W0 + 1, state: 'no-scans' }, retain: true }]); c.emit('connect'); assert.equal(c.sent.length, n, 'nothing after offline');
});

test('the broker away: nothing queues, people dropped; back: the last of each retained topic, once', () => {
  const c = new Client(), out = createMqttOut({ client: c, name: 'room' }); run('stand', 5, out);
  c.down(); const n = c.sent.length; run('stand', 25, out, 5);
  assert.equal(c.sent.length, n, 'nothing published while away'); assert.ok(out.view.dropped > 150, `${out.view.dropped} dropped`);
  c.up(); const again = c.sent.slice(n);
  assert.ok(again.every(m => m.retain), 'only the retained ones again'); assert.equal(new Set(again.map(m => m.topic)).size, again.length, 'one each');
  assert.deepEqual(again.map(m => m.topic).sort(), ['cv/lidar/room/count', 'cv/lidar/room/status', 'cv/lidar/room/zones/all', 'cv/lidar/room/zones/sofa']);
  assert.equal(JSON.parse(again.find(m => m.topic.endsWith('zones/sofa')).body).occupied, false, 'the latest value, not the first');
});

test('a slow broker: people dropped while the socket\'s buffer is full; retained still kept; a zone taken away is cleared', () => {
  const c = new Client({ buffered: 1e6 }), out = createMqttOut({ client: c, name: 'room' }); run('stand', 10, out);
  assert.equal(c.sent.filter(m => m.topic.endsWith('/people')).length, 0); assert.ok(out.view.dropped >= 99);
  assert.ok(c.sent.some(m => m.topic.endsWith('/status')));
  out.send(out.home.setZones([], W0 + 11000)); assert.deepEqual(c.sent.at(-1), { topic: 'cv/lidar/room/zones/sofa', body: '', qos: 1, retain: true });
});

// the show's bodies with MQTT on, whatever the broker does, as the hashes in lidar-home.test.mjs (main 6f7a2731)
const MAIN = { 'one/room': '502585f115b0b2b9', 'cross+legs/room': '6f1235c8c32f1aa3', 'stand/turned': 'd5e2c1124117ee19', 'leave/room': '8c9919a791620147' };
const AREAS = { room: { x0: -3, x1: 6, y0: 0, y1: 5, turn: 0 }, turned: { x0: -2.5, x1: 2.5, y0: 0.3, y1: 4, turn: 30 } };
test('the broker missing, slow, refusing or stopped: the show\'s bodies are main\'s, byte for byte, and never wait', () => {
  for (const [key, want] of Object.entries(MAIN)) for (const kind of ['up', 'missing', 'slow', 'throws', 'stops']) {
    const [name, an] = key.split('/'), c = new Client({ connected: kind !== 'missing', buffered: kind === 'slow' ? 1e6 : 0, throws: kind === 'throws' }), out = createMqttOut({ client: c, name: 'room' });
    const b = createBridge({ area: AREAS[an], home: createHome({ room }), send: ms => out.send(ms) }), f = fakeScans({ walks: name.replace('+legs', ''), legs: name.endsWith('+legs') }), h = createHash('sha256');
    for (let i = 0; i < 300; i++) { if (kind === 'stops' && i === 150) c.down(); h.update(JSON.stringify(b.scan({ t: i / 10, mm: f.at(i / 10).mm, wall: W0 + i * 100 })) + '\n'); }
    assert.equal(h.digest('hex').slice(0, 16), want, `${key}, broker ${kind}`); assert.equal(b.view.homeFaults, 0, `${key} ${kind}`);
  }
});

test('the name and password: a file outside the repo, its owner\'s only; the URL carries none', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lidar-mqtt-')), f = path.join(d, 'a.json');
  try {
    fs.writeFileSync(f, JSON.stringify({ username: 'u', password: 'p' }), { mode: 0o644 }); assert.throws(() => readAuth(f), /chmod 600/);
    fs.chmodSync(f, 0o600); assert.deepEqual(readAuth(f), { username: 'u', password: 'p' });
    assert.throws(() => readAuth(new URL('../../../lidar/package.json', import.meta.url).pathname), /inside the repo/);
    const { connectMqtt } = await import('../../../lidar/mqtt.mjs');
    await assert.rejects(connectMqtt({ url: 'mqtt://u:p@host' }), /no name or password/);
    await assert.rejects(connectMqtt({ url: 'mqtt://host' }), /name and password are needed/);
    fs.writeFileSync(f, JSON.stringify({ username: 'u', password: '' })); assert.throws(() => readAuth(f), /needs/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('without --mqtt no package is loaded: the bridge and mqtt.mjs import none; only connectMqtt imports `mqtt`', () => {
  const src = f => fs.readFileSync(new URL(`../../../lidar/${f}`, import.meta.url), 'utf8');
  for (const f of ['bridge.mjs', 'home.mjs', 'mqtt.mjs']) assert.doesNotMatch(src(f), /^import[^\n]*from '(mqtt|aedes)'/m, f);
  assert.equal((src('mqtt.mjs').match(/import\('mqtt'\)/g) || []).length, 1);
  assert.match(src('bridge.mjs'), /if \(argv\.includes\('--mqtt'\)\) \{\n\s+const \{ connectMqtt, createMqttOut \} = await import\('\.\/mqtt\.mjs'\)/);
  const pkg = JSON.parse(src('package.json')); assert.deepEqual(Object.keys(pkg.dependencies), ['mqtt']); assert.deepEqual(Object.keys(pkg.devDependencies), ['aedes']);
  assert.match(fs.readFileSync(new URL('../../../.gitignore', import.meta.url), 'utf8'), /^lidar\/node_modules$/m);
});

test('the listeners\' page: every topic of the brief, and its example is lidar/example-lamp.mjs line for line', () => {
  const page = fs.readFileSync(new URL('../../../lidar/README.md', import.meta.url), 'utf8'), ex = fs.readFileSync(new URL('../../../lidar/example-lamp.mjs', import.meta.url), 'utf8');
  for (const t of ['`status`', '`people`', '`count`', '`zones/<zone>`', 'cv/lidar/<name>/', 'offline', 'zigbee2mqtt/<lamp>/set']) assert.ok(page.includes(t), t);
  const block = page.slice(page.indexOf('```js\n') + 6, page.indexOf('```', page.indexOf('```js\n') + 6));
  assert.equal(ex.split('\n').slice(1).join('\n'), block); assert.ok(block.trim().split('\n').length <= 12, 'ten lines or so');
  assert.doesNotMatch(ex, /\.publish\(/, 'it prints, it switches nothing');
});
