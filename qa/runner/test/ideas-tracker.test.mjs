// "My visuals", the friend's tracking page (docs/ideas-workspace/TRACKER_BRIEF.md, pull request 1): the parts in
// tools/ideas-tracker/lib.mjs, and the server over HTTP on 127.0.0.1 with a temp data folder. One test for each refusal
// in the brief's "Who can open it"; a picture and a video kept over a restart; a fresh run leaves its checkout's git
// status clean. The click test is ideas-tracker-click.test.mjs (box) and tools/ideas-tracker/click-checks.mjs (Mac).
//   node --test qa/runner/test/ideas-tracker.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as L from '../../../tools/ideas-tracker/lib.mjs';
import { startServer } from '../../../tools/ideas-tracker/server.mjs';
import { makePng } from '../../../tools/ideas-tracker/click-checks.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = (p = 'ideas-') => fs.mkdtempSync(path.join(os.tmpdir(), p));

// sample first bytes of each kind
const B = {
  jpg: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(80)]),
  png: makePng(8, 8, [1, 2, 3]),
  gif: Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(80)]),
  webp: Buffer.concat([Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'latin1'), Buffer.alloc(80)]),
  mp4: Buffer.concat([Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex'), Buffer.alloc(80)]),
  mov: Buffer.concat([Buffer.from('0000001466747970717420200000000071742020', 'hex'), Buffer.alloc(80)]),
  webm: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84]), Buffer.from('webm'), Buffer.alloc(80)]),
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'.padEnd(100)),
  html: Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>'.padEnd(100)),
  heic: Buffer.concat([Buffer.from('000000186674797068656963000000006d696631', 'hex'), Buffer.alloc(80)]),
  m4a: Buffer.concat([Buffer.from('00000018667479704d344120000000004d344120', 'hex'), Buffer.alloc(80)]),
  mkv: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x88]), Buffer.from('matroska'), Buffer.alloc(80)]),
};

test('sniff: each allowed kind by its first bytes; SVG, HTML, HEIC, audio-only MP4 and Matroska refused', () => {
  for (const [k, ext, kind] of [['jpg', 'jpg', 'image'], ['png', 'png', 'image'], ['gif', 'gif', 'image'], ['webp', 'webp', 'image'], ['mp4', 'mp4', 'video'], ['mov', 'mov', 'video'], ['webm', 'webm', 'video']]) assert.deepEqual(L.sniff(B[k]), { ext, kind }, k);
  for (const k of ['svg', 'html', 'heic', 'm4a', 'mkv']) assert.equal(L.sniff(B[k]), null, k);
  assert.equal(L.sniff(Buffer.alloc(3)), null);
});

test('ids and file names: only the server\'s own patterns; no path parts', () => {
  assert.ok(L.isId(L.newId()));
  for (const s of ['', '..', '../x', 'v/../x', 'vABCDEFG', 'v1234', 'trash', 'v123456/..', null, 7]) assert.equal(L.isId(s), false, String(s));
  assert.ok(L.isFileName(L.newFileName('ref', 'png')));
  for (const s of ['config.json', '../config.json', 'ref-0123456789abcdef.svg', 'ref-0123456789abcdef.html', 'ref-0123456789abcdef.png/..', '.up-0123456789abcdef']) assert.equal(L.isFileName(s), false, s);
  assert.throws(() => L.visualDir('/d', '../x'), { status: 404 });
});

test('text: kept as typed, at most 4,000 characters', () => {
  assert.equal(L.cleanText('<b>hi</b>'), '<b>hi</b>');
  assert.equal(L.cleanText('é'.repeat(4000)).length, 4000);
  assert.throws(() => L.cleanText('x'.repeat(4001)), { status: 413 });
  assert.throws(() => L.cleanText({}), { status: 400 });
  assert.throws(() => L.cleanText('  ', { required: true }), { status: 400 });
});

