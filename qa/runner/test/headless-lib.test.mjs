// tools/headless-lib.mjs's launchChrome against a stand-in Chrome (#707): a node script that takes Chrome's command line,
// serves a DevTools socket that never answers, and writes the port in the profile's DevToolsActivePort as Chrome does
// (and serves /json/version on a port it is given, as Chrome does). Node only, so it runs on the box too.
// #707: two suite runs hung for hours at 0% CPU. Two Chromes drew the same DevTools port, the second tool drove the
// first one's Chrome, and when that one was closed its pending calls waited forever. Here: the lib asks for port 0;
// a call pending when the socket goes fails, as does every later one; past limitMs the Chrome is killed and the call
// fails with the name the test gave.
//   node --test qa/runner/test/headless-lib.test.mjs
// The loop that made the hang happen: tools/headless-hang-loop.mjs (--pin --n 2 --stagger 1500: 10 hung of 10 rounds
// on the old lib).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchChrome } from '../../../tools/headless-lib.mjs';

const FILE = 'headless-lib.test.mjs';
const STUB = `#!${process.execPath}
const http = require('http'), crypto = require('crypto'), fs = require('fs');
const a = process.argv.slice(2), arg = k => a.find(x => x.startsWith(k + '=')).slice(k.length + 1);
fs.writeFileSync(process.env.STUB_OUT, JSON.stringify({ pid: process.pid, argv: a }));
const srv = http.createServer((q, s) => {
  if (q.url === '/json/version') s.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + srv.address().port + '/devtools/browser/stub' }));
  else { s.statusCode = 404; s.end(); }
});
// stubborn: ignores SIGTERM, as a stuck Chrome may (review #715: close() must still end it)
if (process.env.STUB_MODE === 'stubborn') process.on('SIGTERM', () => {});
srv.on('upgrade', (q, sock) => {
  sock.on('error', () => {});
  // refuse: the upgrade is answered 403; stall: it is never answered (review #715)
  if (process.env.STUB_MODE === 'refuse') { sock.end('HTTP/1.1 403 Forbidden\\r\\n\\r\\n'); return; }
  if (process.env.STUB_MODE === 'stall') return;
  const k = crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: ' + k + '\\r\\n\\r\\n');
  sock.on('error', () => {});
  // drop: the socket goes at the first call, as when the Chrome a tool was driving is closed by its owner (#707)
  sock.on('data', () => { if (process.env.STUB_MODE === 'drop') sock.destroy(); });
});
srv.listen(Number(arg('--remote-debugging-port')), '127.0.0.1', () => fs.writeFileSync(arg('--user-data-dir') + '/DevToolsActivePort', srv.address().port + '\\n/devtools/browser/stub'));
`;
function stubChrome(mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-test-')), bin = path.join(dir, 'chrome'), out = path.join(dir, 'stub.json');
  fs.writeFileSync(bin, STUB); fs.chmodSync(bin, 0o755);
  process.env.STUB_MODE = mode; process.env.STUB_OUT = out;
  return { dir, bin, stub: () => JSON.parse(fs.readFileSync(out, 'utf8')) };
}
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function gone(pid) { for (let i = 0; i < 50 && alive(pid); i++) await sleep(100); return !alive(pid); }

test('the DevTools port is 0: Chrome picks a free one and the lib reads it from the profile, never one it drew itself', { timeout: 20000 }, async () => {
  const s = stubChrome('silent');
  let C = null;
  try {
    C = await launchChrome({ path: s.bin, prefix: 'lib-test-', name: FILE });
    const { argv } = s.stub();
    assert.ok(argv.includes('--remote-debugging-port=0'), argv.join(' '));
    assert.ok(argv.includes('--mute-audio') && argv.includes('--headless=new'), 'headless and muted');
  } finally { if (C) await C.close(); fs.rmSync(s.dir, { recursive: true, force: true }); }
});

test('a call pending when Chrome\'s socket goes fails at once, and so does every later call (no limit given)', { timeout: 20000 }, async () => {
  const s = stubChrome('drop');
  let C = null;
  try {
    C = await launchChrome({ path: s.bin, prefix: 'lib-test-', name: FILE });
    const t0 = Date.now();
    await assert.rejects(C.send('Browser.getVersion'), new RegExp(`^Error: ${FILE}: Chrome's DevTools socket (closed|failed)`));
    assert.ok(Date.now() - t0 < 5000, `failed in ${Date.now() - t0} ms`);
    await assert.rejects(C.send('Browser.getVersion'), new RegExp(`${FILE}: Chrome's DevTools socket`));
  } finally { if (C) await C.close(); fs.rmSync(s.dir, { recursive: true, force: true }); }
});

