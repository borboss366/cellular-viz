// tools/ideas-tracker/server.mjs: "My visuals", the friend's tracking page (docs/ideas-workspace/TRACKER_BRIEF.md):
// the server, the page, the data, the keys, references and the user's link (pull request 1); a request saved, then
// told to the friend's builder through hc (builder.mjs), the builder's state, the agent's own route for update.mjs,
// and "Play it live" (pull request 2). Node's standard library only. Runbook: docs/IDEAS_TRACKER.md.
//
//   node tools/ideas-tracker/server.mjs [--data <folder>] [--port <n>]   default ~/cv-ideas-data and the config's port;
//                                                                        prints the two links
//
// The page lets a web request reach a folder on this Mac and an agent that runs commands, so: one
// address from the config, never all; two long keys, a key in the address sets an HttpOnly SameSite=Lax cookie and
// is dropped from the address; without the cookie every route answers 403, files included; every request checks Host
// and every write Origin; the agent's route (update.mjs) takes only its own key, in a header, from no web page (a
// request with an Origin is refused), and the agent's key never opens the page; no GET changes anything but that cookie (Lax sends it on a link from another site, the
// user, 28 Dec: a link tapped in a chat app opens the page); uploads are told by their first bytes; ids are checked
// before a path is made.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import * as L from './lib.mjs';
import { createBuilder } from './builder.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COOKIE = 'ik';
export const AGENT_HEADER = 'x-ideas-agent';
const JSON_MAX = 64 * 1024;
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; media-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
export const FORBIDDEN_PAGE = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>My visuals</title></head>'
  + '<body style="font:18px/1.5 \'Helvetica Neue\',Arial,sans-serif;max-width:32em;margin:3em auto;padding:0 16px"><h1>This page needs your own link</h1>'
  + '<p>Open the long link you were given, once, in this browser. After that the page opens here by itself, from a bookmark or a short link too.</p></body></html>';

const digest = s => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
function cookieOf(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}
const roleOf = (keys, k) => (k == null ? null : L.ROLES.find(r => same(keys[r], k)) || null);

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(status, { ...SECURITY, 'content-type': type, ...extra });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj));
const forbidden = res => send(res, 403, FORBIDDEN_PAGE, 'text/html; charset=utf-8');

async function readJson(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > JSON_MAX) throw new L.TrackerError(413, 'too long'); chunks.push(c); }
  let b;
  try { b = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new L.TrackerError(400, 'not JSON'); }
  // an object, never null, a list or a bare value (review #665: those reached body.do and answered 500)
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new L.TrackerError(400, 'not a JSON object');
  return b;
}

/**
 * The request handler. host(): the one Host header accepted, `<address>:<port>` (known once listening).
 * limits: { fileMax, totalMax } (tests make them small).
 */
