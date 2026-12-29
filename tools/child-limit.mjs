// tools/child-limit.mjs: a child that starts a headless Chrome (or a stand-in for one), under a time limit (#707). Used
// by the tests that spawn such a tool and by tools/headless-hang-loop.mjs.
// Past the limit the child gets SIGTERM, which its own handlers turn into an exit that kills its Chrome
// (tools/headless-lib.mjs); 5 s later whatever is left of it gets SIGKILL: the child and every process under it, as
// listed by ps at that moment (a child stuck in its SIGTERM handler would otherwise leave its Chrome; review #715).
// `exited` then rejects with `label` (the test file's name), the command line and the limit, so a suite run fails there
// instead of hanging on it for hours. node:test's own `timeout` ends the test but leaves the child running, and with it
// the run. A child that cannot be spawned at all rejects at once, with the same label.
//
//   const kid = spawnLimited('scene-strip.test.mjs', process.execPath, [tool, ...args], { stdio }, 60e3);
//   const { code, signal } = await kid.exited;
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

export const KILL_AFTER_MS = 5000;

// every process under pid (children, theirs, ...), from one ps listing
export function descendants(pid) {
  let rows;
  try { rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)); } catch { return []; }
  const out = [], todo = [pid];
  while (todo.length) { const p = todo.pop(); for (const [c, pp] of rows) if (pp === p) { out.push(c); todo.push(c); } }
  return out;
}

export function spawnLimited(label, cmd, args, opts, limitMs) {
  if (typeof label !== 'string' || !label) throw new Error('spawnLimited: a label (the test file\'s name) first');
  if (!(Number.isFinite(limitMs) && limitMs > 0)) throw new Error(`spawnLimited (${label}): limitMs must be a number of ms above 0 (got ${limitMs})`);
  const kid = spawn(cmd, args, opts);
  const what = [path.basename(cmd), ...args.map(a => (path.isAbsolute(a) ? path.basename(a) : a))].join(' ');
  let over = false, hard = null;
  const limit = setTimeout(() => {
    over = true;
    try { kid.kill('SIGTERM'); } catch { /* gone */ }
    hard = setTimeout(() => {
      // the tree first (once the child is gone its children are re-parented and no longer found under it)
      for (const p of [...descendants(kid.pid), kid.pid]) try { process.kill(p, 'SIGKILL'); } catch { /* gone */ }
    }, KILL_AFTER_MS);
  }, limitMs);
  kid.exited = new Promise((resolve, reject) => {
    kid.on('error', e => { clearTimeout(limit); clearTimeout(hard); reject(new Error(`${label}: \`${what}\` did not start: ${e.message}`)); });
    kid.on('exit', (code, signal) => {
      clearTimeout(limit); clearTimeout(hard);
      if (over) reject(new Error(`${label}: \`${what}\` ran past its time limit of ${Math.round(limitMs / 1000)} s and was stopped`));
      else resolve({ code, signal });
    });
  });
  // a test that failed before it awaited `exited` is still a failed test, not an unhandled rejection on top of it;
  // `await kid.exited` still throws
  kid.exited.catch(() => {});
  return kid;
}
