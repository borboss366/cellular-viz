#!/usr/bin/env node
// tools/pin-set.mjs (run as tools/pin-set.sh): a pinned set, docs/CELLULAR_VIZ_BRIEF_SETS.md "A pinned set" (stage 2).
// The party is prepared once and work goes on: the repo's files at one commit, in a folder of their own outside every
// clone, served by tools/start-show.sh on the show's port. A pin never updates; to take a fix, pin again under a new name.
//
//   sh tools/pin-set.sh <set> <name> [<commit>] [--profile <offset profile>] [--no-push] [--dry-run]
//   sh tools/pin-set.sh --verify <name>
//
//   <set>     the set: "show" (experiments/set.json; the only set until sets by name, stage 3)
//   <name>    the pin's name: letters, digits, dashes (party-dec); a name that exists is refused
//   <commit>  default HEAD of this checkout, which must then be clean; it must be on origin/main's history (fetched first)
//   --profile the conductor's offset profile in use (a name, recorded in pin.json; the profile itself stays in Chrome)
//   --no-push make the tag pin-<name> but do not push it (pushed by default, and said so before)
//
// It makes ~/cv-shows/<name>/ (CV_SHOWS= for another folder): `git archive <commit>` (no .git: it can never be pulled
// or checked out), the set's file at that commit beside it as set.json, and pin.json { version, name, set, commit, date,
// offsetProfile, files } (files: sha256 over every file's path and bytes); then the folder is made read-only.
// --verify unpacks the commit again into a temp folder and compares the pin with it file by file: the brief's check
// "a pin is unchanged, byte for byte, after main has moved on".
//
// Safety: CV_SHOWS inside a git work tree is refused (a pin is never in a clone, so no pull or update reaches it).
// Tests: qa/runner/test/pin-set.test.mjs (a temp repo and origin, CV_SHOWS and HOME in a temp folder).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SETS = { show: 'experiments/set.json' };
export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
export const PROFILE_RE = /^[\w][\w .-]{0,39}$/;   // never starts with "-": --profile never takes the next option
export const SHA_RE = /^[0-9a-f]{40}$/;
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export class PinError extends Error {}
const git = (repo, args, opts = {}) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });

export const showsDir = (env = process.env) => path.resolve(env.CV_SHOWS || path.join(env.HOME || os.homedir(), 'cv-shows'));

/** is dir (or its nearest existing parent) inside a git work tree? */
export function inWorkTree(dir) {
  let d = path.resolve(dir);
  while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  try { return git(d, ['rev-parse', '--is-inside-work-tree']).trim() === 'true'; } catch { return false; }
}

/** every file under dir (relative, sorted), pin.json left out */
function walk(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r));
    else if (r !== 'pin.json') out.push(r);
  }
  return out;
}
const bytesOf = (dir, r) => { const p = path.join(dir, r); return fs.lstatSync(p).isSymbolicLink() ? Buffer.from(`link:${fs.readlinkSync(p)}`) : fs.readFileSync(p); };
/** sha256 over every file's path and bytes (pin.json left out) */
export function hashTree(dir) {
  const h = crypto.createHash('sha256');
  for (const r of walk(dir)) { const b = bytesOf(dir, r); h.update(`${r}\0${b.length}\0`); h.update(b); }
  return h.digest('hex');
}

/** git archive <commit> unpacked into dir, and the set's file at that commit as dir/set.json */
function unpack(repo, sha, setFile, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const tar = execFileSync('git', ['-C', repo, 'archive', '--format=tar', sha], { maxBuffer: 1 << 30 });
  execFileSync('tar', ['-x', '-f', '-', '-C', dir], { input: tar });
  fs.writeFileSync(path.join(dir, 'set.json'), execFileSync('git', ['-C', repo, 'show', `${sha}:${setFile}`], { maxBuffer: 64 << 20 }));
}
function setMode(dir, write) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) setMode(p, write);
    else if (!e.isSymbolicLink()) fs.chmodSync(p, write ? 0o644 : 0o444);
  }
  fs.chmodSync(dir, write ? 0o755 : 0o555);
}