export function createHandler({ dataDir, config, host, limits = {}, builder = null, playing = async () => false }) {
  const fileMax = limits.fileMax ?? L.FILE_MAX, totalMax = limits.totalMax ?? L.TOTAL_MAX;
  const page = fs.readFileSync(path.join(HERE, 'page.html'));
  const script = fs.readFileSync(path.join(HERE, 'page.js'));
  // one write at a time, so two saves never lose each other's change
  let chain = Promise.resolve();
  const locked = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  const update = (id, fn) => locked(() => { const v = L.readVisual(dataDir, id); fn(v); L.saveVisual(dataDir, v); return v; });
  const now = () => new Date().toISOString();
  const nextRequest = (v, kind, text) => { const n = v.requests.reduce((m, r) => Math.max(m, r.n), 0) + 1; v.requests.push({ n, kind, text, at: now(), state: 'open' }); };
  const say = (v, who, text) => { if (text) v.log.push({ who, text, at: now() }); };
  // a build or a change the builder has not answered yet: Finished waits for it (the user, 28 Dec)
  const unanswered = v => v.requests.some(r => (r.kind === 'build' || r.kind === 'change') && (r.state === 'open' || r.state === 'taken'));
  const kick = () => { if (builder) builder.kick(); };   // after the request is saved; its outcome is saved on it

  async function friendSay(id, body) {
    const act = body.do, text = L.cleanText(body.text).trim();
    return update(id, v => {
      if (act === 'build') {
        if (v.step !== 0) throw new L.TrackerError(409, 'This one is already with the builder.');
        if (!text) throw new L.TrackerError(400, 'Write a few words first.');   // no empty second build request (review #665)
        if (text && v.name === 'New idea') v.name = text.split(/\s+/).slice(0, 4).join(' ').slice(0, 60);
        say(v, 'friend', text); nextRequest(v, 'build', text);
      } else if (act === 'change') {
        if (v.step !== 1 && v.step !== 2) throw new L.TrackerError(409, 'This one is not being built now.');
        if (!text) throw new L.TrackerError(400, 'Write a few words first.');
        say(v, 'friend', text); nextRequest(v, 'change', text);
      } else if (act === 'done') {
        if (v.step !== 2) throw new L.TrackerError(409, 'Only a version waiting for your look can be finished.');
        if (unanswered(v)) throw new L.TrackerError(409, 'Wait for the builder’s answer first.');
        say(v, 'friend', text); say(v, 'friend', 'Finished.'); nextRequest(v, 'finished', text); v.step = 3;
      } else throw new L.TrackerError(400, 'unknown action');
    });
  }
  // the user's own link: a note, back to "your look", "a real scene". These change the page only; they start nothing.
  async function userSay(id, body) {
    const act = body.do;
    return update(id, v => {
      if (act === 'note') say(v, 'user', L.cleanText(body.text, { required: true }).trim());
      else if (act === 'back') {
        if (v.step !== 3 && v.step !== 4) throw new L.TrackerError(409, 'Not with you now.');
        v.step = 2; say(v, 'user', 'Back to “your look”.');
        // the Finished it answers is closed: the builder never takes it (the user, 28 Dec)
        for (const r of v.requests) if (r.kind === 'finished' && (r.state === 'open' || r.state === 'taken')) { r.state = 'closed'; r.closed = now(); r.closedBy = 'user'; }
      }
      else if (act === 'scene') { if (v.step !== 3) throw new L.TrackerError(409, 'Not with you now.'); v.step = 4; say(v, 'user', 'A real scene.'); }
      else throw new L.TrackerError(400, 'unknown action');
    });
  }

  // the body is told by its first 64 bytes before anything is written (review #665: a refused file never reaches the
  // disk); a refused kind answers 415 at once and Node throws the rest of the body away; too large cuts the connection.
  // allow(t): the kinds this place takes; place(v, file, t): records the file, under the write lock.
  async function store(req, id, { sub, prefix, allow = () => true, refusal, place }) {
    const dir = path.join(L.visualDir(dataDir, id), sub);
    L.readVisual(dataDir, id);   // 404 before reading the body
    const len = Number(req.headers['content-length']);
    const room = () => Math.min(fileMax, totalMax - L.usedBytes(dataDir));
    const tooBig = n => new L.TrackerError(413, n > fileMax ? `At most ${Math.round(fileMax / 1048576)} MB a file.` : 'The space for files is full.');
    const max = room();
    if (max <= 0) throw new L.TrackerError(413, 'The space for files is full.');
    if (Number.isFinite(len) && len > max) throw tooBig(len);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `.up-${crypto.randomBytes(8).toString('hex')}`);
    let t = null;
    try {
      await new Promise((resolve, reject) => {
        let n = 0, head = Buffer.alloc(0), held = [], ws = null, settled = false, ended = false;
        const stop = () => { req.off('data', onData); req.off('end', onEnd); };
        const fail = e => { if (settled) return; settled = true; stop(); if (ws) ws.destroy(); reject(e); };
        const kind = () => { t = L.sniff(head); if (!t || !allow(t)) { fail(new L.TrackerError(415, refusal)); return false; } return true; };
        const open = () => {
          // opened here and now, so the file exists before anything can fail, and finally always removes it (review
          // #665 round 2: an open still in flight when a later chunk was refused left a .up- file behind)
          // an open error (no space, no permission, too many files) refuses this upload; thrown here, inside the
          // request's data handler, it would end the server (review #665 round 3)
          let fd;
          try { fd = fs.openSync(tmp, 'wx', 0o600); }
          catch (e) { fail(e.code === 'ENOSPC' ? new L.TrackerError(507, 'The Mac has no room for it.') : e); return false; }
          ws = fs.createWriteStream(null, { fd });
          ws.on('error', fail);
          ws.on('drain', () => req.resume());
          for (const c of held) ws.write(c);
          held = null;
          return true;
        };
        function onData(c) {
          n += c.length;
          if (n > max) return fail(tooBig(n));
          if (!ws) {
            head = Buffer.concat([head, c.subarray(0, 64 - head.length)]); held.push(c);
            if (head.length < 64) return;
            if (kind()) open();   // on an open error, fail() has answered
            return;
          }
          if (!ws.write(c)) req.pause();
        }
        function onEnd() {
          if (settled || ended) return; ended = true;
          if (!ws && (!kind() || !open())) return;
          ws.end(() => { if (!settled) { settled = true; stop(); resolve(); } });
        }
        req.on('data', onData); req.on('end', onEnd);
        req.on('error', fail);
        req.on('close', () => { if (!req.complete) fail(new L.TrackerError(400, 'The upload stopped.')); });
      });
      return await locked(() => {
        const v = L.readVisual(dataDir, id);
        if (L.usedBytes(dataDir) > totalMax) throw new L.TrackerError(413, 'The space for files is full.');
        const file = L.newFileName(prefix, t.ext);
        fs.renameSync(tmp, path.join(dir, file));
        place(v, file, t);
        L.saveVisual(dataDir, v);
        return v;
      });
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  const ANY = 'Only pictures (JPEG, PNG, WebP, GIF) and videos (MP4, MOV, WebM) can go here.';
  const upload = (req, id) => store(req, id, { sub: 'refs', prefix: 'ref', refusal: ANY, place: (v, file, t) => v.refs.push({ file, kind: t.kind, note: '', at: now() }) });

  // ---- the agent's route: update.mjs, the only way the builder writes to the page ----
  const reqOut = (v, r) => ({
    id: v.id, name: v.name, step: L.STEPS[v.step], n: r.n, kind: r.kind, text: r.text, at: r.at, state: r.state,
    tools: v.tools, refs: v.refs.map(f => ({ path: path.join(L.visualDir(dataDir, v.id), 'refs', f.file), kind: f.kind, note: f.note })),
  });
  const take = (v, r) => { if (r.state === 'open') { r.state = 'taken'; r.taken = now(); } };
  // closed by the user (Back to "your look") or answered: never taken again
  const refuseShut = r => { if (r.state === 'closed') throw new L.TrackerError(409, `request ${r.n} was closed by the user: leave it`); if (r.state === 'done') throw new L.TrackerError(409, `request ${r.n} is done`); };
  const nOf = b => { const n = b.n; if (!Number.isInteger(n) || n < 1) throw new L.TrackerError(400, 'n: a request number'); return n; };
  const requestOf = (v, n) => { const r = v.requests.find(x => x.n === n); if (!r) throw new L.TrackerError(404, `no request ${n} on ${v.id}`); return r; };
  async function agent(req, parts) {
    if (parts.length === 3 && parts[2] === 'next') {
      await readJson(req);
      return locked(() => {
        const all = [];
        for (const v of L.listVisuals(dataDir).visuals) for (const r of v.requests || []) if (r.state === 'open') all.push({ v, r });
        all.sort((a, b) => String(a.r.at).localeCompare(String(b.r.at)) || a.r.n - b.r.n);
        if (!all.length) return { request: null };
        const { v, r } = all[0];
        take(v, r); L.saveVisual(dataDir, v);
        return { request: reqOut(v, r) };
      });
    }
    const id = parts[2], act = parts[3];
    if (parts.length !== 4 || !L.isId(id)) throw new L.TrackerError(404, 'no such route');
    if (act === 'still') return { visual: await store(req, id, { sub: 'media', prefix: 'still', allow: t => t.kind === 'image', refusal: 'A still is a picture (JPEG, PNG, WebP, GIF).', place: (v, file) => v.media.stills.push(file) }) };
    if (act === 'clip') {
      return { visual: await store(req, id, { sub: 'media', prefix: 'clip', allow: t => t.kind === 'video', refusal: 'A clip is a video (MP4, MOV, WebM).', place: (v, file) => {
        if (v.media.video) L.moveToTrash(dataDir, v.id, v.media.video, { replacedBy: file }, new Date(), 'media');   // the old clip goes to the bin, never deleted
        v.media.video = file;
      } }) };
    }
    const b = await readJson(req);
    let out = null;
    const v = await update(id, x => {
      if (act === 'take') { const r = requestOf(x, nOf(b)); refuseShut(r); take(x, r); out = reqOut(x, r); }
      else if (act === 'done') { const r = requestOf(x, nOf(b)); refuseShut(r); r.state = 'done'; r.done = now(); }
      else if (act === 'step') {
        const to = { built: 1, look: 2 }[b.to];
        if (to === undefined) throw new L.TrackerError(400, 'to: built or look');
        if (x.step > 2) throw new L.TrackerError(409, 'It is with the user now: only the user moves it back.');
        x.step = to;
        // a new version answers the builds and changes the builder took (it says so with done when there is none)
        if (to === 2) for (const r of x.requests) if ((r.kind === 'build' || r.kind === 'change') && r.state === 'taken') { r.state = 'done'; r.done = now(); }
      } else if (act === 'say') say(x, 'builder', L.cleanText(b.text, { required: true }).trim());
      else if (act === 'tool') {
        if (!L.TOOLS.includes(b.tool)) throw new L.TrackerError(400, `tool: one of ${L.TOOLS.join(', ')}`);
        if (!x.used.includes(b.tool)) x.used = L.TOOLS.filter(t => t === b.tool || x.used.includes(t));
      } else if (act === 'fact') {
        const k = L.cleanText(b.key, { required: true }).trim();
        if ([...k].length > 60) throw new L.TrackerError(400, 'key: at most 60 characters');
        const val = L.cleanText(b.value).trim() || 'not measured yet';   // a fact nobody measured says so (the brief)
        const i = x.facts.findIndex(f => f[0] === k);
        if (i < 0) x.facts.push([k, val]); else x.facts[i] = [k, val];
      } else if (act === 'live') {
        if (b.scene !== null && !L.isScene(b.scene)) throw new L.TrackerError(400, 'scene: a scene id like 54-rain-glass, or null');
        x.live = b.scene;
      } else throw new L.TrackerError(404, 'no such route');
    });
    return out ? { request: out } : { visual: v };
  }

  function serveFile(req, res, id, sub, name) {
    if (!L.isId(id) || (sub !== 'refs' && sub !== 'media') || !L.isFileName(name)) return send(res, 404, '{}');
    const p = path.join(L.visualDir(dataDir, id), sub, name);
    let st; try { st = fs.statSync(p); } catch { return send(res, 404, '{}'); }
    const type = L.TYPES[name.split('.').pop()];
    const head = { ...SECURITY, 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600' };
    // Safari plays a video only through byte ranges
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let start = m[1] ? +m[1] : st.size - +m[2], end = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
      if (start < 0) start = 0;
      if (start > end || start >= st.size) { res.writeHead(416, { ...head, 'content-range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
      return req.method === 'HEAD' ? res.end() : stream(fs.createReadStream(p, { start, end }), res);
    }
    res.writeHead(200, { ...head, 'content-length': st.size });
    return req.method === 'HEAD' ? res.end() : stream(fs.createReadStream(p), res);
  }
  // a read error halfway (the file removed, the disk) ends that answer, never the server (review #665)
  function stream(rs, res) {
    pipeline(rs, res, e => { if (e && e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('ideas-tracker: reading a file:', e.message); });
  }

  async function handle(req, res) {
    // a target URL cannot parse: 400 before anything else (review #665 round 2: it answered 500)
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, 'bad request', 'text/plain; charset=utf-8'); }
    try {
      if (req.headers.host !== host()) return forbidden(res);
      const k = url.searchParams.get('k');
      if (k != null) {
        const r = roleOf(config.keys, k);
        if (!r || req.method !== 'GET') return forbidden(res);
        // the key sets the cookie and leaves the address (no Secure: the page is plain http on the home network)
        // always to '/': the path is never echoed (review #665: //host/ would leave the site)
        res.writeHead(303, { ...SECURITY, location: '/', 'set-cookie': `${COOKIE}=${k}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000` });
        return res.end();
      }
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] === 'api' && parts[1] === 'agent') {
        // update.mjs: its own key in a header, no cookie, and never from a web page (a browser always sends Origin
        // on a POST, and cannot add this header to another site's request without asking first)
        const ak = req.headers[AGENT_HEADER];
        if (req.method !== 'POST' || req.headers.origin !== undefined || typeof ak !== 'string' || !same(config.keys.agent, ak)) return forbidden(res);
        return json(res, 200, await agent(req, parts));
      }
      const role = roleOf(config.keys, cookieOf(req));
      if (!role) return forbidden(res);
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (url.pathname === '/') return send(res, 200, page, 'text/html; charset=utf-8');
        if (url.pathname === '/page.js') return send(res, 200, script, 'text/javascript; charset=utf-8');
        if (url.pathname === '/api/state') {
          const { visuals, skipped } = L.listVisuals(dataDir);
          // the builder's state and whether the workspace serves a prototype: looked at, never changed
          const [state, play] = await Promise.all([builder ? builder.state() : 'none', visuals.some(v => v.live) ? playing() : false]);
          return json(res, 200, { role, userName: config.userName, visuals, skipped, textMax: L.TEXT_MAX, fileMax, builder: state, play: play ? `http://${L.hostPort(config.address, config.playPort)}` : null });
        }
        if (parts[0] === 'files' && parts.length === 4) return serveFile(req, res, parts[1], parts[2], parts[3]);
        return send(res, 404, '{}');
      }
      if (req.method !== 'POST') return send(res, 405, '{}');
      if (req.headers.origin !== `http://${host()}`) return forbidden(res);
      if (parts[0] !== 'api' || parts[1] !== 'visuals') return send(res, 404, '{}');
      const id = parts[2];
      if (id !== undefined && !L.isId(id)) return send(res, 404, '{}');
      const friendOnly = () => { if (role !== 'friend') throw new L.TrackerError(403, 'This is for your friend\'s link.'); };
      let v;
      if (parts.length === 2) { friendOnly(); await readJson(req); v = await locked(() => { const n = L.newVisual(L.newId()); L.saveVisual(dataDir, n); return n; }); }
      else if (parts.length === 4 && parts[3] === 'say') { friendOnly(); v = await friendSay(id, await readJson(req)); kick(); }
      else if (parts.length === 4 && parts[3] === 'user') { if (role !== 'user') throw new L.TrackerError(403, 'This is for the user\'s link.'); v = await userSay(id, await readJson(req)); }
      else if (parts.length === 4 && parts[3] === 'tools') {
        friendOnly(); const b = await readJson(req);
        if (!Array.isArray(b.tools) || b.tools.some(t => !L.TOOLS.includes(t))) throw new L.TrackerError(400, 'unknown tool');
        v = await update(id, x => { x.tools = L.TOOLS.filter(t => b.tools.includes(t)); });
      } else if (parts.length === 4 && parts[3] === 'refs') { friendOnly(); v = await upload(req, id); }
      else if (parts.length === 6 && parts[3] === 'refs' && L.isFileName(parts[4]) && (parts[5] === 'note' || parts[5] === 'remove')) {
        friendOnly(); const b = await readJson(req), file = parts[4];
        v = await update(id, x => {
          const i = x.refs.findIndex(r => r.file === file);
          if (i < 0) throw new L.TrackerError(404, 'no such reference');
          if (parts[5] === 'note') x.refs[i].note = L.cleanText(b.note);
          else { L.moveToTrash(dataDir, id, file, x.refs[i]); x.refs.splice(i, 1); }
        });
      } else return send(res, 404, '{}');
      return json(res, 200, { visual: v });
    } catch (e) {
      const status = e instanceof L.TrackerError ? e.status : (e.code === 'ENOENT' ? 404 : 500);
      if (status === 500) console.error('ideas-tracker:', e);
      if (!res.headersSent) json(res, status, { error: e instanceof L.TrackerError ? e.message : 'Something went wrong on the Mac.' });
      // too large: stop reading the rest of the body (a refused kind is thrown away by Node after the answer)
      if (status === 413) res.on('finish', () => req.destroy());
    }
  }
  handle.update = update;
  return handle;
}