test('config: the first start writes two long different keys and 127.0.0.1; bad addresses, ports and names refused', () => {
  const d = tmp();
  try {
    const { config, created } = L.loadConfig(d);
    assert.equal(created, true);
    assert.equal(config.address, '127.0.0.1');
    assert.equal(config.port, L.DEFAULT_PORT);
    assert.ok(config.keys.friend.length >= 40 && config.keys.user.length >= 40 && config.keys.friend !== config.keys.user);
    assert.equal(fs.statSync(path.join(d, 'config.json')).mode & 0o077, 0, 'config.json readable by its owner only');
    assert.equal(L.loadConfig(d).created, false, 'the second start keeps the keys');
    assert.equal(L.loadConfig(d).config.keys.friend, config.keys.friend);
    const ok = { ...config, terminal: 'ideas-builder' };
    assert.doesNotThrow(() => L.checkConfig(ok));
    for (const bad of [{ address: '0.0.0.0' }, { address: '::' }, { address: '' }, { address: '::0' }, { address: '0:0:0:0:0:0:0:0' }, { address: '0' }, { address: '0.0' },
      { address: '0000::0000' }, { address: '::ffff:0.0.0.0' }, { address: '[::]' }, { address: 'localhost' }, { address: 7 }, { port: L.SHOW_PORT }, { port: L.PHONE_PORTS[0] }, { port: L.PHONE_PORTS[1] }, { port: 80 }, { port: 1.5 },
      { keys: { friend: 'short', user: config.keys.user } }, { keys: { friend: config.keys.user, user: config.keys.user } }, { terminal: 'Bad Name' }, { terminal: 'x'.repeat(33) }, { userName: 7 }])
      assert.throws(() => L.checkConfig({ ...ok, ...bad }), { status: 500 }, JSON.stringify(bad));
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('startServer: its address and port obey the config\'s rules too; nothing listens on a refused one', async () => {
  const d = tmp();
  try {
    // the error is the config's own, before any listen: a server that starts anyway is closed at once, and the ports
    // tried are harmless ones (never the show's or a phone clone's, even if this check regressed)
    const refusal = async opts => { let s; try { s = await startServer({ dataDir: d, ...opts }); } catch (e) { return e.message; } await s.close(); return 'started'; };
    for (const address of ['::0', '0:0:0:0:0:0:0:0', '0', '0.0.0.0', '::']) assert.match(await refusal({ address, port: 0 }), /^config\.json: address/, address);
    assert.match(await refusal({ address: '127.0.0.1', port: 1000 }), /^config\.json: port/);
    assert.match(await refusal({ address: '127.0.0.1', port: 1.5 }), /^config\.json: port/);
    const s = await startServer({ dataDir: d, address: '127.0.0.1', port: 0 });
    assert.match(s.base, /^http:\/\/127\.0\.0\.1:\d+$/);
    await s.close();
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('writeAtomic writes every byte when the system writes fewer than asked (a short write)', () => {
  // review #665 round 2: a disk that writes it in one go proves nothing, so writeSync is made short here (at most
  // 1000 bytes a call); a single writeSync call keeps only the first 1000 bytes
  const d = tmp(), real = fs.writeSync;
  fs.writeSync = (fd, buf, off = 0, len, pos) => {
    const b = typeof buf === 'string' ? Buffer.from(buf) : buf;
    return real(fd, b, off, Math.min(len ?? b.length - off, 1000), pos);
  };
  try {
    const f = path.join(d, 'big'), data = Buffer.alloc(250_007, 7);
    data.write('the end', data.length - 7);
    L.writeAtomic(f, data);
    L.writeJson(path.join(d, 'v.json'), { text: 'x'.repeat(5000) });
    fs.writeSync = real;
    assert.ok(fs.readFileSync(f).equals(data), `wrote ${fs.statSync(f).size} of ${data.length} bytes`);
    assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'v.json'), 'utf8')).text.length, 5000);
  } finally { fs.writeSync = real; fs.rmSync(d, { recursive: true, force: true }); }
});

test('usedBytes: a file that vanishes between the listing and its size is skipped, not an error', () => {
  const d = tmp(), real = fs.statSync;
  try {
    fs.mkdirSync(path.join(d, 'visuals', 'vaaaaaaa', 'refs'), { recursive: true });
    fs.writeFileSync(path.join(d, 'visuals', 'vaaaaaaa', 'refs', 'a'), Buffer.alloc(100));
    fs.writeFileSync(path.join(d, 'visuals', 'vaaaaaaa', 'refs', '.up-gone'), Buffer.alloc(50));
    // as a rename or a removal lands between readdir and stat
    fs.statSync = (p, ...a) => { if (String(p).endsWith('.up-gone')) { const e = new Error('ENOENT: gone'); e.code = 'ENOENT'; throw e; } return real(p, ...a); };
    assert.equal(L.usedBytes(d), 100);
  } finally { fs.statSync = real; fs.rmSync(d, { recursive: true, force: true }); }
});

test('the data folder is refused inside a git checkout', () => {
  assert.throws(() => L.loadConfig(path.join(REPO, 'out', 'ideas-data-test')), /inside a git checkout/);
  assert.equal(fs.existsSync(path.join(REPO, 'out', 'ideas-data-test')), false, 'nothing made there');
});

test('writes go to a temp file and a rename: a failed write leaves the old file whole and no temp file', () => {
  const d = tmp();
  try {
    const f = path.join(d, 'visual.json');
    L.writeJson(f, { a: 1 });
    assert.throws(() => L.writeAtomic(f, 12345));   // not a string or a buffer: the write throws before the rename
    assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { a: 1 });
    assert.deepEqual(fs.readdirSync(d), ['visual.json']);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

// ---- over HTTP ----
// http.request, so the Host header can be set (fetch never lets a caller choose it)
function req(base, method, p, { headers = {}, body = null, chunked = false } = {}) {
  const u = new URL(base);   // the path goes as written (a //host path must reach the server, not another host)
  return new Promise((resolve, reject) => {
    const r = http.request({ host: u.hostname, port: u.port, method, path: p, headers: { ...(body && !chunked ? { 'content-length': Buffer.byteLength(body) } : {}), ...headers } }, res => {
      const cs = []; res.on('data', c => cs.push(c)); res.on('end', () => { const b = Buffer.concat(cs); let j = null; try { j = JSON.parse(b); } catch {} resolve({ status: res.statusCode, headers: res.headers, body: b, json: j }); });
    });
    r.on('error', reject);
    if (body && chunked) { const n = 1024; for (let i = 0; i < body.length; i += n) r.write(body.subarray(i, i + n)); r.end(); } else r.end(body);
  });
}
async function server(t, opts = {}) {
  const dataDir = opts.dataDir || tmp();
  if (!opts.dataDir) t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const s = await startServer({ dataDir, address: '127.0.0.1', port: 0, limits: opts.limits });
  t.after(() => s.close());
  const ck = r => `ik=${s.config.keys[r]}`;
  const as = (role, method, p, o = {}) => req(s.base, method, p, { ...o, headers: { cookie: ck(role), ...(method === 'POST' ? { origin: s.base } : {}), ...(o.headers || {}) } });
  const create = async () => (await as('friend', 'POST', '/api/visuals', { body: '{}' })).json.visual;
  return { s, dataDir, ck, as, create };
}
// wait for a condition, polling; false after ms (no fixed sleep: TEAMS.md "fix the waiting, not the deadline")
async function waitFor(f, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await f()) return true; await new Promise(r => setImmediate(r)); }
  return !!(await f());
}
const nothingHalfSaved = dataDir => {
  const all = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : all.push(e.name); } };
  walk(dataDir);
  return all.filter(n => /\.tmp-|^\.up-/.test(n));
};

