// The runner updates itself (#517, self-update.mjs): which changes on main count, the guard that keeps it off a
// running queue, test-pr run or GPU lock, and one real run of qa/update-runner.sh on temp clones (a fake runner pid
// is stopped, the clone moves to main).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { relevant, watched, blockedBy, lookAndUpdate, liveLockPid } from '../self-update.mjs';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'self-update-'));
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function sleeper() { const p = spawn('sleep', ['30'], { stdio: 'ignore' }); return p; }

test('self-update: only main moving under qa/, experiments/ or tools/ counts', () => {
  assert.deepEqual(relevant('docs/BOX.md\nqa/runner/runner.mjs\nexperiments/slot.js\ntools/scene-catalogue.mjs\nnotes/x.md\n'),
    ['qa/runner/runner.mjs', 'experiments/slot.js', 'tools/scene-catalogue.mjs']);
  assert.deepEqual(relevant('docs/BOX.md\nREADME.md\n'), []);
  assert.equal(watched('qa-other/x'), false);
  assert.deepEqual(relevant(''), []);
});

test('self-update guard: never mid-queue, during a build or a GPU wait, during a test-pr run, or over a GPU lock', t => {
  const d = tmp(), gpuLock = path.join(d, 'gpu.lock'), testPrLock = path.join(d, 'test-pr.lock');
  const s = sleeper();
  t.after(() => { s.kill(); fs.rmSync(d, { recursive: true, force: true }); });
  const base = { queue: [], running: null, waiting: null, gpuLock, testPrLock };
  assert.equal(blockedBy(base), null, 'idle, no locks: may update');
  assert.match(blockedBy({ ...base, queue: [{ pr: 1 }, { pr: 2 }] }), /2 jobs queued/);
  assert.match(blockedBy({ ...base, running: { pr: 7, page: 'experiment' } }), /build is running \(#7 experiment\)/);
  assert.match(blockedBy({ ...base, waiting: { pr: 8, page: 'experiment' } }), /waits at the GPU gate/);
  assert.match(blockedBy({ ...base, once: true }), /--once/);
  // test-pr's lock is a folder with a pid file (qa/test-pr.sh)
  fs.mkdirSync(testPrLock); fs.writeFileSync(path.join(testPrLock, 'pid'), `${s.pid}\n`);
  assert.match(blockedBy(base), new RegExp(`test-pr run holds its lock \\(pid ${s.pid}\\)`));
  fs.writeFileSync(path.join(testPrLock, 'pid'), '999999\n');   // a stale lock (its process gone) does not block
  assert.equal(blockedBy(base), null);
  // the GPU lock is a file "pid date what" (gpu.mjs, qa/gpu-lock.sh)
  fs.writeFileSync(gpuLock, `${s.pid} 2026-12-25T00:00:00Z qa-box flow-lab-ends\n`);
  assert.match(blockedBy(base), new RegExp(`GPU lock is held \\(pid ${s.pid}\\)`));
  fs.writeFileSync(gpuLock, `${process.pid} 2026-12-25T00:00:00Z runner self-update\n`);
  assert.equal(liveLockPid(gpuLock), null, 'the runner\'s own lock (taken for the update) is not a block');
  assert.equal(blockedBy(base), null);
});

// a bare "GitHub" repo, the runner's clone at its first commit, and a second clone that pushes to main
function repos(t) {
  const d = tmp(), origin = path.join(d, 'origin.git'), runner = path.join(d, 'runner'), dev = path.join(d, 'dev');
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, dev], { stdio: 'ignore' });
  for (const c of [dev]) { git(c, 'config', 'user.email', 't@example.invalid'); git(c, 'config', 'user.name', 't'); git(c, 'checkout', '-q', '-b', 'main'); }
  fs.mkdirSync(path.join(dev, 'qa'), { recursive: true });
  fs.copyFileSync(path.join(QA, 'update-runner.sh'), path.join(dev, 'qa', 'update-runner.sh'));
  fs.writeFileSync(path.join(dev, 'README.md'), 'one\n');
  git(dev, 'add', '-A'); git(dev, 'commit', '-q', '-m', 'one'); git(dev, 'push', '-q', 'origin', 'main');
  execFileSync('git', ['clone', '-q', '-b', 'main', origin, runner], { stdio: 'ignore' });
  git(runner, 'config', 'user.email', 't@example.invalid'); git(runner, 'config', 'user.name', 't');
  const push = (file, text) => { fs.mkdirSync(path.dirname(path.join(dev, file)), { recursive: true }); fs.writeFileSync(path.join(dev, file), text); git(dev, 'add', '-A'); git(dev, 'commit', '-q', '-m', file); git(dev, 'push', '-q', 'origin', 'main'); return git(dev, 'rev-parse', 'HEAD'); };
  return { d, runner, push };
}
const gitIn = dir => async args => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args[0]} → ${r.status}: ${r.stderr}`);
  return r.stdout;
};

test('self-update: main moved outside the watched paths: nothing; under qa/ while blocked: nothing runs; idle: one update, under the GPU lock', async t => {
  const { runner, push } = repos(t);
  const calls = [];
  const deps = (guards) => ({
    git: gitIn(runner), guard: () => { calls.push('guard'); return guards.shift() ?? null; },
    lock: () => { calls.push('lock'); return true; }, unlock: () => calls.push('unlock'),
    update: async () => { calls.push('update'); return { code: 0, out: 'runner code: x', err: '' }; }, memo: {},
  });
  push('docs/BOX.md', 'x\n');
  let r = await lookAndUpdate(deps([]));
  assert.equal(r.did, 'none'); assert.match(r.why, /nothing under qa\//); assert.deepEqual(calls, []);
  const main = push('qa/runner/new.mjs', 'export {}\n');
  r = await lookAndUpdate(deps(['1 job queued']));
  assert.equal(r.did, 'blocked'); assert.equal(r.why, '1 job queued'); assert.deepEqual(calls, ['guard'], 'blocked: no lock, no update');
  calls.length = 0;
  r = await lookAndUpdate(deps(['', 'a test-pr run holds its lock (pid 5)']));   // test-pr started between the two looks
  assert.equal(r.did, 'blocked'); assert.deepEqual(calls, ['guard', 'lock', 'guard', 'unlock']);
  calls.length = 0;
  r = await lookAndUpdate(deps([]));
  assert.equal(r.did, 'updated'); assert.equal(r.main, main); assert.deepEqual(r.files, ['qa/runner/new.mjs']);
  assert.deepEqual(calls, ['guard', 'lock', 'guard', 'update', 'unlock'], 'the update runs holding the GPU lock, guard checked again inside it');
  calls.length = 0;
  const off = await lookAndUpdate({ ...deps([]), enabled: false });
  assert.equal(off.did, 'skipped'); assert.match(off.why, /RUNNER_SELF_UPDATE=0/); assert.deepEqual(calls, []);
});

test('self-update: a failed update is not tried again for the same main commit; a clone not behind main is left alone', async t => {
  const { runner, push } = repos(t);
  push('qa/a.mjs', '1\n');
  const memo = {};
  let n = 0;
  const deps = { git: gitIn(runner), guard: () => null, lock: () => true, unlock: () => {}, memo,
    update: async () => { n++; return { code: 1, out: '', err: 'fatal: Not possible to fast-forward, aborting.' }; } };
  let r = await lookAndUpdate(deps);
  assert.equal(r.did, 'failed'); assert.match(r.why, /exit 1: fatal: Not possible to fast-forward/);
  r = await lookAndUpdate(deps);
  assert.equal(r.did, 'skipped'); assert.match(r.why, /failed before/); assert.equal(n, 1, 'no loop');
  push('qa/b.mjs', '2\n');
  r = await lookAndUpdate(deps);
  assert.equal(r.did, 'failed'); assert.equal(n, 2, 'the next commit on main tries again');
  // a commit made in the clone by hand: not a fast-forward, a person's to look at
  fs.writeFileSync(path.join(runner, 'local.txt'), 'x\n'); git(runner, 'add', '-A'); git(runner, 'commit', '-q', '-m', 'by hand');
  r = await lookAndUpdate({ ...deps, memo: {} });
  assert.equal(r.did, 'skipped'); assert.match(r.why, /not behind main/); assert.equal(n, 2);
});

test('self-update with the real qa/update-runner.sh: the clone moves to main and the (fake) runner is stopped', async t => {
  const { d, runner, push } = repos(t);
  const main = push('qa/runner/changed.mjs', 'export const v = 2;\n');
  const state = path.join(d, 'state'); fs.mkdirSync(state);
  const fake = sleeper(); t.after(() => fake.kill());
  fs.writeFileSync(path.join(state, 'runner.pid'), String(fake.pid));
  const gone = new Promise(res => fake.on('exit', (code, sig) => res(sig)));
  const r = await lookAndUpdate({
    git: gitIn(runner), guard: () => null, lock: () => true, unlock: () => {},
    // as the runner runs it (runner.mjs maybeSelfUpdate), with the container marker update-runner.sh asks for
    update: async () => { const p = spawnSync('sh', [path.join(runner, 'qa', 'update-runner.sh')], { encoding: 'utf8', env: { ...process.env, container: 'podman', RUNNER_STATE: state, RUNNER_ENV: path.join(d, 'none.env') } }); return { code: p.status, out: p.stdout, err: p.stderr }; },
  });
  assert.equal(r.did, 'updated', r.why);
  assert.equal(git(runner, 'rev-parse', 'HEAD'), main);
  assert.match(r.out, /runner code: [0-9a-f]{7} qa\/runner\/changed\.mjs/);
  assert.match(r.out, new RegExp(`stopped runner ${fake.pid}`));
  assert.equal(await gone, 'SIGTERM');
});

test('runner.mjs: the self-update runs only from tick, after the queue is worked, never in --once; results name the runner commit', () => {
  const src = fs.readFileSync(path.join(QA, 'runner', 'runner.mjs'), 'utf8');
  assert.match(src, /await work\(\);\n  await maybeSelfUpdate\(\);/);
  assert.match(src, /if \(CFG\.once \|\| stopping \|\| Date\.now\(\) - lastLook < CFG\.selfUpdateMin \* 60e3\) return;/);
  // the guard is the shared one (guardFor, also the nightly prune's), over the runner's live state and both locks
  assert.match(src, /const runnerGuard = guardFor\(\{ state, status, gpuLock: GPU\.lock, testPrLock: CFG\.testPrLock \}\)/);
  assert.match(src, /const guard = runnerGuard;/);
  assert.match(src, /lock: \(\) => gpuTryLock\('runner self-update'\), unlock: gpuUnlock/);
  assert.match(src, /b, md, viewer: CFG\.viewer, log, runner: RUNNER_AT,/);
  assert.equal((src.match(/maybeSelfUpdate\(\)/g) || []).length, 2, 'defined once, called once');
  const tp = fs.readFileSync(path.join(QA, 'test-pr.sh'), 'utf8');
  assert.match(tp, /RUNNER_AT=\$\(git -C "\$HERE\/\.\." log -1 --format=%h/);
  assert.match(tp, /echo "- runner: \\`\$RUNNER_AT\\`/);
});
