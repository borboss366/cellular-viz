#!/usr/bin/env node
// The conductor page's local server (#188 Task 1): the page, the private tracks and their reference grids, and the
// session log. Separate from the QA viewer (qa/serve.mjs, the box's grading page): this one runs where the user plays,
// on the laptop or the box, and listens on 127.0.0.1 unless told otherwise.
//
//   node qa/conduct-serve.mjs [--dir <tracks dir> | --guest] [--sessions <dir>] [--port <n>] [--host 127.0.0.1] [--socket <path>]
//     [--label mac|box] [--sets <dir>]
//     (R9: the folders also come from CONDUCTOR_TRACKS / CONDUCTOR_SESSIONS, env only, never committed)
//     [--qa-home <dir>]: where the box's check results are, for the audition page (default QA_HOME, else this clone)
//     → http://127.0.0.1:8790/  (opens experiments/clock-conductor.html)
//   --guest: no tracks folder (the guest DJ plays from the rig): /api/tracks is [], /audio and /grid answer 404;
//     --sessions is then required. --label: where the server runs, for /api/pin and /api/relay (task 7 item 3, no host
//     names). The port: 8790 is the show's (docs/CELLULAR_VIZ_BRIEF_SETS.md, "A pinned set"; the user, 14 Dec). Only a
//     pin (a folder with pin.json beside qa/, made by tools/pin-set.sh, served by tools/start-show.sh) may take it; a
//     working copy defaults to 8791 and is refused 8790, so its stored settings (localStorage is per origin) never mix
//     with the show's.
//   --socket: listen on a Unix socket instead of TCP (a stale socket file is removed first; mode 0600). On the box the
//     container publishes no ports, so qa/runner/conductor.sh puts it in the bind-mounted data folder and the host's
//     cellular-viz-conductor.socket/.service (systemd-socket-proxyd) forward :8790 to it, like the 8787 viewer.
//
// Routes:
//   GET  /                       → /experiments/clock-conductor.html
//   GET  /experiments/<file>     the repo's pages and their shared code (.html .js .mjs .css .json)
//   GET  /experiments/<dir>/<file>  the same, from the folders the pages import from (EXPERIMENT_DIRS: host/, the scene
//                                host's modules; scene.html?s=<id> imports them, #374; vendor/, a vendored library, #552),
//                                one level only
//   GET  /experiments/assets/<scene dir>/<file>  a scene's model files (#609: experiments/assets/42/cake.glb and the
//                                json beside it, made in Blender), its pictures (52's forest and leaf atlas) and
//                                the Photo Factory's made test clip (#515 step 1), .glb, .json, .jpg, .webp and .mp4
//                                only, one folder deep (ASSET_DIR)
//   GET  /experiments/stills/<scene id>.jpg  the catalogue's stills, for the sets page's cards (STILL_FILE)
//   GET  /experiments/scenes.json  the catalogue of scenes (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 1, #555): not in git;
//                                a working copy's is made at start by its own tools/scene-catalogue.mjs (a build that
//                                fails stops the server, never a stale or empty list); a pin's is the file in its folder
//                                (tools/pin-set.mjs writes it). Held in memory, the same bytes for the set checks below
//   GET  /qa/<file>.mjs          only the browser-safe modules the page imports (BROWSER_MODULES)
//   GET  /api/tracks             [{ idx, label, id, kind: 'track' | 'mix', grid: bool, marks }]  (label: the file stem,
//                                shown on this machine only; id: the corpus id from corpus-map.json, or the mix name;
//                                marks: the names qa/corpus.json lists for that id, for the page's mark menu)
//   GET  /audio/s/<stem>         the track's bytes by its file stem (Range supported); what the page uses (the list on
//                                the page can be older than the folder: hc-09 once played another track, 14 Nov)
//   GET  /grid/s/<stem>          its reference grid (<stem>.beatgrid.json), 404 without one
//   GET  /audio/<idx>[?stem=s]   the same by place in the list; with ?stem= and another track at that place: 409
//   GET  /grid/<idx>[?stem=s]    { error: 'track list changed' }
//   Every audio and grid answer carries X-Track-Stem (the stem, URI-encoded), so the page can check what it got.
//   POST /log/<session>          JSONL lines appended to <sessions>/<session>.jsonl; every line must fit schema v1
//                                (qa/conduct-score.mjs checkRecord) and stay ≤ 64 KB (R9), else 400 and nothing is written
//   GET  /log/<session>          the session so far (the page's download)
//   POST /rec/<session>?off=N[&sr=&ch=&start=]  the page's recording of its input (Saturday brief task 3, qa/conduct-rec.mjs):
//                                16-bit PCM appended to <sessions>/<session>.wav at data offset N (else 409 with the size
//                                the box has), the WAV header rewritten after each chunk; the first chunk (N = 0) also
//                                writes <session>.wav.json { sampleRate, channels, startCtx: the log's ctx time of sample 0 }
//   GET  /rec/<session>          that .wav.json
//   GET  /api/audition           the audition page's rows (docs/done/CELLULAR_VIZ_BRIEF_SET_RELEASE.md Task 1): every scene page
//                                in experiments/ (qa/audition.mjs isScenePage) with the facts its source and the box's
//                                newest check results hold (qa/<id>/checks/ under QA_HOME, or --qa-home), else 'unknown'
//   POST /api/audition/<stamp>   the user's verdicts ({ version: 1, stamp, verdicts }) to <sessions>/<stamp>.json
//   GET  /api/audition/<stamp>   that file (the page's download); stamp = audition-YYYYMMDD-HHMMSS, never committed
//   GET  /relay?v=1 (WebSocket)  the beat relay (qa/beat-relay.mjs, docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md task 1): what the
//                                BroadcastChannel carries (clock, jumps, knobs, slot commands, controls, panic), passed
//                                to every other page, with the latest state for a page that joins late
//   GET  /api/relay              the relay's counts { version, label, clients, joined, left, in, out, rejected, slow, ... }
//   GET  /api/pin                what this server serves: { pinned: true, name, set, commit, date, offsetProfile, label }
//                                from the pin's pin.json (checked at start), else { pinned: false, commit, label } (the
//                                commit of a git checkout, or null). The conductor and the monitor show it in one line.
//   GET  /api/sets               sets by name (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 3): { version: 1, inUse, pinned,
//                                sets: [{ name, readOnly, scenes }] }: "show" (experiments/set.json, read-only) and the
//                                user's sets, <sets>/<name>.json; under a pin, "show" and the pin's own set only (the
//                                pin's set.json): a pinned show never reads the sets folder
//   GET  /api/sets/<name>        that set's file as it is ("show": experiments/set.json)
//   PUT  /api/sets/<name>        save one: checked whole against the catalogue (experiments/sets.mjs checkSet),
//                                400 with every problem, else written to a temp file and renamed (never half-saved);
//                                "show" is refused (403), and so is every save under a pin; "test" is not a set's
//                                name (400)
//   POST /api/sets/<name>/use    "use it now": the slots load that set without anything restarting. Checked first (404
//                                no such set, 400 a bad one: nothing changes); then the relay sends { type: 'set', name }
//                                to every page and keeps it for a page that joins later. A slot keeps the scene it is
//                                playing until its next step (experiments/slot.js useSet). Starts as the pin's set under
//                                a pin, else "show"; a restart forgets it
//                                The sets folder: --sets <dir>, else CONDUCTOR_SETS, else "sets" beside the sessions
//                                folder (start-show: ~/cv-shows/sets). Never inside a git work tree or this checkout:
//                                then the list holds "show" only (with the problem), "show" reads as before, and
//                                every other set's read, save and use answers 503: nothing is read or written there.
//                                A name is lowercase letters, digits and dashes (experiments/sets.mjs SET_NAME); the
//                                server reads and writes only <sets>/<name>.json, never through a link
//   Every answer carries Cache-Control: no-store (a pin's pages must never come from another pin's cache).
//   With the relay, every page (.html under /experiments/) comes with the cookie cvrelay=1: the shared clock opens the
//   relay socket on it (experiments/shared-link.js), and pages served anywhere else (the QA viewer, GitHub Pages) do not.
// The tracks are read, never copied or listed outside this server; the session logs stay in the sessions folder
// (default: beside the tracks folder), outside git (R9).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { sourceTracks, audioDir } from './runner/audio.mjs';
import { loadMap, idOfStem } from './corpus.mjs';
import { checkRecord } from './conduct-score.mjs';
import * as AU from './audition.mjs';
import { wavHeader } from './conduct-rec.mjs';
import { createRelay } from './beat-relay.mjs';
import { buildCatalogue } from '../tools/catalogue-build.mjs';
import { MAX_BYTES as SET_MAX_BYTES, nameProblem, checkSet } from '../experiments/sets.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BROWSER_MODULES = ['marks.mjs', 'conduct-log.mjs', 'audition.mjs', 'conduct-rec.mjs'];
export const SESSION_RE = /^conductor-\d{8}-\d{6}(-[a-z0-9]{1,8})?$/;
export const MAX_POST = 4 << 20, MAX_LINE = 64 << 10;
export const RELAY_COOKIE = 'cvrelay=1';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.glb': 'model/gltf-binary', '.flac': 'audio/flac', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.aif': 'audio/aiff', '.aiff': 'audio/aiff' };
const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(html|js|mjs|css|json)$/;
// the catalogue's stills (experiments/stills/<scene id>.jpg, tools/scene-stills.mjs), for the sets page's cards
export const STILL_FILE = /^[a-z0-9][a-z0-9-]*\.jpg$/;
// #428 (2 Dec): scene-host.js imports ./host/*.js, which this server did not serve (only /experiments/<file>), so every
// hosted scene (scene.html?s=…) failed to load here: blank, never locked to the shared clock
// #552 (21 Dec): 42-cake-three imports ./vendor/three.module.js (three.js, vendored flat: three.module.js imports
// ./three.core.js beside it), a 404 here, so the scene never started on the stage or the box
export const EXPERIMENT_DIRS = ['host', 'vendor'];
// #609 (26 Dec): ?cake=glb loads ./assets/42/cake.glb, a 404 here, so the stage showed 42's own cake standing in
// 52 Falling Leaves (27 Dec) loads ./assets/52/forest.jpg and leaves.jpg: a 404 here would send it to the panic path
// on the stage while every other server (the box's, a plain static one) serves them. .webp too: the storage brief
// (docs/BLENDER_FILES.md, #638) names .jpg and .webp as the pictures a scene keeps in experiments/assets
// The Photo Factory's made test clip (#515 step 1, experiments/assets/photo-factory/clip.mp4): .mp4 as video/mp4, served
// with ranges by sendFile, as a <video> asks for them
export const ASSET_DIR = /^[a-z0-9][a-z0-9-]*$/, ASSET_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(glb|json|jpg|webp|mp4)$/;

