// A busy GPU is "busy, will retry", never a FAIL (#144). The box's container cannot see the host's processes, so
// ollama's model (8, 9 and 12 Dec) shows only in gpu_busy_percent: these tests drive that reading through a stub file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { busyAfter } from '../gpu.mjs';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const IDLE = path.join(QA, 'runner', 'gpu-idle.mjs');
const stub = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-busy-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return path.join(d, 'gpu_busy_percent'); };
const env = file => ({ ...process.env, GPU_BUSY_FILE: file, GPU_IDLE_SECS: '0.5', GPU_SAMPLE_HZ: '8', GPU_IDLE_MAX: '10' });

test('busyAfter: busy when most readings are over the idle line; no reading (the Mac) is never busy', async () => {
  const seq = xs => { let i = 0; return () => xs[i++ % xs.length]; };
  assert.deepEqual(await busyAfter({ secs: 0.5, hz: 8, read: seq([99]) }), { busy: true, readings: [99, 99, 99, 99] });
  assert.equal((await busyAfter({ secs: 0.5, hz: 8, read: seq([0]) })).busy, false);
  assert.equal((await busyAfter({ secs: 0.5, hz: 8, read: seq([99, 0]) })).busy, false, 'half is not most: one spike does not hold a result back');
  assert.equal((await busyAfter({ secs: 0.5, hz: 8, read: seq([99, 99, 99, 0]) })).busy, true);
  assert.deepEqual(await busyAfter({ secs: 0.5, hz: 8, read: () => null }), { busy: false, readings: [] });
});

test('gpu-idle.mjs now: exit 3 and the readings on a busy GPU, 0 on an idle one or with no busy file', t => {
  const f = stub(t);
  fs.writeFileSync(f, '99\n');
  let r = spawnSync('node', [IDLE, 'now'], { env: env(f), encoding: 'utf8' });
  assert.equal(r.status, 3); assert.match(r.stdout, /^GPU busy: 99, 99, 99, 99 % \(idle ≤ 10 %\)/);
  fs.writeFileSync(f, '2\n');
  r = spawnSync('node', [IDLE, 'now'], { env: env(f), encoding: 'utf8' });
  assert.equal(r.status, 0); assert.match(r.stdout, /^GPU idle/);
  r = spawnSync('node', [IDLE, 'now'], { env: env(f + '.none'), encoding: 'utf8' });
  assert.equal(r.status, 0); assert.match(r.stdout, /no reading .* taken as idle/);
});

