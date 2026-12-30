// The stage's server serves a scene's model files (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md stage 0):
// experiments/assets/<scene>/<file>.glb and .json, with the glTF content type, one folder deep and nothing else. Before
// it, ?cake=glb on the stage (and in a pin) got a 404 for ./assets/42/cake.glb and 42's own cake stood in.
// Since 27 Dec also .jpg (52 Falling Leaves' forest and leaf atlas) as image/jpeg, and .webp as image/webp (the storage
// brief, docs/BLENDER_FILES.md, #638); still no other picture type. Since 29 Dec .mp4 as video/mp4 (the Photo Factory's made
// test clip, #515 step 1, docs/PHOTO_FACTORY_SEAMS.md).
//   1. the route on this checkout: the bytes, the type, and what it refuses
//   2. a pin made by tools/pin-set.sh (a temp repo of this checkout's files, CV_SHOWS and HOME in a temp folder: no
//      test reaches ~/cv-shows) carries the folder byte for byte, and the pin's own server serves it
//   3. the proof in a browser: scene.html?s=42-cake-three&cake=glb in a headless Chrome of the test's own (muted,
//      tools/headless-lib.mjs), from this checkout's server and from the pin's, each on a free port of 127.0.0.1: the scene reports model.state 'ready', the file drawn, not the stand-in. Skipped where there is no
//      Chrome (the box's container has only Playwright's shell, which its smoke tests start themselves).
//   node --test qa/runner/test/conduct-serve-assets.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import * as S from '../../conduct-serve.mjs';
import { DEFAULT_CHROME, launchChrome } from '../../../tools/headless-lib.mjs';
// its Chrome is killed past this and the test fails with its name, never hangs the suite (#707); 3x its time alone, 180 s at least
const CHROME_LIMIT_MS = 180e3;

const REPO = S.REPO, GLB = path.join(REPO, 'experiments/assets/42/cake.glb');
// a free port on 127.0.0.1 (as start-show.test.mjs's), never the show's (8790) or the phones' preview port (8801)
const NEVER = new Set([8790, 8801]);
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
async function testPort() { for (;;) { const p = await freePort(); if (!NEVER.has(p)) return p; } }
const ENV_ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...ENV_ID } });
const unlock = d => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) unlock(path.join(d, e.name)); fs.chmodSync(d, 0o755); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function withHandler(opts, fn) {
  const srv = http.createServer(S.createHandler(opts));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try { await fn(`http://127.0.0.1:${srv.address().port}`); } finally { srv.closeAllConnections(); await new Promise(r => srv.close(r)); }
}

/** a pin of this checkout's files (as they are now, the server's change among them) made by tools/pin-set.sh in a temp
 *  repo with its own origin: { T, dir, done } */
let pinMade = null;
function makePin() {
  if (pinMade) { assert.ok(pinMade.ok, 'the pin was not made (an earlier test failed making it)'); return pinMade; }
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pin-assets-'))), origin = path.join(T, 'origin.git'), work = path.join(T, 'work');
  const shows = path.join(T, 'shows');
  // the clean-up is known before anything can fail, so test.after removes T whatever step throws
  pinMade = { T, dir: path.join(shows, 'assets-test'), done: () => { unlock(shows); fs.rmSync(T, { recursive: true, force: true }); }, ok: false };
  git(T, 'init', '-q', '--bare', '-b', 'main', origin);
  git(T, 'clone', '-q', origin, work);
  git(work, 'checkout', '-q', '-b', 'main');
  // the pages, the tools, and the stage server with what it imports; the tests and the QA data are not a pin's concern
  const files = git(REPO, 'ls-files', '--cached', '--others', '--exclude-standard', 'experiments', 'tools', 'qa/*.mjs', 'qa/*.json', 'qa/runner/*.mjs')
    .split('\n').filter(f => f && fs.existsSync(path.join(REPO, f)));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true }); fs.copyFileSync(path.join(REPO, f), path.join(work, f)); }
  git(work, 'add', '-A'); git(work, 'commit', '-q', '-m', 'pin source'); git(work, 'push', '-q', 'origin', 'main');
  const r = spawnSync('sh', [path.join(work, 'tools/pin-set.sh'), 'show', 'assets-test'], { cwd: work, encoding: 'utf8',
    env: { ...process.env, ...ENV_ID, CV_SHOWS: shows, HOME: path.join(T, 'home') } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  pinMade.ok = true;
  return pinMade;
}
test.after(() => { if (pinMade) { pinMade.done(); pinMade = null; } });

test('conduct-serve assets: experiments/assets/<scene>/ .glb (model/gltf-binary) and .json, byte for byte; nothing deeper, no way out, no other type', async t => {
  assert.ok(fs.existsSync(GLB), 'the cake file is in the repo');
  const sessions = fs.mkdtempSync(path.join(os.tmpdir(), 'assets-s-'));
  t.after(() => fs.rmSync(sessions, { recursive: true, force: true }));
  await withHandler({ tracksDir: null, sessionsDir: sessions, repo: REPO }, async base => {
    const r = await fetch(`${base}/experiments/assets/42/cake.glb`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'model/gltf-binary');
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(fs.readFileSync(GLB)), 'the same bytes');
    const head = await fetch(`${base}/experiments/assets/42/cake.glb`, { method: 'HEAD' });
    assert.equal(head.status, 200); assert.equal(+head.headers.get('content-length'), fs.statSync(GLB).size);
    const j = await fetch(`${base}/experiments/assets/42/cake.json`);
    assert.equal(j.status, 200); assert.match(j.headers.get('content-type'), /application\/json/); await j.json();
    for (const p of ['/experiments/assets/cake.glb', '/experiments/assets/42/x/cake.glb', '/experiments/assets/..%2Fvendor/three.core.js',
      '/experiments/assets/42/%2e%2e', '/experiments/assets/42/..%2F..%2F..%2Fqa%2Fcorpus.json', '/experiments/assets/42/cake.py',
      '/experiments/assets/42/missing.glb', '/experiments/assets/Big/cake.glb', '/experiments/cake.glb'])
      assert.equal((await fetch(`${base}${p}`)).status, 404, p);
  });
});

