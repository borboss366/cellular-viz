// tools/ideas-tracker/update.mjs: the builder's only way to write to "My visuals" (docs/ideas-workspace/TRACKER_BRIEF.md;
// when to use each command: "Keep the page up to date" in docs/ideas-workspace/IDEA_TO_PROTOTYPE.md).
// It talks to the running page server (server.mjs) with the agent's own key from the data folder's config.json, so
// the server stays the one writer and a still or a clip gets the same checks as the friend's uploads.
//
//   node tools/ideas-tracker/update.mjs [--data <folder>] [--json] <command>
//     next                       take the oldest open request, and print it (nothing open: says so)
//     take <id> <n>              take that request, and print it
//     done <id> <n>              that request is answered
//     step <id> built|look       "being built", or "your look" (a version is ready for the friend)
//     say <id> <text>            a line under "What was said", from the builder
//     still <id> <file>          add a still (JPEG, PNG, WebP, GIF)
//     clip <id> <file>           the visual's video (MP4, MOV, WebM); the one before goes to the bin
//     tool <id> <tool>           mark a tool as used: 3d field blender sketch music carbon
//     fact <id> <key> [value]    set a line under "Good to know"; no value: "not measured yet"
//     live <id> <NN-name>|off    "Play it live" opens that scene from the workspace's port, or no longer
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import * as L from './lib.mjs';
import { AGENT_HEADER } from './server.mjs';

export const USAGE = `node tools/ideas-tracker/update.mjs [--data <folder>] [--json] <command>
  next | take <id> <n> | done <id> <n> | step <id> built|look | say <id> <text>
  still <id> <file> | clip <id> <file> | tool <id> <tool> | fact <id> <key> [value] | live <id> <NN-name>|off`;

const fail = m => { throw new L.TrackerError(2, m); };

/** the command line → { route, body } or { route, file } */
export function parse(argv) {
  const [cmd, id, ...rest] = argv;
  const needId = () => { if (!L.isId(id)) fail(`${cmd}: a visual id like v0abc123 first`); };
  const num = s => { const n = Number(s); if (!Number.isInteger(n) || n < 1) fail(`${cmd}: a request number`); return n; };
  switch (cmd) {
    case 'next': if (id !== undefined) fail('next takes nothing more'); return { route: 'next', body: {} };
    case 'take': case 'done': needId(); if (rest.length !== 1) fail(`${cmd} <id> <n>`); return { route: `${id}/${cmd}`, body: { n: num(rest[0]) } };
    case 'step': needId(); if (rest.length !== 1 || !['built', 'look'].includes(rest[0])) fail('step <id> built|look'); return { route: `${id}/step`, body: { to: rest[0] } };
    case 'say': needId(); if (!rest.length) fail('say <id> <text>'); return { route: `${id}/say`, body: { text: rest.join(' ') } };
    case 'still': case 'clip': needId(); if (rest.length !== 1) fail(`${cmd} <id> <file>`); return { route: `${id}/${cmd}`, file: path.resolve(rest[0]) };
    case 'tool': needId(); if (rest.length !== 1) fail('tool <id> <tool>'); return { route: `${id}/tool`, body: { tool: rest[0] } };
    case 'fact': needId(); if (rest.length < 1) fail('fact <id> <key> [value]'); return { route: `${id}/fact`, body: { key: rest[0], value: rest.slice(1).join(' ') } };
    case 'live': needId(); if (rest.length !== 1 || (rest[0] !== 'off' && !L.isScene(rest[0]))) fail('live <id> <NN-name>|off'); return { route: `${id}/live`, body: { scene: rest[0] === 'off' ? null : rest[0] } };
    default: fail(USAGE);
  }
}

/** one call to the server: { status, json } */
export function call(config, route, { body, file } = {}) {
  const host = L.hostPort(config.address, config.port);
  return new Promise((resolve, reject) => {
    let size = null;
    if (file) {
      let st; try { st = fs.statSync(file); } catch (e) { return reject(new L.TrackerError(2, `${file}: ${e.code === 'ENOENT' ? 'no such file' : e.message}`)); }
      if (!st.isFile()) return reject(new L.TrackerError(2, `${file}: not a file`));
      size = st.size;
    }
    const data = file ? null : Buffer.from(JSON.stringify(body ?? {}));
    const req = http.request({
      host: config.address, port: config.port, method: 'POST', path: `/api/agent/${route}`,
      headers: { host, [AGENT_HEADER]: config.keys.agent, 'content-type': file ? 'application/octet-stream' : 'application/json', 'content-length': file ? size : data.length },
    }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => { let j = {}; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {} resolve({ status: res.statusCode, json: j }); });
    });
    req.on('error', e => reject(new L.TrackerError(3, `the page server does not answer on ${host} (${e.code || e.message}): is it running?`)));
    // a file that cannot be read halfway ends the request too, so the server never waits for the rest (review #675)
    if (file) fs.createReadStream(file).on('error', e => { req.destroy(e); reject(new L.TrackerError(2, `${file}: ${e.message}`)); }).pipe(req);
    else req.end(data);
  });
}

/** a request, for the builder to read */
export function show(r) {
  if (!r) return 'Nothing is open.';
  const kind = { build: 'build it', change: 'a change', finished: 'finished: hand it over (IDEA_TO_PROTOTYPE.md, section 7)' }[r.kind] || r.kind;
  return [
    `${r.id}, request ${r.n} (${kind}), on "${r.name}", now at "${r.step}", saved ${r.at}:`,
    r.text ? r.text.split('\n').map(l => `  | ${l}`).join('\n') : '  (no words)',
    `tools ticked: ${r.tools.length ? r.tools.join(', ') : 'none (you choose)'}; a wish: say so when one cannot be done`,
    r.refs.length ? `references:\n${r.refs.map(f => `  ${f.path} (${f.kind})${f.note ? `: ${f.note}` : ''}`).join('\n')}` : 'references: none',
    `when it is answered: node tools/ideas-tracker/update.mjs done ${r.id} ${r.n}`,
  ].join('\n');
}

export async function main(argv, { out = console.log } = {}) {
  // the options come before the command; after it everything is the command's own, so "say <id> --json" says it
  // (review #675)
  const args = [...argv];
  let dataDir = L.DEFAULT_DATA, asJson = false;
  while (args[0] === '--data' || args[0] === '--json') {
    if (args.shift() === '--data') dataDir = path.resolve(args.shift() ?? fail('--data <folder>'));
    else asJson = true;
  }
  const what = parse(args);
  const { config } = L.loadConfig(dataDir);
  const { status, json } = await call(config, what.route, what);
  if (status !== 200) throw new L.TrackerError(1, `the page said ${status}: ${json.error || (status === 403 ? 'refused (the agent key in config.json?)' : 'no reason given')}`);
  if (asJson) out(JSON.stringify(json));
  else if ('request' in json) out(show(json.request));
  else out(`saved: ${json.visual.id} "${json.visual.name}", at "${L.STEPS[json.visual.step]}"`);
  return json;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(process.argv.slice(2)); }
  catch (e) { console.error(`update.mjs: ${e.message}`); process.exit(e instanceof L.TrackerError && e.status < 10 ? e.status : 1); }
}
