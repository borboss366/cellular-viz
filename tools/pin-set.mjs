#!/usr/bin/env node
// tools/pin-set.mjs (run as tools/pin-set.sh): a pinned set, docs/CELLULAR_VIZ_BRIEF_SETS.md "A pinned set" (stage 2).
// The party is prepared once and work goes on: the repo's files at one commit, in a folder of their own outside every
// clone, served by tools/start-show.sh on the show's port. A pin never updates; to take a fix, pin again under a new name.
//
//   sh tools/pin-set.sh <set> <name> [<commit>] [--profile <offset profile>] [--no-push] [--dry-run]
//   sh tools/pin-set.sh --verify <name>
//
//   <set>     the set: "show" (experiments/set.json at the commit), or the name of one of the user's sets (sets by
//             name, stage 3): <sets>/<name>.json, where <sets> is CONDUCTOR_SETS, else ~/cv-shows/sets (the page
//             server's sets folder under tools/start-show.sh). It is checked whole against the catalogue of scenes at the
//             commit (experiments/sets.mjs) and copied into the pin, so a pinned show never reads the sets folder
//   <name>    the pin's name: letters, digits, dashes (party-dec); a name that exists is refused
//   <commit>  default HEAD of this checkout, which must then be clean; it must be on origin/main's history (fetched first)
//   --profile the conductor's offset profile in use (a name, recorded in pin.json; the profile itself stays in Chrome)
//   --no-push make the tag pin-<name> but do not push it (pushed by default, and said so before)
//
// It makes ~/cv-shows/<name>/ (CV_SHOWS= for another folder): `git archive <commit>` (no .git: it can never be pulled
// or checked out), the catalogue of scenes as experiments/scenes.json (#555: not in git since; made by that commit's own
// tools/scene-catalogue.mjs from that commit's files, so the pin is a plain folder its server reads; a commit that still
// holds the file keeps its own), the set's file beside it as set.json (the show set at that commit, or the user's set
// as it was in the sets folder), and pin.json { version, name, set, commit, date, offsetProfile, files, setSha256? }
// (files: sha256 over every file's path and bytes, the catalogue among them; setSha256: a user's set's set.json, which
// git cannot give again); then the folder is made read-only. --verify unpacks the commit again into a temp folder (its
// catalogue made again the same way) and compares the pin with it file by file (a user's set: its set.json against
// setSha256): the brief's check "a pin is unchanged, byte for byte, after main has
// moved on". A pin is never named "sets" or "sessions" (the folders beside the pins).
//
// Safety: CV_SHOWS inside a git work tree is refused (a pin is never in a clone, so no pull or update reaches it).
// Tests: qa/runner/test/pin-set.test.mjs (a temp repo and origin, CV_SHOWS and HOME in a temp folder).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { nameProblem, checkSet } from '../experiments/sets.mjs';

export const SETS = { show: 'experiments/set.json' };
export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
export const PROFILE_RE = /^[\w][\w .-]{0,39}$/;   // never starts with "-": --profile never takes the next option
export const SHA_RE = /^[0-9a-f]{40}$/;
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export class PinError extends Error {}
const git = (repo, args, opts = {}) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });

export const showsDir = (env = process.env) => path.resolve(env.CV_SHOWS || path.join(env.HOME || os.homedir(), 'cv-shows'));
/** the user's sets: CONDUCTOR_SETS, else <shows>/sets (tools/start-show.sh gives the page server the same folder) */
export const setsDir = (env = process.env, shows = showsDir(env)) => path.resolve(env.CONDUCTOR_SETS || path.join(shows, 'sets'));
export const NOT_PIN_NAMES = ['sets', 'sessions'];
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');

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