test('a malformed request target answers 400 before anything else, never 500', async t => {
  const { s, ck } = await server(t);
  const u = new URL(s.base);
  for (const target of ['//[', '//a:99999/', 'http://[::1', '//['.padEnd(8, '[')]) {
    for (const cookie of ['', `Cookie: ${ck('friend')}\r\n`]) {
      const raw = await new Promise((resolve, reject) => {
        const c = net.connect(+u.port, u.hostname, () => c.end(`GET ${target} HTTP/1.1\r\nHost: ${u.host}\r\n${cookie}Connection: close\r\n\r\n`));
        let out = ''; c.on('data', d => { out += d; }); c.on('end', () => resolve(out)); c.on('error', reject);
      });
      const status = +(/^HTTP\/1\.1 (\d+)/.exec(raw) || [])[1];
      // Node's parser may refuse some targets itself (400 from it); none may reach the handler's 500
      assert.equal(status, 400, `${target} ${cookie ? 'with' : 'without'} the cookie: ${raw.split('\r\n')[0]}`);
    }
  }
  assert.equal((await req(s.base, 'GET', '/api/state', { headers: { cookie: ck('user') } })).status, 200, 'still serving');
});

test('without the cookie every route answers 403, files included; the 403 page says to open the long link once', async t => {
  const { s, as, create } = await server(t);
  const v = await create();
  const up = await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: B.png });
  const fileUrl = `/files/${v.id}/refs/${up.json.visual.refs[0].file}`;
  for (const [m, p] of [['GET', '/'], ['GET', '/page.js'], ['GET', '/api/state'], ['GET', fileUrl], ['HEAD', fileUrl], ['GET', '/nothing'], ['POST', '/api/visuals'], ['POST', `/api/visuals/${v.id}/say`]]) {
    const r = await req(s.base, m, p, { headers: { origin: s.base }, body: m === 'POST' ? '{}' : null });
    assert.equal(r.status, 403, `${m} ${p}`);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    if (m !== 'HEAD') assert.match(r.body.toString(), /Open the long link you were given, once/);
  }
  const bad = await req(s.base, 'GET', '/', { headers: { cookie: 'ik=not-a-key' } });
  assert.equal(bad.status, 403, 'a wrong cookie');
});

test('a key in the address sets an HttpOnly SameSite=Lax cookie and leaves the address; a wrong key is 403', async t => {
  const { s } = await server(t);
  for (const r of L.ROLES) {
    const res = await req(s.base, 'GET', `/?k=${s.config.keys[r]}`);
    assert.equal(res.status, 303);
    assert.equal(res.headers.location, '/');
    const c = res.headers['set-cookie'][0];
    assert.match(c, /^ik=[^;]+; HttpOnly; SameSite=Lax; Path=\//);
    const page = await req(s.base, 'GET', '/', { headers: { cookie: c.split(';')[0] } });
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /^text\/html/);
    const st = await req(s.base, 'GET', '/api/state', { headers: { cookie: c.split(';')[0] } });
    assert.equal(st.json.role, r);
  }
  // the redirect is always to '/': a //host path never sends the browser off the site (review #665)
  for (const p of [`/x/..//evil.example/?k=${s.config.keys.friend}`, `//evil.example/?k=${s.config.keys.friend}`, `/api/state?k=${s.config.keys.user}`]) {
    const res = await req(s.base, 'GET', p);
    assert.equal(res.status, 303, p);
    assert.equal(res.headers.location, '/', p);
  }
  for (const k of ['wrong', '', s.config.keys.friend.slice(0, -1)]) assert.equal((await req(s.base, 'GET', `/?k=${encodeURIComponent(k)}`)).status, 403, `key ${JSON.stringify(k)}`);
  assert.equal((await req(s.base, 'POST', `/?k=${s.config.keys.friend}`, { headers: { origin: s.base }, body: '{}' })).status, 403, 'a key only on a GET');
});

