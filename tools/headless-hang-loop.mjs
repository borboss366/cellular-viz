// tools/headless-hang-loop.mjs: the loop for #707 (suite runs that hung for hours with a headless Chrome open). N
// workers at once (tools/headless-hang-worker.mjs, each in a node of its own as a test file is under `node --test`),
// each under a time limit (tools/child-limit.mjs): one past --limit ms is counted as hung and stopped (SIGTERM, which
// its lib turns into an exit that kills its Chrome; SIGKILL to what is left 5 s later). Each worker reports the
// DevTools port its Chrome got, so a hang can be matched to two Chromes on one port.
//
//   node tools/headless-hang-loop.mjs [--n 12] [--rounds 40] [--hold 2000] [--limit 20000] [--pin] [--stagger 0]
//
// --pin: every worker's Math.random returns 0.5, which pinned the lib's old port draw (9300 + a random 0..499) to one
// port: a forced collision. With the DevTools port 0 (#707's fix) it changes nothing.
// --stagger ms: worker i starts i x ms later and holds i x ms longer, so the Chrome that holds a shared port is the
// first to close (with --pin --n 2 --stagger 1500: the second worker drives the first's Chrome and outlives it).
// Every worker has exited by the time a round is counted; on Ctrl-C, a kill or an error the workers still running get
// SIGTERM (their lib kills their Chromes).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnLimited } from './child-limit.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : Number(args[i + 1]); };
const N = opt('--n', 12), ROUNDS = opt('--rounds', 40), HOLD = opt('--hold', 2000), LIMIT = opt('--limit', 20000), PIN = args.includes('--pin'), STAGGER = opt('--stagger', 0);
const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'headless-hang-worker.mjs');

const live = new Set();
const stopAll = () => { for (const k of live) try { k.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stopAll);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));

function run(i) {
  const kid = spawnLimited('headless-hang-loop', process.execPath, [WORKER], { stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HANG_HOLD_MS: String(HOLD + i * STAGGER), HANG_PIN: PIN ? '1' : '' } }, LIMIT);
  live.add(kid);
  let out = '', err = ''; kid.stdout.on('data', d => { out += d; }); kid.stderr.on('data', d => { err += d; });
  const port = () => /port (\S+)/.exec(out)?.[1] ?? '-';
  return kid.exited.then(
    ({ code }) => ({ state: code === 0 && out.includes('ok') ? 'ok' : 'failed', port: port(), why: err.trim().split('\n').pop() }),
    e => ({ state: /time limit/.test(e.message) ? 'hung' : 'failed', port: port(), why: e.message }))
    .finally(() => live.delete(kid));
}

let hung = 0, failed = 0, hungShared = 0, roundsHung = 0;
for (let r = 0; r < ROUNDS; r++) {
  const res = await Promise.all(Array.from({ length: N }, (_, i) => new Promise(ok => setTimeout(ok, i * STAGGER)).then(() => run(i))));
  const count = {}; for (const x of res) count[x.port] = (count[x.port] || 0) + 1;
  const h = res.filter(x => x.state === 'hung'), f = res.filter(x => x.state === 'failed');
  const shared = h.filter(x => x.port !== '-' && count[x.port] > 1).length;
  hung += h.length; failed += f.length; hungShared += shared; if (h.length) roundsHung++;
  const ports = Object.entries(count).filter(([p, n]) => n > 1 && p !== '-').map(([p, n]) => `${p}x${n}`).join(' ') || 'none';
  console.log(`round ${r + 1}: ${h.length} hung (${shared} on a shared port; ports of the hung: ${h.map(x => x.port).join(' ') || '-'}), ${f.length} failed${f.length ? ' (' + [...new Set(f.map(x => x.why))].join(' | ') + ')' : ''}; ports shared: ${ports}`);
}
console.log(`total: ${hung} hung of ${N * ROUNDS} workers (${hungShared} on a shared port), in ${roundsHung} of ${ROUNDS} rounds; ${failed} failed (${N} at once${PIN ? ', --pin' : ''}${STAGGER ? ', --stagger ' + STAGGER : ''})`);