/** a failed node's reason: its error's own line (a stack's tail says only where), else its last line */
function whyFailed(r) {
  const lines = String(r.stderr || '').split('\n').map(l => l.trim()).filter(Boolean);
  return lines.find(l => /^[A-Za-z]*Error\b.*?: /.test(l)) || lines.pop() || `exit ${r.status}`;
}
/** the catalogue of scenes in an unpacked tree: the file when the commit holds it (before #555), else made by the tree's
 *  own tools/scene-catalogue.mjs (in a node of its own: it imports every scene) and written there. A commit with
 *  neither (before the catalogue) gets none: it can only pin "show" */
function buildCatalogue(dir) {
  const file = path.join(dir, 'experiments', 'scenes.json'), script = path.join(dir, 'tools', 'scene-catalogue.mjs');
  if (fs.existsSync(file) || !fs.existsSync(script)) return;
  const r = spawnSync(process.execPath, [script, '--print'], { cwd: dir, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new PinError(`the catalogue of scenes could not be made at this commit (tools/scene-catalogue.mjs: ${whyFailed(r)})`);
  fs.writeFileSync(file, r.stdout);
}
/** git archive <commit> unpacked into dir, its catalogue made (buildCatalogue), and the set as dir/set.json: setBytes (a
 *  user's set), else setFile at that commit */
function unpack(repo, sha, setFile, dir, setBytes = null) {
  fs.mkdirSync(dir, { recursive: true });
  const tar = execFileSync('git', ['-C', repo, 'archive', '--format=tar', sha], { maxBuffer: 1 << 30 });
  execFileSync('tar', ['-x', '-f', '-', '-C', dir], { input: tar });
  buildCatalogue(dir);
  fs.writeFileSync(path.join(dir, 'set.json'), setBytes !== null ? setBytes : execFileSync('git', ['-C', repo, 'show', `${sha}:${setFile}`], { maxBuffer: 64 << 20 }));
}
/** a user's set from the sets folder, checked whole against the catalogue at the commit → its bytes */
function readUserSet(repo, sha, set, sets) {
  const file = path.join(sets, `${set}.json`);
  let st;
  try { st = fs.lstatSync(file); } catch { throw new PinError(`set ${set}: no ${file} (save it first: PUT /api/sets/${set} on a working copy's page server)`); }
  if (!st.isFile()) throw new PinError(`set ${set}: ${file} is not a plain file (a link is never followed)`);
  const bytes = fs.readFileSync(file);
  try { git(repo, ['cat-file', '-e', `${sha}:experiments/sets.mjs`]); } catch { throw new PinError(`commit ${sha.slice(0, 7)} has no sets by name (experiments/sets.mjs): it can only pin "show"`); }
  let data;
  try { data = JSON.parse(bytes.toString('utf8')); } catch { throw new PinError(`set ${set}: ${file} is not JSON`); }
  const catalogue = catalogueAt(repo, sha);
  const problems = checkSet(data, catalogue, { name: set });
  if (problems.length) throw new PinError(`set ${set} cannot be pinned at ${sha.slice(0, 7)}:\n  ${problems.join('\n  ')}`);
  return bytes;
}
/** the catalogue at a commit, as the pin will hold it: the commit unpacked into a temp folder, its catalogue made there */
function catalogueAt(repo, sha) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-catalogue-'));
  try {
    const tar = execFileSync('git', ['-C', repo, 'archive', '--format=tar', sha, 'experiments', 'tools'], { maxBuffer: 1 << 30 });
    execFileSync('tar', ['-x', '-f', '-', '-C', tmp], { input: tar });
    buildCatalogue(tmp);
    try { return JSON.parse(fs.readFileSync(path.join(tmp, 'experiments', 'scenes.json'), 'utf8')); } catch { throw new PinError(`commit ${sha.slice(0, 7)} has no catalogue of scenes (experiments/scenes.json, tools/scene-catalogue.mjs)`); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
function setMode(dir, write) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) setMode(p, write);
    else if (!e.isSymbolicLink()) fs.chmodSync(p, write ? 0o644 : 0o444);
  }
  fs.chmodSync(dir, write ? 0o755 : 0o555);
}

/** the checks before anything is written → { sha, setFile, setBytes, dir, tag } (setBytes: a user's set, else null) */
export function planPin({ repo = HERE, shows = showsDir(), sets = setsDir(process.env, shows), set, name, commit = null, profile = null, fetch = true }) {
  const userSet = !Object.hasOwn(SETS, set || '');
  if (userSet && nameProblem(set)) throw new PinError(`set ${set}: "show", or one of your sets by its name (${nameProblem(set)})`);
  if (!NAME_RE.test(name || '')) throw new PinError(`name ${name}: letters, digits and dashes only (party-dec)`);
  if (NOT_PIN_NAMES.includes(String(name).toLowerCase()))   // macOS: Sets is the sets folder
    throw new PinError(`name ${name}: the folder of that name beside the pins is not a pin (${NOT_PIN_NAMES.join(', ')})`);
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
  if (!userSet) { try { git(repo, ['cat-file', '-e', `${sha}:${SETS[set]}`]); } catch { throw new PinError(`commit ${sha.slice(0, 7)} has no ${SETS[set]}`); } }
  const setBytes = userSet ? readUserSet(repo, sha, set, sets) : null;
  let tagged = null;
  try { tagged = git(repo, ['rev-parse', '--verify', '-q', `refs/tags/${tag}^{commit}`]).trim(); } catch { /* no such tag */ }
  if (tagged) throw new PinError(`tag ${tag} exists (on ${tagged.slice(0, 7)}): the name was used; pin under a new name`);
  return { sha, setFile: userSet ? path.join(sets, `${set}.json`) : SETS[set], setBytes, dir, tag };
}

/** make the pin → { dir, pin, tag, pushed } (log: one line per step) */
export function makePin({ repo = HERE, shows = showsDir(), sets = setsDir(process.env, shows), set, name, commit = null, profile = null, push = true, dryRun = false, fetch = true, today = new Date(), log = console.log }) {
  const { sha, setFile, setBytes, dir, tag } = planPin({ repo, shows, sets, set, name, commit, profile, fetch });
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
    unpack(repo, sha, setFile, tmp, setBytes);
    const pin = { version: 1, name, set, commit: sha, date, offsetProfile: profile, files: hashTree(tmp), ...(setBytes ? { setSha256: sha256(setBytes) } : {}) };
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
  const userSet = !!pin && typeof pin === 'object' && !Object.hasOwn(SETS, pin.set);
  if (!pin || typeof pin !== 'object' || (userSet && nameProblem(pin.set))) throw new PinError(`pin.json: set ${pin && pin.set} unknown`);
  if (userSet && !(typeof pin.setSha256 === 'string' && /^[0-9a-f]{64}$/.test(pin.setSha256))) throw new PinError('pin.json: a user\'s set needs setSha256');
  if (typeof pin.commit !== 'string' || !SHA_RE.test(pin.commit)) throw new PinError(`pin.json: commit ${JSON.stringify(pin.commit)} is not a full sha`);
  if (typeof pin.files !== 'string' || !/^[0-9a-f]{64}$/.test(pin.files)) throw new PinError('pin.json: files is not a sha256');
  try { git(repo, ['cat-file', '-e', `${pin.commit}^{commit}`]); } catch { throw new PinError(`commit ${pin.commit.slice(0, 7)} is not in this clone: git fetch origin, then verify again`); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-verify-'));
  try {
    // a user's set cannot come from git again: the pin's own set.json is compared with setSha256 instead
    let own = null;
    if (userSet) { try { own = fs.readFileSync(path.join(dir, 'set.json')); } catch { own = Buffer.alloc(0); } }
    unpack(repo, pin.commit, SETS[pin.set], tmp, own);
    const want = walk(tmp), have = walk(dir), problems = [];
    if (userSet && sha256(own) !== pin.setSha256) problems.push(`set.json: sha256 differs from pin.json's setSha256 (the set ${pin.set} was changed)`);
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
