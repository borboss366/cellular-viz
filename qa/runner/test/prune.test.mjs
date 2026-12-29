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
import { PRUNE_DAYS, PRUNE_CAP_MB, pruneConfig, notDue, parseSummary, pruneLog, nightlyPrune, pruner, statusLine, nightMarker, lockOrFull } from '../prune.mjs';
import { guardFor, blockedBy } from '../self-update.mjs';
import { shutdown, stopChild } from '../stop-child.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const at = iso => Date.parse(iso);
const OK = { code: 0, out: "deleted  01-gray-scott/runs/x  10 KB\nprune-runs: 4 run(s) older than 3 days (12 MB) deleted; each scene's newest run kept (2)\n", err: '' };

function deps({ guards = [], lockOk = true, result = OK } = {}) {
  const calls = [];
  return {
    calls,
    d: {
      cfg: pruneConfig({ RUNNER_PRUNE: '1' }), memo: {},
      guard: () => { calls.push('guard'); return guards.length ? guards.shift() : null; },
      lock: () => { calls.push('lock'); return lockOk; }, unlock: () => calls.push('unlock'),
      prune: async (days, capMb) => { calls.push(`prune ${days} ${capMb}`); return result; },
    },
  };
}

test('prune: the day count is 3, the user\'s word; the env cannot change it; quiet hours 3 to 7 UTC by default', () => {
  assert.equal(PRUNE_DAYS, 3);
  assert.deepEqual(pruneConfig({}), { enabled: false, hour: 3, until: 7, days: 3, capMb: 8000 }, 'off by default (the user, 29 Dec)');
  assert.equal(pruneConfig({ RUNNER_PRUNE: '1' }).enabled, true);
  for (const v of ['', 'yes', 'true', '2']) assert.equal(pruneConfig({ RUNNER_PRUNE: v }).enabled, false, `RUNNER_PRUNE=${v}`);
  assert.equal(pruneConfig({ RUNNER_PRUNE_DAYS: '30' }).days, 3);
  assert.equal(pruneConfig({ RUNNER_PRUNE: '0' }).enabled, false);
  assert.deepEqual(pruneConfig({ RUNNER_PRUNE: '1', RUNNER_PRUNE_HOUR: '22' }), { enabled: true, hour: 22, until: 24, days: 3, capMb: 8000 });
  assert.equal(pruneConfig({ RUNNER_PRUNE_HOUR: 'x', RUNNER_PRUNE_UNTIL: '2' }).until, 7, 'bad values fall back');
});