/** the playable list: source tracks (corpus ids from the map) then the built mixes in renders/ (id = mix name) */
export function listTracks(dir) {
  if (!dir) return [];  // guest mode: no tracks folder
  let map = { tracks: {} };
  try { map = loadMap(dir); } catch { /* a broken map: no ids */ }
  const idOf = idOfStem(map.tracks);
  const out = sourceTracks(dir).map(t => ({ stem: t.stem, path: path.join(dir, t.file), id: idOf[t.stem] || null, kind: 'track', gridPath: path.join(dir, `${t.stem}.beatgrid.json`) }));
  const rd = path.join(dir, 'renders');
  let mixes = [];
  try { mixes = fs.readdirSync(rd).filter(f => /^mix-[a-z0-9-]+\.wav$/.test(f)).sort(); } catch { /* no renders yet */ }
  for (const f of mixes) { const stem = f.slice(0, -4); out.push({ stem, path: path.join(rd, f), id: stem, kind: 'mix', gridPath: path.join(rd, `${stem}.beatgrid.json`) }); }
  return out.map((t, idx) => ({ ...t, idx, grid: fs.existsSync(t.gridPath) }));
}

/** a tracks folder the server cannot list -> the reason, else null. macOS keeps Documents, Downloads and Desktop from a
 *  terminal the user has not allowed: readdir fails with EPERM, and the old server started with 0 tracks and no word
 *  (14 Dec, ~/Documents/music). Never 0 tracks in silence. */
