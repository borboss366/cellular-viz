// The runner's nightly prune (prune.mjs): the scheduling rule (idle only, once a night in the quiet hours, the day
// count 3, a night blocked throughout logged once), the runner's wiring (state.prune over a restart, a restart
// mid-prune, the status line, the guard's input), and one run of the real qa/prune-runs.sh on a made QA tree. prune-runs.sh's own checks are tested
// in cv-runner.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PRUNE_DAYS, pruneConfig, notDue, parseSummary, nightlyPrune, pruner, guardFor, statusLine } from '../prune.mjs';
import { blockedBy } from '../self-update.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const at = iso => Date.parse(iso);
const OK = { code: 0, out: "deleted  02-lenia/runs/x  10 KB\nprune-runs: 4 run(s) older than 3 days (12 MB) deleted; each scene's newest run kept (2)\n", err: '' };

function deps({ guards = [], lockOk = true, result = OK } = {}) {
  const calls = [];
  return {
    calls,
    d: {
      cfg: pruneConfig({}), memo: {},
      guard: () => { calls.push('guard'); return guards.length ? guards.shift() : null; },
      lock: () => { calls.push('lock'); return lockOk; }, unlock: () => calls.push('unlock'),
      prune: async days => { calls.push(`prune ${days}`); return result; },
    },
  };
}

test('prune: the day count is 3, the user\'s word; the env cannot change it; quiet hours 3 to 7 UTC by default', () => {
  assert.equal(PRUNE_DAYS, 3);
  assert.deepEqual(pruneConfig({}), { enabled: true, hour: 3, until: 7, days: 3 });
  assert.equal(pruneConfig({ RUNNER_PRUNE_DAYS: '30' }).days, 3);
  assert.equal(pruneConfig({ RUNNER_PRUNE: '0' }).enabled, false);
  assert.deepEqual(pruneConfig({ RUNNER_PRUNE_HOUR: '22' }), { enabled: true, hour: 22, until: 24, days: 3 });
  assert.equal(pruneConfig({ RUNNER_PRUNE_HOUR: 'x', RUNNER_PRUNE_UNTIL: '2' }).until, 7, 'bad values fall back');
});

test('prune: due only inside the quiet hours, and once a UTC night', () => {
  const c = { hour: 3, until: 7 };
  assert.match(notDue({ now: at('2026-12-26T02:59:00Z'), ...c }), /outside the quiet hours/);
  assert.equal(notDue({ now: at('2026-12-26T03:00:00Z'), ...c }), null);
  assert.equal(notDue({ now: at('2026-12-26T06:59:00Z'), ...c }), null);
  assert.match(notDue({ now: at('2026-12-26T07:00:00Z'), ...c }), /outside/);
  assert.match(notDue({ now: at('2026-12-26T14:00:00Z'), ...c }), /outside/);
  assert.match(notDue({ now: at('2026-12-26T04:00:00Z'), last: { day: '2026-12-26' }, ...c }), /pruned already tonight/);
  assert.equal(notDue({ now: at('2026-12-27T03:10:00Z'), last: { day: '2026-12-26' }, ...c }), null, 'the next night is due again');
});

test('prune: idle and due → one prune of 3 days under the GPU lock; then not again that night', async () => {
  const { calls, d } = deps();
  const now = at('2026-12-26T03:05:00Z');
  const r = await nightlyPrune({ ...d, now });
  assert.deepEqual(r, { did: 'pruned', runs: 4, mb: 12, kept: 2 });
  assert.deepEqual(calls, ['guard', 'lock', 'guard', 'prune 3', 'unlock']);
  assert.equal(d.memo.day, '2026-12-26');
  calls.length = 0;
  assert.equal((await nightlyPrune({ ...d, now: at('2026-12-26T04:30:00Z') })).did, 'not-due');
  assert.deepEqual(calls, [], 'nothing looked at, nothing locked');
});