test('prune: the size cap is 8000 MB by default; RUNNER_PRUNE_CAP_MB sets it, bounded to 100..1000000', () => {
  assert.equal(PRUNE_CAP_MB, 8000);
  assert.equal(pruneConfig({ RUNNER_PRUNE_CAP_MB: '12000' }).capMb, 12000);
  for (const bad of ['x', '', '-5', '0', '99', '1000001', '100GB', '100_000', '12000.5', '1e4']) assert.equal(pruneConfig({ RUNNER_PRUNE_CAP_MB: bad }).capMb, 8000, `bad value ${JSON.stringify(bad)} falls back`);
  assert.equal(pruneConfig({ RUNNER_PRUNE_CAP_MB: '100' }).capMb, 100);
  assert.equal(pruneConfig({ RUNNER_PRUNE_CAP_MB: ' 9000 ' }).capMb, 9000, 'spaces around the digits are fine');
  assert.equal(pruneConfig({ RUNNER_PRUNE_HOUR: '4am' }).hour, 3, 'the hours read digits only too');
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
  assert.deepEqual(calls, ['guard', 'lock', 'guard', 'prune 3 8000', 'unlock']);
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

test('prune: a failed prune-runs.sh is logged once and waits for the next night; RUNNER_PRUNE=0 and the default are off', async () => {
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
  const dflt = deps(); dflt.d.cfg = pruneConfig({});
  assert.deepEqual(await nightlyPrune({ ...dflt.d, now: at('2026-12-26T03:05:00Z') }), { did: 'off', why: 'off unless RUNNER_PRUNE=1' }, 'off by default (the user, 29 Dec)');
  assert.deepEqual(dflt.calls, []);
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
  // the form with --cap-mb (#692), under the cap and still over it; its listing is not a prune either
  const cap = "prune-runs: 9 run(s) (5100 MB) deleted: 4 older than 3 days (1200 MB), 5 over the cap of 8000 MB (3900 MB); 7990 MB left; each scene's newest run kept (20)";
  assert.deepEqual(parseSummary(`deleted  a/runs/x  1 KB\n${cap}\n`), { runs: 9, mb: 5100, kept: 20, ageRuns: 4, ageMb: 1200, capRuns: 5, cap: 8000, capDeletedMb: 3900, leftMb: 7990, over: false });
  const over = "prune-runs: 2 run(s) (10 MB) deleted: 0 older than 3 days (0 MB), 2 over the cap of 8000 MB (10 MB); 9100 MB left, over the cap; each scene's newest run kept (20)";
  assert.deepEqual(parseSummary(over), { runs: 2, mb: 10, kept: 20, ageRuns: 0, ageMb: 0, capRuns: 2, cap: 8000, capDeletedMb: 10, leftMb: 9100, over: true });
  assert.equal(parseSummary(cap.replace(') deleted:', ') would delete (run again with --delete):')), null);
});

test('prune: the log says how many went for age and for the cap, with the MB, and a second line when still over', () => {
  const cfg = pruneConfig({ RUNNER_PRUNE: '1' });
  assert.deepEqual(pruneLog(parseSummary(OK.out), cfg), ["prune: deleted 4 run(s), 12 MB, older than 3 days; each scene's newest kept (2)"], 'the old form as before');
  const r = { runs: 2, mb: 10, kept: 20, ageRuns: 0, ageMb: 0, capRuns: 2, cap: 8000, capDeletedMb: 10, leftMb: 9100, over: true };
  assert.deepEqual(pruneLog(r, cfg), [
    "prune: deleted 2 run(s), 10 MB: 0 older than 3 days (0 MB), 2 oldest for the cap of 8000 MB (10 MB); 9100 MB left; each scene's newest kept (20)",
    'prune: still over the cap: 9100 MB left, the cap is 8000 MB; only each scene\'s newest run (20) is left, and those are never deleted',
  ]);
  assert.equal(pruneLog({ ...r, over: false }, cfg).length, 1);
  assert.equal(statusLine({ did: 'pruned', at: 'x', runs: 2, mb: 10, leftMb: 9100, over: true }, { ago: () => '5h ago' }), '  prune: pruned 5h ago (2 run(s), 10 MB; 9100 MB left, over the cap)');
});

test('prune: through the real qa/prune-runs.sh on a made QA tree: 3 days, the newest of each scene kept', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-real-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const qa = path.join(root, 'qa-home');
  const mk = (scene, run) => { const p = path.join(qa, 'qa', scene, 'runs', run); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(path.join(p, 'check.md'), 'x'); return p; };
  const old = mk('01-gray-scott', '2026-12-20-0300-a'), edge = mk('01-gray-scott', '2026-12-23-0300-b'), newest = mk('01-gray-scott', '2026-12-25-0300-c');
  const lone = mk('09-riemann', '2026-12-01-0300-only');
  const { d } = deps();
  d.prune = async (days, capMb) => {
    const p = spawnSync('sh', [path.join(REPO, 'qa/prune-runs.sh'), '--qa-home', qa, '--days', String(days), '--cap-mb', String(capMb), '--delete', '--today', '2026-12-26'], { encoding: 'utf8' });
    return { code: p.status, out: p.stdout, err: p.stderr };   // the shape of the runner's run()
  };
  const r = await nightlyPrune({ ...d, now: at('2026-12-26T03:05:00Z') });
  assert.equal(r.did, 'pruned');
  assert.equal(r.runs, 1);
  assert.deepEqual([r.ageRuns, r.capRuns, r.over], [1, 0, false], 'a tiny tree is far under the 8000 MB cap');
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
    cfg: pruneConfig({ RUNNER_PRUNE: '1' }), state, status, log: l => logs.push(l),
    save: () => fs.writeFileSync(file, JSON.stringify(state)),
    guard: () => null, lock: () => { calls.push('lock'); return true; }, unlock: () => calls.push('unlock'),
    prune: async (days, capMb) => { calls.push(`prune ${days} ${capMb}`); return OK; }, ...over,
  });
  return { state, status, calls, logs, tick };
}

