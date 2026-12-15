#!/usr/bin/env node
// tools/start-show.mjs (run as tools/start-show.sh): the show from the Mac, served from a pin
// (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 2; docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md task 7, items 1 and 3).
//
//   sh tools/start-show.sh <name> [--dir <tracks folder>] [--in <input>] [--no-chrome] [--dry-run]
//
// 1. Reads ~/cv-shows/<name>/pin.json (CV_SHOWS= for another folder) and prints "party-dec, pinned 14 Dec, a1b2c3d".
// 2. Port 8790 is the show's, one pin at a time (the user, 14 Dec). Taken: refuses and says what holds it (a pin by
//    name; the tunnel: "close the tunnel"; another program).
// 3. Runs THE PIN'S OWN qa/conduct-serve.mjs from the pin's folder on 127.0.0.1:8790 with --label mac. Sessions go to
//    CONDUCTOR_SESSIONS, else ~/cv-shows/sessions/ (outside the pin); tracks (a playlist) from --dir, else
//    CONDUCTOR_TRACKS, else guest mode (no tracks folder). QA_HOME is not passed on. A tracks folder it cannot read
//    (macOS keeps Documents, Downloads and Desktop from the terminal) refuses: never 0 tracks in silence.
// 4. When /api/pin answers, runs the pin's tools/start-chrome.sh with the conductor and the stage on
//    http://localhost:8790 (--no-chrome: not). Then it stays in front: Ctrl-C stops the server.
//    The conductor opens with the show's query when the rig's line input is known: --in <input>, else BEATD_IN (the
//    same input start-beatd.sh takes, so one setting serves both): clock-conductor.html?clock=line&in=<input>&rec=0.
//    The input is the rig's, not the pin's: a pin plays on any rig, so pin.json never names a device. No input: /.
//
// Tests (qa/runner/test/start-show.test.mjs) set START_SHOW_PORT (a free port) and START_SHOW_LSOF (a file with
// lsof -F output) so no test ever takes 8790 or asks the real lsof.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { showsDir, NAME_RE } from './pin-set.mjs';
import { tracksDirError } from '../qa/conduct-serve.mjs';

const PinLine = createRequire(import.meta.url)('../experiments/pin-line.js');

export const SHOW_PORT = 8790, NODE_MAJOR = 26;
export class ShowError extends Error {}

/** "party-dec, pinned 14 Dec, a1b2c3d" (the same words as the pages' line, experiments/pin-line.mjs) */
export const pinText = pin => PinLine.text({ ...pin, pinned: true });

/** the pin's folder and pin.json, checked with the pin's own server code */
export async function loadPin(name, shows = showsDir()) {
  if (!NAME_RE.test(name || '')) throw new ShowError(`name ${name}: letters, digits and dashes only`);
  const dir = path.join(shows, name);
  if (!fs.existsSync(path.join(dir, 'pin.json'))) throw new ShowError(`${dir}: no pin there (make one with tools/pin-set.sh)`);
  if (!fs.existsSync(path.join(dir, 'qa', 'conduct-serve.mjs'))) throw new ShowError(`${dir}: no qa/conduct-serve.mjs in the pin`);
  const S = await import(path.join(dir, 'qa', 'conduct-serve.mjs'));
  if (typeof S.readPin !== 'function') throw new ShowError(`${dir}: this pin's server is older than pins (no /api/pin): pin again from main`);
  const { pin, error } = S.readPin(dir);
  if (error) throw new ShowError(`${dir}: ${error}`);
  if (pin.name !== name) throw new ShowError(`${dir}: pin.json names ${pin.name}`);
  return { dir, pin };
}

