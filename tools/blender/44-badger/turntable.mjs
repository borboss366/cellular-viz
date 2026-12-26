#!/usr/bin/env node
// tools/blender/44-badger/turntable.mjs: the badger in three.js (#609 stage 1), for the user's comparison with
// look.py's Blender renders. Serves this checkout's experiments/ and this folder on a free 127.0.0.1 port (never the
// show's), opens turntable.html in a headless Chrome of its own (muted, tools/headless-lib.mjs, closed on every exit
// path) and takes, for the Blender-made file (glb) and the code-built rider of 44 on this checkout (code, read only):
//   out/44-badger/three/<model>-turn-0..7.png, <model>-behind.png, <model>-small.png
//   node tools/blender/44-badger/turntable.mjs [--rail amber|ice|magenta] [--chrome <path>]
// Exit 0; 1 when a page fails or draws nothing.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CHROME, launchChrome } from '../../headless-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../..');
const OUT = path.join(ROOT, 'out/44-badger/three');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const RAIL = opt('--rail', 'amber'), CHROME = opt('--chrome', DEFAULT_CHROME);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary' };
// only the pages' own folders: experiments/ (three, 44, the asset) and this folder
const ALLOWED = [path.join(ROOT, 'experiments') + path.sep, HERE + path.sep];
const srv = http.createServer((req, res) => {
  const p = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!ALLOWED.some(a => p.startsWith(a)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
await new Promise((r, j) => { srv.once('error', j); srv.listen(0, '127.0.0.1', r); });
const base = `http://127.0.0.1:${srv.address().port}`;
const chrome = await launchChrome({ path: CHROME, prefix: 'badger-turn-', name: '44-badger turntable' });
fs.mkdirSync(OUT, { recursive: true });
let bad = 0;
try {
  for (const model of ['glb', 'code']) {
    for (const view of [...Array.from({ length: 8 }, (_, k) => `turn-${k}`), 'behind', 'small']) {
      const turn = view.startsWith('turn-'), w = turn ? 640 : 960, h = turn ? 400 : 540;
      const errs = [];
      const page = await chrome.openPage({ url: `${base}/tools/blender/44-badger/turntable.html?model=${model}&view=${view}&rail=${RAIL}`, width: w, height: h, domains: ['Runtime'] });
      chrome.on(m => { if (m.sessionId === page.sessionId && m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
      let ok = false;
      for (let i = 0; i < 200 && !ok && !errs.length; i++) { ok = await page.evaluate('!!window.__ready').catch(() => false); if (!ok) await sleep(100); }
      if (!ok) { console.error(`${model} ${view}: not drawn ${errs.join(' | ').slice(0, 300)}`); bad++; await page.close(); continue; }
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 } }, page.sessionId);
      fs.writeFileSync(path.join(OUT, `${model}-${view}.png`), Buffer.from(data, 'base64'));
      await page.close();
    }
    console.log(`${model}: 10 views in ${path.relative(ROOT, OUT)}`);
  }
} finally { await chrome.close(); srv.closeAllConnections(); srv.close(); }
process.exit(bad ? 1 : 0);