/** the checks before anything is written → { sha, setFile, dir, tag } */
export function planPin({ repo = HERE, shows = showsDir(), set, name, commit = null, profile = null, fetch = true }) {
  if (!Object.hasOwn(SETS, set || '')) throw new PinError(`set ${set}: unknown (sets: ${Object.keys(SETS).join(', ')})`);
  if (!NAME_RE.test(name || '')) throw new PinError(`name ${name}: letters, digits and dashes only (party-dec)`);
  if (profile !== null && !PROFILE_RE.test(profile)) throw new PinError(`--profile ${profile}: a profile name (letters, digits, space . _ -)`);
  if (inWorkTree(shows)) throw new PinError(`${shows} is inside a git work tree: a pin lives outside every clone (CV_SHOWS)`);
  const dir = path.join(shows, name), tag = `pin-${name}`;
  if (fs.existsSync(dir)) throw new PinError(`${dir} exists: a pin never updates; pin again under a new name`);
  if (!commit && git(repo, ['status', '--porcelain', '--untracked-files=no']).trim()) throw new PinError('this checkout has local changes: commit or stash them, or name a commit');
  // fetch first: a commit just merged (or origin/main itself) resolves only after it (review #532)
  if (fetch) {
    try { git(repo, ['fetch', '-q', 'origin', 'main']); } catch (e) { throw new PinError(`git fetch origin main failed (${String(e.stderr || e.message).trim()}): the commit is checked against origin/main`); }
  }
  if (commit !== null && String(commit).startsWith('-')) throw new PinError(`commit ${commit}: not a commit`);
  let sha;
  try { sha = git(repo, ['rev-parse', '--verify', '--end-of-options', `${commit || 'HEAD'}^{commit}`]).trim(); } catch { throw new PinError(`commit ${commit}: not found`); }
  try { git(repo, ['merge-base', '--is-ancestor', sha, 'origin/main']); } catch { throw new PinError(`commit ${sha.slice(0, 7)} is not on origin/main's history: pin only what main holds`); }
  try { git(repo, ['cat-file', '-e', `${sha}:${SETS[set]}`]); } catch { throw new PinError(`commit ${sha.slice(0, 7)} has no ${SETS[set]}`); }
  let tagged = null;
  try { tagged = git(repo, ['rev-parse', '--verify', '-q', `refs/tags/${tag}^{commit}`]).trim(); } catch { /* no such tag */ }
  if (tagged) throw new PinError(`tag ${tag} exists (on ${tagged.slice(0, 7)}): the name was used; pin under a new name`);
  return { sha, setFile: SETS[set], dir, tag };
}

