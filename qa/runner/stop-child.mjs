// How the runner stops (its stop(), on SIGTERM or SIGINT): the running child first, then the GPU lock. The child is a
// build or the nightly prune's delete (prune.mjs), run detached in its own process group; giving the lock back while
// any of that group still runs would let the next job start beside it (reviews 2 and 3 of #611). The leader exiting is
// not enough: its sh may end on SIGTERM while a grandchild (rm -rf, Chromium) goes on. So: SIGTERM to the group, wait
// until the leader has exited AND the group is empty, SIGKILL to the group after a bound, wait again, and only then
// save, unlock and close.

const exited = p => p.exitCode !== null || p.signalCode !== null;
/** is any process of the group still there? (signal 0 to the group: ESRCH when it is empty) */
export function groupAlive(pgid, kill = process.kill.bind(process)) {
  try { kill(-pgid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** → true when the leader has exited and its group is empty, false after ms */
export function waitGone(p, ms, { alive = groupAlive, every = 50 } = {}) {
  const t0 = Date.now();
  return new Promise(resolve => {
    const look = () => {
      if (exited(p) && !alive(p.pid)) return resolve(true);
      if (Date.now() - t0 >= ms) return resolve(false);
      setTimeout(look, every);
    };
    look();
  });
}

/** SIGTERM to the child's group, then SIGKILL to the group after termMs.
 *  → 'none' | 'term' (the whole group went on SIGTERM) | 'kill' | 'stuck' */
export async function stopChild(p, { termMs = 10e3, killMs = 3e3, kill = process.kill.bind(process), alive = groupAlive } = {}) {
  if (!p) return 'none';
  if (exited(p) && !alive(p.pid)) return 'none';
  try { kill(-p.pid, 'SIGTERM'); } catch {}
  if (await waitGone(p, termMs, { alive })) return 'term';
  try { kill(-p.pid, 'SIGKILL'); } catch {}
  return (await waitGone(p, killMs, { alive })) ? 'kill' : 'stuck';
}

/** the runner's stop, in order: the child's whole group stopped and gone, then save(), unlock(), close(). → how it ended */
export async function shutdown({ child, save = () => {}, unlock = () => {}, close = () => {}, log = () => {}, ...opts }) {
  const how = await stopChild(child, opts);
  if (how === 'kill') log('the child\'s group did not stop on SIGTERM; killed');
  if (how === 'stuck') log('the child\'s group did not go even on SIGKILL; giving the GPU lock back anyway');
  try { save(); } catch (e) { log(`could not save the state: ${e.message}`); }
  unlock();
  close();
  return how;
}
