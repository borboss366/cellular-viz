// How the runner stops (its stop(), on SIGTERM or SIGINT): the running child first, then the GPU lock. The child is a
// build or the nightly prune's delete (prune.mjs), run detached in its own process group; giving the lock back while
// it still runs would let the next job start beside it (review 2 of #611). So: SIGTERM to the group, wait for it to
// exit, SIGKILL after a bound, wait again, and only then save, unlock and close.

/** → true when the process has exited (or had before), false after ms */
export function waitExit(p, ms) {
  if (p.exitCode !== null || p.signalCode !== null) return Promise.resolve(true);
  return new Promise(resolve => {
    const t = setTimeout(() => { p.off('exit', done); resolve(false); }, ms);
    function done() { clearTimeout(t); resolve(true); }
    p.once('exit', done);
  });
}

/** SIGTERM to the child's group, then SIGKILL after termMs. → 'none' | 'term' (it exited on SIGTERM) | 'kill' | 'stuck' */
export async function stopChild(p, { termMs = 10e3, killMs = 3e3, kill = process.kill.bind(process) } = {}) {
  if (!p) return 'none';
  if (p.exitCode !== null || p.signalCode !== null) return 'none';
  try { kill(-p.pid, 'SIGTERM'); } catch {}
  if (await waitExit(p, termMs)) return 'term';
  try { kill(-p.pid, 'SIGKILL'); } catch {}
  return (await waitExit(p, killMs)) ? 'kill' : 'stuck';
}

/** the runner's stop, in order: the child stopped and gone, then save(), unlock(), close(). → how the child ended */
export async function shutdown({ child, save = () => {}, unlock = () => {}, close = () => {}, log = () => {}, ...opts }) {
  const how = await stopChild(child, opts);
  if (how === 'kill') log('the child did not stop on SIGTERM; killed');
  if (how === 'stuck') log('the child did not exit even on SIGKILL; giving the GPU lock back anyway');
  try { save(); } catch (e) { log(`could not save the state: ${e.message}`); }
  unlock();
  close();
  return how;
}