/** what listens on the port, by command name (lsof -F output: lines "c<command>") */
function listeners(port, env) {
  let out = '';
  if (env.START_SHOW_LSOF !== undefined) { try { out = fs.readFileSync(env.START_SHOW_LSOF, 'utf8'); } catch { out = ''; } }
  else { try { out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fc'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { out = ''; } }
  return [...new Set(out.split('\n').filter(l => l.startsWith('c')).map(l => l.slice(1)))];
}
const canConnect = (port) => new Promise(r => { const s = net.connect({ port, host: '127.0.0.1' }); s.setTimeout(800); s.once('connect', () => { s.destroy(); r(true); }); s.once('error', () => r(false)); s.once('timeout', () => { s.destroy(); r(false); }); });
async function pinAt(port) {
  try {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 1500);
    const r = await fetch(`http://127.0.0.1:${port}/api/pin`, { signal: c.signal }); clearTimeout(t);
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/** null when the port is free, else the words for what holds it */
export async function portHolder(port, env = process.env) {
  const cmds = listeners(port, env);
  if (cmds.some(c => /^ssh$/.test(c))) return `the tunnel (ssh) holds ${port}: close the tunnel, then start the show again`;
  if (!cmds.length && !(await canConnect(port))) return null;
  const info = await pinAt(port);
  if (info && info.pinned) return `pin ${info.name} holds ${port} (${pinText(info)}): stop it first (Ctrl-C where it runs); one pin at a time`;
  if (info && info.label === 'box') return `the box's conductor holds ${port} (the tunnel): close the tunnel, then start the show again`;
  if (info) return `a working copy's conductor (not pinned, ${info.commit || info.label || '?'}) holds ${port}: stop it; working copies use 8791 and up`;
  return `another program${cmds.length ? ` (${cmds.join(', ')})` : ''} holds ${port}`;
}

/** a part of an input's name, as the conductor's in= and beatd's --in take it (never an option, never a path) */
export const INPUT_RE = /^[A-Za-z0-9][\w .()-]{0,39}$/;

/** the input as one shell word, so the printed command runs when copied ("USB AUDIO", "Audio (2)"; review #535) */
export const shQuote = v => (/^[\w.-]+$/.test(v) ? v : `'${v}'`);   // INPUT_RE has no quote in it

/** the pages Chrome opens: the conductor (with the show's line-in query when the input is known) and the stage */
export function showUrls(base, input = null) {
  const conductor = input ? `${base}/experiments/clock-conductor.html?clock=line&in=${encodeURIComponent(input)}&rec=0` : `${base}/`;
  return [conductor, `${base}/experiments/stage.html`];
}

/** the server's command line */
export function serverArgs({ dir, port, env = process.env, shows, tracks = null }) {
  const sessions = path.resolve(env.CONDUCTOR_SESSIONS || path.join(shows, 'sessions'));
  const args = [path.join(dir, 'qa', 'conduct-serve.mjs'), '--port', String(port), '--host', '127.0.0.1', '--label', 'mac', '--sessions', sessions];
  const t = tracks || env.CONDUCTOR_TRACKS || null;
  if (t) args.push('--dir', path.resolve(t)); else args.push('--guest');
  return { args, sessions, guest: !t };
}

async function waitPin(port, name, ms = 10000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms;) {
    const info = await pinAt(port);
    if (info && info.pinned && info.name === name) return info;
    await new Promise(r => setTimeout(r, 200));
  }
  return null;
}

export async function main(argv, env = process.env) {
  const args = argv.slice(2), has = k => args.includes(k);
  const dry = has('--dry-run'), chrome = !has('--no-chrome');
  try {
    // --help first: a bad option or BEATD_IN never hides the help (review #535)
    if (has('-h') || has('--help')) { const head = []; for (const l of fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1)) { if (!l.startsWith('//')) break; head.push(l.replace(/^\/\/ ?/, '')); } console.log(head.join('\n')); return 0; }
    // options with a value (--dir <tracks folder>, --in <input>); a value is never another option, and each comes once
    const take = (k, what) => {
      const i = args.indexOf(k);
      if (i < 0) return null;
      if (args.indexOf(k, i + 1) >= 0) throw new ShowError(`${k} given twice`);
      const v = args[i + 1];
      if (!v || v.startsWith('-')) throw new ShowError(`${k} needs ${what}`);
      args.splice(i, 2);
      return v;
    };
    const tracks = take('--dir', 'a tracks folder');   // a playlist (BEAT_SERVER task 7 item 1)
    // one check for every way a folder can fail (missing, a file, macOS privacy): existsSync would call a folder it may
    // not see "missing" (review #535)
    if (tracks !== null) { const why = tracksDirError(tracks); if (why) throw new ShowError(`--dir ${why}`); }
    const inArg = take('--in', 'a part of the input\'s name (like the one start-beatd.sh --in takes)');
    const input = inArg ?? (env.BEATD_IN || null);
    if (input !== null && !INPUT_RE.test(input)) throw new ShowError(`${inArg !== null ? '--in' : 'BEATD_IN'} ${input}: a part of the input's name (letters, digits, space . _ ( ) -)`);
    const bad = args.find(a => a.startsWith('-') && !['--dry-run', '--no-chrome', '-h', '--help'].includes(a));
    const names = args.filter(a => !a.startsWith('-'));
    if (bad) throw new ShowError(`unknown option ${bad}`);
    if (names.length !== 1) throw new ShowError('usage: start-show.sh <pin name> [--dir <tracks folder>] [--in <input>] [--no-chrome] [--dry-run]');
    const major = +process.versions.node.split('.')[0];
    if (major < NODE_MAJOR) throw new ShowError(`Node ${NODE_MAJOR} or newer is needed (found ${process.version})`);
    const shows = showsDir(env), port = +(env.START_SHOW_PORT || SHOW_PORT);
    const { dir, pin } = await loadPin(names[0], shows);
    console.log(`show: ${pinText(pin)} (${dir})`);
    const held = await portHolder(port, env);
    if (held) throw new ShowError(held);
    const { args: sargs, sessions, guest } = serverArgs({ dir, port, env, shows, tracks });
    if (!guest) { const why = tracksDirError(sargs[sargs.indexOf('--dir') + 1]); if (why) throw new ShowError(why); }
    const base = `http://localhost:${port}`, urls = showUrls(base, input);
    console.log(`> cd ${dir} && node ${sargs.join(' ')}`);
    if (chrome) console.log(`> sh ${path.join(dir, 'tools', 'start-chrome.sh')} ${urls.join(' ')}`);
    console.log(`sessions → ${sessions}; ${guest ? 'guest mode (no tracks folder)' : `tracks from ${tracks ? '--dir' : 'CONDUCTOR_TRACKS'}`}`);
    console.log(input
      ? `line input: ${input} (from ${inArg !== null ? '--in' : 'BEATD_IN'}); beatd on the same, from the show checkout (the one with beatd/.venv; the pin has none): sh tools/start-beatd.sh --in ${shQuote(input)}; check: ${base}/experiments/setup-check.html?in=${encodeURIComponent(input)}`
      : 'no line input named (--in or BEATD_IN): the conductor opens without ?clock=line');
    if (dry) { console.log('dry run: nothing started'); return 0; }
    fs.mkdirSync(sessions, { recursive: true });
    const childEnv = { ...env }; delete childEnv.QA_HOME; delete childEnv.CV_SHOWS;
    const srv = spawn(process.execPath, sargs, { cwd: dir, env: childEnv, stdio: 'inherit' });
    const exited = new Promise(r => srv.once('exit', (code, sig) => r(code ?? (sig ? 1 : 0))));
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => srv.kill('SIGTERM'));
    const info = await Promise.race([waitPin(port, pin.name), exited.then(() => null)]);
    if (!info) { srv.kill('SIGTERM'); await exited; throw new ShowError(`the server did not answer /api/pin on ${port}`); }
    console.log(`show: serving ${pinText(info)} on ${base}`);
    if (chrome) spawnSync('sh', [path.join(dir, 'tools', 'start-chrome.sh'), ...urls], { stdio: 'inherit' });
    return await exited;
  } catch (e) {
    if (e instanceof ShowError) { console.error(`start-show: ${e.message}`); return 2; }
    throw e;
  }
}
if (process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv);