// every file under the data folder: its path, size, time and hash
function snapshot(dir) {
  const out = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { const st = fs.statSync(p); out.push(`${path.relative(dir, p)} ${st.size} ${st.mtimeMs} ${crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')}`); } } };
  walk(dir);
  return out;
}
test('no GET or HEAD changes anything in the data folder (the cookie is the only thing a GET sets): every route, every role', async t => {
  // the user, 28 Dec: the cookie is Lax, so a GET from another site carries it; then no GET may write
  const { s, as, dataDir, create } = await server(t);
  const v = await create();
  const f = (await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: B.png })).json.visual.refs[0].file;
  await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'build', text: 'Lanterns' }) });
  const before = snapshot(dataDir);
  const q = '?do=build&text=x&tools=3d&note=x';
  const routes = ['/', '/page.js', '/api/state', `/files/${v.id}/refs/${f}`, '/nothing', '/api/visuals', `/api/visuals/${v.id}/say${q}`, `/api/visuals/${v.id}/user?do=scene`,
    `/api/visuals/${v.id}/tools${q}`, `/api/visuals/${v.id}/refs`, `/api/visuals/${v.id}/refs/${f}/note${q}`, `/api/visuals/${v.id}/refs/${f}/remove`, `/api/visuals${q}`];
  for (const role of ['friend', 'user']) for (const m of ['GET', 'HEAD']) for (const p of routes) {
    const r = await as(role, m, p, { headers: { origin: s.base, range: 'bytes=0-3' } });
    assert.ok([200, 206, 404].includes(r.status), `${role} ${m} ${p}: ${r.status}`);
  }
  for (const p of routes) assert.equal((await req(s.base, 'GET', p)).status, 403, `no cookie: ${p}`);
  for (const r of ['friend', 'user']) assert.equal((await req(s.base, 'GET', `/api/visuals/${v.id}/say?k=${s.config.keys[r]}`)).status, 303, 'the key link sets the cookie and nothing else');
  assert.deepEqual(snapshot(dataDir), before);
});

test('a wrong Host is refused on every request; a write with a wrong or no Origin is refused and writes nothing', async t => {
  const { s, as, dataDir, create } = await server(t);
  assert.equal((await as('friend', 'GET', '/api/state', { headers: { host: 'evil.example:80' } })).status, 403);
  assert.equal((await as('friend', 'GET', '/', { headers: { host: `localhost:${new URL(s.base).port}` } })).status, 403, 'another name for the same address');
  const v = await create();
  for (const origin of ['http://evil.example', 'null', `http://localhost:${new URL(s.base).port}`, undefined]) {
    const headers = { cookie: `ik=${s.config.keys.friend}` }; if (origin) headers.origin = origin;
    const r = await req(s.base, 'POST', `/api/visuals/${v.id}/say`, { headers, body: JSON.stringify({ do: 'build', text: 'x' }) });
    assert.equal(r.status, 403, `origin ${origin}`);
  }
  assert.equal(L.readVisual(dataDir, v.id).requests.length, 0);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { headers: { host: 'evil.example' }, body: JSON.stringify({ do: 'build', text: 'x' }) })).status, 403);
});

test('uploads: SVG, HTML and a file renamed to .png are refused by their first bytes; each kind allowed is taken; answers carry nosniff', async t => {
  const { as, dataDir, create } = await server(t);
  const v = await create();
  for (const k of ['svg', 'html', 'heic']) {
    const r = await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: B[k], headers: { 'content-type': 'image/png', 'x-file-name': 'photo.png' } });
    assert.equal(r.status, 415, k);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  }
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'visuals', v.id, 'refs')), [], 'nothing kept of a refused file');
  for (const k of ['jpg', 'png', 'gif', 'webp', 'mp4', 'mov', 'webm']) assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: B[k] })).status, 200, k);
  const refs = L.readVisual(dataDir, v.id).refs;
  assert.deepEqual(refs.map(r => r.file.split('.').pop()), ['jpg', 'png', 'gif', 'webp', 'mp4', 'mov', 'webm']);
  for (const r of refs) {
    assert.ok(L.isFileName(r.file), 'the server made the name');
    const f = await as('user', 'GET', `/files/${v.id}/refs/${r.file}`);
    assert.equal(f.status, 200);
    assert.equal(f.headers['x-content-type-options'], 'nosniff');
    assert.equal(f.headers['content-type'], L.TYPES[r.file.split('.').pop()]);
  }
  assert.deepEqual(nothingHalfSaved(dataDir), []);
});

test('uploads: a refused kind is answered after its first chunk, before the rest is sent, and never reaches the disk', async t => {
  const { s, dataDir, create } = await server(t);
  const v = await create();
  const u = new URL(s.base);
  const res = await new Promise((resolve, reject) => {
    const r = http.request({ host: u.hostname, port: u.port, method: 'POST', path: `/api/visuals/${v.id}/refs`, headers: { cookie: `ik=${s.config.keys.friend}`, origin: s.base } }, resolve);
    r.on('error', reject);
    r.write(B.svg);   // the first chunk only: the request stays open
    t.after(() => r.destroy());
  });
  assert.equal(res.statusCode, 415);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'visuals', v.id, 'refs')), [], 'not even a temp file');
});

