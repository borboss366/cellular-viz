#!/usr/bin/env node
// The bridge's MQTT side against a real broker (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, stage 2), on the Mac: an `aedes`
// broker started here on 127.0.0.1 with a name and password, the bridge run as a process on fake walkers
// (`--from fake:sit`: someone sitting still), and listeners of the `mqtt` package. Both are lidar/package.json's; where
// they are missing it says "not run" and exits 3, never PASS. Temp files only; all of it is stopped at the end.
//   npm ci --prefix lidar && node lidar/mqtt-broker-check.mjs
// Checks, each printed with its numbers:
//   a late listener gets the last values at once (retained); a wrong password is refused
//   the listeners' page's example prints "sofa: on" and the lamp's message
//   the broker stopped for 5 s and started again (empty): the bridge connects again and the broker has everything again
//   the broker slow (the bridge's socket not read for 5 s): nothing waits (dropping people is lidar-mqtt.test.mjs's)
//   the port (server-sent `bodies`, 10 a second) the same in each phase: up, slow, stopped, and with no broker at all
//   a killed bridge gives `offline` (the last will); a stopped one says `offline` itself
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net'; import http from 'node:http';
import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), sleep = ms => new Promise(r => setTimeout(r, ms));
let Aedes, mqtt; try { ({ Aedes } = await import('aedes')); mqtt = (await import('mqtt')).default; } catch { console.log('not run: the packages are missing (npm ci --prefix lidar)'); process.exit(3); }
const { roomFile } = await import('./home.mjs'); const { learnRoom } = await import('../experiments/bodies-scan.mjs'); const { fakeScans } = await import('../experiments/bodies-fake-scan.mjs');

