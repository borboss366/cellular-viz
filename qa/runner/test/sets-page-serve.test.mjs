// The sets page against the real page server (qa/conduct-serve.mjs, docs/CELLULAR_VIZ_BRIEF_SETS.md stage 4): a
// hand-written set loaded, reordered and saved through the page's own code (experiments/sets-page.mjs) keeps every
// entry's map and options as written; a refused save leaves the file as it was; "use it now" saves first. And the
// stills route the page's cards need: experiments/stills/<scene id>.jpg only, no-store.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../conduct-serve.mjs';
import * as P from '../../../experiments/sets-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CAT = JSON.parse(fs.readFileSync(path.join(ROOT, 'experiments/scenes.json'), 'utf8'));
// written by hand, on purpose odd: a map with its keys out of the usual order and a null, options on a fixed page
const HAND = `{
  "name": "home",
  "scenes": [
    { "s": "32-crab-walk" },
    { "s": "16-hodge-kaleidoscope", "map": { "knob3": "spin", "fader4": "dive", "knob1": null } },
    { "s": "13-flow-lab", "options": { "preset": "ink" } },
    { "s": "06-lenia-effects", "options": { "lights": "1" }, "map": { "button2": "reset" } }
  ]
}
`;

async function serve() {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sets-page-serve-')));
  const sets = path.join(T, 'sets');
  const { server, relay } = S.makeServer({ tracksDir: null, sessionsDir: path.join(T, 'sessions'), setsDir: sets, repo: ROOT, pin: null, label: 'mac' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const f = (u, init) => fetch(`${base}${u}`, init);   // the page's own calls, made relative to the server
  return { T, sets, base, f, done: async () => { relay.close(); await new Promise(r => server.close(r)); fs.rmSync(T, { recursive: true, force: true }); } };
}

test('load, reorder, save through the page\'s code: every map and option as written, in its key order', async () => {
  const s = await serve();
  try {
    let r = await s.f('/api/sets/home', { method: 'PUT', body: HAND });
    assert.equal(r.status, 200, await r.text());
    const before = JSON.parse(fs.readFileSync(path.join(s.sets, 'home.json'), 'utf8'));
    const m = P.createModel(CAT);
    m.load(await (await s.f('/api/sets/home')).json(), { as: 'home' });
    assert.ok(m.move(1, 3) && m.move(0, 2), 'reordered');
    assert.ok(m.add('32-crab-walk'), 'the same scene again');
    const out = await P.saveSet(m, 'home', { fetch: s.f });
    assert.equal(out.ok, true, out.lines.join(' '));
    const after = JSON.parse(fs.readFileSync(path.join(s.sets, 'home.json'), 'utf8'));
    assert.deepEqual(after.scenes.map(e => e.s), ['13-flow-lab', '06-lenia-effects', '32-crab-walk', '16-hodge-kaleidoscope', '32-crab-walk']);
    const byS = (f, id) => f.scenes.find(e => e.s === id);
    for (const id of ['16-hodge-kaleidoscope', '13-flow-lab', '06-lenia-effects']) {
      for (const k of ['map', 'options']) assert.equal(JSON.stringify(byS(after, id)[k]), JSON.stringify(byS(before, id)[k]), `${id}: ${k} byte-equal`);
      assert.deepEqual(Object.keys(byS(after, id)), Object.keys(byS(before, id)), `${id}: its keys in their order`);
    }
  } finally { await s.done(); }
});

test('a refused save changes nothing on disk and shows every reason; "use it now" saves first, then uses', async () => {
  const s = await serve();
  try {
    await s.f('/api/sets/home', { method: 'PUT', body: HAND });
    const bytes = fs.readFileSync(path.join(s.sets, 'home.json'));
    const m = P.createModel(CAT);
    // a hand-written entry the server refuses (a map on a fixed page, a control that does not exist), loaded as is
    m.load({ name: 'home', scenes: [{ s: '13-flow-lab', map: { knob1: 'curl' } }, { s: '16-hodge-kaleidoscope', map: { knob99: 'spin' } }] }, { as: 'home' });
    m.add('32-crab-walk');
    let r = await P.saveSet(m, 'home', { fetch: s.f });
    assert.equal(r.ok, false); assert.equal(r.status, 400);
    assert.match(r.lines[0], /^refused \(400\)/); assert.ok(r.lines.length >= 3, `every reason: ${r.lines.join(' | ')}`);
    assert.ok(fs.readFileSync(path.join(s.sets, 'home.json')).equals(bytes), 'the file as it was');
    r = await P.useSet(m, { fetch: s.f });
    assert.equal(r.ok, false); assert.equal((await (await s.f('/api/sets')).json()).inUse, 'show', 'nothing used');
    const ok = P.createModel(CAT);
    ok.load(await (await s.f('/api/sets/home')).json(), { as: 'home' });
    ok.move(0, 1);
    r = await P.useSet(ok, { fetch: s.f });
    assert.equal(r.ok, true, r.lines.join(' '));
    assert.equal((await (await s.f('/api/sets')).json()).inUse, 'home');
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.sets, 'home.json'), 'utf8')).scenes[0].s, '16-hodge-kaleidoscope', 'saved before it was used');
  } finally { await s.done(); }
});

test('the stills route: experiments/stills/<scene id>.jpg, image/jpeg, no-store; nothing else from that folder', async () => {
  const s = await serve();
  try {
    const still = CAT.scenes.find(c => c.still).still;   // "stills/<id>.jpg"
    let r = await s.f(`/experiments/${still}`);
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.ok((await r.arrayBuffer()).byteLength === fs.statSync(path.join(ROOT, 'experiments', still)).size);
    r = await s.f(`/experiments/${still}`, { method: 'HEAD' }); assert.equal(r.status, 200);
    for (const p of ['/experiments/stills/..%2Fset.json', '/experiments/stills/%2e%2e%2fset.json', '/experiments/stills/../set.json.jpg',
      '/experiments/stills/X.jpg', '/experiments/stills/a.png', '/experiments/stills/a.jpg.json', '/experiments/stills/sub/a.jpg',
      '/experiments/stills/.jpg', '/experiments/stills/a%00.jpg', '/experiments/host/06-lenia-effects.jpg', '/experiments/stills/nope.jpg'])
      assert.equal((await s.f(p)).status, 404, p);
    r = await s.f(`/experiments/${still}`, { method: 'PUT', body: 'x' }); assert.notEqual(r.status, 200, 'read only');
  } finally { await s.done(); }
});