test('uploads: the size of a file and the space in all are limits (small here), and nothing is half saved', async t => {
  const { as, dataDir, create } = await server(t, { limits: { fileMax: 2000, totalMax: 5000 } });
  const v = await create();
  const big = Buffer.concat([B.png, Buffer.alloc(2100)]);
  const r1 = await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: big });
  assert.equal(r1.status, 413, 'over the file limit, told by its length');
  // without a length (chunked): stopped while reading; the answer is 413 or the connection is cut
  const r2 = await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: big, chunked: true }).catch(e => ({ status: 'cut', e }));
  assert.ok(r2.status === 413 || r2.status === 'cut', `chunked: ${r2.status}`);
  const ok = Buffer.concat([B.png, Buffer.alloc(1500 - B.png.length)]);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: ok })).status, 200);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: ok })).status, 200);
  const r3 = await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: ok });
  assert.equal(r3.status, 413, 'over the space in all');
  assert.match(r3.json.error, /space for files is full/);
  assert.equal(L.readVisual(dataDir, v.id).refs.length, 2);
  assert.ok(await waitFor(() => nothingHalfSaved(dataDir).length === 0), `a temp file is left: ${nothingHalfSaved(dataDir)}`);
});

test('uploads: a large upload refused just after its first bytes leaves no temp file (the open in flight)', async t => {
  const { s, dataDir, create } = await server(t, { limits: { fileMax: 4000, totalMax: 1e9 } });
  const v = await create();
  const u = new URL(s.base), head = B.png.subarray(0, 64), big = Buffer.alloc(8000);
  // review #665 round 2: a valid first chunk starts the temp file's open; the next chunk is over the limit before the
  // open lands. 200 tries: a race on the old code (it left files in every run of 200 tried).
  for (let i = 0; i < 200; i++) {
    await new Promise(resolve => {
      const r = http.request({ host: u.hostname, port: u.port, method: 'POST', path: `/api/visuals/${v.id}/refs`, headers: { cookie: `ik=${s.config.keys.friend}`, origin: s.base } }, res => { res.resume(); res.on('end', resolve); res.on('error', resolve); });
      r.on('error', resolve);
      r.write(head); r.end(big);   // two chunked frames in one write: two body chunks in one read on the server
    });
  }
  const left = () => fs.readdirSync(path.join(dataDir, 'visuals', v.id, 'refs'));
  assert.ok(await waitFor(() => left().length === 0, 3000), `left behind: ${left().join(', ')}`);
});

test('uploads: an error opening the temp file (no space, no permission, too many files) refuses that upload; the server goes on', async t => {
  const { as, dataDir, create } = await server(t);
  const v = await create();
  const real = fs.openSync;
  t.after(() => { fs.openSync = real; });
  for (const code of ['ENOSPC', 'EACCES', 'EMFILE']) {
    // review #665 round 3: thrown inside the request's data handler, this exited the server
    fs.openSync = (p, ...a) => { if (path.basename(String(p)).startsWith('.up-')) { const e = new Error(`${code}: injected`); e.code = code; throw e; } return real(p, ...a); };
    const r = await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: B.png }).catch(e => ({ status: 'cut', e }));
    fs.openSync = real;
    assert.ok(r.status >= 500 && r.status < 600, `${code}: refused (${r.status})`);
    if (code === 'ENOSPC') assert.match(r.json.error, /no room/);
    assert.equal((await as('user', 'GET', '/api/state')).status, 200, `${code}: the server still answers`);
  }
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'visuals', v.id, 'refs')), []);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: B.png })).status, 200, 'the next upload works');
});

test('uploads: a removed file still counts toward the space in all until the bin is emptied', async t => {
  const { as, create } = await server(t, { limits: { fileMax: 2000, totalMax: 4000 } });
  const v = await create();
  const ok = Buffer.concat([B.png, Buffer.alloc(1500 - B.png.length)]);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: ok })).status, 200);
  const f = (await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: ok })).json.visual.refs[1].file;
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs/${f}/remove`, { body: '{}' })).status, 200);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: ok })).status, 413, 'upload, Remove, upload cannot grow the folder past the limit');
});

test('ids are checked before any path is made: a bad id or .. never reaches a file', async t => {
  const { s, as, create } = await server(t);
  const v = await create();
  for (const p of [`/files/${v.id}/../../config.json`, '/files/%2e%2e/%2e%2e/config.json', `/files/${v.id}/refs/..%2f..%2fconfig.json`, `/files/${v.id}/visual.json/x`, `/files/${v.id}/media/visual.json`, `/files/x/refs/ref-0123456789abcdef.png`, '/config.json']) {
    const r = await as('friend', 'GET', p);
    assert.notEqual(r.status, 200, p);
    assert.ok(!r.body.toString().includes(s.config.keys.friend), `${p} shows no key`);
  }
  for (const id of ['..', 'x', 'v1', `${v.id}x/..`]) assert.equal((await as('friend', 'POST', `/api/visuals/${encodeURIComponent(id)}/say`, { body: JSON.stringify({ do: 'build', text: 'x' }) })).status, 404, id);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs/..%2fvisual.json/remove`, { body: '{}' })).status, 404);
});

