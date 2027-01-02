#!/usr/bin/env node
// The lidar's bridge (docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md, stage 3, the smallest that works): scans -> people
// (experiments/bodies-scan.mjs) -> the `bodies` message, as server-sent events on this machine only. No packages.
//   node lidar/bridge.mjs --from c1 [--serial /dev/cu...] [--baud N] [--python python3] | --from fake[:cross] | --from scans.jsonl
//                         [--port 8794] [--area ~/.cv-lidar-area.json]
//                         [--home [--room ~/.cv-lidar-room.json] [--zones ~/.cv-lidar-zones.json]]
//                         [--mqtt mqtt://host[:port] [--mqtt-name room] [--mqtt-auth ~/.cv-lidar-mqtt.json]]   (--home too)
//   /          the viewer: the scan from above, the people found, and the rectangle that is the picture: drag it, it is saved
//   /events    `bodies` messages, for a scene (?bodies=1 on the scene host); /events?scans=1 the scans too, for the viewer
//   /area      the rectangle { x0, x1, y0, y1 } in metres and `turn` in degrees (how the lidar is turned)
//   /snow/     the New Year Snow prototype, so that it can take people with no scene host: /snow/?bodies=1
// With --home (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, lidar/home.mjs): a second tracker on the same scans, for the home,
// with the saved empty room and the zones; the show's `bodies` stay byte for byte what they are without it.
//   /home      GET: its state, people and zones, for the viewer; POST /home/room: the room is empty now (CAPTURE s of
//              scans become the saved room); POST /home/zones: the zones [{ name, x0, x1, y0, y1 }] in metres
//   /events?scans=1 also carries `event: home` (at most 5 a second), for the viewer
// With --mqtt (stage 2, lidar/mqtt.mjs, the `mqtt` package in lidar/package.json, loaded only then): the home's messages
// under cv/lidar/<name>/ as well. The broker missing, slow or stopped changes nothing on the port: nothing waits for it.
//   The name and password are needed: --mqtt-auth <file>, else ~/.cv-lidar-mqtt.json (JSON, chmod 600, not in the repo)
// It writes the area's file, and with --home the room's and the zones' files, and nothing else: no scan is kept.
import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import { spawn } from 'node:child_process'; import { createInterface } from 'node:readline'; import { fileURLToPath } from 'node:url';
import { createScanTracker, toBodies } from '../experiments/bodies-scan.mjs'; import { fakeScans } from '../experiments/bodies-fake-scan.mjs';
import { createHome, turned, roomOf, zonesOf } from './home.mjs';
export { turned };

// the empty room is learnt over ~1500 scans (about 3.5 min at an A1's 7 a second), not the tracker's default 100
// (15 s): someone standing still stays a person for about 3 minutes instead of fading into the room after 12 s
export const ROOM = { BG_N: 1500 };
export const PORT = 8794, AREA = { x0: -2.5, x1: 2.5, y0: 0.3, y1: 4, turn: 0 };
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
export const areaOf = a => a && ['x0', 'x1', 'y0', 'y1', 'turn'].every(k => Number.isFinite(a[k])) && Math.abs(a.x1 - a.x0) > 0.2 && Math.abs(a.y1 - a.y0) > 0.2 ? { x0: a.x0, x1: a.x1, y0: a.y0, y1: a.y1, turn: a.turn } : null;
// `home`: a createHome() or null; `send(messages)` takes what it gives (stage 2: MQTT). Its faults are counted, never
// thrown: the show's `bodies` go out first, whatever the home side does
export function createBridge({ area = AREA, save = () => {}, home = null, send = () => {}, saveZones = () => {} } = {}) {
  let tracker = createScanTracker(ROOM), now = areaOf(area) || AREA, lastLook = -Infinity; const out = new Set(), view = { scans: 0, people: 0, homeFaults: 0 };
  if (home) home.setTurn(now.turn);
  const toHome = f => { if (!home) return; try { const m = f(); if (m?.length) send(m); } catch (e) { view.homeFaults++; if (view.homeFaults < 5) console.error('home:', e.message); } };
  return { view, home, get area() { return now; },
    setArea(a) { const b = areaOf(a); if (!b) return false; if (b.turn !== now.turn) { tracker = createScanTracker(ROOM); toHome(() => home.setTurn(b.turn)); } now = b; save(b); return true; },   // turned: the empty room is learnt again
    scan(s) { if (!s || !Array.isArray(s.mm)) return null; const mm = turned(s.mm, now.turn), tracks = tracker.scan({ t: s.t, mm }), m = toBodies(tracks, s.t, now); view.scans++; view.people = m.bodies.length;
      const a = `data: ${JSON.stringify(m)}\n\n`; let b = null; for (const c of out) c.write(c.scans ? a + (b ??= `event: scan\ndata: ${JSON.stringify({ mm, tracks: tracks.map(({ k, x, y }) => ({ k, x, y })) })}\n\n`) : a);
      if (home) { const w = Number.isFinite(s.wall) ? s.wall : Date.now(); toHome(() => home.scan({ t: s.t, mm: s.mm, wall: w })); this.look(w); }
      return m; },
    setZones(z, w = Date.now()) { let m = null; toHome(() => { m = home.setZones(z, w); if (m) { saveZones(home.zones); return m; } }); if (m) this.look(w, true); return !!m; },
    // no scans for a while: the home side says so (called a few times a second)
    tick(w = Date.now()) { toHome(() => home.tick(w)); if (home) this.look(w); },
    // the home's state to the viewers, at most 5 a second
    look(w, force = false) { if (!home || (!force && w - lastLook < 200)) return; lastLook = w; let e = null; for (const c of out) if (c.scans) c.write(e ??= `event: home\ndata: ${JSON.stringify(home.look(w))}\n\n`); },
    join(res, scans) { res.scans = scans; out.add(res); res.on('close', () => out.delete(res)); } };
}

