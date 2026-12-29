// tools/child-limit.mjs's spawnLimited (#707, review #715): its time limit, on stand-ins. A child (node) that starts a
// grandchild (node, as its "Chrome") and waits forever; it either handles SIGTERM as the tools do (kills its Chrome,
// exits 130) or ignores it. Node only: runs on the box too.
//   node --test qa/runner/test/child-limit.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnLimited, KILL_AFTER_MS } from '../../../tools/child-limit.mjs';

const FILE = 'child-limit.test.mjs';
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function gone(pid) { for (let i = 0; i < 50 && alive(pid); i++) await sleep(100); return !alive(pid); }

// mode 'tool': SIGTERM kills its "Chrome" and exits 130; 'stuck': both ignore SIGTERM; 'quick': exits 0 at once
function child(mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'child-limit-')), js = path.join(dir, 'kid.mjs'), out = path.join(dir, 'pids.json');
  fs.writeFileSync(js, `
import { spawn } from 'node:child_process'; import fs from 'node:fs';
const mode = ${JSON.stringify(mode)};
if (mode === 'quick') process.exit(0);
const g = spawn(process.execPath, ['-e', ${JSON.stringify("process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);")}], { stdio: 'ignore' });
fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify({ kid: process.pid, chrome: g.pid }));
if (mode === 'tool') process.on('SIGTERM', () => { g.kill('SIGKILL'); process.exit(130); });
else process.on('SIGTERM', () => {});
setInterval(() => {}, 1000);
`);
  const pids = async () => { for (let i = 0; i < 100 && !fs.existsSync(out); i++) await sleep(50); return JSON.parse(fs.readFileSync(out, 'utf8')); };
  return { dir, js, pids };
}

test('past the limit: SIGTERM, the tool kills its Chrome, and `exited` rejects with the label, the command and the limit', { timeout: 20000 }, async () => {
  const c = child('tool');
  try {
    const t0 = Date.now(), kid = spawnLimited(FILE, process.execPath, [c.js], { stdio: 'ignore' }, 1000);
    const p = await c.pids();
    await assert.rejects(kid.exited, new RegExp(`^Error: ${FILE}: \`node kid\\.mjs\` ran past its time limit of 1 s and was stopped$`));
    assert.ok(Date.now() - t0 < 1000 + KILL_AFTER_MS - 1000, `stopped by the SIGTERM, in ${Date.now() - t0} ms`);
    assert.ok(await gone(p.chrome), 'its Chrome is gone');
  } finally { fs.rmSync(c.dir, { recursive: true, force: true }); }
});

test(`a child that ignores SIGTERM: ${KILL_AFTER_MS / 1000} s later it and its Chrome get SIGKILL, and \`exited\` rejects`, { timeout: 20000 }, async () => {
  const c = child('stuck');
  try {
    const t0 = Date.now(), kid = spawnLimited(FILE, process.execPath, [c.js], { stdio: 'ignore' }, 1000);
    const p = await c.pids();
    await assert.rejects(kid.exited, new RegExp(`^Error: ${FILE}: .* ran past its time limit of 1 s`));
    assert.ok(Date.now() - t0 >= 1000 + KILL_AFTER_MS - 200, `the SIGKILL came after ${Date.now() - t0} ms`);
    assert.ok(await gone(p.kid), 'the child is gone');
    assert.ok(await gone(p.chrome), 'its Chrome is gone too (the tree, not the child alone)');
  } finally { fs.rmSync(c.dir, { recursive: true, force: true }); }
});

test('in time: `exited` resolves with the code; a command that cannot start rejects at once with the label; bad arguments throw', { timeout: 20000 }, async () => {
  const c = child('quick');
  try {
    assert.deepEqual(await spawnLimited(FILE, process.execPath, [c.js], { stdio: 'ignore' }, 5000).exited, { code: 0, signal: null });
    const t0 = Date.now();
    await assert.rejects(spawnLimited(FILE, path.join(c.dir, 'no-such-binary'), [], { stdio: 'ignore' }, 5000).exited, new RegExp(`^Error: ${FILE}: \`no-such-binary\` did not start`));
    assert.ok(Date.now() - t0 < 2000);
    assert.throws(() => spawnLimited('', process.execPath, [c.js], {}, 5000), /a label/);
    for (const bad of [undefined, 0, -1, NaN, '60000']) assert.throws(() => spawnLimited(FILE, process.execPath, [c.js], {}, bad), /limitMs must be/, String(bad));
  } finally { fs.rmSync(c.dir, { recursive: true, force: true }); }
});