test('text over 4,000 characters is refused and nothing changes; markup is kept as text', async t => {
  const { as, dataDir, create } = await server(t);
  const v = await create();
  const r = await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'build', text: 'x'.repeat(4001) }) });
  assert.equal(r.status, 413);
  assert.deepEqual(L.readVisual(dataDir, v.id).log, []);
  const ok = await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'build', text: '<img src=x onerror=alert(1)> lanterns' }) });
  assert.equal(ok.status, 200);
  assert.equal(L.readVisual(dataDir, v.id).log[0].text, '<img src=x onerror=alert(1)> lanterns');
  // the page shows text through esc() only (the click test checks the result on screen)
  const js = fs.readFileSync(path.join(REPO, 'tools/ideas-tracker/page.js'), 'utf8');
  assert.match(js, /esc\(e\.text\)/);
  assert.doesNotMatch(js, /\$\{e\.text\}/);
});

test('a body that is not a JSON object is refused with 400, never 500', async t => {
  const { as, create } = await server(t);
  const v = await create();
  for (const body of ['null', '[]', '"build"', '7', 'true', '{bad'])
    for (const p of [`/api/visuals/${v.id}/say`, `/api/visuals/${v.id}/tools`, '/api/visuals'])
      assert.equal((await as('friend', 'POST', p, { body })).status, 400, `${p} ${body}`);
  assert.equal((await as('user', 'POST', `/api/visuals/${v.id}/user`, { body: 'null' })).status, 400);
});

test('a read error halfway through a file ends that answer, not the server', async t => {
  if (process.getuid?.() === 0) { t.skip('root reads a mode-000 file'); return; }
  const { s, as, dataDir, create } = await server(t);
  const v = await create();
  const f = (await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: B.png })).json.visual.refs[0].file;
  const p = path.join(dataDir, 'visuals', v.id, 'refs', f);
  fs.chmodSync(p, 0);
  t.after(() => { try { fs.chmodSync(p, 0o600); } catch { /* the temp folder is gone already */ } });
  const r = await as('user', 'GET', `/files/${v.id}/refs/${f}`).catch(e => ({ status: 'cut', body: Buffer.alloc(0), e }));
  assert.ok(r.status === 'cut' || !r.body.equals(B.png), `not the file: ${r.status}`);
  assert.equal((await as('user', 'GET', '/api/state')).status, 200, 'the server still answers');
  assert.match(s.base, /127\.0\.0\.1/);
});

test('Send, Build it and Finished save a numbered request first; one write at a time loses none', async t => {
  const { as, dataDir, create } = await server(t);
  const v = await create();
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'build', text: '' }) })).status, 400, 'Build it needs words the first time');
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'build', text: 'Paper lanterns going up slowly' }) })).status, 200);
  let x = L.readVisual(dataDir, v.id);
  assert.equal(x.name, 'Paper lanterns going up');
  assert.deepEqual(x.requests.map(r => [r.n, r.kind, r.state]), [[1, 'build', 'open']]);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'build', text: '  ' }) })).status, 400, 'Build it again with no words: refused');
  assert.equal(L.readVisual(dataDir, v.id).requests.length, 1, 'no empty second build request');
  assert.equal(x.step, 0, 'the agent, not the page, sets "being built" (PR 2)');
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done' }) })).status, 409, 'Finished only at "your look"');
  x.step = 2; L.saveVisual(dataDir, x);
  const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'change', text: `change ${i}` }) })));
  assert.ok(rs.every(r => r.status === 200));
  x = L.readVisual(dataDir, v.id);
  assert.deepEqual(x.requests.map(r => r.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(x.log.length, 11);
  // Finished waits for the builder's answer to every build and change (the user, 28 Dec)
  const early = await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done' }) });
  assert.equal(early.status, 409, 'Finished with a change unanswered');
  assert.equal(early.json.error, 'Wait for the builder’s answer first.');
  assert.deepEqual(L.readVisual(dataDir, v.id), x, 'nothing changed');
  // the builder answers all but one (as update.mjs will): still refused; then the last one
  x.requests.forEach((r, i) => { if (i < 10) r.state = 'done'; }); L.saveVisual(dataDir, x);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done' }) })).status, 409, 'one change still open');
  x = L.readVisual(dataDir, v.id); x.requests[10].state = 'taken'; L.saveVisual(dataDir, x);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done' }) })).status, 409, 'one change taken, not answered');
  x = L.readVisual(dataDir, v.id); x.requests[10].state = 'done'; L.saveVisual(dataDir, x);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done' }) })).status, 200);
  x = L.readVisual(dataDir, v.id);
  assert.equal(x.step, 3);
  assert.equal(x.requests.at(-1).kind, 'finished');
  assert.deepEqual(nothingHalfSaved(dataDir), []);
});

