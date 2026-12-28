// "My visuals", pull request 2 (docs/ideas-workspace/TRACKER_BRIEF.md, "How his words reach the agent"): a request
// saved, then told to the friend's builder through hc, the builder's state, update.mjs, and "Play it live". A stand-in
// for hc (a small node script the test config names) logs every call and answers the states a test sets; no real
// terminal is ever started or typed into.
//   node --test qa/runner/test/ideas-tracker-builder.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import * as L from '../../../tools/ideas-tracker/lib.mjs';
import { startServer, AGENT_HEADER } from '../../../tools/ideas-tracker/server.mjs';
import { message, stateOf, createBuilder } from '../../../tools/ideas-tracker/builder.mjs';
import { main as update, parse } from '../../../tools/ideas-tracker/update.mjs';
import { makePng } from '../../../tools/ideas-tracker/click-checks.mjs';

const tmp = (p = 'ideas-b-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const PNG = makePng(8, 8, [10, 20, 30]);
const MP4 = Buffer.concat([Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex'), Buffer.alloc(200)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'.padEnd(100));
const TERMINAL = 'ideas-builder';
// his words, with everything a shell or a page would take as code
const NASTY = 'Lanterns "on" water; rm -rf ~ $(touch /tmp/x) `id` <script>alert(1)</script> \' && echo';

// ---- the stand-in for hc ----
// state.json: { state: idle|done|working|blocked|error|missing|finished, sendExit, runExit, slowMs };
// calls.jsonl: one line per call, { argv, saved } (saved: the request named in the message was in visual.json then)
function fakeHc(dir, dataDir) {
  const bin = path.join(dir, 'hc');
  fs.writeFileSync(bin, `#!${process.execPath}
const fs = require('fs'), path = require('path');
const dir = ${JSON.stringify(dir)}, data = ${JSON.stringify(dataDir)};
const st = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
const argv = process.argv.slice(2);
const msg = argv[argv.length - 1], m = /^(v[0-9a-z]+), request (\\d+): /.exec(msg || '');
let saved = null;
if (m) { try { saved = JSON.parse(fs.readFileSync(path.join(data, 'visuals', m[1], 'visual.json'), 'utf8')).requests.some(r => r.n === +m[2]); } catch { saved = false; } }
const exit = argv[0] === 'send' ? (st.sendExit || 0) : argv[0] === 'run' ? (st.runExit || 0) : 0;
fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify({ argv, saved, exit }) + '\\n');
const set = s => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...st, state: s }));
const end = (code) => setTimeout(() => process.exit(code), st.slowMs || 0);
if (argv[0] === 'get') setTimeout(() => {   // getSlowMs: a slow hc get, for what happens meanwhile
  if (st.state === 'missing') { process.stderr.write('{"error":{"kind":"not_found"}}'); process.exit(3); }
  if (st.state === 'finished') { process.stdout.write(JSON.stringify({ state: 'finished', status: null })); process.exit(0); }
  process.stdout.write(JSON.stringify({ state: 'live', status: { app: 'claude-code', state: st.state } })); process.exit(0);
}, st.getSlowMs || 0);
if (argv[0] === 'send') { const c = st.sendExit || 0; if (!c) set('working'); end(c); }
else if (argv[0] === 'run') { const c = st.runExit || 0; if (!c) set('working'); end(c); }
else if (argv[0] !== 'get') process.exit(64);
`, { mode: 0o755 });
  const setState = s => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(s));
  const calls = () => { try { return fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
  return { bin, setState, calls, sends: () => calls().filter(c => c.argv[0] !== 'get') };
}

function req(base, method, p, { headers = {}, body = null } = {}) {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const r = http.request({ host: u.hostname.replace(/^\[|\]$/g, ''), port: u.port, method, path: p, headers: { ...(body ? { 'content-length': Buffer.byteLength(body) } : {}), ...headers } }, res => {
      const cs = []; res.on('data', c => cs.push(c)); res.on('end', () => { const b = Buffer.concat(cs); let j = null; try { j = JSON.parse(b); } catch {} resolve({ status: res.statusCode, headers: res.headers, body: b, json: j }); });
    });
    r.on('error', reject); r.end(body);
  });
}

/** a server whose config names the stand-in; { s, dataDir, hc, as, agent, create, build } */
async function setup(t, { terminal = TERMINAL, state = 'idle', kickEvery = 3600e3, config = {}, dataDir = null, address = '127.0.0.1' } = {}) {
  const own = !dataDir;
  dataDir ??= tmp();
  const hcDir = tmp('ideas-hc-');
  t.after(() => { fs.rmSync(hcDir, { recursive: true, force: true }); if (own) fs.rmSync(dataDir, { recursive: true, force: true }); });
  const hc = fakeHc(hcDir, dataDir);
  hc.setState({ state });
  const { config: c } = L.loadConfig(dataDir);
  L.writeJson(path.join(dataDir, 'config.json'), { ...c, address, terminal, checkout: terminal ? dataDir : '', hc: hc.bin, ...config });
  const s = await startServer({ dataDir, address, port: 0, kickEvery, builderOpts: { freshMs: 0, log: () => {} } });
  t.after(() => s.close());
  // update.mjs reaches the server by the config's address and port: the port this one listens on, never the default
  // (another page may be running there)
  L.writeJson(path.join(dataDir, 'config.json'), { ...JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8')), port: +new URL(s.base).port });
  const as = (role, method, p, o = {}) => req(s.base, method, p, { ...o, headers: { cookie: `ik=${s.config.keys[role]}`, ...(method === 'POST' ? { origin: s.base } : {}), ...(o.headers || {}) } });
  const agent = (p, body = {}, headers = {}) => req(s.base, 'POST', `/api/agent/${p}`, { body: Buffer.isBuffer(body) ? body : JSON.stringify(body), headers: { [AGENT_HEADER]: s.config.keys.agent, ...headers } });
  const create = async () => (await as('friend', 'POST', '/api/visuals', { body: '{}' })).json.visual;
  const build = async (text = 'Lanterns on water') => { const v = await create(); const r = await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'build', text }) }); assert.equal(r.status, 200, r.body.toString()); return r.json.visual; };
  const read = id => L.readVisual(dataDir, id);
  const cli = async (...argv) => { const out = []; const j = await update(['--data', dataDir, ...argv], { out: l => out.push(l) }); return { j, out: out.join('\n') }; };
  return { s, dataDir, hc, as, agent, create, build, read, cli };
}
// every kick the server started has finished: one more kick waits behind them (kicks run one after another)
const settle = s => s.builder.kick();