// does anything answer on that port? (the prototype the workspace serves: "Play it live" shows only then)
function portOpen(host, port, ms = 400) {
  return new Promise(resolve => {
    const s = net.connect({ host, port });
    const done = ok => { s.destroy(); resolve(ok); };
    s.setTimeout(ms, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

/** start on the config's address and port (or the given ones); returns { server, base, links, close } */
export async function startServer({ dataDir = L.DEFAULT_DATA, address, port, limits, kickEvery = 30e3, builderOpts = {} } = {}) {
  const { config, created, added } = L.loadConfig(dataDir);
  const addr = address ?? config.address, p = port ?? config.port;
  L.checkConfig({ ...config, address: addr, port: p });   // the overrides obey the config's rules (review #665)
  let hostName = null;
  // one writer for the page and the builder both (createHandler's lock is the builder's too)
  const h = { update: null, list: () => L.listVisuals(dataDir).visuals };
  const builder = createBuilder({ config, list: h.list, update: (id, fn) => h.update(id, fn), ...builderOpts });
  let seen = { at: 0, open: false };
  const playing = async () => {
    if (!config.playPort) return false;
    if (Date.now() - seen.at < 5e3) return seen.open;
    seen = { at: Date.now(), open: await portOpen(config.address, config.playPort) };
    return seen.open;
  };
  const handler = createHandler({ dataDir, config, limits, host: () => hostName, builder, playing });
  h.update = handler.update;
  const server = http.createServer(handler);
  await new Promise((r, j) => { server.once('error', j); server.listen(p, addr, r); });
  const bound = server.address();
  if (L.isWildcard(bound.address)) { server.close(); throw new L.TrackerError(500, `listening on all addresses (${bound.address}): refused`); }
  hostName = `${bound.family === 'IPv6' ? `[${bound.address}]` : bound.address}:${bound.port}`;
  const base = `http://${hostName}`;
  const links = { friend: `${base}/?k=${config.keys.friend}`, user: `${base}/?k=${config.keys.user}` };
  // a request that waited (the builder was busy, blocked or asleep) is sent when it is free; and those saved while
  // the server was off
  const tick = setInterval(() => builder.kick(), kickEvery); tick.unref();
  builder.kick();
  const close = () => new Promise(r => { clearInterval(tick); server.closeAllConnections(); server.close(() => r()); });
  return { server, base, links, close, created, added, config, builder };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--data');
  const dataDir = path.resolve(i >= 0 ? args[i + 1] : L.DEFAULT_DATA);
  const j = args.indexOf('--port');
  const port = j >= 0 ? Number(args[j + 1]) : undefined;
  try {
    const s = await startServer({ dataDir, port });   // checks --port by the config's rules
    if (s.added?.length) console.log(`config.json: added ${s.added.join(' and ')} (pull request 2); the two links are unchanged`);
    if (s.created) console.log(`first start: wrote ${path.join(dataDir, 'config.json')} with new keys (address 127.0.0.1; put this Mac's home address there and start again)`);
    console.log(`My visuals on ${s.base}  (data: ${dataDir})`);
    console.log(`  the friend's link: ${s.links.friend}`);
    console.log(`  your link:         ${s.links.user}`);
    console.log('Keep these links private. Ctrl-C stops it.');
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { s.close().then(() => process.exit(0)); });
  } catch (e) {
    console.error(`ideas-tracker: ${e.message}`);
    process.exit(1);
  }
}
