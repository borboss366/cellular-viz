// tools/headless-hang-worker.mjs: one worker of tools/headless-hang-loop.mjs (#707), in a node of its own as a test
// file is under `node --test`. launchChrome (its Chrome muted and headless, closed on every exit path by the lib's
// handlers), one page, Runtime.evaluate every 50 ms for HANG_HOLD_MS, close. Prints the DevTools port its Chrome got.
//   HANG_HOLD_MS=2000 [HANG_PIN=1] node tools/headless-hang-worker.mjs
// HANG_PIN=1: Math.random returns 0.5, which pinned the lib's old port draw (9300 + a random 0..499) to one port.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { launchChrome } from './headless-lib.mjs';

if (process.env.HANG_PIN === '1') Math.random = () => 0.5;
const HOLD = Number(process.env.HANG_HOLD_MS || 2000);
const C = await launchChrome({ prefix: 'hangloop-', name: 'hangloop' });
// the port its Chrome was started with (the lib's command line), or the one Chrome wrote in the profile for port 0
const line = execFileSync('ps', ['-ax', '-o', 'args'], { encoding: 'utf8' }).split('\n').find(l => l.includes('--user-data-dir=' + C.prof) && !l.includes('--type='));
let port = /--remote-debugging-port=(\d+)/.exec(line || '')?.[1];
if (port === '0') try { port = fs.readFileSync(C.prof + '/DevToolsActivePort', 'utf8').split('\n')[0]; } catch { /* not there */ }
console.log('port ' + port);
const p = await C.openPage({ url: 'about:blank' });
for (const t0 = Date.now(); Date.now() - t0 < HOLD; ) { await p.evaluate('1+1'); await new Promise(r => setTimeout(r, 50)); }
await p.close(); await C.close(); console.log('ok'); process.exit(0);
