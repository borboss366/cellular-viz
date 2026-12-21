// The QA viewer's "open live" catalogue (qa/serve.mjs, #555): made once at start by the tree's own script, never a file
// left in the tree, no node per request; a failed build answers 500 with the reason and the viewer serves the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { CATALOGUE_TEXT, ROOT } from './fixtures/catalogue.mjs';

const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const get = (sock, p) => new Promise((resolve, reject) => {
  http.get({ socketPath: sock, path: p }, res => { let b = ''; res.setEncoding('utf8'); res.on('data', d => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }).on('error', reject);
});
/** a QA tree (experiments/, tools/, an empty qa/) in a temp folder, the viewer started on it over a socket */
async function viewer(T, edit = () => {}) {
  const tree = path.join(T, 'tree');
  fs.cpSync(path.join(ROOT, 'experiments'), path.join(tree, 'experiments'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'tools'), path.join(tree, 'tools'), { recursive: true });
  fs.mkdirSync(path.join(tree, 'qa'), { recursive: true });
  edit(tree);
  const sock = path.join(T, 'v.sock');
  const child = spawn(process.execPath, [path.join(ROOT, 'qa/serve.mjs'), '--port', String(await freePort()), '--socket', sock], { env: { ...process.env, QA_HOME: tree }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 100 && !out.includes(`QA viewer on ${sock}`); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(out.includes(`QA viewer on ${sock}`), out);
  return { tree, sock, out: () => out, stop: () => child.kill('SIGKILL') };
}

test('qa/serve.mjs: the catalogue made at start, not the file left in the tree, and not made again per request', async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-serve-cat-'));
  const v = await viewer(T, tree => fs.writeFileSync(path.join(tree, 'experiments/scenes.json'), '{"version":1,"scenes":[],"left":"over"}\n'));
  try {
    let r = await get(v.sock, '/experiments/scenes.json');
    assert.equal(r.status, 200); assert.equal(r.body, CATALOGUE_TEXT, 'the tree\'s catalogue, not the leftover file');
    // a scene broken after start: the answer is the one made at start (no build per request)
    const f = path.join(v.tree, 'experiments/39-psy-pulse.mjs');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/export const CONTROLS = \[/, "export const CONTROLS = [{ name: 'Bad Name', kind: 'range' },"));
    fs.rmSync(path.join(v.tree, 'tools/scene-catalogue.mjs'));
    r = await get(v.sock, '/experiments/scenes.json');
    assert.equal(r.status, 200); assert.equal(r.body, CATALOGUE_TEXT);
  } finally { v.stop(); fs.rmSync(T, { recursive: true, force: true }); }
});

test('qa/serve.mjs: a catalogue that cannot be made is said at start and answers 500 with the reason; the rest is served', async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-serve-cat-'));
  const v = await viewer(T, tree => {
    const f = path.join(tree, 'experiments/39-psy-pulse.mjs');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/export const CONTROLS = \[/, "export const CONTROLS = [{ name: 'Bad Name', kind: 'range' },"));
    fs.writeFileSync(path.join(tree, 'experiments/scenes.json'), CATALOGUE_TEXT);   // a leftover that would look fine
  });
  try {
    assert.match(v.out(), /QA viewer: the catalogue of scenes: tools\/scene-catalogue\.mjs failed \(.*39-psy-pulse\.mjs: CONTROLS: /);
    const r = await get(v.sock, '/experiments/scenes.json');
    assert.equal(r.status, 500); assert.match(r.body, /39-psy-pulse\.mjs: CONTROLS: /);
    assert.equal((await get(v.sock, '/experiments/scene.html')).status, 200);
  } finally { v.stop(); fs.rmSync(T, { recursive: true, force: true }); }
});
