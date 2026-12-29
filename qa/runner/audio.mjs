// The real music tracks for the clock's truth (b) (#95): copyrighted, so they live only in a private folder on the
// QA box (QA_AUDIO_DIR) and never in git, a run folder, a report or anything served beyond 127.0.0.1.
// Reports keep a track's corpus id and sha256, never its file name or the audio.
//
// An experiment names a track by its corpus id (qa/corpus.json); the box's corpus-map.json beside the tracks folder
// (qa/corpus.mjs loadMap) gives the file stem, and the file is <stem> with .flac, .wav, .m4a or .mp3 (lossless
// preferred; lossy ones arrive as they are, never re-encoded). An id the map lacks, or whose file is not there, is
// skipped by name (skipText), never a fail and never silent.
// For a lossy file the encoder delay is read from the file (MP3 LAME tag; M4A iTunSMPB or the edit list), because a
// decoder offset of ~25–50 ms matters against the 40 ms gates.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadCorpus, loadMap } from '../corpus.mjs';

export const AUDIO_DIR_DEFAULT = '/home/puggie/pi-durable-worker/data/qa-audio/tracks';
/** the ids an experiment may name: every qa/corpus.json row */
export const TRACKS = loadCorpus().map(r => r.id);
/** why a named track is not played */
export const WHY = Object.freeze({ notInMap: 'not in corpus-map.json', noFile: 'has no file in the tracks folder', unknown: 'is missing' });
/** the one line a skipped track gets, in the run's notes and its check.md rows */
export const skipText = (id, why = WHY.unknown) => `track ${id} ${why}: skipped`;
export const EXTS = ['.flac', '.wav', '.m4a', '.mp3'];   // the order a name is looked up in
export const TYPES = { '.flac': 'audio/flac', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg' };
const LOSSY = new Set(['.m4a', '.mp3']);

// Source tracks vs renders (#188 PR1a): one rule in qa/render-names.json, shared with qa/ref_beats.py.
export const RENDER_RULE = JSON.parse(fs.readFileSync(new URL('../render-names.json', import.meta.url), 'utf8'));
const RENDER_RES = RENDER_RULE.renderPatterns.map(p => new RegExp(p));

/** a file name the runner or a script rendered (excerpt, truth clip, metronome, playlist, sidecar), not a source track */
export function isRender(name) {
  return RENDER_RES.some(r => r.test(String(name)));
}

/** a top-level file name that is a source track: an audio extension (any case), not hidden, not a render */
export function isSourceTrack(name) {
  const n = String(name), ext = path.extname(n).toLowerCase();
  return !n.startsWith('.') && RENDER_RULE.audioExts.includes(ext) && n.length > ext.length && !isRender(n);
}

/**
 * every source track at the top of dir (subfolders such as renders/ are not read), sorted by stem:
 * [{ stem, file, ext }]. Two files with one stem (x.flac and x.mp3) give one entry, the first in audioExts order.
 */
export function sourceTracks(dir) {
  let files = [];
  try { files = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isFile()).map(d => d.name); } catch { return []; }
  const by = new Map();
  for (const f of files.filter(isSourceTrack)) {
    const ext = path.extname(f), stem = f.slice(0, -ext.length), rank = RENDER_RULE.audioExts.indexOf(ext.toLowerCase());
    const old = by.get(stem);
    if (!old || rank < old.rank || (rank === old.rank && f < old.file)) by.set(stem, { stem, file: f, ext: ext.toLowerCase(), rank });
  }
  return [...by.values()].sort((a, b) => (a.stem < b.stem ? -1 : a.stem > b.stem ? 1 : 0)).map(({ stem, file, ext }) => ({ stem, file, ext }));
}

/** the folder: an explicit path, else $QA_AUDIO_DIR, else the default */
export function audioDir(explicit) {
  const e = process.env.QA_AUDIO_DIR;
  return path.resolve(explicit || (e !== undefined && e !== '' ? e : AUDIO_DIR_DEFAULT));
}

/** the map's stem for a corpus id, or null: a missing or broken map, no key, or a stem that is not a bare file name */
function stemOf(id, dir) {
  let s = null;
  try { const tracks = loadMap(dir).tracks; s = Object.hasOwn(tracks, id) ? tracks[id] : null; } catch { return null; }
  return typeof s === 'string' && s && s === path.basename(s) && !s.startsWith('.') ? s : null;
}

/**
 * a corpus id (with or without one of EXTS) → { name: id, stem, ext, path } in dir, or { name: id, why } when the map
 * lacks it or its file is not there; null for anything that is not a corpus id (paths, other names).
 */
export function locateTrack(name, dir) {
  if (typeof name !== 'string') return null;
  const ext = EXTS.find(x => name.endsWith(x)), base = ext ? name.slice(0, -ext.length) : name;
  if (!TRACKS.includes(base)) return null;
  const stem = stemOf(base, dir);
  if (!stem) return { name: base, why: WHY.notInMap };
  for (const x of ext ? [ext] : EXTS) {
    const p = path.join(dir, stem + x);
    try { if (fs.statSync(p).isFile()) return { name: base, stem, ext: x, path: p }; } catch {}
  }
  return { name: base, why: WHY.noFile };
}

