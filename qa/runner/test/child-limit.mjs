// A child a test spawns that starts a headless Chrome (or a stand-in for one), under a time limit (#707). Past the
// limit the child gets SIGTERM, which its own handlers turn into an exit that kills its Chrome (tools/headless-lib.mjs),
// then SIGKILL 5 s later if it is still there; `exited` then rejects with the test file's name, the child's command
// line and the limit, so a suite run fails there instead of hanging on it for hours. node:test's own `timeout` ends
// the test but leaves the child running, and with it the run.
//
//   const kid = spawnLimited('scene-strip.test.mjs', process.execPath, [tool, ...args], { stdio }, 60e3);
//   const { code, signal } = await kid.exited;
import path from 'node:path';
import { spawn } from 'node:child_process';

export function spawnLimited(file, cmd, args, opts, limitMs) {
  const kid = spawn(cmd, args, opts);
  const what = [path.basename(cmd), ...args.map(a => (path.isAbsolute(a) ? path.basename(a) : a))].join(' ');
  let over = false, hard = null;
  const limit = setTimeout(() => {
    over = true;
    try { kid.kill('SIGTERM'); } catch { /* gone */ }
    hard = setTimeout(() => { try { kid.kill('SIGKILL'); } catch { /* gone */ } }, 5000);
  }, limitMs);
  kid.exited = new Promise((resolve, reject) => kid.on('exit', (code, signal) => {
    clearTimeout(limit); clearTimeout(hard);
    if (over) reject(new Error(`${file}: \`${what}\` ran past its time limit of ${Math.round(limitMs / 1000)} s and was stopped`));
    else resolve({ code, signal });
  }));
  // a test that failed before it awaited `exited` is still a failed test, not an unhandled rejection on top of it;
  // `await kid.exited` still throws
  kid.exited.catch(() => {});
  return kid;
}
