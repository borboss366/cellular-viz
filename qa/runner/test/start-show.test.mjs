// tools/start-show.sh and the server's pin rules (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 2; BEAT_SERVER task 7 items 1-3):
// the show is served from a pin on the show's port, one pin at a time; guest mode serves the pages, the relay and the
// session log; every answer is no-store; /api/pin says what is served; 8790 is a pin's only. No test takes 8790 or
// touches ~/cv-shows: CV_SHOWS and HOME are temp folders, START_SHOW_PORT is a free port, START_SHOW_LSOF a file.
//   node --test qa/runner/test/start-show.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as S from '../../conduct-serve.mjs';
import * as L from '../../conduct-log.mjs';
import { CATALOGUE_TEXT } from './fixtures/catalogue.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PinLine = createRequire(import.meta.url)('../../../experiments/pin-line.js');
const PIN = { version: 1, name: 'party-dec', set: 'show', commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', date: '2026-12-14', offsetProfile: 'projector', files: '0'.repeat(64) };

/** a pin folder made from this checkout's files (the server, the pages, the tools): { T, shows, dir, env, done } */
function fakePin(pin = PIN) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'start-show-'))), shows = path.join(T, 'shows'), dir = path.join(shows, pin.name);
  fs.mkdirSync(path.join(dir, 'qa', 'runner'), { recursive: true });
  for (const f of fs.readdirSync(path.join(ROOT, 'qa')).filter(n => /\.(mjs|json)$/.test(n))) fs.copyFileSync(path.join(ROOT, 'qa', f), path.join(dir, 'qa', f));
  fs.copyFileSync(path.join(ROOT, 'qa/runner/audio.mjs'), path.join(dir, 'qa/runner/audio.mjs'));
  fs.cpSync(path.join(ROOT, 'experiments'), path.join(dir, 'experiments'), { recursive: true, filter: s => !s.includes(`${path.sep}trash`) });
  fs.cpSync(path.join(ROOT, 'tools'), path.join(dir, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'experiments/scenes.json'), CATALOGUE_TEXT);   // as pin-set writes it (#555)
  fs.writeFileSync(path.join(dir, 'pin.json'), JSON.stringify(pin, null, 2));
  const lsof = path.join(T, 'lsof.txt'); fs.writeFileSync(lsof, '');
  const env = { ...process.env, CV_SHOWS: shows, HOME: path.join(T, 'home'), START_SHOW_LSOF: lsof };
  delete env.CONDUCTOR_TRACKS; delete env.CONDUCTOR_SESSIONS; delete env.QA_HOME; delete env.BEATD_IN;
  return { T, shows, dir, env, lsof, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const SCRIPT = path.join(ROOT, 'tools/start-show.sh');
const runAsync = (args, env) => new Promise(resolve => {
  const c = spawn('sh', args, { env, stdio: ['ignore', 'pipe', 'pipe'] }); let stdout = '', stderr = '';
  c.stdout.on('data', d => { stdout += d; }); c.stderr.on('data', d => { stderr += d; });
  const t = setTimeout(() => c.kill('SIGKILL'), 20000);
  c.once('exit', status => { clearTimeout(t); resolve({ status, stdout, stderr }); });
});

test('pin line: the words from /api/pin, on the conductor and the monitor, read over the server', () => {
  assert.equal(PinLine.text({ pinned: true, ...PIN }), 'party-dec, pinned 14 Dec, a1b2c3d');
  assert.equal(PinLine.text({ pinned: false, commit: '0123456789abcdef', label: 'mac' }), 'not pinned, 0123456');
  assert.equal(PinLine.text({ pinned: false, commit: null, label: 'box' }), 'not pinned, box');
  assert.equal(PinLine.text({ error: 'x' }), '', 'not a pin answer: no line');
  assert.equal(PinLine.text(null), '');
  // sets by name (stage 3): the set in use, when it is not the show set
  assert.equal(PinLine.text({ pinned: true, ...PIN, setInUse: 'home' }), 'party-dec, pinned 14 Dec, a1b2c3d, set home');
  assert.equal(PinLine.text({ pinned: true, ...PIN, setInUse: 'show' }), 'party-dec, pinned 14 Dec, a1b2c3d');
  assert.equal(PinLine.text({ pinned: false, commit: '0123456789abcdef', setInUse: 'friday' }), 'not pinned, 0123456, set friday');
  assert.equal(PinLine.text({ pinned: false, commit: '0123456789abcdef', setInUse: '<b>x</b>' }), 'not pinned, 0123456', 'not a set name: left out');
  for (const page of ['clock-conductor.html', 'stage-monitor.html']) {
    const src = fs.readFileSync(path.join(ROOT, 'experiments', page), 'utf8');
    assert.match(src, /<script src="pin-line\.js"><\/script>/, page); assert.match(src, /PinLine\.watch\(\$\('pin'\)\)/, page);
    assert.doesNotMatch(src, /party-dec|, pinned \d{1,2} [A-Z][a-z]{2}, /, `${page}: nothing of a pin baked into the page`);
  }
});

test('conduct-serve: checkPin and readPin take only what pin-set writes; pickPort keeps 8790 for a pin', () => {
  assert.deepEqual(S.checkPin(PIN), []);
  for (const [bad, why] of [[{ ...PIN, name: '../x' }, /name/], [{ ...PIN, version: 2 }, /version/], [{ ...PIN, commit: 'zz' }, /commit/], [{ ...PIN, date: '14 Dec' }, /date/], [{ ...PIN, offsetProfile: '<b>' }, /offsetProfile/], [[], /not an object/]])
    assert.match(S.checkPin(bad).join('; '), why);
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'read-pin-'));
  try {
    assert.deepEqual(S.readPin(T), { pin: null });
    fs.writeFileSync(path.join(T, 'pin.json'), '{oops'); assert.match(S.readPin(T).error, /not JSON/);
    fs.writeFileSync(path.join(T, 'pin.json'), JSON.stringify({ ...PIN, set: 'a b' })); assert.match(S.readPin(T).error, /^pin\.json: set/);
    fs.writeFileSync(path.join(T, 'pin.json'), JSON.stringify(PIN)); assert.equal(S.readPin(T).pin.name, 'party-dec');
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
  assert.deepEqual(S.pickPort(undefined, true), { port: 8790 });
  assert.deepEqual(S.pickPort(undefined, false), { port: 8791 }, 'a working copy defaults to 8791');
  assert.match(S.pickPort('8790', false).error, /8790 is the show's port, for a pin only/);
  assert.deepEqual(S.pickPort('8790', true), { port: 8790 });
  assert.deepEqual(S.pickPort('8795', false), { port: 8795 });
  // the real script: a working copy (this checkout has no pin.json) is refused 8790 before it listens
  const T2 = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-8790-'));
  try {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'qa/conduct-serve.mjs'), '--port', '8790', '--guest', '--sessions', T2], { encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 2); assert.match(r.stderr, /8790 is the show's port, for a pin only/);
    const g = spawnSync(process.execPath, [path.join(ROOT, 'qa/conduct-serve.mjs'), '--guest', '--port', '0'], { encoding: 'utf8', timeout: 10000, env: { ...process.env, CONDUCTOR_SESSIONS: '' } });
    assert.equal(g.status, 2); assert.match(g.stderr, /--guest needs --sessions/);
    const l = spawnSync(process.execPath, [path.join(ROOT, 'qa/conduct-serve.mjs'), '--guest', '--sessions', T2, '--port', '0', '--label', 'host.lan'], { encoding: 'utf8', timeout: 10000 });
    assert.equal(l.status, 2); assert.match(l.stderr, /never a host name/);
  } finally { fs.rmSync(T2, { recursive: true, force: true }); }
});

