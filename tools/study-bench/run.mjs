#!/usr/bin/env node
// tools/study-bench/run.mjs: the bench's runner (#616, stage 2). For each study on a list it reads the fragment from a
// clone of glsl-studies, draws it on bench.html (1920x1080 stage, the host's render scale) in a headless Chrome of its
// own, and writes what bench.js measured: compiles or not with the driver's message, frame time p50/p95 over 10 s
// (GPU timer where there is one), 60 s of unbounded time with stills at 1.2, 30 and 60 s, whether the picture pops
// at a 3 s boundary, and the frame's mean L and black share (bench-lib.mjs says how each is measured).
//
//   node tools/study-bench/run.mjs --clone <glsl-studies clone> [--list tools/study-bench/list-616.txt | --keys a/01,b/02]
//     [--out out/study-bench/<mac|box>] [--browser mac|box] [--seconds 60] [--port 0|8791+] [--only 3,7]
//
// The studies are data: nothing of them is in this repo, and none of the clone's code is run. readStudy() below reads
// a study's fragment as `tools/studies.py source <key>` picks it at fbd8580 (stage 1 read that code), as files only, so
// a clone at another commit cannot run anything of its own here. Results and stills go under --out
// (out/ is not committed). --browser mac: Chrome on ANGLE Metal through tools/headless-lib.mjs; --browser box: the
// box's Chromium on the 780M (ANGLE gl-egl, the same launch as qa/check-shared.mjs), through Playwright. The page is
// served from this folder on 127.0.0.1 by a server this script starts and stops.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';   // git rev-parse only
import { fileURLToPath } from 'node:url';
import { launchChrome, checkPort, ROOT } from '../headless-lib.mjs';
import { summarise, STILL_TIMES } from './bench-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const COMMIT = 'fbd8580b87b6b29578f3a4a0f9249128a7de64c9';   // the commit #616 read and stage 1 listed

// a list file: one study per line, "<number> <collection>/<nn>", # starts a comment
export function readList(text) {
  const out = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const m = /^(\d+)\s+([a-z_]+\/\d\d)$/.exec(line);
    if (!m) throw new Error(`list: not "<number> <collection>/<nn>": ${JSON.stringify(raw)}`);
    out.push({ n: +m[1], key: m[2] });
  }
  return out;
}
export const KEY = /^[a-z_]+\/\d\d$/;

// a study's runnable fragment, read from the clone as data. At fbd8580, `studies.py source <key>` prints the study's
// live file: <collection>/lib/<nn>_<name>.glsl when it begins with #version (standalone), else the same name under
// <collection>/animated/ (hosted). Throws a StudyError when the key is malformed or the files are not there or empty.
export class StudyError extends Error {}
export function readStudy(clone, key) {
  if (!KEY.test(key)) throw new StudyError(`not a key: ${JSON.stringify(key)}`);
  const [group, nn] = key.split('/');
  const lib = path.join(clone, group, 'lib');
  const names = fs.existsSync(lib) ? fs.readdirSync(lib).filter(f => f.startsWith(`${nn}_`) && /^\d\d_[a-z0-9_]+\.glsl$/.test(f)) : [];
  if (names.length !== 1) throw new StudyError(`${key}: ${names.length} files ${group}/lib/${nn}_*.glsl, not 1`);
  const own = fs.readFileSync(path.join(lib, names[0]), 'utf8');
  let src = own, from = `${group}/lib/${names[0]}`;
  if (!own.startsWith('#version')) {
    from = `${group}/animated/${names[0]}`;
    const live = path.join(clone, from);
    if (!fs.existsSync(live)) throw new StudyError(`${key}: ${group}/lib/${names[0]} is a module and ${from} is missing`);
    src = fs.readFileSync(live, 'utf8');
  }
  if (!src.trim()) throw new StudyError(`${key}: ${from} is empty`);
  return { src, from };
}

export const slug = s => `${String(s.n).padStart(2, '0')}-${s.key.replace('/', '-')}`;