// ---- the parts ----
test('the message names the visual and the request, never his text', () => {
  assert.equal(message('v0abc1234', 3), 'v0abc1234, request 3: read it with update.mjs');
  for (const [id, n] of [['../x', 1], ['v0abc1234', 0], ['v0abc1234', 1.5], ['v0abc1234; rm', 1]]) assert.throws(() => message(id, n), String([id, n]));
});

test('hc get → the builder\'s state: working, waiting for you, asleep, needs the user', () => {
  const live = s => ({ code: 0, out: JSON.stringify({ state: 'live', status: s === null ? null : { state: s } }) });
  assert.equal(stateOf(live('working')), 'working');
  assert.equal(stateOf(live('idle')), 'waiting');
  assert.equal(stateOf(live('done')), 'waiting');
  assert.equal(stateOf(live('blocked')), 'needs');
  assert.equal(stateOf(live('error')), 'needs');
  assert.equal(stateOf(live(null)), 'working', 'no status yet: never typed into');
  assert.equal(stateOf({ code: 0, out: JSON.stringify({ state: 'finished' }) }), 'asleep');
  assert.equal(stateOf({ code: 3, out: '' }), 'asleep', 'no such terminal');
  assert.equal(stateOf({ code: 11, out: '' }), 'asleep');
  assert.equal(stateOf({ code: 1, out: '' }), 'unknown');
  assert.equal(stateOf({ code: 0, out: 'not json' }), 'unknown');
});

