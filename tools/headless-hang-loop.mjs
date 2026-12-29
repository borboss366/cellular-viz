// tools/headless-hang-loop.mjs: the loop for #707 (suite runs that hung for hours with a headless Chrome open). N
// workers at once, each a node of its own as a test file is under `node --test`: launchChrome from tools/headless-lib.mjs,
// one page, Runtime.evaluate every 50 ms for --hold ms, close. A worker that has not finished in --limit ms is counted
// as hung and stopped with SIGTERM (its exit handler kills its Chrome). Each worker reports the DevTools port its
// Chrome was started with, so a hang can be matched to two Chromes on one port.
//
//   node tools/headless-hang-loop.mjs [--n 12] [--rounds 40] [--hold 2000] [--limit 20000] [--pin] [--stagger 0]
//
// --pin: every worker's Math.random returns 0.5, which pinned the lib's old port draw (9300 + a random 0..499) to one
// port: a forced collision. With the DevTools port 0 (#707's fix) it changes nothing.
// --stagger ms: worker i starts i x ms later and holds i x ms longer, so the Chrome that holds a shared port is the
// first to close (with --pin --n 2 --stagger 1500: the second worker drives the first's Chrome and outlives it).
// Chromes: muted, headless, temp profiles named hangloop-*, all closed by the time it prints its total.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : Number(args[i + 1]); };
const N = opt('--n', 12), ROUNDS = opt('--rounds', 40), HOLD = opt('--hold', 2000), LIMIT = opt('--limit', 20000), PIN = args.includes('--pin'), STAGGER = opt('--stagger', 0);
const LIB = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'headless-lib.mjs')).href;
// the port its Chrome was started with (the lib's command line), and the one Chrome wrote in the profile
const worker = i => `
${PIN ? 'Math.random = () => 0.5;' : ''}
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const { launchChrome } = await import(${JSON.stringify(LIB)});
const C = await launchChrome({ prefix: 'hangloop-', name: 'hangloop' });
const line = execFileSync('ps', ['-ax', '-o', 'args'], { encoding: 'utf8' }).split('\\n').find(l => l.includes('--user-data-dir=' + C.prof) && !l.includes('--type='));
let port = /--remote-debugging-port=(\\d+)/.exec(line || '')?.[1];
if (port === '0') try { port = fs.readFileSync(C.prof + '/DevToolsActivePort', 'utf8').split('\\n')[0]; } catch {}
console.log('port ' + port);
const p = await C.openPage({ url: 'about:blank' });
const t0 = Date.now(); while (Date.now() - t0 < ${HOLD + i * STAGGER}) { await p.evaluate('1+1'); await new Promise(r => setTimeout(r, 50)); }
await p.close(); await C.close(); console.log('ok'); process.exit(0);`;

let hung = 0, failed = 0, hungShared = 0, roundsHung = 0;
for (let r = 0; r < ROUNDS; r++) {
  const res = await Promise.all(Array.from({ length: N }, (_, i) => new Promise(r => setTimeout(r, i * STAGGER)).then(() => new Promise(done => {
    const kid = spawn(process.execPath, ['--input-type=module', '-e', worker(i)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = ''; kid.stdout.on('data', d => { out += d; }); kid.stderr.on('data', d => { err += d; });
    const port = () => /port (\S+)/.exec(out)?.[1] ?? '-';
    const t = setTimeout(() => { kid.kill('SIGTERM'); done({ state: 'hung', port: port() }); }, LIMIT);
    kid.on('exit', code => { clearTimeout(t); done({ state: code === 0 && out.includes('ok') ? 'ok' : 'failed', port: port(), why: err.trim().split('\n').pop() }); });
  }))));
  const count = {}; for (const x of res) count[x.port] = (count[x.port] || 0) + 1;
  const h = res.filter(x => x.state === 'hung'), f = res.filter(x => x.state === 'failed');
  const shared = h.filter(x => x.port !== '-' && count[x.port] > 1).length;
  hung += h.length; failed += f.length; hungShared += shared; if (h.length) roundsHung++;
  const ports = Object.entries(count).filter(([p, n]) => n > 1 && p !== '-').map(([p, n]) => `${p}x${n}`).join(' ') || 'none';
  console.log(`round ${r + 1}: ${h.length} hung (${shared} on a shared port; ports of the hung: ${h.map(x => x.port).join(' ') || '-'}), ${f.length} failed${f.length ? ' (' + [...new Set(f.map(x => x.why))].join(' | ') + ')' : ''}; ports shared: ${ports}`);
}
console.log(`total: ${hung} hung of ${N * ROUNDS} workers (${hungShared} on a shared port), in ${roundsHung} of ${ROUNDS} rounds; ${failed} failed (${N} at once${PIN ? ', --pin' : ''}${STAGGER ? ', --stagger ' + STAGGER : ''})`);