test('prune wiring: state.prune is kept over a restart; a restarted runner does not prune again that night', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-state-')), file = path.join(dir, 'state.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = runnerLike(file);
  assert.equal((await a.tick(at('2026-12-26T03:05:00Z'))).did, 'pruned');
  assert.deepEqual(a.logs.slice(-1), ["prune: deleted 4 run(s), 12 MB, older than 3 days; each scene's newest kept (2)"]);
  assert.match(a.logs.join('\n'), /deleting run folders older than 3 days, then the oldest while all of them are over 8000 MB/);
  const kept = JSON.parse(fs.readFileSync(file, 'utf8')).prune;
  assert.equal(kept.day, '2026-12-26'); assert.equal(kept.did, 'pruned'); assert.equal(kept.runs, 4); assert.equal(kept.mb, 12);
  const b = runnerLike(file);
  assert.equal(b.status.prune.did, 'pruned', 'the status shows the last prune at start');
  assert.equal((await b.tick(at('2026-12-26T03:40:00Z'))).did, 'not-due');
  assert.deepEqual(b.calls, []);
  assert.equal((await b.tick(at('2026-12-27T03:05:00Z'))).did, 'pruned', 'the next night again');
});

test('prune wiring: a tick with the cap\'s summary keeps leftMb and over in state.json and the status, and logs the over-cap line', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-state-')), file = path.join(dir, 'state.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = "deleted  a/runs/x  10240 KB\nprune-runs: still over the cap: 9100 MB left, the cap is 8000 MB; what is left is each scene's newest run (20), never deleted\n"
    + "prune-runs: 2 run(s) (10 MB) deleted: 0 older than 3 days (0 MB), 2 over the cap of 8000 MB (10 MB); 9100 MB left, over the cap; each scene's newest run kept (20)\n";
  const a = runnerLike(file, { prune: async () => ({ code: 0, out, err: '' }) });
  assert.equal((await a.tick(at('2026-12-26T03:05:00Z'))).did, 'pruned');
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8')).prune;
  assert.deepEqual([onDisk.runs, onDisk.mb, onDisk.leftMb, onDisk.over], [2, 10, 9100, true]);
  assert.deepEqual([a.status.prune.leftMb, a.status.prune.over], [9100, true]);
  assert.equal(statusLine(a.status.prune, { ago: () => '1m ago' }), '  prune: pruned 1m ago (2 run(s), 10 MB; 9100 MB left, over the cap)');
  assert.deepEqual(a.logs.slice(-2), [
    "prune: deleted 2 run(s), 10 MB: 0 older than 3 days (0 MB), 2 oldest for the cap of 8000 MB (10 MB); 9100 MB left; each scene's newest kept (20)",
    "prune: still over the cap: 9100 MB left, the cap is 8000 MB; only each scene's newest run (20) is left, and those are never deleted",
  ]);
  // the next night under the cap: over goes back to false, not left from the night before
  const b = runnerLike(file, { prune: async () => ({ code: 0, out: out.replace(', over the cap;', ';').replace('9100 MB left;', '7000 MB left;').replace('9100 MB left,', '7000 MB left,'), err: '' }) });
  await b.tick(at('2026-12-27T03:05:00Z'));
  assert.deepEqual([b.state.prune.leftMb, b.state.prune.over], [7000, false]);
});