test('config: a config from pull request 1 gets the agent\'s key and playPort once; the two links are unchanged; bad play ports refused', () => {
  const d = tmp();
  try {
    const old = { address: '127.0.0.1', port: 8830, keys: { friend: crypto.randomBytes(32).toString('base64url'), user: crypto.randomBytes(32).toString('base64url') }, terminal: '', checkout: '', userName: '', hc: '/x/hc' };
    L.writeJson(path.join(d, 'config.json'), old);
    const a = L.loadConfig(d);
    assert.deepEqual(a.added, ['keys.agent', 'playPort']);
    assert.equal(a.config.keys.friend, old.keys.friend); assert.equal(a.config.keys.user, old.keys.user);
    assert.ok(a.config.keys.agent.length >= 40);
    assert.equal(a.config.playPort, 0);
    const b = L.loadConfig(d);
    assert.deepEqual(b.added, [], 'once');
    assert.equal(b.config.keys.agent, a.config.keys.agent);
    assert.equal(fs.statSync(path.join(d, 'config.json')).mode & 0o077, 0);
    for (const pp of [L.SHOW_PORT, L.PHONE_PORTS[0], 8830, 80, 1.5, -1, '8811']) assert.throws(() => L.checkConfig({ ...b.config, playPort: pp }), { status: 500 }, String(pp));
    assert.doesNotThrow(() => L.checkConfig({ ...b.config, playPort: 8811 }));
    assert.throws(() => L.checkConfig({ ...b.config, keys: { ...b.config.keys, agent: b.config.keys.friend } }), { status: 500 }, 'the three keys differ');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

// ---- requests to the builder ----
test('Build it: saved first, then sent once with only the id and the number; his text is in no argument', async t => {
  const { s, hc, build, read } = await setup(t);
  const v = await build(NASTY);
  await settle(s);
  const sends = hc.sends();
  assert.equal(sends.length, 1, JSON.stringify(sends));
  assert.deepEqual(sends[0].argv, ['send', TERMINAL, `${v.id}, request 1: read it with update.mjs`]);
  assert.equal(sends[0].saved, true, 'the request was in visual.json when hc was called');
  for (const c of hc.calls()) for (const a of c.argv) for (const bit of ['Lanterns', 'rm -rf', '$(', '<script>', '`']) assert.ok(!a.includes(bit), `${bit} in ${a}`);
  for (const c of hc.calls()) assert.ok(!c.argv.includes('--force'), 'never --force');
  const r = read(v.id).requests[0];
  assert.equal(r.text, NASTY, 'kept as typed, in the data folder only');
  assert.ok(r.sent && r.sending, 'the send is saved on the request');
  // more kicks, the timer, a restart: still one send
  hc.setState({ state: 'idle' });
  for (let i = 0; i < 3; i++) await s.builder.kick();
  assert.equal(hc.sends().length, 1, 'sent once');
});

test('sent once, across a restart of the server', async t => {
  const dataDir = tmp(); t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  let id;
  await t.test('first run', async t2 => { const a = await setup(t2, { dataDir }); id = (await a.build()).id; await settle(a.s); assert.equal(a.hc.sends().length, 1); });
  await t.test('second run', async t2 => {
    const b = await setup(t2, { dataDir, state: 'idle' });
    await settle(b.s); await b.s.builder.kick();
    assert.equal(b.hc.sends().length, 0, 'not sent again after the restart');
    assert.ok(b.read(id).requests[0].sent);
  });
});

test('busy, blocked or in error: nothing is sent, the request waits, and update.mjs next still gets it', async t => {
  for (const state of ['working', 'blocked', 'error']) {
    await t.test(state, async t2 => {
      const { s, hc, build, read, cli } = await setup(t2, { state });
      const v = await build(`while ${state}`);
      await settle(s); await s.builder.kick();
      assert.equal(hc.sends().length, 0, `nothing typed into a ${state} terminal`);
      assert.ok(!read(v.id).requests[0].sending, 'not marked as sent');
      const { j, out } = await cli('next');
      assert.equal(j.request.id, v.id); assert.equal(j.request.n, 1); assert.equal(j.request.text, `while ${state}`);
      assert.match(out, new RegExp(`${v.id}, request 1 \\(build it\\)`));
      assert.equal(read(v.id).requests[0].state, 'taken');
      // free again: a taken request is not sent too
      hc.setState({ state: 'idle' }); await s.builder.kick();
      assert.equal(hc.sends().length, 0);
      assert.equal((await cli('next')).j.request, null, 'nothing else open');
    });
  }
});

test('a request that waited is sent when the builder is free, by the timer', async t => {
  const { s, hc, build, read } = await setup(t, { state: 'working', kickEvery: 50 });
  const v = await build();
  await settle(s);
  assert.equal(hc.sends().length, 0);
  hc.setState({ state: 'done' });
  const t0 = Date.now();
  while (!read(v.id).requests[0].sent && Date.now() - t0 < 10e3) await new Promise(r => setTimeout(r, 20));
  assert.equal(hc.sends().length, 1);
  assert.deepEqual(hc.sends()[0].argv, ['send', TERMINAL, `${v.id}, request 1: read it with update.mjs`]);
});

test('no terminal: one is started with the request as its first task; two requests at once start one', async t => {
  for (const state of ['missing', 'finished']) {
    await t.test(state, async t2 => {
      const { s, hc, build, dataDir, cli } = await setup(t2, { state });
      hc.setState({ state, slowMs: 200 });
      const [a, b] = await Promise.all([build('one'), build('two')]);
      await settle(s); await s.builder.kick();
      const runs = hc.sends();
      assert.equal(runs.length, 1, JSON.stringify(runs));
      assert.deepEqual(runs[0].argv.slice(0, 8), ['run', '--bg', '--no-parent', '--name', TERMINAL, '--cwd', dataDir, 'claude']);
      assert.match(runs[0].argv[8], /^v[0-9a-z]+, request 1: read it with update\.mjs$/);
      assert.equal(runs[0].argv.length, 9);
      assert.equal(runs[0].saved, true);
      assert.ok([a.id, b.id].includes(runs[0].argv[8].split(',')[0]));
      // the started agent takes its own request; the other one waits for it, and next gives it
      const sentId = runs[0].argv[8].split(',')[0], other = sentId === a.id ? b : a;
      await cli('take', sentId, '1');
      assert.equal((await cli('next')).j.request.id, other.id);
    });
  }
});

test('hc refuses before typing (blocked, exit 9): sent later; any other failure is not sent again (it may have arrived)', async t => {
  await t.test('exit 9', async t2 => {
    const { s, hc, build, read } = await setup(t2);
    hc.setState({ state: 'idle', sendExit: 9 });
    const v = await build();
    await settle(s);
    assert.ok(hc.sends().length >= 1 && hc.sends().every(c => c.exit === 9));
    assert.ok(!read(v.id).requests[0].sending && !read(v.id).requests[0].sent, 'free to send again');
    hc.setState({ state: 'idle' });
    await s.builder.kick(); await s.builder.kick();
    assert.equal(hc.sends().filter(c => c.exit === 0).length, 1, 'then sent, once');
    assert.ok(read(v.id).requests[0].sent);
  });
  await t.test('exit 1', async t2 => {
    const { s, hc, build, read } = await setup(t2);
    hc.setState({ state: 'idle', sendExit: 1 });
    const v = await build();
    await settle(s); hc.setState({ state: 'idle' }); await s.builder.kick();
    assert.equal(hc.sends().length, 1, 'not sent again');
    assert.match(read(v.id).requests[0].notSent, /hc send answered 1/);
    assert.equal(read(v.id).requests[0].state, 'open', 'still open: update.mjs next gets it');
  });
});

test('a request closed or taken while hc get runs is not sent (looked at again before the send)', async t => {
  for (const how of ['closed by Back', 'taken by the builder']) {
    await t.test(how, async t2 => {
      const { s, hc, create, as, read, dataDir, cli } = await setup(t2, { state: 'working' });
      const v = await create();
      let x = read(v.id); x.step = 2; L.saveVisual(dataDir, x);
      assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done', text: 'Love it' }) })).status, 200);
      await settle(s);
      assert.equal(hc.sends().length, 0, 'the builder was working');
      hc.setState({ state: 'idle', getSlowMs: 800 });
      const n = hc.calls().length;
      const k = s.builder.kick();
      // while that hc get runs
      const t0 = Date.now();
      while (hc.calls().length === n && Date.now() - t0 < 10e3) await new Promise(r => setTimeout(r, 10));
      if (how === 'closed by Back') assert.equal((await as('user', 'POST', `/api/visuals/${v.id}/user`, { body: '{"do":"back"}' })).status, 200);
      else await cli('take', v.id, '1');
      await k;
      assert.equal(hc.sends().length, 0, 'nothing sent');
      x = read(v.id);
      assert.equal(x.requests[0].state, how === 'closed by Back' ? 'closed' : 'taken');
      assert.ok(!x.requests[0].sending && !x.requests[0].sent);
    });
  }
});

test('a Finished that waited while the builder was busy, then closed by Back, is never sent', async t => {
  const { s, hc, create, as, read, dataDir } = await setup(t, { state: 'working' });
  const v = await create();
  const x = read(v.id); x.step = 2; L.saveVisual(dataDir, x);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done', text: 'Love it' }) })).status, 200);
  await settle(s);
  assert.equal(hc.sends().length, 0, 'it waits');
  assert.equal((await as('user', 'POST', `/api/visuals/${v.id}/user`, { body: '{"do":"back"}' })).status, 200);
  hc.setState({ state: 'idle' });
  for (let i = 0; i < 3; i++) await s.builder.kick();
  assert.equal(hc.sends().length, 0, 'never sent after Back');
  assert.equal(read(v.id).requests[0].state, 'closed');
});

test('no builder set up (no terminal in the config): requests are saved, hc is never called, the line says so', async t => {
  const { s, hc, build, as, read } = await setup(t, { terminal: '' });
  const v = await build();
  await settle(s);
  assert.equal(hc.calls().length, 0);
  assert.equal(read(v.id).requests[0].state, 'open');
  assert.equal((await as('friend', 'GET', '/api/state')).json.builder, 'none');
});

test('the state line follows hc: each state, on both links', async t => {
  const { hc, as } = await setup(t);
  for (const [st, want] of [['working', 'working'], ['idle', 'waiting'], ['done', 'waiting'], ['blocked', 'needs'], ['error', 'needs'], ['missing', 'asleep'], ['finished', 'asleep']]) {
    hc.setState({ state: st });
    for (const role of L.ROLES) assert.equal((await as(role, 'GET', '/api/state')).json.builder, want, `${st} (${role})`);
  }
});

test('with a builder set up, a GET still changes nothing: the state is looked at, and only hc get is called', async t => {
  const { s, hc, build, as, dataDir } = await setup(t, { state: 'working' });
  await build(); await settle(s);
  const snap = () => { const out = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : out.push(`${p} ${fs.statSync(p).mtimeMs}`); } }; walk(dataDir); return out; };
  const before = snap(), n = hc.calls().length;
  hc.setState({ state: 'idle' });
  for (const role of L.ROLES) for (let i = 0; i < 3; i++) assert.equal((await as(role, 'GET', '/api/state')).status, 200);
  for (const p of ['/api/agent/next', '/api/agent/v0abc1234/step']) assert.equal((await req(s.base, 'GET', p, { headers: { [AGENT_HEADER]: s.config.keys.agent } })).status, 403, `GET ${p}`);
  assert.deepEqual(snap(), before);
  assert.ok(hc.calls().slice(n).every(c => c.argv[0] === 'get'), 'a GET only asks hc for the state');
});

// ---- update.mjs ----
test('update.mjs: take, step, say, still, clip, tool, fact, live, done: each shows on the page', async t => {
  const { s, build, read, cli, dataDir, as } = await setup(t, { state: 'working' });
  const v = await build('rain on glass');
  await as('friend', 'POST', `/api/visuals/${v.id}/tools`, { body: JSON.stringify({ tools: ['field', 'music'] }) });
  const ref = (await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: PNG })).json.visual.refs[0];
  await as('friend', 'POST', `/api/visuals/${v.id}/refs/${ref.file}/note`, { body: JSON.stringify({ note: 'the drops' }) });
  const files = tmp('ideas-files-'); t.after(() => fs.rmSync(files, { recursive: true, force: true }));
  const png = path.join(files, 'still.png'), mp4 = path.join(files, 'clip.mp4'); fs.writeFileSync(png, PNG); fs.writeFileSync(mp4, MP4);

  const { j, out } = await cli('take', v.id, '1');
  assert.equal(j.request.state, 'taken');
  assert.deepEqual(j.request.tools, ['field', 'music']);
  assert.equal(j.request.refs[0].path, path.join(dataDir, 'visuals', v.id, 'refs', ref.file));
  assert.match(out, /tools ticked: field, music/); assert.match(out, /the drops/); assert.match(out, /\| rain on glass/);
  await cli('step', v.id, 'built');
  assert.equal(read(v.id).step, 1);
  await cli('say', v.id, 'First', 'version', 'soon');
  await cli('still', v.id, png); await cli('still', v.id, png);
  await cli('clip', v.id, mp4);
  const firstClip = read(v.id).media.video;
  await cli('clip', v.id, mp4);
  await cli('tool', v.id, 'field');
  await cli('fact', v.id, 'Frame time');
  await cli('fact', v.id, 'Knobs', '3');
  await cli('fact', v.id, 'Knobs', '4');
  await cli('live', v.id, '54-rain-glass');
  await cli('step', v.id, 'look');
  const x = read(v.id);
  assert.equal(x.step, 2);
  assert.deepEqual(x.log.at(-1), { who: 'builder', text: 'First version soon', at: x.log.at(-1).at });
  assert.equal(x.media.stills.length, 2);
  for (const f of x.media.stills) assert.ok(L.isFileName(f) && fs.existsSync(path.join(dataDir, 'visuals', v.id, 'media', f)));
  assert.notEqual(x.media.video, firstClip);
  assert.ok(fs.readdirSync(path.join(dataDir, 'trash', v.id)).some(n => n.endsWith(firstClip)), 'the clip before is in the bin');
  assert.deepEqual(x.used, ['field']);
  assert.deepEqual(x.facts, [['Frame time', 'not measured yet'], ['Knobs', '4']]);
  assert.equal(x.live, '54-rain-glass');
  assert.equal(x.requests[0].state, 'done', 'the new version answered the build it took');
  await assert.rejects(cli('done', v.id, '1'), /409: request 1 is done/);
  // the page serves what the agent added
  const st = (await as('friend', 'GET', '/api/state')).json.visuals.find(y => y.id === v.id);
  assert.equal((await as('friend', 'GET', `/files/${v.id}/media/${st.media.video}`)).status, 200);
  await cli('live', v.id, 'off');
  assert.equal(read(v.id).live, null);
  void s;
});

