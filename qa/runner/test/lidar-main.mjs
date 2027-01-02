// For the lidar tests (lidar-home.test.mjs, lidar-mqtt.test.mjs): the show's `bodies` from main's bridge, made on this
// machine from main's own code, so that "the same bytes as main" is checked on any platform. Numbers frozen on one
// machine are not: the box's Linux failed #749 on hashes made on the Mac (its float results differ in the last bits,
// as the frozen camera records already say per platform).
// MAIN: main before the lidar's home side (#748's merge). Its four files are read from git into a temp folder and
// imported from there; the box's test run is a full clone with the pull request's head, so the commit is in it.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto'; import { fileURLToPath, pathToFileURL } from 'node:url';

export const MAIN = '6f7a2731';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const FILES = ['lidar/bridge.mjs', 'experiments/bodies-scan.mjs', 'experiments/bodies-fake-scan.mjs', 'experiments/bodies-fake.mjs'];
export const AREAS = { room: { x0: -3, x1: 6, y0: 0, y1: 5, turn: 0 }, turned: { x0: -2.5, x1: 2.5, y0: 0.3, y1: 4, turn: 30 } };

let main = null;
// main's createBridge; throws with a word why if main's commit is not in this checkout
export async function mainBridge() {
  if (main) return main;
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lidar-main-'));
  try {
    for (const f of FILES) {
      let text; try { text = execFileSync('git', ['show', `${MAIN}:${f}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { throw new Error(`main's ${f} at ${MAIN} is not in this checkout (a shallow clone?): ${String(e.stderr || e.message).trim()}`); }
      fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), text);
    }
    main = (await import(pathToFileURL(path.join(d, 'lidar/bridge.mjs')).href)).createBridge;
    return main;
  } finally { fs.rmSync(d, { recursive: true, force: true }); }   // imported already: the modules are in memory
}

// sha256 (16 hex digits) of the bodies messages of `scans` through one bridge
export function showHash(bridge, scans, wall0 = 1.7e12) {
  const h = createHash('sha256');
  scans.forEach((s, i) => h.update(JSON.stringify(bridge.scan({ t: s.t, mm: s.mm, wall: wall0 + i * 100 })) + '\n'));
  return h.digest('hex').slice(0, 16);
}
