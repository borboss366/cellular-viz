// Sets by name on the page server (qa/conduct-serve.mjs, docs/CELLULAR_VIZ_BRIEF_SETS.md stage 3): list, read, save
// and "use it now"; the sets folder outside the repo; names that try to leave it; a pin that never reads the folder
// and saves nothing. The relay's { type: 'set' } (qa/beat-relay.mjs announce) reaches every page and a late one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../conduct-serve.mjs';
import { connect, createRelay, checkMessage } from '../../beat-relay.mjs';
import { CATALOGUE_TEXT } from './fixtures/catalogue.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const HOME = { name: 'home', scenes: [{ s: '32-crab-walk' }, { s: '16-hodge-kaleidoscope', map: { fader4: 'dive' } }, { s: '13-flow-lab', options: { preset: 'ink' } }] };
const PIN = { name: 'party-dec', set: 'home', commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', date: '2026-12-15', offsetProfile: null };

async function serve(o = {}) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sets-serve-')));
  const sets = o.setsDir === undefined ? path.join(T, 'sets') : o.setsDir;
  const { server, relay } = S.makeServer({ tracksDir: null, sessionsDir: path.join(T, 'sessions'), setsDir: sets, repo: o.repo || ROOT, pin: o.pin || null, label: 'mac', catalogueText: o.repo ? null : CATALOGUE_TEXT });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body) => {
    const r = await fetch(`${base}${p}`, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': 'application/json' } });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, text, cache: r.headers.get('cache-control') };
  };
  return { T, sets, base, relay, call, done: async () => { relay.close(); await new Promise(r => server.close(r)); fs.rmSync(T, { recursive: true, force: true }); } };
}

test('sets routes: save, list, read; show is read-only; every answer no-store', async () => {
  const s = await serve();
  try {
    let r = await s.call('GET', '/api/sets');
    assert.deepEqual(r.json, { version: 1, inUse: 'show', pinned: false, sets: [{ name: 'show', readOnly: true, scenes: JSON.parse(fs.readFileSync(path.join(ROOT, 'experiments/set.json'))).scenes.length }] });
    r = await s.call('PUT', '/api/sets/home', HOME);
    assert.equal(r.status, 200, r.text); assert.deepEqual(r.json, { ok: true, name: 'home', scenes: 3 });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.sets, 'home.json'), 'utf8')), HOME, 'in the sets folder, as sent');
    assert.deepEqual(fs.readdirSync(s.sets), ['home.json'], 'no temp file left');
    await s.call('PUT', '/api/sets/kids', { name: 'kids', scenes: [{ s: '33-sushi-factory' }] });
    r = await s.call('GET', '/api/sets');
    assert.deepEqual(r.json.sets.map(x => [x.name, x.readOnly, x.scenes]), [['show', true, r.json.sets[0].scenes], ['home', false, 3], ['kids', false, 1]]);
    r = await s.call('GET', '/api/sets/home');
    assert.equal(r.status, 200); assert.deepEqual(r.json, HOME);
    r = await s.call('GET', '/api/sets/show');
    assert.equal(r.text, fs.readFileSync(path.join(ROOT, 'experiments/set.json'), 'utf8'), 'show is experiments/set.json as it is');
    r = await s.call('PUT', '/api/sets/show', { name: 'show', scenes: [{ s: '32-crab-walk' }] });
    assert.equal(r.status, 403); assert.match(r.json.error, /changes by pull request/);
    assert.equal((await s.call('PUT', '/api/sets/test', HOME)).status, 400, 'test is reserved: not a name');
    assert.equal((await s.call('GET', '/api/sets/friday')).status, 404);
    assert.equal((await s.call('DELETE', '/api/sets/home')).status, 405);
    for (const [m, p, b] of [['GET', '/api/sets'], ['GET', '/api/sets/home'], ['GET', '/api/sets/show'], ['GET', '/api/sets/friday'], ['PUT', '/api/sets/show', '{}'], ['PUT', '/api/sets/home', '{}'], ['POST', '/api/sets/home/use'], ['GET', '/api/sets/..%2Fx']])
      assert.equal((await s.call(m, p, b)).cache, 'no-store', `${m} ${p}`);
  } finally { await s.done(); }
});

test('sets routes: a bad set is refused whole with every problem, never half-saved; the old file stays', async () => {
  const s = await serve();
  try {
    await s.call('PUT', '/api/sets/home', HOME);
    const before = fs.readFileSync(path.join(s.sets, 'home.json'), 'utf8');
    let r = await s.call('PUT', '/api/sets/home', { name: 'home', scenes: [{ s: 'nope' }, { s: '11-riemann-show', map: { knob1: 'x' } }] });
    assert.equal(r.status, 400); assert.equal(r.json.problems.length, 2); assert.match(r.json.problems.join('\n'), /"nope" is not a scene[\s\S]*a fixed scene takes no map/);
    r = await s.call('PUT', '/api/sets/home', '{not json');
    assert.equal(r.status, 400); assert.deepEqual(r.json.problems, ['not JSON']);
    r = await s.call('PUT', '/api/sets/home', { ...HOME, name: 'friday' });
    assert.equal(r.status, 400); assert.match(r.json.problems[0], /differs from the set it is saved as/);
    r = await s.call('PUT', '/api/sets/home', JSON.stringify({ name: 'home', scenes: [{ s: '32-crab-walk' }], pad: 'x'.repeat(70000) }));
    assert.equal(r.status, 413);
    assert.equal(fs.readFileSync(path.join(s.sets, 'home.json'), 'utf8'), before, 'the old file, byte for byte');
    assert.deepEqual(fs.readdirSync(s.sets), ['home.json']);
  } finally { await s.done(); }
});