test('conduct-serve and the catalogue (#555): a working copy makes it at start and serves it at the old address; a build that fails, or a pin without its file, does not start', async () => {
  const p = fakePin();
  try {
    const sessions = path.join(p.T, 's');
    // the pin without its catalogue: refused, loud
    fs.rmSync(path.join(p.dir, 'experiments/scenes.json'));
    let r = spawnSync(process.execPath, [path.join(p.dir, 'qa/conduct-serve.mjs'), '--guest', '--sessions', sessions, '--port', '0'], { encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 2); assert.match(r.stderr, /the catalogue of scenes: the pin has no readable experiments\/scenes\.json .*Not started/);
    // the same folder as a working copy (no pin.json, no scenes.json): made at start, served from memory
    fs.rmSync(path.join(p.dir, 'pin.json'));
    const port = await freePort();
    const child = spawn(process.execPath, [path.join(p.dir, 'qa/conduct-serve.mjs'), '--guest', '--sessions', sessions, '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    try {
      for (let i = 0; i < 100 && !/conductor on/.test(out); i++) await new Promise(res => setTimeout(res, 100));
      assert.match(out, /conductor on http/, out);
      const c = await fetch(`http://127.0.0.1:${port}/experiments/scenes.json`);
      assert.equal(c.status, 200); assert.match(c.headers.get('content-type'), /application\/json/); assert.equal(c.headers.get('cache-control'), 'no-store');
      assert.equal(await c.text(), CATALOGUE_TEXT, 'what the script makes, at the address the pages read');
      assert.ok(!fs.existsSync(path.join(p.dir, 'experiments/scenes.json')), 'nothing written into the checkout');
      assert.equal((await fetch(`http://127.0.0.1:${port}/experiments/scene.html`)).status, 200);
    } finally { child.kill('SIGKILL'); }
    // a scene that breaks the build: the server says why and does not start (never a stale or empty list)
    fs.writeFileSync(path.join(p.dir, 'experiments/scenes.json'), CATALOGUE_TEXT);   // a stale file on disk is not used
    const f = path.join(p.dir, 'experiments/39-psy-pulse.mjs');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/export const CONTROLS = \[/, "export const CONTROLS = [{ name: 'Bad Name', kind: 'range' },"));
    r = spawnSync(process.execPath, [path.join(p.dir, 'qa/conduct-serve.mjs'), '--guest', '--sessions', sessions, '--port', '0'], { encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 2); assert.match(r.stderr, /the catalogue of scenes: tools\/scene-catalogue\.mjs failed \(.*39-psy-pulse\.mjs: CONTROLS: .*Not started/);
  } finally { p.done(); }
});

test('conduct-serve: a pin whose pin.json is bad does not start', () => {
  const p = fakePin();
  try {
    fs.writeFileSync(path.join(p.dir, 'pin.json'), JSON.stringify({ ...PIN, commit: 'nope' }));
    const r = spawnSync(process.execPath, [path.join(p.dir, 'qa/conduct-serve.mjs'), '--guest', '--sessions', path.join(p.T, 's'), '--port', '0'], { encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 2); assert.match(r.stderr, /pin\.json: commit: a hex sha.*not started/);
  } finally { p.done(); }
});

test('conduct-serve: every route of a pin answers Cache-Control: no-store; /api/pin and the --label in /api/relay', async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'no-store-')), sessions = path.join(T, 'sessions');
  const { server, relay } = S.makeServer({ tracksDir: null, sessionsDir: sessions, pin: { name: 'party-dec', set: 'show', commit: PIN.commit, date: PIN.date, offsetProfile: null }, label: 'mac' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const pin = await (await fetch(`${base}/api/pin`)).json();
    assert.deepEqual(pin, { pinned: true, name: 'party-dec', set: 'show', commit: PIN.commit, date: '2026-12-14', offsetProfile: null, label: 'mac', setInUse: 'show' });
    assert.equal((await (await fetch(`${base}/api/relay`)).json()).label, 'mac');
    const id = 'conductor-20261214-200000';
    const routes = [
      ['GET', '/'], ['HEAD', '/'], ['GET', '/experiments/clock-conductor.html'], ['HEAD', '/experiments/stage.html'], ['GET', '/experiments/stage-monitor.html'],
      ['GET', '/experiments/stored.js'], ['GET', '/experiments/pin-line.js'], ['GET', '/experiments/set.json'], ['GET', '/experiments/host/map.js'],
      ['GET', '/experiments/nope.html'], ['GET', '/qa/marks.mjs'], ['GET', '/qa/conduct-serve.mjs'],
      ['GET', '/api/pin'], ['GET', '/api/relay'], ['GET', '/api/tracks'], ['GET', '/api/audition'], ['GET', '/api/nope'],
      ['GET', '/audio/s/x'], ['GET', '/grid/0'], ['POST', `/log/${id}`, '{"bad":1}\n'], ['GET', `/log/${id}`], ['GET', `/rec/${id}`],
      ['GET', '/api/audition/audition-20261214-200000'], ['GET', '/api/sets'], ['GET', '/api/sets/show'], ['GET', '/api/sets/nope'], ['GET', '/api/sets/..%2Fx'],
      ['PUT', '/api/sets/home', '{}'], ['POST', '/api/sets/show/use'], ['POST', '/api/sets/nope/use'], ['GET', '/experiments/clock-conductor.html', null, { range: 'bytes=999999999-' }], ['GET', '//evil.example/x'], ['GET', '///'],
    ];
    for (const [method, p, body, headers] of routes) {
      const r = await fetch(`${base}${p}`, { method, body: body || undefined, headers, redirect: 'manual' });
      assert.equal(r.headers.get('cache-control'), 'no-store', `${method} ${p} (${r.status})`);
    }
    assert.deepEqual(await (await fetch(`${base}/api/tracks`)).json(), [], 'guest mode: no tracks');
    assert.equal((await fetch(`${base}/experiments/clock-conductor.html`, { headers: { range: 'bytes=999999999-' } })).status, 416);
    assert.equal((await fetch(`${base}/api/pin`)).status, 200, 'a request for //x no longer takes the server down');
    // HEAD on / answers as GET does (14 Dec: it was 404, and `curl -sI /` passed on the 404's no-store)
    for (const method of ['GET', 'HEAD']) {
      const r = await fetch(`${base}/`, { method, redirect: 'manual' });
      assert.equal(r.status, 302, method); assert.equal(r.headers.get('location'), '/experiments/clock-conductor.html', method);
    }
  } finally { relay.close(); await new Promise(r => server.close(r)); fs.rmSync(T, { recursive: true, force: true }); }
  // without a pin: "not pinned" with the commit, or the label
  const h = S.createHandler({ tracksDir: null, sessionsDir: os.tmpdir(), commit: '0123456', label: 'box' });
  const srv = http.createServer(h); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try { assert.deepEqual(await (await fetch(`http://127.0.0.1:${srv.address().port}/api/pin`)).json(), { pinned: false, commit: '0123456', label: 'box', setInUse: 'show' }); }
  finally { await new Promise(r => srv.close(r)); }
});

test('start-show --dry-run: prints the pin, the server from the pin folder on 127.0.0.1 with --label mac, guest mode, sessions outside the pin', async () => {
  const p = fakePin();
  try {
    const port = await freePort();
    const r = spawnSync('sh', [SCRIPT, 'party-dec', '--dry-run'], { encoding: 'utf8', env: { ...p.env, START_SHOW_PORT: String(port) }, timeout: 20000 });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^show: party-dec, pinned 14 Dec, a1b2c3d /m);
    assert.match(r.stdout, new RegExp(`> cd ${p.dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} && node ${p.dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/qa/conduct-serve\\.mjs --port ${port} --host 127\\.0\\.0\\.1 --label mac --sessions ${path.join(p.shows, 'sessions').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} --guest`));
    assert.match(r.stdout, /start-chrome\.sh http:\/\/localhost:\d+\/ http:\/\/localhost:\d+\/experiments\/stage\.html/);
    assert.match(r.stdout, /guest mode \(no tracks folder\)/); assert.match(r.stdout, /dry run: nothing started/);
    assert.ok(!fs.existsSync(path.join(p.shows, 'sessions')), 'a dry run makes nothing');
    const envTracks = path.join(p.T, 'env-tracks'); fs.mkdirSync(envTracks);
    const t = spawnSync('sh', [SCRIPT, 'party-dec', '--dry-run'], { encoding: 'utf8', env: { ...p.env, START_SHOW_PORT: String(port), CONDUCTOR_TRACKS: envTracks, CONDUCTOR_SESSIONS: '/x/sessions' }, timeout: 20000 });
    assert.ok(t.stdout.includes(`--sessions /x/sessions --dir ${envTracks}`), t.stdout + t.stderr);
    // --dir: a playlist folder (BEAT_SERVER task 7 item 1), before CONDUCTOR_TRACKS
    const tracks = path.join(p.T, 'tracks'); fs.mkdirSync(tracks);
    const d = spawnSync('sh', [SCRIPT, 'party-dec', '--dir', tracks, '--dry-run'], { encoding: 'utf8', env: { ...p.env, START_SHOW_PORT: String(port), CONDUCTOR_TRACKS: envTracks }, timeout: 20000 });
    assert.equal(d.status, 0, d.stderr); assert.ok(d.stdout.includes(`--dir ${tracks}`)); assert.match(d.stdout, /tracks from --dir/); assert.doesNotMatch(d.stdout, /--guest/);
    for (const [args, want] of [[['--dir', '/no/such'], /--dir cannot read \/no\/such: no such folder/], [['--dir', SCRIPT], /--dir cannot read .*start-show\.sh: not a folder/], [['--dir'], /--dir needs a tracks folder/], [['--dir', '--dry-run'], /--dir needs a tracks folder/]]) {
      const b = spawnSync('sh', [SCRIPT, 'party-dec', ...args], { encoding: 'utf8', env: p.env, timeout: 20000 });
      assert.equal(b.status, 2, args.join(' ')); assert.match(b.stderr, want);
    }
    const help = spawnSync('sh', [SCRIPT, '--help'], { encoding: 'utf8', env: p.env, timeout: 20000 });
    assert.equal(help.status, 0); assert.match(help.stdout, /--dir <tracks folder>/); assert.doesNotMatch(help.stdout, /^import /m, 'help is the header only (second review #532)');
    for (const [args, want] of [[['nope'], /no pin there/], [['../x'], /letters, digits and dashes/], [[], /usage/], [['party-dec', '--bogus'], /unknown option --bogus/]]) {
      const b = spawnSync('sh', [SCRIPT, ...args], { encoding: 'utf8', env: p.env, timeout: 20000 });
      assert.equal(b.status, 2, args.join(' ')); assert.match(b.stderr, want);
    }
  } finally { p.done(); }
});

// 14 Dec: ~/Documents/music, which macOS keeps from the terminal, started the show with 0 tracks and no word.
test('tracks folder the server cannot read: conduct-serve and start-show refuse with the reason and the way out', async () => {
  const eperm = S.tracksDirError('/Users/x/Documents/music', () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); });
  assert.match(eperm, /^cannot read \/Users\/x\/Documents\/music: Operation not permitted: /);
  assert.match(eperm, /Files and Folders/); assert.match(eperm, /a folder outside those, like ~\/cv-shows\/tracks/);
  assert.match(S.tracksDirError('/x', () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); }), /^cannot read \/x: Permission denied: .*Files and Folders/);
  assert.equal(S.tracksDirError('/no/such/folder'), 'cannot read /no/such/folder: no such folder');
  assert.equal(S.tracksDirError(os.tmpdir()), null);
  // conduct-serve itself: --dir or CONDUCTOR_TRACKS it cannot read does not start (never 0 tracks in silence)
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'tracks-dir-')), port = await freePort();
  try {
    const env = { ...process.env }; delete env.CONDUCTOR_TRACKS; delete env.CONDUCTOR_SESSIONS;
    const serve = (args, e = env) => spawnSync(process.execPath, [path.join(ROOT, 'qa/conduct-serve.mjs'), '--port', String(port), '--sessions', path.join(T, 's'), ...args], { encoding: 'utf8', env: e, timeout: 10000 });
    const a = serve(['--dir', path.join(T, 'nope')]);
    assert.equal(a.status, 2, a.stdout); assert.match(a.stderr, /^conductor: cannot read .*nope: no such folder\. Not started$/m);
    const b = serve([], { ...env, CONDUCTOR_TRACKS: path.join(T, 'nope') });
    assert.equal(b.status, 2, b.stdout); assert.match(b.stderr, /cannot read .*nope: no such folder/);
    if (process.getuid && process.getuid() !== 0) {   // root reads a folder with no permissions (the box's container)
      const locked = path.join(T, 'locked'); fs.mkdirSync(locked); fs.chmodSync(locked, 0);
      try {
        const c = serve(['--dir', locked]);
        assert.equal(c.status, 2, c.stdout); assert.match(c.stderr, /cannot read .*locked: Permission denied: .*Files and Folders/);
        const p = fakePin();
        try {
          const r = spawnSync('sh', [SCRIPT, 'party-dec', '--dir', locked, '--dry-run'], { encoding: 'utf8', env: { ...p.env, START_SHOW_PORT: String(port) }, timeout: 20000 });
          assert.equal(r.status, 2, r.stdout); assert.match(r.stderr, /^start-show: --dir cannot read .*locked: Permission denied: /m);
          // a folder inside one it may not read: the reason, not "no such folder" (review #535)
          const r2 = spawnSync('sh', [SCRIPT, 'party-dec', '--dir', path.join(locked, 'music'), '--dry-run'], { encoding: 'utf8', env: { ...p.env, START_SHOW_PORT: String(port) }, timeout: 20000 });
          assert.equal(r2.status, 2, r2.stdout); assert.match(r2.stderr, /^start-show: --dir cannot read .*locked\/music: Permission denied: .*Files and Folders/m);
        } finally { p.done(); }
      } finally { fs.chmodSync(locked, 0o700); }
    }
    const p = fakePin();
    try {
      const r = spawnSync('sh', [SCRIPT, 'party-dec', '--dry-run'], { encoding: 'utf8', env: { ...p.env, START_SHOW_PORT: String(port), CONDUCTOR_TRACKS: path.join(T, 'nope') }, timeout: 20000 });
      assert.equal(r.status, 2, r.stdout); assert.match(r.stderr, /^start-show: cannot read .*nope: no such folder$/m);
    } finally { p.done(); }
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});

