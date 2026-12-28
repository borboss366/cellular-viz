// tools/ideas-tracker/lib.mjs: the tracking page's parts that need no server (docs/ideas-workspace/TRACKER_BRIEF.md):
// the config and its keys, the checks on ids, file names and text, telling a file by its first bytes, and the data
// folder (one folder per visual, every write to a temp file then renamed). Node's standard library only.
//
// The data folder is outside git on purpose: nothing the friend adds may reach the public repo from here. It defaults
// to ~/cv-ideas-data and is refused when it lies inside a git checkout.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';

export const DEFAULT_DATA = path.join(os.homedir(), 'cv-ideas-data');
// the show's port is one below the first port a working copy may use (tools/headless-lib.mjs); the phone clones'
// preview ports are their own (docs/AGENT_MAC_BUILDERS.md, "Showing work to someone at a phone")
export const FIRST_PORT = 8791, SHOW_PORT = FIRST_PORT - 1, PHONE_PORTS = [8801, 8802];
export const DEFAULT_PORT = 8830;
export const TEXT_MAX = 4000;
export const FILE_MAX = 200 * 1024 * 1024, TOTAL_MAX = 5 * 1024 * 1024 * 1024;
export const STEPS = ['idea', 'being built', 'your look', 'with the user', 'a real scene'];
export const TOOLS = ['3d', 'field', 'blender', 'sketch', 'music', 'carbon'];
export const ROLES = ['friend', 'user'];   // the page's two links; the agent's key (keys.agent) is never a page's
export const KEYS = [...ROLES, 'agent'];

export class TrackerError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ids the server makes: 'v' and base-36; checked before any path is built from one
const ID = /^v[0-9a-z]{6,30}$/;
export const isId = s => typeof s === 'string' && ID.test(s);
export const newId = () => 'v' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
// file names the server makes: <kind>-<random>.<ext>
const FILE = /^[a-z]+-[0-9a-f]{16}\.(jpg|png|webp|gif|mp4|mov|webm)$/;
// a scene's id, as experiments/<NN-name>.mjs (docs/ideas-workspace/IDEA_TO_PROTOTYPE.md): "Play it live" opens it
const SCENE = /^[0-9]{2,3}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isScene = s => typeof s === 'string' && s.length <= 64 && SCENE.test(s);
export const isFileName = s => typeof s === 'string' && FILE.test(s);
export const newFileName = (kind, ext) => `${kind}-${crypto.randomBytes(8).toString('hex')}.${ext}`;

// text from the page: a string of at most TEXT_MAX characters, kept as typed (shown as text, never as markup)
export function cleanText(s, { required = false } = {}) {
  if (s == null) s = '';
  if (typeof s !== 'string') throw new TrackerError(400, 'text must be text');
  if ([...s].length > TEXT_MAX) throw new TrackerError(413, `at most ${TEXT_MAX} characters`);
  if (required && !s.trim()) throw new TrackerError(400, 'Write a few words first.');
  return s;
}

// ---- files, told by their first bytes, never by their name ----
export const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
// MP4 brands of a video: HEIC/AVIF pictures and audio-only files share the 'ftyp' box and are not taken
const MP4_BRANDS = new Set(['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4VH', 'M4VP', 'dash', 'mmp4', 'MSNV']);
/** the first bytes (at least 64) → { ext, kind: 'image'|'video' }, or null for anything else (SVG, HTML, HEIC, ...) */
export function sniff(b) {
  if (!b || b.length < 12) return null;
  const at = (i, s) => b.toString('latin1', i, i + s.length) === s;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', kind: 'image' };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', kind: 'image' };
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return { ext: 'gif', kind: 'image' };
  if (at(0, 'RIFF') && at(8, 'WEBP')) return { ext: 'webp', kind: 'image' };
  if (at(4, 'ftyp')) {
    const brand = b.toString('latin1', 8, 12);
    if (brand === 'qt  ') return { ext: 'mov', kind: 'video' };
    if (MP4_BRANDS.has(brand)) return { ext: 'mp4', kind: 'video' };
    return null;
  }
  // EBML: WebM, not any Matroska (the doctype is near the start)
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 && b.subarray(0, 64).includes('webm', 0, 'latin1')) return { ext: 'webm', kind: 'video' };
  return null;
}