test('the two links: each does only its own actions; the user\'s change the page and start nothing', async t => {
  const { as, dataDir, create } = await server(t);
  const v = await create();
  for (const [m, p, b] of [['POST', '/api/visuals', '{}'], ['POST', `/api/visuals/${v.id}/say`, '{"do":"build","text":"x"}'], ['POST', `/api/visuals/${v.id}/tools`, '{"tools":["3d"]}'], ['POST', `/api/visuals/${v.id}/refs`, B.png]])
    assert.equal((await as('user', m, p, { body: b })).status, 403, `user: ${p}`);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/user`, { body: '{"do":"note","text":"x"}' })).status, 403, 'friend: the user\'s actions');
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/tools`, { body: '{"tools":["3d","nope"]}' })).status, 400);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/tools`, { body: '{"tools":["carbon","3d"]}' })).status, 200);
  assert.deepEqual(L.readVisual(dataDir, v.id).tools, ['3d', 'carbon'], '"Second builder" only records the wish');
  const x = L.readVisual(dataDir, v.id); x.step = 3; L.saveVisual(dataDir, x);
  assert.equal((await as('user', 'POST', `/api/visuals/${v.id}/user`, { body: '{"do":"note","text":"On the projector next"}' })).status, 200);
  assert.equal((await as('user', 'POST', `/api/visuals/${v.id}/user`, { body: '{"do":"scene"}' })).status, 200);
  assert.equal(L.readVisual(dataDir, v.id).step, 4);
  assert.equal((await as('user', 'POST', `/api/visuals/${v.id}/user`, { body: '{"do":"back"}' })).status, 200);
  const y = L.readVisual(dataDir, v.id);
  assert.equal(y.step, 2);
  assert.equal(y.requests.length, 0, 'no request from the user\'s link');
  assert.deepEqual(y.log.map(e => e.who), ['user', 'user', 'user']);
});

test('Back to "your look" closes the open Finished request: it is never open again, and the next Finished is a new one', async t => {
  const { as, dataDir, create } = await server(t);
  const v = await create();
  let x = L.readVisual(dataDir, v.id); x.step = 2; L.saveVisual(dataDir, x);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done', text: 'Love it' }) })).status, 200);
  assert.deepEqual(L.readVisual(dataDir, v.id).requests.map(r => [r.n, r.kind, r.state]), [[1, 'finished', 'open']]);
  for (const st of ['open', 'taken']) {
    x = L.readVisual(dataDir, v.id); x.requests.at(-1).state = st; L.saveVisual(dataDir, x);   // taken: the builder had started on it
    assert.equal((await as('user', 'POST', `/api/visuals/${v.id}/user`, { body: '{"do":"back"}' })).status, 200);
    x = L.readVisual(dataDir, v.id);
    assert.equal(x.step, 2);
    const r = x.requests.at(-1);
    assert.equal(r.state, 'closed', `a ${st} Finished is closed by Back`);
    assert.equal(r.closedBy, 'user');
    assert.ok(!x.requests.some(q => q.state === 'open' || q.state === 'taken'), 'nothing left open for the builder');
    assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/say`, { body: JSON.stringify({ do: 'done', text: 'Now it is' }) })).status, 200, 'Finished again');
  }
  x = L.readVisual(dataDir, v.id);
  assert.deepEqual(x.requests.map(r => [r.n, r.kind, r.state]), [[1, 'finished', 'closed'], [2, 'finished', 'closed'], [3, 'finished', 'open']]);
  // a real scene from "with the user" leaves the Finished as it is (the builder may still be handing it over)
  assert.equal((await as('user', 'POST', `/api/visuals/${v.id}/user`, { body: '{"do":"scene"}' })).status, 200);
  assert.equal(L.readVisual(dataDir, v.id).requests.at(-1).state, 'open');
});