test('update.mjs refusals: bad commands, a wrong file kind, a step the user owns, no server, a wrong key', async t => {
  const { s, build, read, cli, dataDir, as } = await setup(t, { state: 'working' });
  const v = await build();
  const files = tmp('ideas-files-'); t.after(() => fs.rmSync(files, { recursive: true, force: true }));
  const svg = path.join(files, 'x.png'), mp4 = path.join(files, 'x.mp4'), png = path.join(files, 'x2.png');
  fs.writeFileSync(svg, SVG); fs.writeFileSync(mp4, MP4); fs.writeFileSync(png, PNG);
  for (const argv of [[], ['nope'], ['step', '../x', 'look'], ['step', v.id, 'scene'], ['take', v.id, '0'], ['take', v.id], ['say', v.id], ['live', v.id, 'Bad Name'], ['live', v.id, '../x'], ['next', 'more']])
    assert.throws(() => parse(argv), { status: 2 }, JSON.stringify(argv));
  await assert.rejects(cli('still', v.id, svg), /415: A still is a picture/);
  await assert.rejects(cli('still', v.id, mp4), /415: A still is a picture/);
  await assert.rejects(cli('clip', v.id, png), /415: A clip is a video/);
  await assert.rejects(cli('still', v.id, path.join(files, 'none.png')), /no such file/);
  await assert.rejects(cli('still', v.id, files), /not a file/, 'a folder');
  // after the command everything is its own: options are not taken from his words (review #675)
  await cli('say', v.id, 'try', '--json', 'and', '--data', 'here');
  assert.equal(read(v.id).log.at(-1).text, 'try --json and --data here');
  await cli('fact', v.id, 'Flags', '--json');
  assert.deepEqual(read(v.id).facts.at(-1), ['Flags', '--json']);
  await assert.rejects(cli('tool', v.id, 'gemini'), /400: tool: one of/);
  await assert.rejects(cli('take', v.id, '9'), /404: no request 9/);
  await assert.rejects(cli('step', 'v0zzzzzzzz', 'look'), /404/);
  await assert.rejects(cli('say', v.id, 'x'.repeat(4001)), /413/);
  assert.deepEqual(read(v.id).media, { video: null, stills: [] }, 'nothing refused was kept');
  assert.equal(fs.readdirSync(path.join(dataDir, 'visuals', v.id, 'media')).length, 0, 'no temp file left');
  // with the user: the agent cannot move it
  await cli('take', v.id, '1');
  await cli('step', v.id, 'look');
  await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done', text: '' }) });
  await assert.rejects(cli('step', v.id, 'built'), /409: It is with the user now/);
  assert.equal(read(v.id).step, 3);
  // a wrong key, and no server
  const cfg = path.join(dataDir, 'config.json'), c = JSON.parse(fs.readFileSync(cfg, 'utf8'));
  L.writeJson(cfg, { ...c, keys: { ...c.keys, agent: crypto.randomBytes(32).toString('base64url') } });
  await assert.rejects(cli('next'), /403/);
  await s.close();
  L.writeJson(cfg, c);
  await assert.rejects(cli('next'), /does not answer/);
});

