// The runner's nightly prune (prune.mjs): the scheduling rule only (idle only, once a night in the quiet hours, the day
// count 3), and one run of the real qa/prune-runs.sh through it on a made QA tree. prune-runs.sh's own checks are tested
// in cv-runner.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PRUNE_DAYS, pruneConfig, notDue, parseSummary, nightlyPrune } from '../prune.mjs';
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