test('sets routes: names that try to leave the sets folder are refused before any path is made; a link is never followed', async () => {
  const s = await serve();
  try {
    const outside = path.join(s.T, 'outside.json');
    fs.writeFileSync(outside, JSON.stringify(HOME));
    for (const p of ['..', '..%2Foutside', '%2e%2e%2foutside', '..%2F..%2Fetc%2Fpasswd', 'home.json', 'a%2Fb', 'Home', '%00', 'home%00', '-x', '.home', encodeURIComponent(outside)]) {
      for (const [m, tail, b] of [['GET', ''], ['PUT', '', HOME], ['POST', '/use']]) {
        const r = await s.call(m, `/api/sets/${p}${tail}`, b);
        assert.ok([400, 404].includes(r.status), `${m} ${p}${tail}: ${r.status}`);
      }
    }
    assert.ok(!fs.existsSync(s.sets) || fs.readdirSync(s.sets).length === 0, 'nothing written');
    assert.equal(fs.readFileSync(outside, 'utf8'), JSON.stringify(HOME), 'nothing outside touched');
    // a link named friday.json: never read through; a save replaces the link, never its target
    fs.mkdirSync(s.sets, { recursive: true });
    fs.symlinkSync(outside, path.join(s.sets, 'friday.json'));
    assert.equal((await s.call('GET', '/api/sets/friday')).status, 404);
    assert.equal((await s.call('POST', '/api/sets/friday/use')).status, 404);
    assert.equal((await s.call('PUT', '/api/sets/friday', { ...HOME, name: 'friday' })).status, 200);
    assert.equal(fs.readFileSync(outside, 'utf8'), JSON.stringify(HOME), 'the link\'s target is unchanged');
    assert.equal(fs.lstatSync(path.join(s.sets, 'friday.json')).isSymbolicLink(), false);
  } finally { await s.done(); }
});