/**
 * qa/beatgrid.mjs ensureGrids' results → the run's notes, by corpus id (a stem is a file name, R9). idOf: stem → id
 * (qa/corpus.mjs idOfStem). A failed grid gets one fixed line (GRID_FAILED), never its error text: an error can quote
 * a path or a stem in any form, so none of it reaches check.md or results.json. Grids of files no corpus id maps to
 * are only counted.
 */
export const GRID_FAILED = "conversion failed (details in the box's run log)";
export function gridNotes(results, idOf) {
  const out = [];
  let other = 0;
  for (const g of results) {
    const id = Object.hasOwn(idOf, g.name) ? idOf[g.name] : null;
    if (!id) { other++; continue; }
    out.push(g.error ? `grid ${id}: ${GRID_FAILED}`
      : `grid ${id}: ${g.beats} beats from Beat This!${g.orphaned ? `, ${g.orphaned} orphaned edits` : ''}`);
  }
  if (other) out.push(`grids: ${other} for files no corpus id maps to in corpus-map.json`);
  return out;
}

/** a corpus id's file in dir ({ name, stem, ext, path }), or null */
export function findTrack(name, dir) {
  const t = locateTrack(name, dir);
  return t && t.path ? t : null;
}

/** sha256 of a file, streamed */
export function sha256(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

/** MP3: encoder delay and padding (samples) from the LAME tag in the first frame, or null */
export function lameDelay(buf) {
  const i = buf.indexOf('LAME');
  if (i < 0 || i + 24 > buf.length) return null;
  // after "LAME": version (9 bytes), revision/VBR, lowpass, peak (4), track gain (2), album gain (2), flags, bitrate,
  // then 3 bytes: delay (12 bits) and padding (12 bits)
  const o = i + 21, delay = (buf[o] << 4) | (buf[o + 1] >> 4), padding = ((buf[o + 1] & 0x0f) << 8) | buf[o + 2];
  return delay <= 4095 ? { delay, padding, from: 'LAME tag' } : null;
}

/** M4A: priming (encoder delay) and padding (samples) from iTunSMPB, else the edit list's media time, or null */
export function m4aDelay(buf) {
  const i = buf.indexOf('iTunSMPB');
  if (i >= 0) {
    const m = buf.slice(i, i + 200).toString('latin1').match(/ ([0-9A-Fa-f]{8}) ([0-9A-Fa-f]{8}) ([0-9A-Fa-f]{8}) ([0-9A-Fa-f]{16})/);
    if (m) return { delay: parseInt(m[2], 16), padding: parseInt(m[3], 16), from: 'iTunSMPB' };
  }
  const e = buf.indexOf('elst');
  if (e >= 4 && e + 28 <= buf.length) {
    const v = buf[e + 4], n = buf.readUInt32BE(e + 8);
    if (n >= 1) {
      const mt = v === 1 ? Number(buf.readBigInt64BE(e + 20)) : buf.readInt32BE(e + 16);
      if (mt >= 0) return { delay: mt, padding: null, from: 'edit list (media time, in the track timescale)' };
    }
  }
  return null;
}

/** sample rate from the header, or null: FLAC STREAMINFO, WAV fmt */
export function sampleRate(buf, ext) {
  if (ext === '.flac' && buf.length >= 21 && buf.toString('latin1', 0, 4) === 'fLaC') return (buf[18] << 12) | (buf[19] << 4) | (buf[20] >> 4);
  if (ext === '.wav' && buf.length >= 28 && buf.toString('latin1', 0, 4) === 'RIFF') {
    const f = buf.indexOf('fmt ');
    if (f >= 0 && f + 16 <= buf.length) return buf.readUInt32LE(f + 12);
  }
  return null;
}

function headTail(p, n = 1 << 20) {   // the first and last n bytes (an M4A's moov can sit at the end)
  const fd = fs.openSync(p, 'r');
  try {
    const size = fs.fstatSync(fd).size, a = Buffer.alloc(Math.min(n, size));
    fs.readSync(fd, a, 0, a.length, 0);
    if (size <= n) return a;
    const b = Buffer.alloc(Math.min(n, size - n));
    fs.readSync(fd, b, 0, b.length, size - b.length);
    return Buffer.concat([a, b]);
  } finally { fs.closeSync(fd); }
}

/**
 * one track's report entry by corpus id: {name, sha256, bytes, format, lossy, sampleRate, encoderDelay} (no file name),
 * or {name, missing: true, why}
 */
export async function trackInfo(name, dir) {
  const t = locateTrack(name, dir);
  if (!t || !t.path) return { name, missing: true, why: t ? t.why : WHY.notInMap };
  const buf = headTail(t.path), lossy = LOSSY.has(t.ext);
  return { name, sha256: await sha256(t.path), bytes: fs.statSync(t.path).size, format: t.ext.slice(1), lossy,
    sampleRate: sampleRate(buf, t.ext), encoderDelay: lossy ? (t.ext === '.mp3' ? lameDelay(buf) : m4aDelay(buf)) : null };
}

/** which corpus ids have a file (no hashing): {present: [..], missing: [..], why: {id: WHY}} */
export function scanTracks(dir) {
  const present = [], missing = [], why = {};
  for (const id of TRACKS) { const t = locateTrack(id, dir); if (t.path) present.push(id); else { missing.push(id); why[id] = t.why; } }
  return { dir, present, missing, why };
}

/** the tracks an experiment uses: params.track in the experiment or a variant, and gates[].track */
export function tracksUsed(exp) {
  const out = new Set();
  const add = v => { if (typeof v === 'string' && TRACKS.includes(v)) out.add(v); };
  add(exp.params?.track);
  add(exp.audio?.track);   // kind "audio" (#141): the excerpt's track
  for (const a of exp.audios || []) add(a.track);   // 3c: a list of excerpts
  for (const v of exp.variants || []) add(v.params?.track);
  for (const vals of Object.values(exp.sweep || {})) if (Array.isArray(vals)) vals.forEach(add);
  for (const g of exp.gates || []) add(g.track);
  return [...out];
}

/** a one-line summary for logs and reports: names and short hashes, never the audio */
export function describe(infos) {
  return infos.map(i => i.missing ? skipText(i.name, i.why) : `${i.name} ${i.format} sha256 ${i.sha256.slice(0, 12)}${i.sampleRate ? ` ${i.sampleRate} Hz` : ''}`
    + (i.lossy ? ` · encoder delay ${i.encoderDelay ? `${i.encoderDelay.delay} samples (${i.encoderDelay.from})` : 'unknown'}` : '')).join(' · ');
}

/**
 * HTTP handler for /qa-audio/<corpus id>[.<ext>]: only corpus ids the map names, only from dir, with Range support (an <audio>
 * element seeks with it). Returns false when the URL isn't under /qa-audio/, so the caller serves it as usual.
 * The caller's server must listen on 127.0.0.1 only.
 */
export function serveAudio(req, res, dir) {
  const u = new URL(req.url, 'http://x');
  if (!u.pathname.startsWith('/qa-audio/')) return false;
  const rest = decodeURIComponent(u.pathname.slice('/qa-audio/'.length));
  // node renders for the conductor truths (#188 PR1b, renders.mjs): /qa-audio/renders/<file> from <dir>/renders/,
  // only metronome-/playlist-/mix- names with a .wav or .json ending, no paths
  if (rest.startsWith('renders/')) {
    const f = rest.slice('renders/'.length), p = path.join(dir, 'renders', f);
    if (!RENDER_FILE_RE.test(f) || !fs.existsSync(p)) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('render missing'); return true; }
    return sendFile(req, res, p, f.endsWith('.json') ? 'application/json' : 'audio/wav');
  }
  // the track's rehearsal grid (#173): /qa-audio/<id>[.<ext>].beatgrid.json → <dir>/<stem>.beatgrid.json, made
  // by qa/beatgrid.mjs from Beat This!'s .ref.beats. Beat times only, no audio.
  if (rest.endsWith('.beatgrid.json')) {
    const g = findTrack(rest.slice(0, -'.beatgrid.json'.length), dir), p = g && path.join(dir, g.stem + '.beatgrid.json');
    if (!p || !fs.existsSync(p)) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('grid missing'); return true; }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    if (req.method === 'HEAD') { res.end(); return true; }
    fs.createReadStream(p).pipe(res);
    return true;
  }
  const t = findTrack(rest, dir);
  if (!t) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('track missing'); return true; }
  return sendFile(req, res, t.path, TYPES[t.ext]);
}

export const RENDER_FILE_RE = /^(metronome|playlist|mix)-[a-z0-9.-]+\.(wav|json)$/;

/** one file with Range support (an <audio> element seeks with it); always true */
function sendFile(req, res, file, type) {
  const size = fs.statSync(file).size, m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  const t = { path: file };
  const head = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  if (m && (m[1] || m[2])) {
    let a = m[1] ? +m[1] : size - +m[2], b = m[1] && m[2] ? +m[2] : size - 1;
    a = Math.max(0, a); b = Math.min(size - 1, b);
    if (a > b) { res.writeHead(416, { 'content-range': `bytes */${size}` }); res.end(); return true; }
    res.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 });
    if (req.method === 'HEAD') { res.end(); return true; }
    fs.createReadStream(t.path, { start: a, end: b }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...head, 'content-length': size });
  if (req.method === 'HEAD') { res.end(); return true; }
  fs.createReadStream(t.path).pipe(res);
  return true;
}