test('conduct-serve assets: a scene\'s .jpg (52 Falling Leaves) as image/jpeg and .webp as image/webp, byte for byte; .png, .jpeg and a deeper .jpg are refused', async t => {
  // a repo of the test's own: the route reads only experiments/assets/<dir>/<file> under the repo it is given
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'assets-jpg-')), dir = path.join(T, 'experiments/assets/52');
  t.after(() => fs.rmSync(T, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'x'), { recursive: true });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  const webp = Buffer.from('RIFF\x1a\x00\x00\x00WEBPVP8L\x0d\x00\x00\x00\x2f\x00\x00\x00\x10\x07\x10\x11\x11\x88\x88\xfe\x07\x00', 'latin1');
  for (const f of ['forest.jpg', 'forest.png', 'forest.jpeg', 'x/forest.jpg']) fs.writeFileSync(path.join(dir, f), jpg);
  fs.writeFileSync(path.join(dir, 'leaves.webp'), webp);
  // symlinks (review 1 of #640): a link to a file outside, a link to a file beside it, a linked scene folder: all 404
  const outside = path.join(path.dirname(path.dirname(dir)), 'secret.jpg'); fs.writeFileSync(outside, jpg);
  fs.symlinkSync(outside, path.join(dir, 'link-out.jpg')); fs.symlinkSync(path.join(dir, 'forest.jpg'), path.join(dir, 'link-in.jpg'));
  fs.symlinkSync(dir, path.join(path.dirname(dir), '53'));
  await withHandler({ tracksDir: null, sessionsDir: path.join(T, 'sessions'), repo: T }, async base => {
    const r = await fetch(`${base}/experiments/assets/52/forest.jpg`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/jpeg');
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(jpg), 'the same bytes');
    const w = await fetch(`${base}/experiments/assets/52/leaves.webp`);
    assert.equal(w.status, 200);
    assert.equal(w.headers.get('content-type'), 'image/webp');
    assert.ok(Buffer.from(await w.arrayBuffer()).equals(webp), 'the same bytes (webp)');
    for (const p of ['/experiments/assets/52/link-out.jpg', '/experiments/assets/52/link-in.jpg', '/experiments/assets/53/forest.jpg', '/experiments/assets/52/forest.png', '/experiments/assets/52/forest.jpeg', '/experiments/assets/52/x/forest.jpg', '/experiments/assets/52/missing.jpg', '/experiments/assets/52/..%2F52%2Fforest.jpg'])
      assert.equal((await fetch(`${base}${p}`)).status, 404, p);
  });
});

test('conduct-serve assets: the Photo Factory\'s made clip (.mp4) as video/mp4, byte for byte and by range; .mov and a deeper .mp4 are refused', async t => {
  const CLIP = path.join(REPO, 'experiments/assets/photo-factory/clip.mp4');
  assert.ok(fs.existsSync(CLIP), 'the made clip is in the repo');
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'assets-mp4-')), dir = path.join(T, 'experiments/assets/photo-factory');
  t.after(() => fs.rmSync(T, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'x'), { recursive: true });
  const bytes = fs.readFileSync(CLIP);
  for (const f of ['clip.mp4', 'clip.mov', 'x/clip.mp4']) fs.writeFileSync(path.join(dir, f), bytes);
  await withHandler({ tracksDir: null, sessionsDir: path.join(T, 'sessions'), repo: T }, async base => {
    const r = await fetch(`${base}/experiments/assets/photo-factory/clip.mp4`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'video/mp4');
    assert.equal(r.headers.get('accept-ranges'), 'bytes');
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(bytes), 'the same bytes');
    // a <video> reads by ranges: the first 100 bytes, then the tail
    const a = await fetch(`${base}/experiments/assets/photo-factory/clip.mp4`, { headers: { range: 'bytes=0-99' } });
    assert.equal(a.status, 206); assert.equal(a.headers.get('content-type'), 'video/mp4');
    assert.ok(Buffer.from(await a.arrayBuffer()).equals(bytes.subarray(0, 100)));
    const z = await fetch(`${base}/experiments/assets/photo-factory/clip.mp4`, { headers: { range: 'bytes=-50' } });
    assert.equal(z.status, 206); assert.ok(Buffer.from(await z.arrayBuffer()).equals(bytes.subarray(bytes.length - 50)));
    for (const p of ['/experiments/assets/photo-factory/clip.mov', '/experiments/assets/photo-factory/x/clip.mp4', '/experiments/assets/photo-factory/missing.mp4'])
      assert.equal((await fetch(`${base}${p}`)).status, 404, p);
  });
});