// 14 Dec: the user plays line-in (the DJ controller into the audio interface), so the conductor must open with the show's
// query. The input is the rig's: --in, else BEATD_IN (start-beatd.sh's), never pin.json.
test('start-show: --in (or BEATD_IN) opens the conductor with ?clock=line&in=<input>&rec=0; without one it opens /', async () => {
  const p = fakePin();
  try {
    const port = await freePort(), env = { ...p.env, START_SHOW_PORT: String(port) };
    const run = (args, e = env) => spawnSync('sh', [SCRIPT, 'party-dec', ...args, '--dry-run'], { encoding: 'utf8', env: e, timeout: 20000 });
    const a = run(['--in', 'CODEC']);
    assert.equal(a.status, 0, a.stderr);
    assert.match(a.stdout, new RegExp(`start-chrome\\.sh http://localhost:${port}/experiments/clock-conductor\\.html\\?clock=line&in=CODEC&rec=0 http://localhost:${port}/experiments/stage\\.html$`, 'm'));
    assert.match(a.stdout, /^line input: CODEC \(from --in\); beatd on the same, from the show checkout .*sh tools\/start-beatd\.sh --in CODEC; check: .*setup-check\.html\?in=CODEC$/m);
    const b = run([], { ...env, BEATD_IN: 'CODEC' });
    assert.equal(b.status, 0, b.stderr); assert.match(b.stdout, /clock-conductor\.html\?clock=line&in=CODEC&rec=0/); assert.match(b.stdout, /\(from BEATD_IN\)/);
    const c = run(['--in', 'USB AUDIO'], { ...env, BEATD_IN: 'other' });
    assert.match(c.stdout, /in=USB%20AUDIO&rec=0/, '--in wins over BEATD_IN, and the name is encoded');
    assert.match(c.stdout, /sh tools\/start-beatd\.sh --in 'USB AUDIO'; check:/, 'the printed command quotes a name with a space (review #535)');
    const none = run([]);
    assert.match(none.stdout, new RegExp(`start-chrome\\.sh http://localhost:${port}/ http`)); assert.match(none.stdout, /no line input named/);
    for (const [args, e, want] of [[['--in'], env, /--in needs a part of the input's name/], [['--in', '--no-chrome'], env, /--in needs/], [['--in', 'a/b'], env, /--in a\/b: a part of the input's name/], [[], { ...env, BEATD_IN: 'x&clock=y' }, /BEATD_IN x&clock=y: a part/]]) {
      const r = run(args, e);
      assert.equal(r.status, 2, args.join(' ')); assert.match(r.stderr, want);
    }
    // --help comes first: a bad BEATD_IN or a bad option never hides it; each option once (review #535)
    const help = spawnSync('sh', [SCRIPT, '--help', '--in'], { encoding: 'utf8', env: { ...env, BEATD_IN: 'x&y' }, timeout: 20000 });
    assert.equal(help.status, 0, help.stderr); assert.match(help.stdout, /--in <input>/);
    const twice = run(['--in', 'CODEC', '--in', 'other']);
    assert.equal(twice.status, 2); assert.match(twice.stderr, /--in given twice/);
    assert.match(fs.readFileSync(path.join(ROOT, 'tools/start-show.sh'), 'utf8'), /\[--in <input>\]/, 'the .sh header names --in');
  } finally { p.done(); }
});