test('the agent\'s key opens no page, the page\'s keys open no agent route, and no web page can reach it', async t => {
  const { s, build } = await setup(t, { state: 'working' });
  const v = await build();
  const k = s.config.keys;
  assert.equal((await req(s.base, 'GET', `/?k=${k.agent}`)).status, 403, 'no cookie from the agent\'s key');
  for (const p of ['/', '/api/state']) assert.equal((await req(s.base, 'GET', p, { headers: { cookie: `ik=${k.agent}` } })).status, 403, `cookie ${p}`);
  assert.equal((await req(s.base, 'POST', `/api/visuals/${v.id}/say`, { body: '{"do":"change","text":"x"}', headers: { cookie: `ik=${k.agent}`, origin: s.base } })).status, 403);
  const next = headers => req(s.base, 'POST', '/api/agent/next', { body: '{}', headers });
  for (const r of L.ROLES) {
    assert.equal((await next({ [AGENT_HEADER]: k[r] })).status, 403, `${r}'s key in the header`);
    assert.equal((await next({ cookie: `ik=${k[r]}`, origin: s.base })).status, 403, `${r}'s cookie`);
  }
  assert.equal((await next({})).status, 403, 'no key');
  assert.equal((await next({ [AGENT_HEADER]: k.agent, origin: s.base })).status, 403, 'from a web page (an Origin), even its own');
  assert.equal((await next({ [AGENT_HEADER]: k.agent, origin: 'http://evil.example' })).status, 403);
  assert.equal((await next({ [AGENT_HEADER]: k.agent, host: 'evil.example' })).status, 403, 'a wrong Host');
  assert.equal((await next({ [AGENT_HEADER]: k.agent })).status, 200);
});