test('Remove moves the file to trash/ with its record; nothing is deleted', async t => {
  const { as, dataDir, create } = await server(t);
  const v = await create();
  const f = (await as('friend', 'POST', `/api/visuals/${v.id}/refs`, { body: B.png })).json.visual.refs[0].file;
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs/${f}/note`, { body: '{"note":"this glow"}' })).status, 200);
  assert.equal((await as('friend', 'POST', `/api/visuals/${v.id}/refs/${f}/remove`, { body: '{}' })).status, 200);
  assert.deepEqual(L.readVisual(dataDir, v.id).refs, []);
  const tr = fs.readdirSync(path.join(dataDir, 'trash', v.id)).sort();
  assert.equal(tr.length, 2);
  assert.ok(fs.readFileSync(path.join(dataDir, 'trash', v.id, tr.find(n => n.endsWith('.png')))).equals(B.png));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'trash', v.id, tr.find(n => n.endsWith('.json'))), 'utf8')).note, 'this glow');
  assert.equal((await as('user', 'GET', `/files/${v.id}/refs/${f}`)).status, 404);
});

test('a picture and a video added are there after a restart, and the video plays by byte ranges', async t => {
  const dataDir = tmp(); t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  let id, files;
  {
    const s = await startServer({ dataDir, address: '127.0.0.1', port: 0 });
    const ck = `ik=${s.config.keys.friend}`;
    id = JSON.parse((await req(s.base, 'POST', '/api/visuals', { headers: { cookie: ck, origin: s.base }, body: '{}' })).body).visual.id;
    await req(s.base, 'POST', `/api/visuals/${id}/refs`, { headers: { cookie: ck, origin: s.base }, body: B.png });
    files = JSON.parse((await req(s.base, 'POST', `/api/visuals/${id}/refs`, { headers: { cookie: ck, origin: s.base }, body: B.mp4 })).body).visual.refs;
    await s.close();
  }
  const s = await startServer({ dataDir, address: '127.0.0.1', port: 0 });
  t.after(() => s.close());
  const ck = `ik=${s.config.keys.user}`;
  const st = JSON.parse((await req(s.base, 'GET', '/api/state', { headers: { cookie: ck } })).body);
  assert.deepEqual(st.visuals.find(v => v.id === id).refs.map(r => [r.file, r.kind]), files.map(r => [r.file, r.kind]));
  assert.deepEqual(files.map(r => r.kind), ['image', 'video']);
  const pic = await req(s.base, 'GET', `/files/${id}/refs/${files[0].file}`, { headers: { cookie: ck } });
  assert.ok(pic.body.equals(B.png));
  const part = await req(s.base, 'GET', `/files/${id}/refs/${files[1].file}`, { headers: { cookie: ck, range: 'bytes=4-11' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers['content-range'], `bytes 4-11/${B.mp4.length}`);
  assert.equal(part.body.toString('latin1'), 'ftypmp42');
  assert.equal((await req(s.base, 'GET', `/files/${id}/refs/${files[1].file}`, { headers: { cookie: ck, range: `bytes=${B.mp4.length}-` } })).status, 416);
});

test('the command line: --port obeys the config\'s rules (one check, in startServer)', () => {
  const d = tmp();
  try {
    let err = '';
    try { execFileSync(process.execPath, [path.join(REPO, 'tools/ideas-tracker/server.mjs'), '--data', d, '--port', '1000'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20e3 }); } catch (e) { err = String(e.stderr); }
    assert.match(err, /config\.json: port/);
    assert.ok(fs.existsSync(path.join(d, 'config.json')), 'the first start still wrote the config');
    const src = fs.readFileSync(path.join(REPO, 'tools/ideas-tracker/server.mjs'), 'utf8');
    assert.equal((src.match(/L\.checkConfig\(/g) || []).length, 1, 'the config is checked in one place');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('the click checks wait for what they need: no fixed sleep but the poll inside __w', () => {
  const src = fs.readFileSync(path.join(REPO, 'tools/ideas-tracker/click-checks.mjs'), 'utf8');
  assert.deepEqual([...src.matchAll(/setTimeout\(r, (\d+)\)/g)].map(m => m[1]), ['40'], 'only the poll interval of __w');
  assert.match(src, /^import \{ launchChrome[^}]*\} from '\.\.\/headless-lib\.mjs';$/m, 'a static import, which headless-tools.test.mjs sees');
});

// the user, 27 Dec: the data folder and the keys are outside git; a fresh run leaves the checkout's git status clean
test('a fresh run (first start, config, keys, a photo added) leaves its checkout\'s git status clean', { timeout: 60e3 }, async t => {
  const root = tmp('ideas-git-'); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const co = path.join(root, 'checkout'), home = path.join(root, 'home');
  fs.mkdirSync(path.join(co, 'tools'), { recursive: true }); fs.mkdirSync(home);
  fs.cpSync(path.join(REPO, 'tools/ideas-tracker'), path.join(co, 'tools/ideas-tracker'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'tools/headless-lib.mjs'), path.join(co, 'tools/headless-lib.mjs'));
  const git = (...a) => execFileSync('git', ['-C', co, ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'x');
  assert.equal(git('status', '--porcelain', '--untracked-files=all', '--ignored'), '');
  // started as the runbook says: from the checkout, the default data folder under HOME
  const child = spawn(process.execPath, ['tools/ideas-tracker/server.mjs', '--port', '0'], { cwd: co, env: { ...process.env, HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill());
  let out = '';
  const links = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error(`no links: ${out}`)), 20e3);
    child.stdout.on('data', c => { out += c; const f = /the friend's link: (\S+)/.exec(out); if (f && /your link/.test(out)) { clearTimeout(to); resolve(f[1]); } });
    child.stderr.on('data', c => { out += c; });
    child.on('exit', c => reject(new Error(`exited ${c}: ${out}`)));
  });
  assert.match(out, /first start: wrote .*config\.json with two new keys/);
  assert.equal((out.match(/first start/g) || []).length, 1);
  const u = new URL(links), base = u.origin, ck = `ik=${u.searchParams.get('k')}`;
  const id = JSON.parse((await req(base, 'POST', '/api/visuals', { headers: { cookie: ck, origin: base }, body: '{}' })).body).visual.id;
  assert.equal((await req(base, 'POST', `/api/visuals/${id}/refs`, { headers: { cookie: ck, origin: base }, body: B.jpg })).status, 200);
  child.kill(); await new Promise(r => child.once('exit', r));
  assert.equal(git('status', '--porcelain', '--untracked-files=all', '--ignored'), '', 'nothing written in the checkout, not even an ignored file');
  const data = path.join(home, 'cv-ideas-data');
  assert.ok(fs.existsSync(path.join(data, 'config.json')), 'the config is in the data folder under HOME');
  assert.equal(fs.readdirSync(path.join(data, 'visuals', id, 'refs')).length, 1, 'the photo is in the data folder');
});