test('gpu-idle.mjs wait: a busy stub holds it; it goes on within a few seconds of the stub dropping to 0 (#144 truth 1)', async t => {
  const f = stub(t);
  fs.writeFileSync(f, '50\n');
  const r0 = spawnSync('node', [IDLE, 'wait', '0'], { env: env(f), encoding: 'utf8' });
  assert.equal(r0.status, 3, 'no time to wait: busy'); assert.match(r0.stdout, /GPU busy: 50 %/);
  const t0 = Date.now();
  const p = spawn('node', [IDLE, 'wait', '1'], { env: env(f), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; p.stdout.on('data', d => { out += d; });
  const done = new Promise(res => p.on('exit', code => res(code)));
  await new Promise(res => setTimeout(res, 1500));
  assert.equal(p.exitCode, null, 'still waiting while busy');
  const dropped = Date.now();
  fs.writeFileSync(f, '0\n');
  assert.equal(await done, 0);
  assert.ok(Date.now() - dropped < 4000, `went on ${Date.now() - dropped} ms after the drop`);
  assert.ok(Date.now() - t0 >= 1500);
  assert.match(out, /GPU idle: .*0 %/);
});

test('runner.mjs: the GPU is read after the job\'s processes let go and before the lock is freed; a non-PASS on a busy GPU is retried, never dropped', () => {
  const src = fs.readFileSync(path.join(QA, 'runner', 'runner.mjs'), 'utf8');
  const tail = src.indexOf('tail = await closeTail({ baseline, log })'), busy = src.indexOf('busy = await busyAfter()'), un = src.indexOf('gpuUnlock();', busy);
  assert.ok(tail > 0 && busy > tail && un > busy, 'closeTail, then busyAfter, then unlock');
  assert.match(src, /if \(!b \|\| verdictOf\(b\) !== 'PASS'\) \{ contended = `GPU busy after the run/);
  assert.match(src, /const busyRetry = !!job\.busyRetry, again = busyRetry \|\| job\.requeues <= 2;/);
  assert.match(src, /GPU busy, will retry \(requeue/);
  // the busy check comes before the result is posted: a discarded run gets no FAIL comment
  assert.ok(src.indexOf("contended = `GPU busy after the run") < src.indexOf('await postQaResult(rec, job)'));
});

test('test-pr.sh: waits for an idle GPU before the tests; a failure on a GPU still busy after the run is "GPU busy, will retry", the label stays', () => {
  const sh = fs.readFileSync(path.join(QA, 'test-pr.sh'), 'utf8');
  const lock = sh.indexOf('elif ! gpu_lock "$PR"; then'), wait = sh.indexOf('elif ! node "$HERE/runner/gpu-idle.mjs" wait "$GPU_WAIT_MIN"; then'), tests = sh.indexOf('node --test --test-reporter=tap $UNIT');
  assert.ok(lock > 0 && wait > lock && tests > wait, 'the lock, then the idle wait, then the tests');
  assert.match(sh, /GPU busy, will retry: it stayed busy for \$GPU_WAIT_MIN min with the lock held; nothing posted, the label stays"\n  exit 2/);
  const now = sh.indexOf('node "$HERE/runner/gpu-idle.mjs" now'), unlock = sh.indexOf('gpu_unlock', now);
  assert.ok(now > tests && unlock > now, 'read after the tests and retries, while the lock is still held');
  assert.match(sh, /elif \[ \$BUSY = 1 \]; then RESULT="GPU busy, will retry"; else RESULT=FAIL; fi/);
  assert.match(sh, /if \[ \$BUSY = 1 \]; then\n    echo "label runner-test kept: GPU busy, will retry"/);
  // the exit code after the comment is still the run's (test-pr.test.mjs: no refusal after the comment); the comment
  // and the label that stays carry "will retry"
  assert.match(sh, /rm -f "\$BODY"\nexit \$FAIL\s*$/);
  assert.equal(spawnSync('sh', ['-n', path.join(QA, 'test-pr.sh')]).status, 0);
});

// Gemini review 1 of #605: status.waiting was cleared only when the gate opened, so a job superseded, closed or timed out
// at the gate left it set on an empty queue: self-update blocked for good, and qa/status.sh said "GPU busy, will retry".
test('atGate: status.waiting is cleared on every way out of the GPU gate (superseded, PR closed, timeout, throw, ok); self-update is then free', async t => {
  const file = stub(t), lock = path.join(path.dirname(file), 'gpu.lock');
  Object.assign(process.env, { GPU_BUSY_FILE: file, GPU_LOCK: lock, GPU_IDLE_SECS: '0.25', GPU_SAMPLE_HZ: '8', GPU_IDLE_MAX: '10', GPU_WAIT_MIN: '0.03', GPU_DRI: path.join(path.dirname(file), 'no-dri') });
  const { gpuGate, atGate, unlock } = await import('../gpu.mjs?at-gate');   // a fresh instance that reads the env above
  const { blockedBy } = await import('../self-update.mjs');
  const job = { pr: 1, page: 'p' };
  const through = async (busy, shouldStop) => {
    fs.writeFileSync(file, `${busy}\n`);
    const status = { waiting: null }, seen = [];
    const gate = await atGate(status, () => gpuGate({ shouldStop, onWait: w => { status.waiting = { ...job, busy: w.busy }; seen.push(status.waiting); } }));
    if (gate.ok) unlock();
    return { gate, status, seen };
  };
  let n = 0;
  for (const [how, busy, stop] of [['superseded', 90, () => ++n > 2], ['PR closed', 90, () => n++ > 4], ['timeout', 90, () => false], ['ok', 0, () => false]]) {
    const { gate, status, seen } = await through(busy, stop);
    if (how !== 'ok') assert.ok(seen.length, `${how}: the job did wait at the gate`);
    assert.equal(gate.ok, how === 'ok', how);
    if (how === 'timeout') assert.equal(gate.waiting, true);
    assert.equal(status.waiting, null, `${how}: status.waiting left set`);
    assert.equal(blockedBy({ queue: [], running: null, waiting: status.waiting }), null, `${how}: self-update still blocked`);
  }
  const status = { waiting: { ...job } };
  await assert.rejects(atGate(status, async () => { throw new Error('gate broke'); }), /gate broke/);
  assert.equal(status.waiting, null, 'throw: status.waiting left set');
  assert.ok(!fs.existsSync(lock), 'the gate left its lock behind');
  const src = fs.readFileSync(path.join(QA, 'runner', 'runner.mjs'), 'utf8');
  assert.match(src, /gate = await atGate\(status, \(\) => gpuGate\(/, 'runner.mjs goes through atGate');
});