test('prune: not idle → nothing runs, and the next idle tick that night prunes', async () => {
  const { calls, d } = deps({ guards: ['2 jobs queued'] });
  let r = await nightlyPrune({ ...d, now: at('2026-12-26T03:05:00Z') });
  assert.deepEqual(r, { did: 'blocked', why: '2 jobs queued' });
  assert.deepEqual(calls, ['guard'], 'no lock taken, no prune');
  assert.equal(d.memo.day, undefined);
  r = await nightlyPrune({ ...d, now: at('2026-12-26T03:07:00Z') });
  assert.equal(r.did, 'pruned');
});

test('prune: the GPU lock taken by someone, or test-pr starting between the looks → nothing runs, the lock given back', async () => {
  let { calls, d } = deps({ lockOk: false });
  assert.equal((await nightlyPrune({ ...d, now: at('2026-12-26T03:05:00Z') })).did, 'blocked');
  assert.ok(!calls.some(c => c.startsWith('prune')));
  ({ calls, d } = deps({ guards: [null, 'a test-pr run holds its lock (pid 9)'] }));
  const r = await nightlyPrune({ ...d, now: at('2026-12-26T03:05:00Z') });
  assert.deepEqual(r, { did: 'blocked', why: 'a test-pr run holds its lock (pid 9)' });
  assert.deepEqual(calls, ['guard', 'lock', 'guard', 'unlock']);
});

test('prune: a failed prune-runs.sh is logged once and waits for the next night; RUNNER_PRUNE=0 is off', async () => {
  const { calls, d } = deps({ result: { code: 3, out: '', err: 'prune-runs: refused: /x is a link\n' } });
  const r = await nightlyPrune({ ...d, now: at('2026-12-26T03:05:00Z') });
  assert.equal(r.did, 'failed');
  assert.match(r.why, /exit 3: prune-runs: refused: \/x is a link/);
  assert.equal(d.memo.day, '2026-12-26');
  assert.equal((await nightlyPrune({ ...d, now: at('2026-12-26T03:20:00Z') })).did, 'not-due');
  assert.equal(calls.filter(c => c.startsWith('prune')).length, 1);
  const off = deps(); off.d.cfg = pruneConfig({ RUNNER_PRUNE: '0' });
  assert.equal((await nightlyPrune({ ...off.d, now: at('2026-12-26T03:05:00Z') })).did, 'off');
  assert.deepEqual(off.calls, []);
});

test('prune: the guard is the self-update\'s: a build running or waiting at the GPU gate, or a live GPU lock, blocks', t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-guard-')), gpuLock = path.join(d, 'gpu.lock');
  const s = spawn('sleep', ['30'], { stdio: 'ignore' });
  t.after(() => { s.kill(); fs.rmSync(d, { recursive: true, force: true }); });
  const base = { queue: [], running: null, waiting: null, gpuLock, testPrLock: path.join(d, 'none') };
  assert.match(blockedBy({ ...base, running: { pr: 7, page: 'experiment' } }), /build is running/);
  assert.match(blockedBy({ ...base, waiting: { pr: 8, page: 'experiment' } }), /GPU gate/);
  fs.writeFileSync(gpuLock, `${s.pid} 2026-12-26T03:00:00Z qa-box check\n`);
  assert.match(blockedBy(base), /GPU lock is held/);
});

test('prune: parses prune-runs.sh\'s summary; a listing (no --delete) is not a prune', () => {
  assert.deepEqual(parseSummary(OK.out), { runs: 4, mb: 12, kept: 2 });
  assert.equal(parseSummary("prune-runs: 4 run(s) older than 3 days (12 MB) would delete (run again with --delete); each scene's newest run kept (2)"), null);
});