test('prune wiring: a stop in the middle of the delete keeps the night "started" on disk; the restarted runner does not prune again', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-state-')), file = path.join(dir, 'state.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let stopping = false;
  // stop() signals the delete's group: run() resolves with code null while the runner is stopping
  const a = runnerLike(file, { stopping: () => stopping, prune: async () => { stopping = true; return { code: null, out: '', err: '' }; } });
  const r = await a.tick(at('2026-12-26T03:05:00Z'));
  assert.equal(r.did, 'stopped');
  assert.ok(!a.logs.some(l => /failed/.test(l)), 'no spurious failure in the log');
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8')).prune;   // read after the tick returned
  assert.equal(onDisk.did, 'started');
  assert.equal(onDisk.day, '2026-12-26');
  const b = runnerLike(file);
  assert.equal((await b.tick(at('2026-12-26T03:07:00Z'))).did, 'not-due');
  assert.deepEqual(b.calls, [], 'no second prune, no lock');
  assert.match(statusLine(b.status.prune), /started .*not finished/);
  // a real failure while not stopping is still a failure
  const c = runnerLike(path.join(dir, 'c.json'), { prune: async () => ({ code: 3, out: '', err: 'refused' }) });
  assert.equal((await c.tick(at('2026-12-26T03:05:00Z'))).did, 'failed');
});

test('prune wiring: with no marker, a save that fails (a full disk) marks nothing: no delete, the memo as it was, the next tick tries again', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-state-')), file = path.join(dir, 'state.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let full = true;
  const a = runnerLike(file);
  const real = fs.writeFileSync;
  const tick = pruner({
    cfg: pruneConfig({ RUNNER_PRUNE: '1' }), state: a.state, status: a.status, log: l => a.logs.push(l),
    save: () => { if (full) { const e = new Error('ENOSPC: no space left on device, write'); e.code = 'ENOSPC'; throw e; } real(file, JSON.stringify(a.state)); },
    guard: () => null, lock: () => { a.calls.push('lock'); return true; }, unlock: () => a.calls.push('unlock'),
    prune: async (days, capMb) => { a.calls.push(`prune ${days} ${capMb}`); return OK; },
  });
  const r = await tick(at('2026-12-26T03:05:00Z'));
  assert.equal(r.did, 'error');
  assert.deepEqual(a.calls, ['lock', 'unlock'], 'the lock given back, no delete');
  assert.deepEqual(a.state.prune, {}, 'the memo as it was: not marked done');
  assert.equal(a.status.prune.did, undefined);
  assert.match(a.logs.join('\n'), /prune: ENOSPC/);
  full = false;
  assert.equal((await tick(at('2026-12-26T03:07:00Z'))).did, 'pruned', 'the next tick, with room, prunes');
  // the blocked note rolls back the same way
  full = true;
  const m = { day: '2026-12-26', did: 'pruned' };
  await assert.rejects(nightlyPrune({ cfg: pruneConfig({ RUNNER_PRUNE: '1' }), memo: m, now: at('2026-12-27T03:05:00Z'), guard: () => 'busy', lock: () => true, unlock() {}, prune: async () => OK, persist: () => { throw new Error('ENOSPC'); } }), /ENOSPC/);
  assert.deepEqual(m, { day: '2026-12-26', did: 'pruned' });
});