export function tracksDirError(dir, readdir = fs.readdirSync) {
  try { readdir(dir); return null; } catch (e) {
    const why = { EPERM: 'Operation not permitted', EACCES: 'Permission denied', ENOENT: 'no such folder', ENOTDIR: 'not a folder' }[e.code] || e.code || e.message;
    const fix = e.code === 'EPERM' || e.code === 'EACCES'
      ? ': macOS keeps Documents, Downloads and Desktop from programs not allowed in System Settings, Privacy & Security, Files and Folders (allow your terminal there), or copy the tracks to a folder outside those, like ~/cv-shows/tracks'
      : '';
    return `cannot read ${dir}: ${why}${fix}`;
  }
}

function sendFile(req, res, file, type, extra = {}) {
  let st;
  try { st = fs.statSync(file); } catch { return send(res, 404, 'not found'); }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  const head = { 'content-type': type || TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store', ...extra };
  if (range && (range[1] || range[2])) {
    let a = range[1] ? +range[1] : st.size - +range[2], b = range[1] && range[2] ? +range[2] : st.size - 1;
    if (!(a >= 0 && a <= b && b < st.size)) { res.writeHead(416, { 'content-range': `bytes */${st.size}`, 'cache-control': 'no-store' }); return res.end(); }
    res.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1 });
    return req.method === 'HEAD' ? res.end() : fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { ...head, 'content-length': st.size });
  return req.method === 'HEAD' ? res.end() : fs.createReadStream(file).pipe(res);
}
export const SHOW_PORT = 8790, DEV_PORT = 8791;
export const PIN_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
const HEX = /^[0-9a-f]{7,40}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
/** a pin.json → the problems ([] when it is one tools/pin-set.sh writes) */
export function checkPin(p) {
  const e = [];
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['not an object'];
  if (p.version !== 1) e.push('version is not 1');
  if (typeof p.name !== 'string' || !PIN_NAME.test(p.name)) e.push('name: letters, digits, dashes');
  if (typeof p.set !== 'string' || !PIN_NAME.test(p.set)) e.push('set: letters, digits, dashes');
  if (typeof p.commit !== 'string' || !HEX.test(p.commit)) e.push('commit: a hex sha');
  if (typeof p.date !== 'string' || !DAY.test(p.date)) e.push('date: YYYY-MM-DD');
  if (p.offsetProfile !== null && !(typeof p.offsetProfile === 'string' && /^[\w .-]{1,40}$/.test(p.offsetProfile))) e.push('offsetProfile: a profile name or null');
  return e;
}
/** the pin.json beside this code (repo/pin.json): { pin } when good, { pin: null } when there is none, { error } else */
export function readPin(repo = REPO) {
  let text;
  try { text = fs.readFileSync(path.join(repo, 'pin.json'), 'utf8'); } catch { return { pin: null }; }
  let p;
  try { p = JSON.parse(text); } catch { return { error: 'pin.json is not JSON' }; }
  const e = checkPin(p);
  return e.length ? { error: `pin.json: ${e.join('; ')}` } : { pin: { name: p.name, set: p.set, commit: p.commit, date: p.date, offsetProfile: p.offsetProfile } };
}
/** the /api/pin answer; setInUse: the set the slots play now (sets by name, "use it now") */
export function pinInfo({ pin = null, commit = null, label = null, setInUse = undefined } = {}) {
  const inUse = setInUse === undefined ? {} : { setInUse };
  return pin ? { pinned: true, ...pin, label, ...inUse } : { pinned: false, commit, label, ...inUse };
}