test('prune: through the real qa/prune-runs.sh on a made QA tree: 3 days, the newest of each scene kept', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-real-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const qa = path.join(root, 'qa-home');
  const mk = (scene, run) => { const p = path.join(qa, 'qa', scene, 'runs', run); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(path.join(p, 'check.md'), 'x'); return p; };
  const old = mk('02-lenia', '2026-12-20-0300-a'), edge = mk('02-lenia', '2026-12-23-0300-b'), newest = mk('02-lenia', '2026-12-25-0300-c');
  const lone = mk('09-riemann', '2026-12-01-0300-only');
  const { d } = deps();
  d.prune = async days => {
    const p = spawnSync('sh', [path.join(REPO, 'qa/prune-runs.sh'), '--qa-home', qa, '--days', String(days), '--delete', '--today', '2026-12-26'], { encoding: 'utf8' });
    return { code: p.status, out: p.stdout, err: p.stderr };   // the shape of the runner's run()
  };
  const r = await nightlyPrune({ ...d, now: at('2026-12-26T03:05:00Z') });
  assert.equal(r.did, 'pruned');
  assert.equal(r.runs, 1);
  assert.equal(fs.existsSync(old), false, 'older than 3 days: gone');
  assert.equal(fs.existsSync(edge), true, 'exactly 3 days: kept');
  assert.equal(fs.existsSync(newest), true);
  assert.equal(fs.existsSync(lone), true, 'a scene\'s only (newest) run stays however old');
});

test('prune: a night blocked throughout its window is logged once, after 07:00, with the last reason', async () => {
  const logs = [];
  const { d } = deps({ guards: ['2 jobs queued', 'a build is running (#7 experiment)'] });
  d.log = l => logs.push(l);
  assert.equal((await nightlyPrune({ ...d, now: at('2026-12-26T03:05:00Z') })).did, 'blocked');
  assert.equal((await nightlyPrune({ ...d, now: at('2026-12-26T06:55:00Z') })).did, 'blocked');
  assert.deepEqual(logs, [], 'blocked ticks are not logged');
  assert.equal((await nightlyPrune({ ...d, now: at('2026-12-26T07:01:00Z') })).did, 'not-due');
  assert.deepEqual(logs, ['prune: skipped tonight (2026-12-26), busy until 07:00 UTC (a build is running (#7 experiment))']);
  await nightlyPrune({ ...d, now: at('2026-12-26T09:00:00Z') });
  assert.equal(logs.length, 1, 'once');
  // a runner that was down from the blocked night until the next window: the skipped line first, then the prune
  const n = deps({ guards: ['2 jobs queued'] }); const l2 = []; n.d.log = l => l2.push(l);
  await nightlyPrune({ ...n.d, now: at('2026-12-26T03:05:00Z') });
  assert.equal((await nightlyPrune({ ...n.d, now: at('2026-12-27T03:05:00Z') })).did, 'pruned');
  assert.match(l2[0], /skipped tonight \(2026-12-26\)/);
});

test('prune: the night is saved as done before the delete starts', async () => {
  const { d } = deps(); let seen = null, saved = null;
  d.persist = () => { saved = JSON.parse(JSON.stringify(d.memo)); };
  d.prune = async () => { seen = saved; return OK; };
  await nightlyPrune({ ...d, now: at('2026-12-26T03:05:00Z') });
  assert.equal(seen.day, '2026-12-26');
  assert.equal(seen.did, 'started');
});

// the runner's side: state.json written by save(), read back by a "restarted" runner
function runnerLike(file, over = {}) {
  const state = (() => { try { return { queue: [], ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return { queue: [] }; } })();
  const status = { running: null, waiting: null, prune: state.prune || null };
  const calls = [], logs = [];
  const tick = pruner({
    cfg: pruneConfig({}), state, status, log: l => logs.push(l),
    save: () => fs.writeFileSync(file, JSON.stringify(state)),
    guard: () => null, lock: () => { calls.push('lock'); return true; }, unlock: () => calls.push('unlock'),
    prune: async days => { calls.push(`prune ${days}`); return OK; }, ...over,
  });
  return { state, status, calls, logs, tick };
}

test('prune wiring: state.prune is kept over a restart; a restarted runner does not prune again that night', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-state-')), file = path.join(dir, 'state.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = runnerLike(file);
  assert.equal((await a.tick(at('2026-12-26T03:05:00Z'))).did, 'pruned');
  assert.deepEqual(a.logs.slice(-1), ["prune: deleted 4 run(s), 12 MB, older than 3 days; each scene's newest kept (2)"]);
  const kept = JSON.parse(fs.readFileSync(file, 'utf8')).prune;
  assert.equal(kept.day, '2026-12-26'); assert.equal(kept.did, 'pruned'); assert.equal(kept.runs, 4); assert.equal(kept.mb, 12);
  const b = runnerLike(file);
  assert.equal(b.status.prune.did, 'pruned', 'the status shows the last prune at start');
  assert.equal((await b.tick(at('2026-12-26T03:40:00Z'))).did, 'not-due');
  assert.deepEqual(b.calls, []);
  assert.equal((await b.tick(at('2026-12-27T03:05:00Z'))).did, 'pruned', 'the next night again');
});