const f1 = x => x == null ? '–' : x.toFixed(1), f2 = x => x == null ? '–' : x.toFixed(2);
// the table, in the order of the list; stills are linked relative to --out (or under a base given)
export function table(rows, { base = '' } = {}) {
  const head = '| # | study | compiles | frame p50 / p95 ms | runs on past 3 s | mean L | black % | 1.2 s · 30 s · 60 s |\n|--:|:--|:--|--:|:--|--:|--:|:--|';
  return [head, ...rows.map(({ s, r }) => {
    const m = summarise(r);
    if (m.lost) return `| ${s.n} | \`${s.key}\` | ${m.compiles ? '✅ ' : ''}⚠️ WebGL context lost (${m.lost}): no numbers | – | – | – | – | – |`;
    if (!m.compiles) return `| ${s.n} | \`${s.key}\` | ❌ ${String(r.log || r.error || '').split('\n')[0].replace(/[|]/g, '/').slice(0, 160)} | – | – | – | – | – |`;
    const ms = m.frameMs ? `${f2(m.frameMs.p50)} / ${f2(m.frameMs.p95)}${m.frameMs.method === 'GPU timer' ? '' : ' (sync)'}` : '–';
    const pop = [m.repeats === null ? '' : m.repeats ? 'repeats every 3 s' : 'runs on', m.pop === null ? '' : m.pop ? `pops at 3 s (×${f1(m.popRatio)})` : `no pop (×${f1(m.popRatio)})`].filter(Boolean).join(', ') || '–';
    const stills = STILL_TIMES.map(t => `[${t}](${base}${slug(s)}/${slug(s)}-${t}s.jpg)`).join(' · ');
    return `| ${s.n} | \`${s.key}\` | ✅ | ${ms} | ${pop} | ${f2(m.meanL)} | ${f1(m.black)} | ${stills} |`;
  })].join('\n');
}

function parseArgs(argv) {
  const o = { list: path.join(HERE, 'list-616.txt'), seconds: 60, port: 0, browser: process.platform === 'darwin' ? 'mac' : 'box' };
  for (let i = 0; i < argv.length; i++) {
    const m = /^--(clone|list|keys|out|browser|seconds|port|only)$/.exec(argv[i]);
    if (!m) throw new Error(`unknown argument ${argv[i]}`);
    o[m[1]] = argv[++i];
  }
  if (!o.clone) throw new Error('--clone <path to the glsl-studies clone> is needed');
  if (!/^(mac|box)$/.test(o.browser)) throw new Error('--browser mac|box');
  o.seconds = Number(o.seconds); if (!(o.seconds >= 13)) throw new Error('--seconds: 13 or more (10 s timed from 1 s, samples from 12 s)');
  o.port = checkPort(o.port);
  o.out = path.resolve(o.out || path.join(ROOT, 'out', 'study-bench', o.browser));
  return o;
}

// the page's three files only, from this folder
function serve(port) {
  const FILES = { '/bench.html': 'text/html', '/bench.js': 'text/javascript', '/bench-lib.mjs': 'text/javascript' };
  const srv = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (!FILES[p]) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': FILES[p], 'cache-control': 'no-store' }); fs.createReadStream(path.join(HERE, p.slice(1))).pipe(res);
  });
  return new Promise((r, j) => { srv.once('error', j); srv.listen(port, '127.0.0.1', () => r({ url: `http://127.0.0.1:${srv.address().port}/bench.html`, close: () => { srv.closeAllConnections(); srv.close(); } })); });
}