/** is dir (or its nearest existing parent) inside a git work tree? */
function inGitTree(dir) {
  let d = path.resolve(dir);
  while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  try { return execFileSync('git', ['-C', d, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'true'; } catch { return false; }
}
/** the sets folder: '' when the server may use it, else why not (a user's sets are his own data, never in a clone or a pin) */
export function setsDirProblem(dir, repo = REPO) {
  if (!dir) return 'no sets folder';
  const d = path.resolve(dir), r = path.resolve(repo);
  if (d === r || d.startsWith(r + path.sep)) return `the sets folder ${d} is inside ${r}: a user's sets live outside the code`;
  if (inGitTree(d)) return `the sets folder ${d} is inside a git work tree: a user's sets are never committed`;
  return '';
}
/** the sets folder by the rule: --sets, else CONDUCTOR_SETS, else "sets" beside the sessions folder */
export const setsDirOf = ({ arg = null, env = process.env, sessionsDir }) => path.resolve(arg || env.CONDUCTOR_SETS || path.join(path.dirname(path.resolve(sessionsDir)), 'sets'));
/** a set file's text, never through a link (lstat: a link named home.json is not read); null when there is none */
export function readSetText(file) {
  let st;
  try { st = fs.lstatSync(file); } catch { return null; }
  if (!st.isFile()) return null;
  return fs.readFileSync(file, 'utf8');
}
/** write a set: a temp file in the same folder, then renamed over the name (a link there is replaced, never followed) */
export function writeSetFile(dir, name, text) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${name}.${process.pid}.${Date.now()}.tmp`), file = path.join(dir, `${name}.json`);
  try { fs.writeFileSync(tmp, text, { flag: 'wx' }); fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch { /* gone */ } throw e; }
  return file;
}
/** the port to listen on, or an error: 8790 is the show's, for a pin only */
export function pickPort(asked, pinned) {
  if (asked === undefined || asked === null) return { port: pinned ? SHOW_PORT : DEV_PORT };
  const port = +asked;
  if (!Number.isInteger(port) || port < 0 || port > 65535) return { error: `--port ${asked}: not a port` };
  if (port === SHOW_PORT && !pinned) return { error: `${SHOW_PORT} is the show's port, for a pin only: serve a pin with tools/start-show.sh, or use --port ${DEV_PORT} (or higher) for a working copy` };
  return { port };
}
/** the short commit of a git checkout, or null (a pin has no .git) */
/** the catalogue this server serves → { text } or { error }: a pin's own file (pin-set wrote it into the folder), else
 *  made now by the checkout's own tools/scene-catalogue.mjs in a node of its own (it imports every scene module) */
export function loadCatalogue({ repo = REPO, pinned = false } = {}) {
  const file = path.join(repo, 'experiments', 'scenes.json');
  if (pinned) {
    try { const text = fs.readFileSync(file, 'utf8'); JSON.parse(text); return { text }; } catch (e) { return { error: `the pin has no readable experiments/scenes.json (${e.code || e.message})` }; }
  }
  return buildCatalogue({ root: repo });
}

export function gitCommit(repo = REPO) {
  if (!fs.existsSync(path.join(repo, '.git'))) return null;
  try { return execFileSync('git', ['-C', repo, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
}

const send = (res, code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
const json = (res, code, obj) => send(res, code, JSON.stringify(obj), 'application/json');

/** lines → the problems ([] when every line parses and fits schema v1), naming the line */
export function checkLines(text) {
  const errs = [];
  String(text).split('\n').forEach((l, i) => {
    if (!l.trim()) return;
    if (Buffer.byteLength(l) > MAX_LINE) { errs.push(`line ${i + 1}: over 64 KB`); return; }
    let r;
    try { r = JSON.parse(l); } catch { errs.push(`line ${i + 1}: not JSON`); return; }
    for (const e of checkRecord(r)) errs.push(`line ${i + 1}: ${e}`);
  });
  return errs;
}

/** the newest check folders of a page (qa/<id>/checks/<stamp>[-shared]/check.md under qaHome), newest first */
function checkFolders(qaHome, id) {
  const dir = path.join(qaHome, 'qa', id, 'checks');
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => fs.existsSync(path.join(dir, n, 'check.md'))).sort().reverse(); } catch { /* no checks for this page */ }
  return names.map(n => ({ name: n, rel: `qa/${id}/checks/${n}/check.md`, rows: () => AU.checkRows(fs.readFileSync(path.join(dir, n, 'check.md'), 'utf8')) }));
}
/** the audition rows: every scene page with the facts the repo and the box's check results hold ('unknown' otherwise) */
export function auditionScenes(repo = REPO, qaHome = repo) {
  const exp = path.join(repo, 'experiments'), unknown = { value: 'unknown' };
  let files = [];
  try { files = fs.readdirSync(exp).filter(f => AU.SCENE_FILE.test(f)).sort(); } catch { /* no pages */ }
  const out = [];
  for (const page of files) {
    const src = fs.readFileSync(path.join(exp, page), 'utf8');
    if (!AU.isScenePage(page, src)) continue;
    const id = page.replace(/\.html$/, ''), folders = checkFolders(qaHome, id);
    let beatMatch = unknown, gpu1440 = unknown, frame1080 = unknown;
    const shared = folders.find(f => f.name.endsWith('-shared'));
    if (shared) {
      const rows = shared.rows(), b = AU.beatMatchOf(rows), g = rows.find(r => /^GPU p95/.test(r.gate));
      if (b) beatMatch = { ...b, source: shared.rel };
      if (g) gpu1440 = { value: g.result, gate: g.gate, detail: g.detail, source: shared.rel };
    }
    for (const f of folders) {
      const r = AU.frameOf(f.rows(), '1080p');
      if (r) { frame1080 = { ...r, source: f.rel }; break; }
    }
    const controls = AU.parseControls(src);
    out.push({ page, title: AU.titleOf(src), noBeat: AU.hasNoBeat(src), controls, controlsText: AU.controlsText(controls), beatMatch, frame1080, gpu1440 });
  }
  return out;
}

/** the request handler for a tracks folder and a sessions folder (node-tested without a socket of its own) */
export function createHandler({ tracksDir, sessionsDir, repo = REPO, qaHome = process.env.QA_HOME || repo, relay = null, pin = null, commit = null, label = null, setsDir = null, catalogueText = null }) {
  // sets by name: the set the slots play now ("use it now"); under a pin, the pin's set until told otherwise
  let setInUse = pin ? pin.set : 'show';
  const setsProblem = pin ? '' : setsDirProblem(setsDir, repo);
  // the catalogue main() loaded at start (loadCatalogue); a handler made without one (the tests) reads the file each time
  const catalogue = () => JSON.parse(catalogueText !== null ? catalogueText : fs.readFileSync(path.join(repo, 'experiments', 'scenes.json'), 'utf8'));
  // where a set's file is: "show" is experiments/set.json; under a pin only the pin's own set (its set.json); else the
  // sets folder. null: no such set here
  const setFile = name => {
    if (name === 'show') return path.join(repo, 'experiments', 'set.json');
    if (pin) return name === pin.set ? path.join(repo, 'set.json') : null;
    return setsProblem || nameProblem(name) ? null : path.join(setsDir, `${name}.json`);
  };
  const setNames = () => {
    if (pin) return ['show', ...(pin.set !== 'show' ? [pin.set] : [])];
    if (setsProblem) return ['show'];
    let files = [];
    try { files = fs.readdirSync(setsDir); } catch { files = []; }
    return ['show', ...files.filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).filter(n => !nameProblem(n)).sort()];
  };
  const sceneCount = name => {
    try { const f = setFile(name), t = f && readSetText(f), v = t && JSON.parse(t); return v && Array.isArray(v.scenes) ? v.scenes.length : null; } catch { return null; }
  };
  return (req, res) => {
    // the path only, against a fixed origin: a request for "//x" parsed as a URL of its own (host x) and threw outside
    // the try below, which took the whole server down (found by the no-store test, 14 Dec)
    let url;
    try { url = new URL(`http://local${String(req.url || '/').startsWith('/') ? '' : '/'}${req.url || ''}`); } catch { return send(res, 400, 'bad request'); }
    const parts = url.pathname.split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch { return '\u0000'; } });
    try {
      if ((req.method === 'GET' || req.method === 'HEAD') && !parts.length) { res.writeHead(302, { location: '/experiments/clock-conductor.html', 'cache-control': 'no-store' }); return res.end(); }
      if ((req.method === 'GET' || req.method === 'HEAD') && catalogueText !== null && parts[0] === 'experiments' && parts.length === 2 && parts[1] === 'scenes.json')
        return send(res, 200, req.method === 'HEAD' ? '' : catalogueText, 'application/json');
      if ((req.method === 'GET' || req.method === 'HEAD') && parts[0] === 'experiments' && parts.length === 2 && SAFE_FILE.test(parts[1])) {
        // with the relay here, a page is told so (clock.js / shared-link.js open the socket on this cookie; task 2)
        const extra = relay && parts[1].endsWith('.html') ? { 'set-cookie': `${RELAY_COOKIE}; Path=/; SameSite=Lax` } : {};
        return sendFile(req, res, path.join(repo, 'experiments', parts[1]), undefined, extra);
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && parts[0] === 'experiments' && parts.length === 3 && EXPERIMENT_DIRS.includes(parts[1]) && SAFE_FILE.test(parts[2]))
        return sendFile(req, res, path.join(repo, 'experiments', parts[1], parts[2]));
      if ((req.method === 'GET' || req.method === 'HEAD') && parts[0] === 'experiments' && parts.length === 4 && parts[1] === 'assets' && ASSET_DIR.test(parts[2]) && ASSET_FILE.test(parts[3])) {
        // never through a symlink (review 1 of #640): the folder and the file must be plain, or it is a 404
        const dir = path.join(repo, 'experiments', 'assets', parts[2]), file = path.join(dir, parts[3]);
        let plain = false;
        // lstat: a symlink is neither a directory nor a file
        try { plain = fs.lstatSync(dir).isDirectory() && fs.lstatSync(file).isFile(); } catch { /* none */ }
        return plain ? sendFile(req, res, file) : send(res, 404, 'not found');
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && parts[0] === 'experiments' && parts.length === 3 && parts[1] === 'stills' && STILL_FILE.test(parts[2]))
        return sendFile(req, res, path.join(repo, 'experiments', 'stills', parts[2]));
      if (req.method === 'GET' && parts[0] === 'qa' && parts.length === 2 && BROWSER_MODULES.includes(parts[1])) return sendFile(req, res, path.join(repo, 'qa', parts[1]));
      if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'relay' && parts.length === 2) {
        return relay ? json(res, 200, { ...relay.stats(), label }) : json(res, 404, { error: 'no relay' });
      }
      if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'pin' && parts.length === 2) return json(res, 200, pinInfo({ pin, commit, label, setInUse }));
      if (parts[0] === 'api' && parts[1] === 'sets') return sets(req, res, parts);
      if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'tracks' && parts.length === 2) {
        let rows = [];
        try { rows = JSON.parse(fs.readFileSync(path.join(repo, 'qa', 'corpus.json'), 'utf8')); } catch { /* no corpus: no mark names */ }
        const marksOf = Object.fromEntries(rows.map(r => [r.id, r.marks || []]));
        return json(res, 200, listTracks(tracksDir).map(t => ({ idx: t.idx, label: t.stem, id: t.id, kind: t.kind, grid: t.grid, marks: (t.id && marksOf[t.id]) || [] })));
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && (parts[0] === 'audio' || parts[0] === 'grid')) {
        // by stem (/audio/s/<stem>), or by place with an optional ?stem= check (409 when the list has moved)
        const serve = t => {
          const extra = { 'x-track-stem': encodeURIComponent(t.stem) };
          return parts[0] === 'audio' ? sendFile(req, res, t.path, undefined, extra) : sendFile(req, res, t.gridPath, 'application/json', extra);
        };
        if (parts.length === 3 && parts[1] === 's') {
          const t = listTracks(tracksDir).find(x => x.stem === parts[2]);
          return t ? serve(t) : send(res, 404, 'no such track');
        }
        if (parts.length === 2 && /^\d+$/.test(parts[1])) {
          const t = listTracks(tracksDir)[+parts[1]];
          if (!t) return send(res, 404, 'no such track');
          const want = url.searchParams.get('stem');
          if (want !== null && want !== t.stem) return json(res, 409, { error: 'track list changed', idx: +parts[1] });
          return serve(t);
        }
      }
      if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'audition' && parts.length === 2) {
        return json(res, 200, { version: 1, target: AU.AUDITION_TARGET, defaults: AU.SET_DEFAULTS, scenes: auditionScenes(repo, qaHome) });
      }
      if (parts[0] === 'api' && parts[1] === 'audition' && parts.length === 3 && AU.AUDITION_RE.test(parts[2])) {
        const file = path.join(sessionsDir, `${parts[2]}.json`);
        if (req.method === 'GET') return sendFile(req, res, file, 'application/json');
        if (req.method === 'POST') {
          const chunks = [];
          let size = 0;
          req.on('data', c => { size += c.length; if (size <= MAX_LINE) chunks.push(c); });
          req.on('end', () => {
            if (size > MAX_LINE) return json(res, 413, { error: 'too large' });
            let obj;
            try { obj = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { error: 'not JSON' }); }
            const errs = AU.checkVerdicts(obj);
            if (!errs.length && obj.stamp !== parts[2]) errs.push('stamp differs from the address');
            if (errs.length) return json(res, 400, { error: 'verdicts', problems: errs.slice(0, 20) });
            fs.mkdirSync(sessionsDir, { recursive: true });
            fs.writeFileSync(file, JSON.stringify(obj, null, 1) + '\n');
            return json(res, 200, { ok: true, file: `${parts[2]}.json`, keeps: AU.keepCount(obj.verdicts) });
          });
          return undefined;
        }
      }
      if (parts[0] === 'rec' && parts.length === 2 && SESSION_RE.test(parts[1])) {
        const wav = path.join(sessionsDir, `${parts[1]}.wav`), side = `${wav}.json`;
        if (req.method === 'GET') return sendFile(req, res, side, 'application/json');
        if (req.method === 'POST') {
          const chunks = [];
          let size = 0;
          req.on('data', c => { size += c.length; if (size <= MAX_POST) chunks.push(c); });
          req.on('end', () => {
            if (size > MAX_POST) return json(res, 413, { error: 'too large' });
            const body = Buffer.concat(chunks), q = url.searchParams, off = Number(q.get('off'));
            let meta = null;
            try { meta = JSON.parse(fs.readFileSync(side, 'utf8')); } catch { /* the first chunk */ }
            if (!meta) {
              const sr = Number(q.get('sr')), ch = Number(q.get('ch')), start = Number(q.get('start'));
              if (!(Number.isInteger(sr) && sr >= 8000 && sr <= 192000 && (ch === 1 || ch === 2) && q.get('start') !== null && Number.isFinite(start) && start >= 0)) {
                return json(res, 400, { error: 'the first chunk needs sr, ch and start' });
              }
              if (off !== 0) return json(res, 409, { error: 'offset', size: 0 });
              meta = { version: 1, session: parts[1], file: `${parts[1]}.wav`, format: 's16le', sampleRate: sr, channels: ch, startCtx: start };
              fs.mkdirSync(sessionsDir, { recursive: true });
              fs.writeFileSync(wav, Buffer.from(wavHeader(sr, ch, 0)));
              fs.writeFileSync(side, JSON.stringify(meta) + '\n');
            }
            const have = Math.max(0, fs.statSync(wav).size - 44);
            if (off !== have) return json(res, 409, { error: 'offset', size: have });
            if (body.length % (2 * meta.channels)) return json(res, 400, { error: 'whole frames only' });
            if (body.length) fs.appendFileSync(wav, body);
            const data = have + body.length, head = Buffer.from(wavHeader(meta.sampleRate, meta.channels, data));
            const fd = fs.openSync(wav, 'r+');
            try { fs.writeSync(fd, head, 0, head.length, 0); } finally { fs.closeSync(fd); }
            return json(res, 200, { ok: true, size: data, seconds: +(data / (2 * meta.channels * meta.sampleRate)).toFixed(3) });
          });
          return undefined;
        }
      }
      if (parts[0] === 'log' && parts.length === 2 && SESSION_RE.test(parts[1])) {
        const file = path.join(sessionsDir, `${parts[1]}.jsonl`);
        if (req.method === 'GET') return sendFile(req, res, file, 'application/x-ndjson');
        if (req.method === 'POST') {
          const chunks = [];
          let size = 0;
          req.on('data', c => { size += c.length; if (size <= MAX_POST) chunks.push(c); });
          req.on('end', () => {
            if (size > MAX_POST) return json(res, 413, { error: 'too large' });
            const text = Buffer.concat(chunks).toString('utf8');
            const errs = checkLines(text);
            if (errs.length) return json(res, 400, { error: 'schema v1', lines: errs.slice(0, 20) });
            fs.mkdirSync(sessionsDir, { recursive: true });
            const body = text.split('\n').filter(l => l.trim()).join('\n');
            if (body) fs.appendFileSync(file, body + '\n');
            return json(res, 200, { ok: true, lines: body ? body.split('\n').length : 0 });
          });
          return undefined;
        }
      }
      return send(res, 404, 'not found');
    } catch (e) {
      return send(res, 500, String(e && e.message || e));
    }
  };

  // sets by name: list, read, save, use it now (the header's routes)
  function sets(req, res, parts) {
    const get = req.method === 'GET' || req.method === 'HEAD';
    if (parts.length === 2) {
      if (!get) return json(res, 405, { error: 'GET only' });
      return json(res, 200, { version: 1, inUse: setInUse, pinned: !!pin, ...(setsProblem ? { problem: setsProblem } : {}),
        sets: setNames().map(name => ({ name, readOnly: name === 'show' || !!pin, scenes: sceneCount(name) })) });
    }
    const name = parts[2];
    // the name first: nothing that is not a set's name reaches a path (../x, %2e%2e, a/b, home.json, a NUL byte)
    if (name !== 'show' && nameProblem(name)) return json(res, 400, { error: nameProblem(name) });
    if (parts.length === 3 && get) {
      const f = setFile(name);
      if (!f && setsProblem && name !== 'show') return json(res, 503, { error: setsProblem });
      const text = f && readSetText(f);
      return text === null || !f ? json(res, 404, { error: `no set ${name}` }) : send(res, 200, req.method === 'HEAD' ? '' : text, 'application/json');
    }
    if (parts.length === 3 && req.method === 'PUT') {
      if (name === 'show') return json(res, 403, { error: 'show is experiments/set.json: it changes by pull request, never here' });
      if (pin) return json(res, 403, { error: `this server serves the pin ${pin.name}: a pin never changes, so nothing is saved here (save in a working copy, then pin again)` });
      if (setsProblem) return json(res, 503, { error: setsProblem });
      const chunks = [];
      let size = 0;
      req.on('data', c => { size += c.length; if (size <= SET_MAX_BYTES) chunks.push(c); });
      req.on('end', () => {
        try {
          if (size > SET_MAX_BYTES) return json(res, 413, { error: `a set is at most ${SET_MAX_BYTES} bytes` });
          let file;
          try { file = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(res, 400, { error: 'set', problems: ['not JSON'] }); }
          const problems = checkSet(file, catalogue(), { name });
          if (problems.length) return json(res, 400, { error: 'set', problems });
          writeSetFile(setsDir, name, JSON.stringify(file, null, 1) + '\n');
          return json(res, 200, { ok: true, name, scenes: file.scenes.length });
        } catch (e) { return json(res, 500, { error: String(e && e.message || e) }); }
      });
      return undefined;
    }
    if (parts.length === 4 && parts[3] === 'use' && req.method === 'POST') {
      req.resume();
      if (!relay) return json(res, 503, { error: 'no relay: the slots hear "use it now" through it' });
      const f = setFile(name);
      if (!f && setsProblem && name !== 'show') return json(res, 503, { error: setsProblem });
      const text = f && readSetText(f);
      if (text === null || !f) return json(res, 404, { error: `no set ${name}` });
      if (name !== 'show') {
        let file;
        try { file = JSON.parse(text); } catch { return json(res, 400, { error: 'set', problems: ['not JSON'] }); }
        const problems = checkSet(file, catalogue(), { name });
        if (problems.length) return json(res, 400, { error: 'set', problems });
      }
      setInUse = name;
      relay.announce({ type: 'set', name });
      return json(res, 200, { ok: true, inUse: name });
    }
    return json(res, 405, { error: 'sets: GET /api/sets[/<name>], PUT /api/sets/<name>, POST /api/sets/<name>/use' });
  }
}