test('past limitMs: the Chrome is killed, its profile removed, and the pending call fails with the name it was given', { timeout: 20000 }, async () => {
  const s = stubChrome('silent');
  let C = null;
  try {
    const t0 = Date.now();   // the limit runs from the spawn
    C = await launchChrome({ path: s.bin, prefix: 'lib-test-', name: FILE, limitMs: 1500 });
    const { pid, argv } = s.stub(), prof = argv.find(a => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
    await assert.rejects(C.send('Runtime.evaluate', { expression: 'new Promise(() => {})', awaitPromise: true }), new RegExp(`^Error: ${FILE}: time limit of 2 s reached, Chrome killed$`));
    assert.ok(Date.now() - t0 >= 1400 && Date.now() - t0 < 5000, `failed after ${Date.now() - t0} ms`);
    assert.ok(await gone(pid), 'the Chrome is gone');
    assert.ok(!fs.existsSync(prof), 'its temp profile is gone');
    await assert.rejects(C.send('Browser.getVersion'), /time limit of 2 s reached/);
    assert.match(C.failed?.message || '', /time limit of 2 s reached/, 'failed: the reason, for a caller that polls');
  } finally { if (C) await C.close(); fs.rmSync(s.dir, { recursive: true, force: true }); }
});

test('a Chrome closed in time: the limit never fires (its timer is cleared, and never keeps the process alive)', { timeout: 20000 }, async () => {
  const s = stubChrome('silent');
  let C = null; const said = [], err = console.error;
  try {
    console.error = (...a) => { said.push(a.join(' ')); };
    C = await launchChrome({ path: s.bin, prefix: 'lib-test-', name: FILE, limitMs: 800 });
    const { pid } = s.stub();
    await C.close(); C = null;
    await sleep(1200);   // past the limit
    assert.deepEqual(said.filter(l => /time limit/.test(l)), []);
    assert.ok(await gone(pid), 'the Chrome is gone');
  } finally { console.error = err; if (C) await C.close(); fs.rmSync(s.dir, { recursive: true, force: true }); }
});

test('a socket that will not open: the launch fails and its Chrome is killed (refused, and never answered past limitMs)', { timeout: 20000 }, async () => {
  for (const [mode, limitMs, want] of [['refuse', null, /the DevTools socket did not open/], ['stall', 1500, /time limit of 2 s reached, Chrome killed/]]) {
    const s = stubChrome(mode);
    try {
      const t0 = Date.now();
      await assert.rejects(launchChrome({ path: s.bin, prefix: 'lib-test-', name: FILE, limitMs }), new RegExp(`^Error: ${FILE}: ${want.source}`), mode);
      assert.ok(Date.now() - t0 < 8000, `${mode}: failed in ${Date.now() - t0} ms`);
      const { pid, argv } = s.stub(), prof = argv.find(a => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
      assert.ok(await gone(pid), `${mode}: the Chrome is gone`);
      assert.ok(!fs.existsSync(prof), `${mode}: its temp profile is gone`);
    } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
  }
});

test('close(): a Chrome that ignores SIGTERM gets SIGKILL, and its profile goes', { timeout: 20000 }, async () => {
  const s = stubChrome('stubborn');
  try {
    const C = await launchChrome({ path: s.bin, prefix: 'lib-test-', name: FILE });
    const { pid, argv } = s.stub(), prof = argv.find(a => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
    const t0 = Date.now();
    await C.close();
    assert.ok(!alive(pid), `gone when close() returns (${Date.now() - t0} ms)`);
    assert.ok(Date.now() - t0 < 5000, `close() took ${Date.now() - t0} ms`);
    assert.ok(!fs.existsSync(prof), 'its temp profile is gone');
  } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
});

test('limitMs given: a number of ms above 0 (or null); undefined, 0, NaN or a string throws before any Chrome starts', async () => {
  const s = stubChrome('silent');
  try {
    for (const bad of [undefined, 0, -5, NaN, Infinity, '180000']) {
      await assert.rejects(launchChrome({ path: s.bin, prefix: 'lib-test-', name: FILE, limitMs: bad }), new RegExp(`^Error: ${FILE}: limitMs must be a number of ms above 0`), String(bad));
    }
    assert.ok(!fs.existsSync(path.join(s.dir, 'stub.json')), 'no Chrome was started');
  } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
});
