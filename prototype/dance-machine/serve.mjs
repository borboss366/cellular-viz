#!/usr/bin/env node
// Serves the dancing machine on this machine only, with the camera window's joints (one JSON line a picture, UDP,
// 127.0.0.1:8796) as server-sent events. Needs the port that bolt/bridge.mjs uses, so run one of the two. Writes nothing.
//   node prototype/dance-machine/serve.mjs [--replay joints.jsonl] [--port 8797]
import dgram from 'node:dgram'; import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), FILES = { '/': 'index.html', '/game.js': 'game.js', '/moves.js': 'moves.js', '/score.js': 'score.js', '/player.js': 'player.js' };
export const readTake = file => fs.readFileSync(file, 'utf8').split('\n').flatMap(l => { try { const d = JSON.parse(l); return Number.isFinite(d.t) && Array.isArray(d.p) ? [{ t: d.t, p: d.p }] : []; } catch { return []; } });
export function serve(port) {
  const out = new Set(), local = /^(http:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?$/;
  const srv = http.createServer((q, res) => {
    const no = c => { res.writeHead(c); res.end(); };
    if (!local.test(q.headers.host || '') || (q.headers.origin && !local.test(q.headers.origin))) return no(403);
    const p = (q.url || '/').split('?')[0];
    if (p === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': here\n\n'); out.add(res); res.on('close', () => out.delete(res)); return; }
    if (!Object.hasOwn(FILES, p)) return no(404);
    res.writeHead(200, { 'content-type': p === '/' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8', 'cache-control': 'no-store' }); res.end(fs.readFileSync(path.join(HERE, FILES[p])));
  });
  const give = s => { for (const c of out) if (c.writableLength < 65536) c.write(`data: ${s}\n\n`); };
  return new Promise((ok, no) => { srv.on('error', no); srv.listen(port, '127.0.0.1', () => ok({ srv, give, port: srv.address().port })); });
}
async function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; }, file = opt('replay'), s = await serve(+opt('port', 8797));
  console.log(`the dancing machine: http://localhost:${s.port}/`);
  if (file) {
    const L = readTake(file); if (!L.length) { console.error('no joints in that file'); process.exit(2); }
    let i = 0, t0 = Date.now() / 1000; const len = L[L.length - 1].t - L[0].t + 1;
    setInterval(() => { const t = Date.now() / 1000; while (L[i].t - L[0].t <= t - t0) { s.give(JSON.stringify({ p: L[i].p, t: t0 + L[i].t - L[0].t })); if (++i === L.length) { i = 0; t0 += len; break; } } }, 5);
  } else {
    const u = dgram.createSocket('udp4');
    u.on('message', b => { let d; try { d = JSON.parse(b); } catch { return; } if (Array.isArray(d.p)) s.give(JSON.stringify({ t: d.t, capture: d.capture, p: d.p })); });
    u.on('error', e => { console.error(e.message); process.exit(1); }); u.bind(8796, '127.0.0.1');
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