// ---- writes: a temp file beside the target, then a rename, so nothing is ever half saved ----
export function writeAtomic(file, data) {
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    const fd = fs.openSync(tmp, 'w', 0o600);
    // a write may take fewer bytes than given: go on from where it stopped until every byte is written
    try {
      const buf = Buffer.isBuffer(data) ? data : (typeof data === 'string' ? Buffer.from(data) : null);
      if (!buf) throw new TypeError('writeAtomic: a string or a buffer');
      for (let off = 0; off < buf.length;) off += fs.writeSync(fd, buf, off, buf.length - off);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
export const writeJson = (file, obj) => writeAtomic(file, JSON.stringify(obj, null, 2) + '\n');

// ---- the config ----
// "never on all addresses": the address is an IP literal (a name could resolve to anything; '0' binds all) and not an
// unspecified one in any spelling: 0.0.0.0/8, ::, ::0, 0:0:0:0:0:0:0:0, ::ffff:0.0.0.0 (review #665)
const WILD = new net.BlockList();
WILD.addSubnet('0.0.0.0', 8, 'ipv4');
WILD.addAddress('::', 'ipv6');
WILD.addSubnet('::ffff:0.0.0.0', 104, 'ipv6');
export function isWildcard(a) {
  const fam = net.isIP(String(a ?? '').replace(/^\[|\]$/g, ''));
  if (!fam) return true;
  try { return WILD.check(String(a).replace(/^\[|\]$/g, ''), fam === 4 ? 'ipv4' : 'ipv6'); } catch { return true; }
}
/** an address and a port as a URL's host: an IPv6 address in brackets */
export const hostPort = (address, port) => (String(address).includes(':') ? `[${address}]:${port}` : `${address}:${port}`);
/** inside a git work tree? (the data folder must not be: nothing the friend adds may reach the repo) */
export function insideGit(dir) {
  let d = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return true;
    const up = path.dirname(d);
    if (up === d) return false;
    d = up;
  }
}
const key = () => crypto.randomBytes(32).toString('base64url');
const NAME = /^[a-z0-9_-]{1,32}$/;   // an hc terminal's name (hc run --help)
/** check a config read from disk; throws a TrackerError(500) naming the field */
export function checkConfig(c) {
  const bad = m => { throw new TrackerError(500, `config.json: ${m}`); };
  if (!c || typeof c !== 'object') bad('not an object');
  if (typeof c.address !== 'string' || isWildcard(c.address)) bad(`address: one IP address of this machine, never all of them (got ${JSON.stringify(c.address)})`);
  if (!Number.isInteger(c.port) || c.port < 0 || c.port > 65535 || c.port === SHOW_PORT || PHONE_PORTS.includes(c.port) || (c.port !== 0 && c.port < 1024)) bad(`port: a free port, not the show's or a phone clone's (got ${c.port})`);
  for (const r of KEYS) if (typeof c.keys?.[r] !== 'string' || c.keys[r].length < 32) bad(`keys.${r}: a long random key`);
  if (new Set(KEYS.map(r => c.keys[r])).size !== KEYS.length) bad('keys: the three keys must differ');
  // the workspace's own port, where the agent serves a prototype ("Play it live"); 0: not set
  const pp = c.playPort;
  if (!Number.isInteger(pp) || pp < 0 || pp > 65535 || (pp !== 0 && (pp < 1024 || pp === SHOW_PORT || PHONE_PORTS.includes(pp) || pp === c.port))) bad(`playPort: the workspace's own port, not the show's, a phone clone's or this page's, or 0 (got ${pp})`);
  if (c.terminal !== '' && !NAME.test(c.terminal)) bad('terminal: 1-32 of a-z 0-9 - _ (an hc name), or empty');
  for (const f of ['checkout', 'userName', 'hc']) if (typeof c[f] !== 'string') bad(`${f}: text`);
  if ([...c.userName].length > 60) bad('userName: at most 60 characters');
  return c;
}
/** the data folder's config.json; written with fresh keys on the first start. Returns { config, created } */
export function loadConfig(dataDir) {
  if (insideGit(dataDir)) throw new TrackerError(500, `the data folder ${dataDir} is inside a git checkout: it must be outside git (TRACKER_BRIEF.md)`);
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, 'config.json');
  let created = false;
  if (!fs.existsSync(file)) {
    writeJson(file, { address: '127.0.0.1', port: DEFAULT_PORT, playPort: 0, keys: { friend: key(), user: key(), agent: key() }, terminal: '', checkout: '', userName: '', hc: path.join(os.homedir(), '.local/bin/hc') });
    created = true;
  }
  let c;
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new TrackerError(500, `config.json: ${e.message}`); }
  // a config from before pull request 2 gets the agent's key and playPort, once; the two links stay as they were
  const added = [];
  if (c && typeof c === 'object' && c.keys && typeof c.keys === 'object' && c.keys.agent === undefined) { c.keys.agent = key(); added.push('keys.agent'); }
  if (c && typeof c === 'object' && c.playPort === undefined) { c.playPort = 0; added.push('playPort'); }
  checkConfig(c);
  if (added.length) writeJson(file, c);
  return { config: c, created, added };
}