test('conduct-serve assets: a pin made by tools/pin-set.sh carries experiments/assets/ byte for byte, and its own server serves the file', async () => {
  const pin = makePin();
  const inPin = path.join(pin.dir, 'experiments/assets/42/cake.glb');
  assert.ok(fs.existsSync(inPin), 'the pin has the folder');
  assert.ok(fs.readFileSync(inPin).equals(fs.readFileSync(GLB)), 'the same bytes');
  // the pin's own server module, as tools/start-show.sh runs it (its pin.json read, its catalogue from its folder)
  const P = await import(path.join(pin.dir, 'qa/conduct-serve.mjs'));
  const { pin: info, error } = P.readPin(pin.dir);
  assert.equal(error, undefined); assert.equal(info.name, 'assets-test');
  const cat = P.loadCatalogue({ repo: pin.dir, pinned: true });
  assert.equal(cat.error, undefined);
  await withHandler({ tracksDir: null, sessionsDir: path.join(pin.T, 'sessions'), repo: pin.dir, pin: info, catalogueText: cat.text }, async base => {
    const r = await fetch(`${base}/experiments/assets/42/cake.glb`);
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'model/gltf-binary');
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(fs.readFileSync(GLB)));
  });
});

/** the stage server as tools/start-show.sh starts it (guest: no tracks), from a checkout or a pin, on 127.0.0.1:port.
 *  Every child is killed on every exit path: stop(), the test's finally, and the process's 'exit' (a failed assert,
 *  a Chrome that does not start: launchChrome exits the process) */
const children = new Set();
const killAll = () => { for (const c of children) if (c.exitCode === null && c.signalCode === null) try { c.kill('SIGKILL'); } catch { /* gone */ } };
// a signal exits through process.exit, so the 'exit' handler runs (as tools/headless-lib.mjs does); it also removes
// the pin's temp repo, which test.after does not reach when launchChrome exits the process
process.on('exit', () => { killAll(); if (pinMade) try { pinMade.done(); pinMade = null; } catch { /* already gone */ } });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));
async function startServer(root, port, T) {
  const sessions = fs.mkdtempSync(path.join(T, 'sessions-'));
  const child = spawn(process.execPath, [path.join(root, 'qa/conduct-serve.mjs'), '--guest', '--sessions', sessions, '--sets', path.join(T, `sets-${port}`), '--host', '127.0.0.1', '--port', String(port)],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  const gone = () => child.exitCode !== null || child.signalCode !== null;
  const stop = () => new Promise(r => { if (gone()) { children.delete(child); return r(); } child.once('exit', () => { children.delete(child); r(); }); child.kill('SIGTERM'); });
  let out = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 100 && !/conductor on http/.test(out) && !gone(); i++) await sleep(100);
  if (!/conductor on http/.test(out)) { await stop(); assert.fail(`the server on ${port} did not start: ${out}`); }
  return { stop };
}

const hasChrome = fs.existsSync(DEFAULT_CHROME);
test('conduct-serve assets: ?cake=glb draws the file on the stage server and from a pin (headless Chrome)', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async () => {
  const pin = makePin();
  const servers = [];
  let chrome = null;
  try {
    // one at a time, so a second start that fails still leaves the first in the list the finally stops
    const devPort = await testPort();
    servers.push(await startServer(REPO, devPort, pin.T));
    const pinPort = await testPort();
    servers.push(await startServer(pin.dir, pinPort, pin.T));
    chrome = await launchChrome({ prefix: 'assets-test-', name: 'conduct-serve-assets.test.mjs', limitMs: CHROME_LIMIT_MS });
    for (const [label, port] of [['working copy', devPort], ['pin', pinPort]]) {
      const page = await chrome.openPage({ url: `http://127.0.0.1:${port}/experiments/scene.html?s=42-cake-three&cake=glb&clock=metronome&audio=clock` });
      try {
        let model = null;
        for (let i = 0; i < 300; i++) {
          // a page not ready yet reads null; a Chrome past its limit (or gone) fails the test at once, with this file's name
          model = await page.evaluate(`(window.__qa && window.__qa.cake && window.__qa.cake.model) || null`).catch(e => { if (chrome.failed) throw chrome.failed; return null; });
          if (model && (model.state === 'ready' || model.state === 'stand-in')) break;
          await sleep(100);
        }
        assert.equal(model && model.state, 'ready', `${label}: the file is drawn, not the stand-in (${JSON.stringify(model)})`);
        assert.equal(model.error, null, label);
      } finally { await page.close(); }
    }
  } finally {
    try { if (chrome) await chrome.close(); } finally { for (const s of servers) await s.stop(); }
  }
});