/** the server main() runs: the handler and the beat relay on one http server (same origin, same port) */
export function makeServer({ tracksDir, sessionsDir, repo = REPO, qaHome = process.env.QA_HOME || repo, relayOpts = {}, pin = null, commit = null, label = null, setsDir = null, catalogueText = null }) {
  const relay = createRelay(relayOpts);
  const server = http.createServer(createHandler({ tracksDir, sessionsDir, repo, qaHome, relay, pin, commit, label, setsDir, catalogueText }));
  relay.attach(server);
  return { server, relay };
}

/** listen on a Unix socket: a stale socket file (left by a crash) is removed first, then the socket is made 0600 */
export function listenSocket(server, sock) {
  try { if (!fs.lstatSync(sock).isDirectory()) fs.unlinkSync(sock); } catch { /* none there */ }
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(sock, () => { server.off('error', reject); fs.chmodSync(sock, 0o600); resolve(sock); });
  });
}

function main(argv) {
  const args = argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const fail = m => { console.error(`conductor: ${m}`); process.exit(2); };
  const guest = args.includes('--guest');
  const tracksDir = guest ? null : audioDir(opt('--dir') || process.env.CONDUCTOR_TRACKS || undefined);
  // a folder named by --dir or CONDUCTOR_TRACKS must be readable (the default one may be missing: no tracks yet)
  if (tracksDir && (opt('--dir') || process.env.CONDUCTOR_TRACKS)) { const why = tracksDirError(tracksDir); if (why) fail(`${why}. Not started`); }
  const sessionsArg = opt('--sessions', process.env.CONDUCTOR_SESSIONS || (tracksDir ? path.join(path.dirname(tracksDir), 'sessions') : ''));
  if (!sessionsArg) fail('--guest needs --sessions <dir> (or CONDUCTOR_SESSIONS): the session logs stay outside the repo');
  const sessionsDir = path.resolve(sessionsArg);
  const host = opt('--host', '127.0.0.1'), sock = opt('--socket'), label = opt('--label', null);
  if (label !== null && !/^[a-z][a-z0-9-]{0,15}$/.test(label)) fail(`--label ${label}: a short word (mac, box), never a host name`);
  const qaHome = path.resolve(opt('--qa-home', process.env.QA_HOME || REPO));
  const { pin, error } = readPin(REPO);
  if (error) fail(`${error} (${path.join(REPO, 'pin.json')}): not started`);
  const picked = sock ? { port: null } : pickPort(opt('--port'), !!pin);
  if (picked.error) fail(picked.error);
  const port = picked.port;
  const n = listTracks(tracksDir).length;
  const setsDir = setsDirOf({ arg: opt('--sets', null), sessionsDir });
  const setsWhy = pin ? '' : setsDirProblem(setsDir);
  if (setsWhy) console.error(`conductor: ${setsWhy}; the sets calls answer 503 (--sets <dir> or CONDUCTOR_SETS for another folder)`);
  const cat = loadCatalogue({ repo: REPO, pinned: !!pin });
  if (cat.error) fail(`the catalogue of scenes: ${cat.error}. Not started`);
  const { server, relay } = makeServer({ tracksDir, sessionsDir, qaHome, pin, commit: pin ? null : gitCommit(REPO), label, setsDir, catalogueText: cat.text });
  if (sock) {
    listenSocket(server, sock).then(() => console.log(`conductor on ${sock} (${n} track(s); logs → ${sessionsDir}; relay at /relay)`),
      e => { console.error(`conductor: cannot listen on ${sock}: ${e.message}`); process.exit(1); });
    for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { relay.close(); server.close(() => process.exit(0)); });
    return;
  }
  server.once('error', e => fail(`cannot listen on ${host}:${port}: ${e.code || e.message}`));
  server.listen(port, host, () =>
    console.log(`conductor on http://${host}:${port}/ (${pin ? `pin ${pin.name}, ${pin.commit.slice(0, 7)}` : 'not pinned'}; ${tracksDir ? `${n} track(s)` : 'guest, no tracks'}; logs → ${sessionsDir})`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { relay.close(); server.close(() => process.exit(0)); });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv);