// ---- the visuals ----
export const visualsDir = dataDir => path.join(dataDir, 'visuals');
export const visualDir = (dataDir, id) => { if (!isId(id)) throw new TrackerError(404, 'no such visual'); return path.join(visualsDir(dataDir), id); };
export function newVisual(id, now = new Date()) {
  return { id, name: 'New idea', step: 0, created: now.toISOString(), log: [], refs: [], media: { video: null, stills: [] }, tools: [], used: [], facts: [], requests: [] };
}
export function readVisual(dataDir, id) {
  const f = path.join(visualDir(dataDir, id), 'visual.json');
  if (!fs.existsSync(f)) throw new TrackerError(404, 'no such visual');
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}
export function saveVisual(dataDir, v) {
  const d = visualDir(dataDir, v.id);
  for (const sub of ['refs', 'media']) fs.mkdirSync(path.join(d, sub), { recursive: true });
  writeJson(path.join(d, 'visual.json'), v);
}
/** every visual, newest first; a broken visual.json is skipped and counted, never the whole list */
export function listVisuals(dataDir) {
  let ids = [];
  try { ids = fs.readdirSync(visualsDir(dataDir)).filter(isId); } catch { return { visuals: [], skipped: 0 }; }
  const visuals = []; let skipped = 0;
  for (const id of ids) { try { visuals.push(readVisual(dataDir, id)); } catch { skipped++; } }
  visuals.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return { visuals, skipped };
}
/** bytes under visuals/ and trash/ (the 5 GB "in all": a removed file still takes room until the bin is emptied) */
export function usedBytes(dataDir) {
  let n = 0;
  const walk = d => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.isFile()) { try { n += fs.statSync(p).size; } catch (err) { if (err.code !== 'ENOENT') throw err; } } } };   // gone since the listing: a rename or a removal
  walk(visualsDir(dataDir));
  walk(path.join(dataDir, 'trash'));
  return n;
}
/** a removed reference (or a replaced clip, sub 'media') goes to trash/<id>/, with its record beside it; nothing is deleted */
export function moveToTrash(dataDir, id, file, record, now = new Date(), sub = 'refs') {
  if (!isFileName(file) || (sub !== 'refs' && sub !== 'media')) throw new TrackerError(400, 'not a file of this page');
  const t = path.join(dataDir, 'trash', id); fs.mkdirSync(t, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  fs.renameSync(path.join(visualDir(dataDir, id), sub, file), path.join(t, `${stamp}-${file}`));
  writeJson(path.join(t, `${stamp}-${file}.json`), record);
}