// the viewer's two additions: the room is empty now, and the zones
function homeRoute(bridge, q, res, p) {
  const H = bridge.home, json = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (!H) return json(404, { error: 'the bridge runs without --home' });
  if (p === '/home' && q.method === 'GET') return json(200, H.look(Date.now()));
  if (p === '/home/room' && q.method === 'POST') { const ok = H.startCapture(Date.now(), r => console.log(r.ok ? `home: the empty room is saved (${r.scans} scans)` : `home: too few scans (${r.scans}): the room is not saved`)); return json(ok ? 202 : 409, ok ? { capture: true } : { error: 'already taking the room' }); }
  if (p === '/home/zones' && q.method === 'POST') { let b = ''; q.on('data', d => { b += d; if (b.length > 20000) q.destroy(); }); return q.on('end', () => { let z = null; try { z = JSON.parse(b); } catch {} const m = bridge.setZones(z); json(m ? 200 : 400, m ? H.zones : { error: 'zones: [{ name (a-z 0-9 - _), x0, x1, y0, y1 }], not "all", at least 0.1 m each way' }); }); }
  json(404, {});
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg' };
export function serve(bridge, port = PORT) {
  const file = (res, f) => fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(d); });
  const srv = http.createServer((q, res) => {
    // this machine's pages only: a site opened in the same browser must not reach it by another name
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(q.headers.host || '')) { res.writeHead(403); return res.end(); }
    const u = new URL(q.url, 'http://localhost'), from = q.headers.origin || '', local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(from);
    if (from && !local) { res.writeHead(403); return res.end(); }
    if (local) res.setHeader('access-control-allow-origin', from);
    if (u.pathname === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': here\n\n'); return bridge.join(res, u.searchParams.get('scans') === '1'); }
    if (u.pathname === '/area' && q.method === 'POST') { let b = ''; q.on('data', d => { b += d; if (b.length > 2000) q.destroy(); }); return q.on('end', () => { let a = null; try { a = JSON.parse(b); } catch {} res.writeHead(bridge.setArea(a) ? 204 : 400); res.end(); }); }
    if (u.pathname === '/area') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(bridge.area)); }
    if (u.pathname.startsWith('/home')) return homeRoute(bridge, q, res, u.pathname);
    if (u.pathname === '/') return file(res, path.join(HERE, 'view.html'));
    if (u.pathname === '/bodies.js') return file(res, path.join(ROOT, 'experiments/host/bodies.js'));
    if (u.pathname === '/bodies-live.js') return file(res, path.join(ROOT, 'experiments/host/bodies-live.js'));
    const m = /^\/snow\/([\w-]*(?:\.\w+)?)$/.exec(u.pathname); if (m) return file(res, path.join(ROOT, 'prototype/58-new-year-snow', m[1] || 'index.html'));
    res.writeHead(404); res.end();
  });
  return new Promise((ok, no) => { srv.on('error', no); srv.listen(port, '127.0.0.1', () => ok(srv)); });
}

// the home side from its two files (never in the repo): the room as saved, the zones; either may be missing
function homeFromFiles(opt) {
  const roomAt = opt('room', path.join(os.homedir(), '.cv-lidar-room.json')), zonesAt = opt('zones', path.join(os.homedir(), '.cv-lidar-zones.json'));
  const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const room = roomOf(read(roomAt)), zones = zonesOf(read(zonesAt)) || [];
  const write = (f, o) => { fs.writeFileSync(f + '.new', JSON.stringify(o), { mode: 0o600 }); fs.renameSync(f + '.new', f); };
  const home = createHome({ room, zones, saveRoom: f => write(roomAt, f) });
  // the console says when the state or the whole view's value changes; nothing is kept
  const send = ms => { for (const m of ms) if (m.topic === 'status' || m.topic === 'zones/all') console.log(`home: ${m.topic} ${m.topic === 'status' ? m.payload.state : `occupied ${m.payload.occupied}, n ${m.payload.n}, moving ${m.payload.moving}`}`); };
  return { home, send, saveZones: z => write(zonesAt, z), roomAt };
}