test('start-show: port taken refuses and says what holds it (the tunnel, a pin, the box, a working copy, another program)', async () => {
  const p = fakePin();
  const serve = async answer => {
    const srv = http.createServer((q, s) => { if (q.url === '/api/pin' && answer) { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify(answer)); } else { s.writeHead(404); s.end(); } });
    await new Promise(r => srv.listen(0, '127.0.0.1', r)); return srv;
  };
  try {
    for (const [answer, want] of [
      [{ pinned: true, ...PIN, name: 'party-nov' }, /pin party-nov holds \d+ \(party-nov, pinned 14 Dec, a1b2c3d\): stop it first/],
      [{ pinned: false, commit: '0123456', label: 'box' }, /the box's conductor holds \d+ \(the tunnel\): close the tunnel/],
      [{ pinned: false, commit: '0123456', label: null }, /a working copy's conductor \(not pinned, 0123456\) holds \d+: stop it; working copies use 8791 and up/],
      [null, /another program holds \d+/],
    ]) {
      const srv = await serve(answer);
      try {
        // async: the fake server answers from this process, which a spawnSync would block
        const r = await runAsync([SCRIPT, 'party-dec', '--no-chrome'], { ...p.env, START_SHOW_PORT: String(srv.address().port) });
        assert.equal(r.status, 2, r.stdout); assert.match(r.stderr, want);
      } finally { await new Promise(r => srv.close(r)); }
    }
    fs.writeFileSync(p.lsof, 'p123\ncssh\nf3\n');   // lsof -F: the tunnel's ssh listens on the port
    const r = spawnSync('sh', [SCRIPT, 'party-dec', '--no-chrome'], { encoding: 'utf8', env: { ...p.env, START_SHOW_PORT: String(await freePort()) }, timeout: 20000 });
    assert.equal(r.status, 2); assert.match(r.stderr, /the tunnel \(ssh\) holds \d+: close the tunnel, then start the show again/);
  } finally { p.done(); }
});

test('start-show: guest mode from a pin serves the pages, the relay and the session log (task 7 item 2); Ctrl-C stops it', async () => {
  const p = fakePin(), port = await freePort(), base = `http://127.0.0.1:${port}`;
  const child = spawn('sh', [SCRIPT, 'party-dec', '--no-chrome'], { env: { ...p.env, START_SHOW_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  const exited = new Promise(r => child.once('exit', code => r(code)));
  try {
    for (let i = 0; i < 100 && !/show: serving/.test(out); i++) await new Promise(r => setTimeout(r, 100));
    assert.match(out, /show: serving party-dec, pinned 14 Dec, a1b2c3d on http:\/\/localhost:\d+/, out);
    assert.match(out, /guest, no tracks/);
    const pin = await (await fetch(`${base}/api/pin`)).json();
    assert.equal(pin.pinned, true); assert.equal(pin.label, 'mac');
    for (const page of ['clock-conductor.html', 'stage.html', 'stage-monitor.html', 'setup-check.html', 'scene.html']) {
      const r = await fetch(`${base}/experiments/${page}`);
      assert.equal(r.status, 200, page); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.match(r.headers.get('set-cookie') || '', /cvrelay=1/, `${page}: the relay cookie`);
    }
    assert.deepEqual(await (await fetch(`${base}/api/tracks`)).json(), []);
    // the pin's own catalogue, the file in its folder (#555)
    const cat = await fetch(`${base}/experiments/scenes.json`);
    assert.equal(cat.status, 200); assert.equal(await cat.text(), CATALOGUE_TEXT);
    // the relay: a page's socket gets its hello
    const hello = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/relay?v=1`), t = setTimeout(() => reject(new Error('no hello')), 5000);
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.type === 'hello') { clearTimeout(t); ws.close(); resolve(m); } };
      ws.onerror = () => reject(new Error('socket failed'));
    });
    assert.equal(hello.ok, true);
    // the session log: kept in the sessions folder outside the pin, read back
    const id = 'conductor-20261214-210000';
    const log = new L.ConductLog({ id, now: () => 1, post: async body => { const r = await fetch(`${base}/log/${id}`, { method: 'POST', body }); if (!r.ok) throw new Error(`HTTP ${r.status}`); } });
    log.add('latency', { outputLatency: 0.02, baseLatency: 0.005, clockLatency: 0.025, visualOffsetMs: 0, analysisDelayMs: 12, sampleRate: 48000 });
    log.add('fix', { id: 1, kind: 'flip', origin: 'key' });
    assert.ok(await log.flush() >= 2);
    assert.equal(await (await fetch(`${base}/log/${id}`)).text(), log.toJsonl());
    assert.ok(fs.existsSync(path.join(p.shows, 'sessions', `${id}.jsonl`)), 'the log is in ~/cv-shows/sessions, beside the pins');
    assert.ok(!fs.existsSync(path.join(p.dir, 'sessions')), 'nothing written into the pin');
    child.kill('SIGINT');
    assert.equal(await exited, 0, out);
  } finally { if (child.exitCode === null) child.kill('SIGKILL'); p.done(); }
});
