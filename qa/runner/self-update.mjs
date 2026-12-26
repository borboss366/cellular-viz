// The runner updates itself (#517; the user, 25 Dec: "yes, the runner may run update-runner by itself" when main has
// moved under qa/ or the pages the box serves, and the queue is idle). Until then update-runner.sh was run by hand
// after a runner change merged, and nobody could see from the repo whether it had been (#568, #572, #578).
//
// When the runner is idle it fetches main into its own clone (RUNNER_HOME, a fetch only: the working tree does not
// move) every RUNNER_SELF_UPDATE_MIN minutes. If main is ahead and a commit in between touches qa/, experiments/ or
// tools/ (the runner's code, the viewer's qa/serve.mjs, the conductor's pages, the catalogue the runner imports), it
// runs qa/update-runner.sh, the same script a person runs: git pull --ff-only, then it stops this runner and the
// viewer, and systemd starts both on the new code.
//
// The guard (why it can never pull under a running test):
//   - the runner's queue is empty, nothing is running and nothing waits at the GPU gate;
//   - no test-pr run holds its lock (/tmp/test-pr.lock: test-pr reads flaky.mjs, skips.mjs and test-set.mjs from
//     this clone while it runs);
//   - the GPU lock is free (nobody's page check, test run or qa/gpu-lock.sh job), and the runner takes it itself for
//     the update, so neither can start until the update is done; then it checks the test-pr lock once more.
// A failed update (the pull is not a fast-forward, the script exits non-zero) is logged and not tried again for the
// same main commit, so it never loops; the next commit on main tries again.
//
//   RUNNER_SELF_UPDATE=0        off (the runner only says, in its status, that main is ahead)
//   RUNNER_SELF_UPDATE_MIN      minutes between looks at main (default 10)
//   TEST_PR_LOCK                test-pr's lock folder (default /tmp/test-pr.lock), as in qa/test-pr.sh
import fs from 'node:fs';
import path from 'node:path';

/** the paths whose change makes the box's running code or served pages old */
export const WATCHED = ['qa/', 'experiments/', 'tools/'];
export const watched = file => typeof file === 'string' && WATCHED.some(p => file.startsWith(p));

/** files changed between the running commit and main (git diff --name-only output) → those that matter */
export function relevant(nameOnly) {
  return String(nameOnly || '').split('\n').map(s => s.trim()).filter(watched);
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** the pid in a lock (the GPU lock file "pid date what", or test-pr's lock folder holding a pid file), if it lives */
export function liveLockPid(p) {
  let t = null;
  try { t = fs.statSync(p).isDirectory() ? fs.readFileSync(path.join(p, 'pid'), 'utf8') : fs.readFileSync(p, 'utf8'); } catch { return null; }
  const pid = parseInt(String(t).trim(), 10);
  return pid > 0 && pid !== process.pid && alive(pid) ? pid : null;
}

/**
 * May the runner update itself now? → null when it may, else the reason it may not (one line, for the log and status).
 * queue: the runner's queue; running, waiting: its status fields; gpuLock, testPrLock: the two lock paths.
 */
export function blockedBy({ queue = [], running = null, waiting = null, gpuLock, testPrLock, once = false } = {}) {
  if (once) return 'a --once run (qa/run-next.sh) never updates';
  if (running) return `a build is running (#${running.pr} ${running.page || ''})`.trim();
  if (waiting) return `a job waits at the GPU gate (#${waiting.pr} ${waiting.page || ''})`.trim();
  if (queue.length) return `${queue.length} job${queue.length > 1 ? 's' : ''} queued`;
  const t = testPrLock && liveLockPid(testPrLock);
  if (t) return `a test-pr run holds its lock (pid ${t})`;
  const g = gpuLock && liveLockPid(gpuLock);
  if (g) return `the GPU lock is held (pid ${g})`;
  return null;
}

/** the runner's guard over its live state (its queue, its running build, the job at its GPU gate) and the two locks;
 *  shared by the self-update and the nightly prune (prune.mjs). state.queue is read at each call: work() replaces it. */
export const guardFor = ({ state, status, gpuLock, testPrLock }) =>
  () => blockedBy({ queue: state.queue || [], running: status.running, waiting: status.waiting, gpuLock, testPrLock });

/**
 * One look at main, and the update when it is due and allowed. Every outside effect is passed in, so the test runs
 * it on temp clones and stubs:
 *   git(args) → stdout (throws on failure), run in the runner's clone
 *   guard() → null or a reason (blockedBy with the runner's live state)
 *   lock() → true when the GPU lock was taken; unlock()
 *   update() → {code, out, err}: qa/update-runner.sh
 *   memo: {failed?: sha} kept by the caller across looks
 * → {did: 'none'|'blocked'|'updated'|'failed'|'skipped', head, main, files, why}
 */
export async function lookAndUpdate({ git, guard, lock, unlock, update, memo = {}, enabled = true, log = () => {} }) {
  await git(['fetch', '-q', 'origin', 'main']);
  const head = (await git(['rev-parse', 'HEAD'])).trim(), main = (await git(['rev-parse', 'origin/main'])).trim();
  if (head === main) return { did: 'none', head, main, files: [] };
  // only a fast-forward: a clone that is not behind main (edited by hand, or ahead) is a person's to look at
  const isBehind = (await git(['merge-base', '--is-ancestor', head, main]).then(() => true, () => false));
  if (!isBehind) return { did: 'skipped', head, main, files: [], why: `the clone at ${head.slice(0, 7)} is not behind main ${main.slice(0, 7)}; not a fast-forward` };
  const files = relevant(await git(['diff', '--name-only', head, main]));
  if (!files.length) return { did: 'none', head, main, files, why: 'main moved, nothing under qa/, experiments/ or tools/' };
  if (!enabled) return { did: 'skipped', head, main, files, why: 'RUNNER_SELF_UPDATE=0' };
  if (memo.failed === main) return { did: 'skipped', head, main, files, why: `the update to ${main.slice(0, 7)} failed before; waits for the next commit on main` };
  let why = guard();
  if (why) return { did: 'blocked', head, main, files, why };
  if (!lock()) return { did: 'blocked', head, main, files, why: 'the GPU lock was taken just now' };
  let r;
  try {
    why = guard();   // test-pr may have taken its lock between the first look and ours (our own GPU lock is not counted)
    if (why) return { did: 'blocked', head, main, files, why };
    log(`self-update: main ${main.slice(0, 7)} is ahead of the runner's ${head.slice(0, 7)} (${files.length} file${files.length > 1 ? 's' : ''} under qa/, experiments/, tools/); running qa/update-runner.sh`);
    r = await update();
  } finally { unlock(); }
  if (r.code !== 0) {
    memo.failed = main;
    return { did: 'failed', head, main, files, why: `update-runner.sh exit ${r.code}: ${String(r.err || r.out).trim().split('\n').slice(-2).join(' / ')}` };
  }
  return { did: 'updated', head, main, files, out: String(r.out || '').trim() };
}