/** make the pin → { dir, pin, tag, pushed } (log: one line per step) */
export function makePin({ repo = HERE, shows = showsDir(), set, name, commit = null, profile = null, push = true, dryRun = false, fetch = true, today = new Date(), log = console.log }) {
  const { sha, setFile, dir, tag } = planPin({ repo, shows, set, name, commit, profile, fetch });
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  log(`pin ${name}: set ${set} (${setFile}) at ${sha.slice(0, 7)}, ${date} → ${dir}`);
  if (dryRun) {
    log(`dry run: would unpack git archive ${sha.slice(0, 7)} into ${dir}, write set.json and pin.json, make it read-only`);
    log(`dry run: would tag ${tag}${push ? ' and push it to origin' : ''}`);
    return { dir, tag, pin: null, pushed: false };
  }
  const tmp = path.join(shows, `.making-${name}-${process.pid}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    unpack(repo, sha, setFile, tmp);
    const pin = { version: 1, name, set, commit: sha, date, offsetProfile: profile, files: hashTree(tmp) };
    fs.writeFileSync(path.join(tmp, 'pin.json'), JSON.stringify(pin, null, 2) + '\n');
    fs.renameSync(tmp, dir);
    setMode(dir, false);   // after the move: macOS refuses to move a read-only folder
    log(`made ${dir} (read-only; files ${pin.files.slice(0, 12)})`);
    try { git(repo, ['tag', '-a', tag, '-m', `pin ${name}: set ${set}, ${date}`, sha]); }
    catch (e) { throw new PinError(`the pin is made, but the tag was not (${String(e.stderr || e.message).trim().split('\n').pop()}): tag it with git tag -a ${tag} ${sha.slice(0, 7)}, then git push origin ${tag}`); }
    log(`tagged ${sha.slice(0, 7)} as ${tag}`);
    let pushed = false;
    if (push) {
      log(`pushing tag ${tag} to origin`);
      try { git(repo, ['push', '-q', 'origin', `refs/tags/${tag}`]); pushed = true; log(`pushed ${tag}`); }
      catch (e) { throw new PinError(`the pin is made, but the tag was not pushed (${String(e.stderr || e.message).trim()}): push it later with git push origin ${tag}`); }
    }
    return { dir, tag, pin, pushed };
  } finally {
    if (fs.existsSync(tmp)) { setMode(tmp, true); fs.rmSync(tmp, { recursive: true, force: true }); }
  }
}

/** compare a pin with its commit unpacked again → { ok, pin, problems: [path: what] } */
export function verifyPin({ repo = HERE, shows = showsDir(), name }) {
  if (!NAME_RE.test(name || '')) throw new PinError(`name ${name}: letters, digits and dashes only`);
  const dir = path.join(shows, name);
  let pin;
  try { pin = JSON.parse(fs.readFileSync(path.join(dir, 'pin.json'), 'utf8')); } catch { throw new PinError(`${dir}/pin.json: missing or not JSON`); }
  if (!pin || typeof pin !== 'object' || !Object.hasOwn(SETS, pin.set)) throw new PinError(`pin.json: set ${pin && pin.set} unknown`);
  if (typeof pin.commit !== 'string' || !SHA_RE.test(pin.commit)) throw new PinError(`pin.json: commit ${JSON.stringify(pin.commit)} is not a full sha`);
  if (typeof pin.files !== 'string' || !/^[0-9a-f]{64}$/.test(pin.files)) throw new PinError('pin.json: files is not a sha256');
  try { git(repo, ['cat-file', '-e', `${pin.commit}^{commit}`]); } catch { throw new PinError(`commit ${pin.commit.slice(0, 7)} is not in this clone: git fetch origin, then verify again`); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-verify-'));
  try {
    unpack(repo, pin.commit, SETS[pin.set], tmp);
    const want = walk(tmp), have = walk(dir), problems = [];
    const hs = new Set(have), ws = new Set(want);
    for (const r of want) if (!hs.has(r)) problems.push(`${r}: missing`);
    for (const r of have) if (!ws.has(r)) problems.push(`${r}: not in ${pin.commit.slice(0, 7)}`);
    for (const r of want) if (hs.has(r) && !bytesOf(tmp, r).equals(bytesOf(dir, r))) problems.push(`${r}: changed`);
    if (hashTree(dir) !== pin.files) problems.push(`files: sha256 differs from pin.json`);
    return { ok: !problems.length, pin, problems };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function main(argv) {
  const args = argv.slice(2), flag = k => { const i = args.indexOf(k); if (i < 0) return false; args.splice(i, 1); return true; };
  // an option's value is the next word, never another option (--profile --dry-run must not pin for real)
  const value = k => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; if (v === undefined || v.startsWith('-')) throw new PinError(`${k} needs a value`); args.splice(i, 2); return v; };
  if (flag('-h') || flag('--help') || !args.length) { const head = []; for (const l of fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1)) { if (!l.startsWith('//')) break; head.push(l.replace(/^\/\/ ?/, '')); } console.log(head.join('\n')); return 0; }
  try {
    const verify = args.includes('--verify') ? value('--verify') : null;
    if (verify !== null) {
      const r = verifyPin({ name: verify });
      if (r.ok) { console.log(`OK: pin ${r.pin.name} equals ${r.pin.commit.slice(0, 7)} byte for byte (${r.pin.files.slice(0, 12)})`); return 0; }
      console.log(`FAIL: pin ${verify} differs from ${r.pin.commit.slice(0, 7)}:`); for (const p of r.problems.slice(0, 50)) console.log(`  ${p}`);
      return 1;
    }
    // the options that take a value first: a plain flag after one (--profile --no-push) is then refused as its value,
    // never taken away first so that the next word (a commit) became the profile (second review #532)
    const profile = value('--profile'), dryRun = flag('--dry-run'), push = !flag('--no-push');
    if (profile === '') throw new PinError('--profile needs a name');
    const bad = args.find(a => a.startsWith('-'));
    if (bad) throw new PinError(`unknown option ${bad}`);
    if (args.length < 2 || args.length > 3) throw new PinError('usage: pin-set.sh <set> <name> [<commit>] (see --help)');
    makePin({ set: args[0], name: args[1], commit: args[2] || null, profile, push, dryRun });
    return 0;
  } catch (e) {
    if (e instanceof PinError) { console.error(`pin-set: ${e.message}`); return 2; }
    throw e;
  }
}
if (process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv);