const AUTH = { username: 'lidar', password: 'check-' + process.pid }, results = [], stops = [];
const ok = (what, pass, nums = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${what}${nums ? ': ' + nums : ''}`); };
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lidar-broker-')), authFile = path.join(d, 'auth.json'), roomAt = path.join(d, 'room.json');
fs.writeFileSync(authFile, JSON.stringify(AUTH), { mode: 0o600 });
fs.writeFileSync(path.join(d, 'zones.json'), JSON.stringify([{ name: 'sofa', x0: 1, x1: 2, y0: 2, y1: 3 }]));
fs.writeFileSync(roomAt, JSON.stringify(roomFile(learnRoom(Array.from({ length: 300 }, (_, i) => fakeScans({ walks: 'empty' }).at(i / 10))))));

// the broker: a fresh one each start (no retained values kept across), its sockets kept so that one can be paused
async function startBroker(port = 0) {
  const broker = await Aedes.createBroker({ authenticate: (c, u, p, cb) => cb(null, u === AUTH.username && String(p) === AUTH.password) }), socks = new Set();
  const srv = net.createServer(s => { socks.add(s); s.on('close', () => socks.delete(s)); broker.handle(s); });
  await new Promise(r => srv.listen(port, '127.0.0.1', r));
  return { port: srv.address().port, socks, stop: () => new Promise(r => { for (const s of socks) s.destroy(); srv.close(() => broker.close(r)); }) };
}
function startBridge(mqttPort) {
  const p = spawn(process.execPath, [path.join(HERE, 'bridge.mjs'), '--from', 'fake:sit', '--home', '--room', roomAt, '--zones', path.join(d, 'zones.json'), '--area', path.join(d, 'area.json'), '--mqtt', `mqtt://127.0.0.1:${mqttPort}`, '--mqtt-auth', authFile, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let text = ''; p.stdout.on('data', c => { text += c; }); p.stderr.on('data', c => { text += c; });
  const b = { p, get text() { return text; }, port: new Promise((r, j) => { const t = setInterval(() => { const m = /localhost:(\d+)\//.exec(text); if (m) { clearInterval(t); r(+m[1]); } }, 50); p.on('exit', () => j(new Error('the bridge stopped: ' + text))); }) };
  stops.push(() => { if (p.exitCode === null) p.kill('SIGKILL'); });
  return b;
}
// the port's bodies: how many in `ms`
async function bodiesIn(port, ms) {
  let n = 0; const r = http.get({ host: '127.0.0.1', port, path: '/events' }, res => res.on('data', c => { n += (String(c).match(/^data: /mg) || []).length; }));
  await sleep(ms); r.destroy(); return n;
}
function listen(port, { password = AUTH.password } = {}) {
  const got = [], c = mqtt.connect(`mqtt://127.0.0.1:${port}`, { username: AUTH.username, password, reconnectPeriod: 0, connectTimeout: 2000 });
  c.on('message', (topic, body, pk) => got.push({ topic, body: String(body), retain: pk.retain }));
  const ready = new Promise(r => { c.on('connect', () => c.subscribe('cv/lidar/room/#', { qos: 1 }, () => r(true))); c.on('error', () => r(false)); c.on('close', () => r(false)); });
  stops.push(() => c.end(true));
  return { got, ready, end: () => c.end(true), last: t => { const m = got.filter(g => g.topic === 'cv/lidar/room/' + t).at(-1); return m && (m.body ? JSON.parse(m.body) : null); } };
}

try {
  let B = await startBroker(); const bridge = startBridge(B.port), port = await bridge.port;
  await sleep(4000);
  const up = await bodiesIn(port, 3000);
  ok('the bridge connects with the name and password', /mqtt: connected, cv\/lidar\/room\//.test(bridge.text));
  // a late listener
  const L = listen(B.port); await L.ready; await sleep(500);
  const st = L.last('status'), cnt = L.last('count'), all = L.last('zones/all'), retained = L.got.filter(g => g.retain).map(g => g.topic.slice(14)).sort();
  const want = ['count', 'status', 'zones/all', 'zones/sofa'];
  ok('a late listener gets the last values at once, retained', st?.state === 'ready' && cnt?.n === 1 && all?.occupied === true && L.last('zones/sofa')?.occupied === true && want.every(t => retained.includes(t)), `retained ${retained.join(', ')}; status ${st?.state}, count ${cnt?.n}, all ${all?.occupied}`);
  await sleep(1000); const ppl = L.got.filter(g => g.topic.endsWith('/people'));
  ok('people come each scan, not retained', ppl.length >= 8 && ppl.every(g => !g.retain), `${ppl.length} in about 1.5 s`);
  L.end();
  // the listeners' page's example, as it is: it prints the sofa on and the lamp's message, and switches nothing
  const ex = spawn(process.execPath, [path.join(HERE, 'example-lamp.mjs')], { env: { ...process.env, MQTT_URL: `mqtt://127.0.0.1:${B.port}`, MQTT_USER: AUTH.username, MQTT_PASS: AUTH.password }, stdio: ['ignore', 'pipe', 'inherit'] });
  let exOut = ''; ex.stdout.on('data', c => { exOut += c; }); stops.push(() => ex.kill()); await sleep(1500); ex.kill();
  ok('the page\'s example prints sofa: on and the lamp\'s message', /sofa: on\nwould send zigbee2mqtt\/<lamp>\/set \{"state":"ON"\}/.test(exOut), JSON.stringify(exOut.split('\n')[0]));
  const W = listen(B.port, { password: 'wrong' }); ok('a wrong password is refused', (await W.ready) === false);
  // slow: the bridge's socket not read for 5 s
  for (const s of B.socks) s.pause();
  const slow = await bodiesIn(port, 5000);
  for (const s of B.socks) s.resume();
  // stopped, then an empty broker on the same port
  await B.stop(); const stopped = await bodiesIn(port, 5000);
  B = await startBroker(B.port); await sleep(3500);
  const L2 = listen(B.port); await L2.ready; await sleep(500);
  const back = L2.got.filter(g => g.retain).map(g => g.topic.slice(14));
  ok('the broker back (empty): the bridge connects again and it has everything again', L2.last('status')?.state === 'ready' && L2.last('count')?.n === 1 && L2.last('zones/all')?.occupied === true && L2.last('zones/sofa')?.occupied === true && want.every(t => back.includes(t)),
    `status ${L2.last('status')?.state}, count ${L2.last('count')?.n}, all ${L2.last('zones/all')?.occupied}; connected ${(bridge.text.match(/mqtt: connected/g) || []).length} times`);
  // killed: the last will
  bridge.p.kill('SIGKILL'); await sleep(1000);
  ok('a killed bridge gives offline (the last will)', L2.last('status')?.state === 'offline');
  // stopped cleanly: it says offline itself
  const b2 = startBridge(B.port); await b2.port; await sleep(3000);
  ok('a started bridge says ready again', L2.last('status')?.state === 'ready');
  b2.p.kill('SIGINT'); await new Promise(r => b2.p.on('exit', r)); await sleep(300);
  ok('a bridge stopped by Ctrl-C says offline', L2.last('status')?.state === 'offline', `exit ${b2.p.exitCode}`);
  // no broker at all
  await B.stop(); const b3 = startBridge(B.port), port3 = await b3.port; await sleep(2000);
  const none = await bodiesIn(port3, 3000);
  const rate = n => n.toFixed(1);
  ok('the port the same with the broker up, slow, stopped and missing (bodies a second, 10 sent)', [up / 3, slow / 5, stopped / 5, none / 3].every(r => r >= 9 && r <= 11),
    `up ${rate(up / 3)}, slow ${rate(slow / 5)}, stopped ${rate(stopped / 5)}, missing ${rate(none / 3)}`);
  const dropped = /mqtt: not connected; trying again/.test(b3.text); ok('with no broker the bridge says so and goes on', dropped && b3.p.exitCode === null);
} catch (e) { ok('the run itself', false, e.message); }
finally { for (const f of stops) try { f(); } catch {} fs.rmSync(d, { recursive: true, force: true }); }
const pass = results.every(Boolean);
console.log(`${pass ? 'PASS' : 'FAIL'}: ${results.filter(Boolean).length} of ${results.length}`);
process.exit(pass ? 0 : 1);