test('prune on a full disk: state.json cannot be saved, the marker holds the night, it prunes to free space, and never twice', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-full-')), file = path.join(dir, 'state.json'), markerFile = path.join(dir, 'prune-night');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const enospc = () => { const e = new Error('ENOSPC: no space left on device, write'); e.code = 'ENOSPC'; throw e; };
  const make = (full, calls, logs) => {
    const state = (() => { try { return { queue: [], ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return { queue: [] }; } })();
    return { state, tick: pruner({
      cfg: pruneConfig({ RUNNER_PRUNE: '1' }), state, status: {}, markerFile, log: l => logs.push(l),
      save: () => (full() ? enospc() : fs.writeFileSync(file, JSON.stringify(state))),
      guard: () => null, lock: () => { calls.push('lock'); return true; }, unlock: () => calls.push('unlock'),
      prune: async (days, capMb) => { calls.push(`prune ${days} ${capMb}`); return OK; },
    }) };
  };
  const calls = [], logs = [];
  const a = make(() => true, calls, logs);   // the marker was made at start (an empty file, mtime 0: no night yet)
  assert.equal(fs.statSync(markerFile).mtimeMs, 0);
  assert.equal((await a.tick(at('2026-12-26T03:05:00Z'))).did, 'pruned', 'it prunes although nothing can be saved');
  assert.deepEqual(calls, ['lock', 'prune 3 8000', 'unlock']);
  assert.match(logs.join('\n'), /could not save the state \(ENOSPC\); the marker holds tonight, pruning to free space/);
  assert.equal(nightMarker(markerFile).day(), '2026-12-26', 'the marker\'s mtime holds the night');
  assert.equal(fs.existsSync(file), false, 'state.json was never written');
  // the same runner, later that night: not again (the memo in memory)
  assert.equal((await a.tick(at('2026-12-26T03:30:00Z'))).did, 'not-due');
  // a restarted runner, state.json still without the night: the marker stops it
  const c2 = [];
  const b = make(() => true, c2, []);
  assert.equal((await b.tick(at('2026-12-26T03:40:00Z'))).did, 'not-due');
  assert.deepEqual(c2, [], 'no second prune that night');
  assert.equal((await b.tick(at('2026-12-27T03:05:00Z'))).did, 'pruned', 'the next night again');
  // neither the save nor the marker can be written: no prune at all
  const c3 = [];
  const n = pruner({ cfg: pruneConfig({ RUNNER_PRUNE: '1' }), state: { queue: [] }, status: {}, markerFile: path.join(dir, 'no-such-dir', 'm'), save: enospc,
    guard: () => null, lock: () => { c3.push('lock'); return true; }, unlock: () => c3.push('unlock'), prune: async () => { c3.push('prune'); return OK; } });
  assert.equal((await n(at('2026-12-26T03:05:00Z'))).did, 'error');
  assert.deepEqual(c3, ['lock', 'unlock']);
});

test('prune on a full disk: the GPU lock that cannot be written is not a reason to keep the disk full', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-lock-')), lockFile = path.join(dir, 'gpu.lock');
  try {
    const logs = [];
    const l = lockOrFull(() => { fs.writeFileSync(lockFile, ''); const e = new Error('ENOSPC'); e.code = 'ENOSPC'; throw e; }, { lockFile, log: x => logs.push(x) });
    assert.equal(l(), true);
    assert.equal(fs.existsSync(lockFile), false, 'the empty lock file gpu.mjs left is taken away');
    assert.match(logs[0], /disk is full and the GPU lock cannot be written; pruning without it/);
    assert.equal(lockOrFull(() => false, { lockFile })(), false, 'a lock held by someone still blocks');
    assert.throws(() => lockOrFull(() => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); }, { lockFile })(), /EACCES/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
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
  assert.equal(statusLine({ off: true }), '  prune: off (RUNNER_PRUNE=1 turns it on)');
  assert.equal(statusLine({ off: true, did: 'pruned', at: 'x', runs: 2, mb: 10 }, { ago: () => '1d ago' }), '  prune: off (RUNNER_PRUNE=1 turns it on); the last: pruned 1d ago (2 run(s), 10 MB)');
  assert.equal(statusLine(null), '  prune: not yet');
  assert.equal(statusLine({ did: 'pruned', at: 'x', runs: 41, mb: 6200, waiting: null }, { ago, short }), '  prune: pruned 5h ago (41 run(s), 6200 MB)');
  assert.equal(statusLine({ did: 'failed', at: 'x', why: 'exit 3', waiting: '2 jobs queued' }, { ago, short }), '  prune: failed 5h ago: exit 3; waits: 2 jobs queued');
  assert.equal(statusLine({ did: 'pruned', at: 'x', runs: 1, mb: 2, skipped: '2026-12-26' }, { ago, short }), '  prune: pruned 5h ago (1 run(s), 2 MB); night 2026-12-26 skipped (busy)');
});