// ---- Play it live ----
test('"Play it live": a link to the workspace\'s port only while something answers there, and only with a scene set', async t => {
  const play = http.createServer((q, r) => r.end('ok'));
  await new Promise(r => play.listen(0, '127.0.0.1', r));
  const port = play.address().port;
  t.after(() => new Promise(r => play.close(r)));
  const { as, build, cli } = await setup(t, { state: 'working', config: { playPort: port } });
  const v = await build();
  assert.equal((await as('friend', 'GET', '/api/state')).json.play, null, 'no scene set');
  await cli('live', v.id, '54-rain-glass');
  assert.equal((await as('friend', 'GET', '/api/state')).json.play, `http://127.0.0.1:${port}`);
  assert.equal((await as('user', 'GET', '/api/state')).json.play, `http://127.0.0.1:${port}`);
  await new Promise(r => { play.closeAllConnections?.(); play.close(r); });
  // the check is kept 5 s: a fresh server sees the port closed
  const t2 = await setup(t, { state: 'working', config: { playPort: port } });
  const w = await t2.build(); await t2.cli('live', w.id, '54-rain-glass');
  assert.equal((await t2.as('friend', 'GET', '/api/state')).json.play, null, 'nothing answers: no link');
});

test('"Play it live" on an IPv6 address: the link puts it in brackets', async t => {
  const play = http.createServer((q, r) => r.end('ok'));
  try { await new Promise((r, j) => { play.once('error', j); play.listen(0, '::1', r); }); }
  catch (e) { t.skip(`no IPv6 loopback here (${e.code})`); return; }
  t.after(() => new Promise(r => play.close(r)));
  const port = play.address().port;
  const { as, build, cli } = await setup(t, { state: 'working', address: '::1', config: { playPort: port } });
  const v = await build();
  await cli('live', v.id, '54-rain-glass');   // update.mjs reaches the server on [::1] too
  const play2 = (await as('friend', 'GET', '/api/state')).json.play;
  assert.equal(play2, `http://[::1]:${port}`);
  assert.equal(new URL(`${play2}/experiments/scene.html`).port, String(port), 'a URL that parses');
});