test('sets folder: inside the repo or a git work tree, the calls answer 503 and nothing is read or written there', async () => {
  assert.match(S.setsDirProblem(path.join(ROOT, 'sets'), ROOT), /inside .*: a user's sets live outside the code/);
  assert.match(S.setsDirProblem(path.join(ROOT, 'experiments'), path.join(os.tmpdir(), 'nowhere')), /inside a git work tree/);
  assert.equal(S.setsDirProblem(path.join(os.tmpdir(), 'cv-sets-x'), ROOT), '');
  assert.equal(S.setsDirOf({ sessionsDir: '/a/cv-shows/sessions', env: {} }), '/a/cv-shows/sets', 'beside the session logs');
  assert.equal(S.setsDirOf({ sessionsDir: '/a/s', env: { CONDUCTOR_SETS: '/b/sets' } }), '/b/sets');
  assert.equal(S.setsDirOf({ arg: '/c', sessionsDir: '/a/s', env: { CONDUCTOR_SETS: '/b/sets' } }), '/c');
  const s = await serve({ setsDir: path.join(ROOT, 'qa', 'sets-not-here') });
  try {
    const r = await s.call('GET', '/api/sets');
    assert.equal(r.status, 200); assert.deepEqual(r.json.sets.map(x => x.name), ['show']); assert.match(r.json.problem, /outside the code/);
    assert.equal((await s.call('PUT', '/api/sets/home', HOME)).status, 503);
    assert.equal((await s.call('GET', '/api/sets/home')).status, 503);
    assert.equal((await s.call('POST', '/api/sets/home/use')).status, 503);
    assert.equal(fs.existsSync(path.join(ROOT, 'qa', 'sets-not-here')), false);
  } finally { await s.done(); }
});

test('use it now: checked first, then the relay tells every page { type: set, name } and keeps it for a page that joins later; /api/pin names it', async () => {
  const s = await serve();
  const ws = s.base.replace('http', 'ws') + '/relay?v=1';
  const a = await connect(ws);
  try {
    await a.wait(m => m.type === 'hello', 2000);
    assert.equal((await s.call('POST', '/api/sets/home/use')).status, 404, 'not saved yet');
    fs.mkdirSync(s.sets, { recursive: true });
    fs.writeFileSync(path.join(s.sets, 'kids.json'), JSON.stringify({ name: 'kids', scenes: [{ s: 'nope' }] }));
    const bad = await s.call('POST', '/api/sets/kids/use');
    assert.equal(bad.status, 400); assert.match(bad.json.problems[0], /"nope" is not a scene/);
    assert.equal((await s.call('GET', '/api/sets')).json.inUse, 'show', 'a bad set changes nothing');
    await s.call('PUT', '/api/sets/home', HOME);
    const r = await s.call('POST', '/api/sets/home/use');
    assert.deepEqual(r.json, { ok: true, inUse: 'home' });
    const m = await a.wait(x => x.type === 'set', 2000);
    assert.equal(m.name, 'home'); assert.equal(m.v, 1);
    assert.equal((await s.call('GET', '/api/sets')).json.inUse, 'home');
    assert.equal((await s.call('GET', '/api/pin')).json.setInUse, 'home');
    const late = await connect(ws);
    try {
      const lm = await late.wait(x => x.type === 'set', 2000);
      assert.equal(lm.name, 'home'); assert.equal(lm.late, true, 'a slot that reloads gets the set in use');
    } finally { late.close(); }
    assert.equal(s.relay.stats().state.set, 'home');
    assert.equal(a.messages.filter(x => x.type === 'clock' || x.type === 'jump').length, 0, 'the clock is left alone');
    await s.call('POST', '/api/sets/show/use');
    assert.equal((await a.wait(x => x.type === 'set' && x.name === 'show', 2000)).name, 'show', 'back to the show set');
    // a page cannot send it: only the server's call switches the slots
    assert.equal(checkMessage({ type: 'set', v: 1, name: 'kids' }), 'reserved');
    a.send({ type: 'set', v: 1, name: 'kids' });
    await a.wait(x => x.type === 'relay-error', 2000);
    assert.equal(s.relay.stats().state.set, 'show');
  } finally { a.close(); await s.done(); }
  assert.throws(() => createRelay({ pingMs: 0 }).announce({ type: 'clock' }), /only the server's own/);
});

test('under a pin: the pin\'s own set (its set.json), never the sets folder; saving refused; the set in use starts as the pin\'s', async () => {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sets-pin-')));
  const repo = path.join(T, 'pin');
  try {
    fs.mkdirSync(path.join(repo, 'experiments'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'experiments/set.json'), path.join(repo, 'experiments/set.json'));
    fs.writeFileSync(path.join(repo, 'experiments/scenes.json'), CATALOGUE_TEXT);   // a pin holds its catalogue (pin-set writes it)
    fs.writeFileSync(path.join(repo, 'set.json'), JSON.stringify(HOME));
    const sets = path.join(T, 'sets');
    fs.mkdirSync(sets); fs.writeFileSync(path.join(sets, 'home.json'), JSON.stringify({ name: 'home', scenes: [{ s: '33-sushi-factory' }] }));
    fs.writeFileSync(path.join(sets, 'kids.json'), JSON.stringify({ name: 'kids', scenes: [{ s: '33-sushi-factory' }] }));
    const s = await serve({ repo, pin: PIN, setsDir: sets });
    try {
      let r = await s.call('GET', '/api/sets');
      assert.equal(r.json.inUse, 'home'); assert.equal(r.json.pinned, true);
      assert.deepEqual(r.json.sets.map(x => [x.name, x.readOnly]), [['show', true], ['home', true]], 'the live folder\'s kids is not there');
      assert.deepEqual((await s.call('GET', '/api/sets/home')).json, HOME, 'the pin\'s copy, not the live folder\'s home');
      assert.equal((await s.call('GET', '/api/sets/kids')).status, 404);
      r = await s.call('PUT', '/api/sets/kids', { name: 'kids', scenes: [{ s: '32-crab-walk' }] });
      assert.equal(r.status, 403); assert.match(r.json.error, /a pin never changes, so nothing is saved here/);
      assert.equal((await s.call('PUT', '/api/sets/show', HOME)).status, 403);
      assert.equal((await s.call('POST', '/api/sets/kids/use')).status, 404, 'a live set is not used under a pin');
      assert.equal((await s.call('POST', '/api/sets/show/use')).status, 200, 'the pin\'s show set may be used');
      assert.equal((await s.call('GET', '/api/pin')).json.setInUse, 'show');
      assert.equal(fs.readFileSync(path.join(sets, 'kids.json'), 'utf8'), JSON.stringify({ name: 'kids', scenes: [{ s: '33-sushi-factory' }] }));
    } finally { await s.done(); }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

test('the real server: --sets, and a sets folder inside the repo is said at start (the calls then answer 503)', async () => {
  const { spawn } = await import('node:child_process');
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sets-main-')));
  const p = spawn(process.execPath, [path.join(ROOT, 'qa/conduct-serve.mjs'), '--guest', '--sessions', path.join(T, 's'), '--port', '0', '--sets', path.join(ROOT, 'experiments')], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    let err = '';
    p.stderr.on('data', d => { err += d; });
    for (let i = 0; i < 100 && !/sets calls answer 503/.test(err); i++) await new Promise(r => setTimeout(r, 50));
    assert.match(err, /the sets folder .* is inside .*the sets calls answer 503/);
  } finally { p.kill(); fs.rmSync(T, { recursive: true, force: true }); }
});