async function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; }, from = opt('from', ''), at = opt('area', path.join(os.homedir(), '.cv-lidar-area.json'));
  if (!from) { console.error('usage: node lidar/bridge.mjs --from c1 | fake[:cross] | scans.jsonl [--serial /dev/cu...] [--port 8794]'); process.exit(2); }
  let area = AREA; try { area = areaOf(JSON.parse(fs.readFileSync(at, 'utf8'))) || AREA; } catch {}
  const home = argv.includes('--home') || argv.includes('--mqtt') ? homeFromFiles(opt) : null, quit = [];
  if (argv.includes('--mqtt')) {
    const { connectMqtt, createMqttOut } = await import('./mqtt.mjs'), name = opt('mqtt-name', 'room'), dflt = path.join(os.homedir(), '.cv-lidar-mqtt.json');
    let out; try { const client = await connectMqtt({ url: opt('mqtt', ''), name, authFile: opt('mqtt-auth', fs.existsSync(dflt) ? dflt : null) }); out = createMqttOut({ client, name }); let said = ''; client.on('connect', () => { said = ''; console.log(`mqtt: connected, ${out.prefix}`); }); client.on('offline', () => console.log('mqtt: not connected; trying again')); client.on('error', e => { const m = e.message || e.code || String(e); if (m !== said) console.error(`mqtt: ${said = m}`); }); }
    catch (e) { console.error(e.message); process.exit(2); }
    const log = home.send; home.send = ms => { log(ms); out.send(ms); }; quit.push(() => out.close());
    setInterval(() => { if (out.view.dropped) console.log(`mqtt: ${out.view.dropped} people messages dropped (not connected, or the broker slow)`); out.view.dropped = 0; }, 60000);
  }
  let stopping = null; const stop = () => stopping ??= Promise.all(quit.map(f => f())).then(() => process.exit(0));
  const bridge = createBridge({ area, save: a => fs.writeFileSync(at, JSON.stringify(a)), ...home }), srv = await serve(bridge, +opt('port', PORT));
  if (home) { setInterval(() => bridge.tick(), 250); console.log(`home: ${home.home.room ? 'the empty room from ' + home.roomAt : 'no empty room saved yet: open the viewer, "The room is empty now"'}; ${home.home.zones.length} zones`); }
  console.log(`lidar bridge: http://localhost:${srv.address().port}/  the snow: http://localhost:${srv.address().port}/snow/?bodies=1`);
  setInterval(() => { console.log(`${(bridge.view.scans / 10).toFixed(1)} scans a second, ${bridge.view.people} people in the picture`); bridge.view.scans = 0; }, 10000);
  if (from !== 'c1') for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, stop);
  if (from === 'c1') {
    // c1.py switches the motor off as it stops: wait for it (3 s at most) before this process goes, and start no new one
    let p = null, quitting = false; const bye = () => { if (quitting) return; quitting = true; if (!p || p.exitCode !== null || p.signalCode !== null) return stop(); setTimeout(stop, 3000).unref(); p.once('exit', stop); p.kill('SIGINT'); };
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, bye);   // on, not once: a second Ctrl-C finds bye, which waits
    const run = () => { p = spawn(opt('python', 'python3'), [path.join(HERE, 'c1.py'), ...(opt('serial') ? [opt('serial')] : []), ...(opt('baud') ? ['--baud', opt('baud')] : [])], { stdio: ['ignore', 'pipe', 'inherit'] }); createInterface({ input: p.stdout }).on('line', l => { try { bridge.scan(JSON.parse(l)); } catch (e) { console.error('a bad line from c1.py:', e.message); } }); p.on('error', e => console.error(e.message)); p.on('close', c => { if (quitting) return; console.error(`c1.py stopped (${c}); again in 2 s`); setTimeout(run, 2000); }); }; run(); }
  else if (from.startsWith('fake')) { const f = fakeScans({ walks: from.split(':')[1] || 'cross' }), t0 = Date.now(); let n = 0; setInterval(() => { n++; const t = n / 10; bridge.scan({ t, mm: f.at(t % 24).mm }); }, 100); }
  else { const L = fs.readFileSync(from, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(s => Array.isArray(s.mm)); let n = 0; setInterval(() => { n++; bridge.scan({ t: n / 10, mm: L[n % L.length].mm }); }, 100); }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