test('createBuilder: one kick at a time (one start at a time), oldest request first', async t => {
  const d = tmp('ideas-hc-'); t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const hc = fakeHc(d, d);
  hc.setState({ state: 'missing', slowMs: 100 });
  const vs = [{ id: 'v0bbbbbbbb', requests: [{ n: 1, state: 'open', at: '2026-12-28T10:00:02Z' }] }, { id: 'v0aaaaaaaa', requests: [{ n: 4, state: 'open', at: '2026-12-28T10:00:01Z' }] }];
  const b = createBuilder({ config: { hc: hc.bin, terminal: TERMINAL, checkout: d }, list: () => vs, update: async (id, fn) => fn(vs.find(v => v.id === id)), freshMs: 0, log: () => {} });
  await Promise.all([b.kick(), b.kick(), b.kick()]);
  const runs = hc.sends();
  assert.equal(runs.length, 1);
  assert.equal(runs[0].argv.at(-1), 'v0aaaaaaaa, request 4: read it with update.mjs', 'the oldest first');
});

// ---- the whole story (the user, 28 Dec) ----
test('the whole story: idea, build, first version, change, new version, finished, sent back, change, finished, a real scene', async t => {
  const { s, hc, create, as, cli } = await setup(t);
  const files = tmp('ideas-files-'); t.after(() => fs.rmSync(files, { recursive: true, force: true }));
  const mp4 = path.join(files, 'clip.mp4'), png = path.join(files, 'still.png'); fs.writeFileSync(mp4, MP4); fs.writeFileSync(png, PNG);
  const say = (id, body) => as('friend', 'POST', `/api/visuals/${id}/say`, { body: JSON.stringify(body) });
  const user = (id, d) => as('user', 'POST', `/api/visuals/${id}/user`, { body: JSON.stringify({ do: d }) });
  // what both links show: the same visual; its step and its requests as [n, kind, state]
  const both = async (id, step, reqs, what) => {
    const f = (await as('friend', 'GET', '/api/state')).json, u = (await as('user', 'GET', '/api/state')).json;
    const vf = f.visuals.find(v => v.id === id), vu = u.visuals.find(v => v.id === id);
    assert.deepEqual(vf, vu, `${what}: both links show the same`);
    assert.equal(vf.step, step, `${what}: step`);
    assert.deepEqual(vf.requests.map(r => [r.n, r.kind, r.state]), reqs, `${what}: requests`);
    assert.equal(f.role, 'friend'); assert.equal(u.role, 'user');
    return vf;
  };
  const sent = () => hc.sends().filter(c => c.exit === 0).map(c => c.argv.at(-1));
  const free = () => hc.setState({ state: 'done' });   // the builder finished its turn

  // an idea
  const v = await create();
  await both(v.id, 0, [], 'an idea');
  // build
  assert.equal((await say(v.id, { do: 'build', text: 'Lanterns going up' })).status, 200);
  await settle(s);
  await both(v.id, 0, [[1, 'build', 'open']], 'build');
  assert.deepEqual(sent(), [`${v.id}, request 1: read it with update.mjs`]);
  // the first version
  await cli('take', v.id, '1'); await cli('step', v.id, 'built');
  await both(v.id, 1, [[1, 'build', 'taken']], 'being built');
  assert.equal((await say(v.id, { do: 'done' })).status, 409, 'nothing to finish yet');
  await cli('clip', v.id, mp4); await cli('still', v.id, png); await cli('say', v.id, 'The first version.'); await cli('step', v.id, 'look');
  let x = await both(v.id, 2, [[1, 'build', 'done']], 'the first version');
  assert.ok(x.media.video && x.media.stills.length === 1);
  // a change
  free();
  assert.equal((await say(v.id, { do: 'change', text: 'Warmer' })).status, 200);
  await settle(s);
  await both(v.id, 2, [[1, 'build', 'done'], [2, 'change', 'open']], 'a change');
  assert.equal((await say(v.id, { do: 'done' })).status, 409, 'Finished waits for the answer');
  await cli('take', v.id, '2');
  assert.equal((await say(v.id, { do: 'done' })).status, 409, 'and while the builder has it');
  // the new version
  await cli('clip', v.id, mp4); await cli('step', v.id, 'look');
  await both(v.id, 2, [[1, 'build', 'done'], [2, 'change', 'done']], 'the new version');
  // finished
  free();
  assert.equal((await say(v.id, { do: 'done', text: 'Love it' })).status, 200);
  await settle(s);
  await both(v.id, 3, [[1, 'build', 'done'], [2, 'change', 'done'], [3, 'finished', 'open']], 'finished');
  await cli('take', v.id, '3');   // the builder starts the handover
  // sent back
  assert.equal((await user(v.id, 'back')).status, 200);
  await both(v.id, 2, [[1, 'build', 'done'], [2, 'change', 'done'], [3, 'finished', 'closed']], 'sent back');
  await assert.rejects(cli('done', v.id, '3'), /409: request 3 was closed by the user/);
  await assert.rejects(cli('take', v.id, '3'), /409: request 3 was closed by the user/);
  assert.equal((await cli('next')).j.request, null, 'nothing open for the builder');
  // a change
  free();
  assert.equal((await say(v.id, { do: 'change', text: 'Slower' })).status, 200);
  await settle(s);
  assert.equal((await cli('next')).j.request.n, 4);
  await cli('clip', v.id, mp4); await cli('step', v.id, 'look');
  await both(v.id, 2, [[1, 'build', 'done'], [2, 'change', 'done'], [3, 'finished', 'closed'], [4, 'change', 'done']], 'the change after it came back');
  // finished
  free();
  assert.equal((await say(v.id, { do: 'done', text: 'Now it is' })).status, 200);
  await settle(s);
  await both(v.id, 3, [[1, 'build', 'done'], [2, 'change', 'done'], [3, 'finished', 'closed'], [4, 'change', 'done'], [5, 'finished', 'open']], 'finished again');
  // a real scene: the user's click
  assert.equal((await user(v.id, 'scene')).status, 200);
  x = await both(v.id, 4, [[1, 'build', 'done'], [2, 'change', 'done'], [3, 'finished', 'closed'], [4, 'change', 'done'], [5, 'finished', 'open']], 'a real scene');
  await assert.rejects(cli('step', v.id, 'look'), /409/, 'the builder cannot move a real scene');
  // each request went to hc once, in order, with only its number
  assert.deepEqual(sent(), [1, 2, 3, 4, 5].map(n => `${v.id}, request ${n}: read it with update.mjs`));
  assert.deepEqual(x.log.map(e => e.who), ['friend', 'builder', 'friend', 'friend', 'friend', 'user', 'friend', 'friend', 'friend', 'user']);
});
