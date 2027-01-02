// A whole made-up take, scored from its file form, and the server's replay.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import http from 'node:http';
import { MOVES, CLAP } from '../moves.js'; import { BEAT } from '../score.js'; import { fakePlayer } from '../player.js'; import { scoreTake } from '../score-take.mjs'; import { serve } from '../serve.mjs';
const SCRIPT = JSON.parse(fs.readFileSync(new URL('../take-script.json', import.meta.url), 'utf8'));
test('a made-up take: every clean move beats its wrong versions', () => {
  const how = { clean: fakePlayer({}), late: fakePlayer({ late: 0.25 }), small: fakePlayer({ size: 0.5 }), other: fakePlayer({ other: true }) }, lines = [];
  for (let i = 0; i < 300 * 30; i++) { const t = 5000 + i / 30, b = (t - 5009.3) / BEAT, q = SCRIPT.parts.find(x => b >= x.from && b < x.from + x.n);
    const m = q && q.kind === 'do' ? (q.move === 'clap' ? CLAP : MOVES.find(x => x.id === q.move)) : null; lines.push(how[(m && q.tag) || 'clean'].line(t, m, m ? b - q.from : 0)); }
  const [r] = scoreTake(lines); assert.ok(r && Math.abs(r.start - 5009.3) < 0.15, `start ${r && r.start}`);
  const clean = Object.fromEntries(r.rows.filter(x => x.how === 'clean').map(x => [x.move, x.score]));
  assert.equal(Object.keys(clean).length, 8); assert.ok(Math.min(...Object.values(clean)) > 0.8);
  for (const x of r.rows) if (x.how !== 'clean') assert.ok(x.score < clean[x.move] - 0.25, `${x.move} ${x.how}: ${x.score}`);
});
test('the server gives the page and the joints to this machine only', async () => {
  const s = await serve(0), get = (path, headers = {}) => new Promise(ok => http.get({ host: '127.0.0.1', port: s.port, path, headers }, r => { r.resume(); ok(r.statusCode); }));
  try {
    assert.equal(await get('/'), 200); assert.equal(await get('/score.js?x=1'), 200); assert.equal(await get('/serve.mjs'), 404); assert.equal(await get('/../README.md'), 404); assert.equal(await get('/', { host: 'evil.test' }), 403); assert.equal(await get('/events', { origin: 'http://evil.test' }), 403);
    const line = await new Promise(ok => http.get({ host: '127.0.0.1', port: s.port, path: '/events' }, r => { r.on('data', d => { if (String(d).startsWith('data:')) ok(String(d)); }); setTimeout(() => s.give('{"t":1,"p":[]}'), 30); }));
    assert.equal(line, 'data: {"t":1,"p":[]}\n\n');
  } finally { s.srv.close(); s.srv.closeAllConnections(); }
});