test('prune wiring: runner.mjs uses it, the delete is the runner\'s child, and stop() goes through shutdown()', () => {
  const src = fs.readFileSync(path.join(REPO, 'qa/runner/runner.mjs'), 'utf8');
  assert.match(src, /const pruneTick = pruner\(\{/);
  assert.match(src, /const runnerGuard = guardFor\(\{ state, status, gpuLock: GPU\.lock, testPrLock: CFG\.testPrLock \}\)/);
  const pr = src.slice(src.indexOf('const pruneTick = pruner({'), src.indexOf('\n});', src.indexOf('const pruneTick = pruner({')));
  assert.match(pr, /\n  guard: runnerGuard,/, 'the prune uses the shared guard');
  const su = src.slice(src.indexOf('async function maybeSelfUpdate('), src.indexOf('async function maybeSelfUpdate(') + 600);
  assert.match(su, /const guard = runnerGuard;/, 'the self-update uses the same guard');
  assert.doesNotMatch(src, /blockedBy\(/, 'no second copy of the guard in runner.mjs');
  assert.match(src, /stopping: \(\) => stopping/);
  assert.match(src, /markerFile: path\.join\(CFG\.state, 'prune-night'\)/);
  assert.match(src, /lock: lockOrFull\(\(\) => gpuTryLock\('runner prune'\), \{ lockFile: GPU\.lock, log \}\)/);
  const call = src.match(/^ {2}prune: \(days, capMb\) => run\('env', \[\.\.\.\(fs\.existsSync\('\/dev\/shm'\) \? \['TMPDIR=\/dev\/shm'\] : \[\]\), 'sh', path\.join\(RUNNER_HOME, 'qa', 'prune-runs\.sh'\)[^\n]*$/m);
  assert.ok(call, 'the prune\'s run() call is where this test looks for it');
  assert.match(call[0], /'--days', String\(days\), '--cap-mb', String\(capMb\), '--delete'/, 'the cap goes to prune-runs.sh');
  assert.doesNotMatch(call[0], /quiet/, 'a quiet run is not the child stop() ends');
  assert.match(src, /await maybeSelfUpdate\(\);\n  await maybePrune\(\);/);
  const at0 = src.indexOf('async function stop(');
  assert.ok(at0 >= 0, 'stop() is where this test looks for it');
  const stop = src.slice(at0, src.indexOf('\n}', at0));
  assert.match(stop, /await shutdown\(\{ child, save, unlock: gpuUnlock,/);
  assert.doesNotMatch(stop, /gpuUnlock\(\)|process\.kill/, 'stop() unlocks only through shutdown(), after the child is gone');
});

// stop-child.mjs with real processes: a detached group like run()'s, with a grandchild standing in for rm -rf
const group = (script = 'sleep 30 & wait') => spawn('sh', ['-c', script], { detached: true, stdio: 'ignore' });
const reap = (t, p) => t.after(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch {} });   // a broken stop never leaves the group behind
/** pgrep -g: the pids of the group, [] when it is empty; any other answer (no pgrep, an error) fails the test */
function groupPids(pgid) {
  const r = spawnSync('pgrep', ['-g', String(pgid)], { encoding: 'utf8' });
  if (r.status === 1) return [];
  assert.equal(r.status, 0, `pgrep -g ${pgid} failed: status ${r.status} ${r.error || r.stderr}`);
  return r.stdout.trim().split('\n').filter(Boolean);
}
/** wait until the group has `n` processes (the leader and its grandchild started) */
async function grown(p, n) {
  for (let i = 0; i < 40; i++) { if (groupPids(p.pid).length >= n) return; await new Promise(r => setTimeout(r, 50)); }
  assert.fail(`the group ${p.pid} never had ${n} processes`);
}

test('stop-child: the whole group goes on SIGTERM, and the GPU lock is given back only once it is empty', async t => {
  const p = group(); reap(t, p);
  await grown(p, 2);
  assert.ok(groupPids(p.pid).length >= 2, 'pgrep sees the leader and the grandchild first');
  const order = [];
  const how = await shutdown({ child: p, save: () => order.push('save'), unlock: () => order.push(`unlock, group: ${groupPids(p.pid).length}`), close: () => order.push('close'), termMs: 3000 });
  assert.equal(how, 'term', 'it went on the SIGTERM (without it, only the SIGKILL after the bound would end it)');
  assert.deepEqual(order, ['save', 'unlock, group: 0', 'close']);
});

test('stop-child: a grandchild that ignores SIGTERM outlives its leader: SIGKILL to the group after the bound, then the unlock', async t => {
  const p = group(`sh -c "trap '' TERM; while :; do sleep 0.1; done" & wait`); reap(t, p);
  await grown(p, 2);
  const order = [];
  const how = await shutdown({ child: p, unlock: () => order.push(`unlock, group: ${groupPids(p.pid).length}`), termMs: 500 });
  assert.equal(p.exitCode !== null || p.signalCode !== null, true, 'the leader is gone');
  assert.equal(how, 'kill', 'the leader went on SIGTERM, the grandchild only on SIGKILL');
  assert.deepEqual(order, ['unlock, group: 0']);
});

test('stop-child: a leader that ignores SIGTERM is killed after the bound; no kill at all → stuck', async t => {
  const p = group("trap '' TERM; while :; do sleep 0.1; done"); reap(t, p);
  await grown(p, 1);
  const order = [];
  const how = await shutdown({ child: p, unlock: () => order.push(`unlock, group: ${groupPids(p.pid).length}`), termMs: 300 });
  assert.equal(how, 'kill');
  assert.deepEqual(order, ['unlock, group: 0']);
  const q = group(); reap(t, q);
  await grown(q, 2);
  const r = await stopChild(q, { termMs: 200, killMs: 200, kill: () => {} });   // the kills removed
  assert.equal(r, 'stuck');
  assert.equal(await stopChild(null), 'none');
});

test('prune wiring: /api/status shows the prune live while it deletes, and "stopped during it" after a restart', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-state-')), file = path.join(dir, 'state.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let during = null;
  const a = runnerLike(file, { prune: async () => { during = { ...a.status.prune }; return OK; } });
  await a.tick(at('2026-12-26T03:05:00Z'));
  assert.equal(during.did, 'started');
  assert.equal(during.deleting, true);
  assert.equal(statusLine(during, { ago: () => '1m ago' }), '  prune: started 1m ago, still deleting');
  assert.equal(a.status.prune.did, 'pruned');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).prune.deleting, undefined, 'deleting is never saved');
  assert.equal(statusLine({ did: 'started', at: 'x' }, { ago: () => '2h ago' }), '  prune: started 2h ago, not finished (the runner stopped during it)');
});

test('prune off (the default since 29 Dec): the runner\'s status says off and keeps the last prune; nothing runs', async () => {
  const calls = [], state = { prune: { day: '2026-12-28', did: 'pruned', at: '2026-12-28T03:10:00Z', runs: 2, mb: 10 } }, status = {};
  const tick = pruner({ cfg: pruneConfig({}), state, status, save: () => calls.push('save'), guard: () => null,
    lock: () => { calls.push('lock'); return true; }, unlock: () => calls.push('unlock'), prune: async () => { calls.push('prune'); return { code: 0, out: '' }; } });
  assert.equal(status.prune.off, true, 'off from the start, before the first tick');
  assert.equal(status.prune.did, 'pruned');
  assert.equal((await tick(Date.parse('2026-12-29T03:05:00Z'))).did, 'off');
  assert.deepEqual(calls, []);
  assert.equal(status.prune.off, true);
  assert.equal(statusLine(status.prune, { ago: () => '1d ago' }), '  prune: off (RUNNER_PRUNE=1 turns it on); the last: pruned 1d ago (2 run(s), 10 MB)');
});