test('prune wiring: a restart in the middle of the delete never prunes twice that night', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-state-')), file = path.join(dir, 'state.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let second = null;
  // the delete is "interrupted": while it runs, a new runner starts from what is on disk
  const a = runnerLike(file, { prune: async () => { second = runnerLike(file); return { code: null, out: '', err: 'killed' }; } });
  await a.tick(at('2026-12-26T03:05:00Z'));
  assert.equal(second.state.prune.did, 'started');
  assert.equal((await second.tick(at('2026-12-26T03:07:00Z'))).did, 'not-due');
  assert.deepEqual(second.calls, [], 'no second prune, no lock');
  assert.match(statusLine(second.status.prune), /started .*not finished/);
});

test('prune wiring: the guard reads the runner\'s live queue, running build and GPU gate', () => {
  const state = { queue: [] }, status = { running: null, waiting: null };
  const g = guardFor({ state, status, gpuLock: path.join(os.tmpdir(), 'no-such-gpu.lock'), testPrLock: path.join(os.tmpdir(), 'no-such-test-pr.lock') });
  assert.equal(g(), null);
  state.queue = [{ pr: 1 }];                     // work() replaces the array: the guard must see the new one
  assert.match(g(), /1 job queued/);
  state.queue = []; status.running = { pr: 7, page: 'experiment' };
  assert.match(g(), /build is running/);
  status.running = null; status.waiting = { pr: 8, page: 'x' };
  assert.match(g(), /GPU gate/);
});

test('prune wiring: the status line', () => {
  const ago = () => '5h ago', short = s => s;
  assert.equal(statusLine(undefined), '  prune: not reported (a runner from before the nightly prune)');
  assert.equal(statusLine(null), '  prune: not yet');
  assert.equal(statusLine({ did: 'pruned', at: 'x', runs: 41, mb: 6200, waiting: null }, { ago, short }), '  prune: pruned 5h ago (41 run(s), 6200 MB)');
  assert.equal(statusLine({ did: 'failed', at: 'x', why: 'exit 3', waiting: '2 jobs queued' }, { ago, short }), '  prune: failed 5h ago: exit 3; waits: 2 jobs queued');
  assert.equal(statusLine({ did: 'pruned', at: 'x', runs: 1, mb: 2, skipped: '2026-12-26' }, { ago, short }), '  prune: pruned 5h ago (1 run(s), 2 MB); night 2026-12-26 skipped (busy)');
});

test('prune wiring: runner.mjs uses it, the delete is the runner\'s child, and stop() kills that child before unlocking', () => {
  const src = fs.readFileSync(path.join(REPO, 'qa/runner/runner.mjs'), 'utf8');
  assert.match(src, /const pruneTick = pruner\(\{/);
  assert.match(src, /guard: guardFor\(\{ state, status, gpuLock: GPU\.lock, testPrLock: CFG\.testPrLock \}\)/);
  const call = src.slice(src.indexOf("'prune-runs.sh'"), src.indexOf('\n', src.indexOf("'prune-runs.sh'")));
  assert.doesNotMatch(call, /quiet: true/, 'a quiet run is not the child stop() kills');
  assert.match(src, /await maybeSelfUpdate\(\);\n  await maybePrune\(\);/);
  const stop = src.slice(src.indexOf('function stop('), src.indexOf('function stop(') + 400);
  assert.ok(stop.indexOf('process.kill(-child.pid') < stop.indexOf('gpuUnlock()'), 'the child dies before the GPU lock is given back');
});