// a driver: open(url) -> { run(src, opts), errors[], close() }
async function macDriver() {
  const chrome = await launchChrome({ prefix: 'study-bench-', name: 'study-bench' });
  return {
    async open(url) {
      const errors = [];
      let sid = null;   // the listeners stay with the Chrome: each keeps its own page's exceptions
      chrome.on(m => { if (m.method === 'Runtime.exceptionThrown' && m.sessionId === sid) errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
      const page = await chrome.openPage({ url, width: 1920, height: 1080, domains: ['Runtime'] });
      sid = page.sessionId;
      for (let i = 0; i < 100 && !(await page.evaluate('!!window.bench').catch(() => false)); i++) await new Promise(r => setTimeout(r, 100));
      return { errors, run: (src, opts) => page.evaluate(`window.bench.run(${JSON.stringify(src)}, ${JSON.stringify(opts)})`), close: () => Promise.resolve().then(() => page.close()).catch(() => {}) };
    },
    close: () => chrome.close(),
  };
}
async function boxDriver() {
  const { chromium } = await import('playwright');
  const R0 = path.join(os.homedir(), 'qa-libs/root');
  const browser = await chromium.launch({ env: { ...process.env, LD_LIBRARY_PATH: `${R0}/usr/lib/x86_64-linux-gnu:${R0}/lib/x86_64-linux-gnu`, FONTCONFIG_FILE: path.join(os.homedir(), 'qa-libs/fonts.conf'),
    __EGL_VENDOR_LIBRARY_DIRS: `${R0}/usr/share/glvnd/egl_vendor.d`, LIBGL_DRIVERS_PATH: `${R0}/usr/lib/x86_64-linux-gnu/dri` }, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--mute-audio'] });
  return {
    async open(url) {
      const errors = [];
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
      page.on('pageerror', e => errors.push(e.message));
      // a page that will not load is closed here, before the error goes up as the study's: no tab is left behind
      try { await page.goto(url); await page.waitForFunction(() => !!window.bench); }
      catch (e) { await page.close().catch(() => {}); throw e; }
      return { errors, run: (src, opts) => page.evaluate(([s, o]) => window.bench.run(s, o), [src, opts]), close: () => page.close().catch(() => {}) };
    },
    close: () => browser.close(),
  };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  let studies = o.keys ? o.keys.split(',').map((key, i) => ({ n: i + 1, key: key.trim() })) : readList(fs.readFileSync(o.list, 'utf8'));
  for (const s of studies) if (!KEY.test(s.key)) throw new Error(`--keys: not "<collection>/<nn>": ${JSON.stringify(s.key)}`);
  if (o.only) { const keep = new Set(o.only.split(',').map(Number)); studies = studies.filter(s => keep.has(s.n)); }
  const clone = path.resolve(o.clone);
  const commit = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (commit !== COMMIT) console.error(`study-bench: the clone is at ${commit}, not ${COMMIT} (the commit #616 listed); its files are read as they were at that commit, nothing of it is run; the results say which commit`);
  fs.mkdirSync(o.out, { recursive: true });
  const srv = await serve(o.port);
  const drv = o.browser === 'mac' ? await macDriver() : await boxDriver();
  const meta = { browser: o.browser, commit, seconds: o.seconds, started: new Date().toISOString(), node: process.version };
  const rows = [];
  try {
    for (const s of studies) {
      const t0 = Date.now();
      let study = null, r;
      try { study = readStudy(clone, s.key); }
      catch (e) { if (!(e instanceof StudyError)) throw e; r = { compiled: false, error: `the study's source: ${e.message}` }; }
      if (study) {
        // a tab that crashed or would not open is this study's error, and the list goes on
        let page = null;
        try { page = await drv.open(srv.url); r = { from: study.from, ...await page.run(study.src, { seconds: o.seconds }) }; }
        catch (e) { r = { compiled: false, from: study.from, error: `the page ${page ? 'threw' : 'did not open'}: ${String(e.message || e).split('\n')[0]}` }; }
        if (page?.errors.length) r.pageErrors = page.errors.slice(0, 3);
        if (page) await page.close();
      }
      const dir = path.join(o.out, slug(s));
      fs.mkdirSync(dir, { recursive: true });
      for (const st of r.stills || []) { fs.writeFileSync(path.join(dir, `${slug(s)}-${st.t}s.jpg`), Buffer.from(st.jpeg.split(',')[1], 'base64')); delete st.jpeg; }
      fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ study: s, ...r }, null, 1));
      rows.push({ s, r });
      const m = summarise(r);
      console.log(`${slug(s)}: ${m.lost ? `WebGL context lost (${m.lost}), no numbers` : m.compiles ? `frame ${f2(m.frameMs?.p50)}/${f2(m.frameMs?.p95)} ms (${m.frameMs?.method}), ${m.repeats ? 'repeats' : 'runs on'}, ${m.pop ? 'pops' : 'no pop'} ×${f1(m.popRatio)}, mean L ${f2(m.meanL)}, black ${f1(m.black)} %` : `does not compile: ${String(r.log || r.error).split('\n')[0]}`} [${((Date.now() - t0) / 1000).toFixed(0)} s]`);
      // written after every study, so a stopped run keeps what it has
      fs.writeFileSync(path.join(o.out, 'results.json'), JSON.stringify({ meta, renderer: rows.find(x => x.r.renderer)?.r.renderer || null, results: rows.map(({ s, r }) => ({ study: s, summary: summarise(r) })) }, null, 1));
      fs.writeFileSync(path.join(o.out, 'table.md'), `${meta.browser}: ${rows.find(x => x.r.renderer)?.r.renderer || '?'}, glsl-studies ${commit.slice(0, 7)}\n\n${table(rows)}\n`);
    }
  } finally { await Promise.resolve().then(() => drv.close()).catch(() => {}); srv.close(); }
  const lost = rows.filter(x => summarise(x.r).lost).length, failed = rows.filter(x => !summarise(x.r).compiles).length;
  console.log(`study-bench: ${rows.length} studies (${failed} without a picture, ${lost} lost the context), ${path.join(o.out, 'table.md')}`);
  // a lost context is a broken measurement, not a finding about the study: the run says so in its exit code
  if (lost) process.exitCode = 4;
}

if (process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main().catch(e => { console.error(`study-bench: ${e.message}`); process.exit(1); });
}
