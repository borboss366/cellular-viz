#!/usr/bin/env node
// Runs one experiment file in headless Chromium. The runner calls it for a qa-ready PR; nobody types it.
//   node qa/runner/exp-run.mjs --file <exp.json> --experiments <PR pages> --qa <tree>/qa --out <result dir>
//                              [--experiments-old <older pages> --vs <sha>] [--pr N] [--sha <sha>] [--audio-dir <dir>]
// The real tracks (audio.mjs, #95 truth (b)) are served from --audio-dir / $QA_AUDIO_DIR under /qa-audio/<name> on this
// 127.0.0.1 server only; runs and gates on a missing track are skipped, and reports keep only corpus ids and sha256 (no file names).
// Writes into --out: results.json, check.md (the gates, read by qa/builds.mjs finish), report.md, stills/, debug/, checks/<script>/.
// With "swipe" it also records the old and new pages through qa/run.mjs into one run folder for the grading page,
// and names it in results.json (swipe.dir). Prints the --out folder as its last line.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { loadFile, expand, query, evalGates, gatesFromMd, checkMd, readExpr, METRICS, readSets, assertPageServed } from './experiment.mjs';
import { PROBES } from './probes.mjs';
import { readGpuBusy } from './gpu.mjs';
import { audioDir, serveAudio, tracksUsed, trackInfo, describe, findTrack, skipText } from './audio.mjs';
import { loadMap, idOfStem } from '../corpus.mjs';
import { ensureGrids, parseRefBeats } from '../beatgrid.mjs';
import { ensureRenders } from './renders.mjs';
import { handleWrite, privacyRow } from './privacy.mjs';
import * as TRUTH from './truth.mjs';
import { excerptPath, excerptName, wavBytes, readWav, analyse, audioMetrics, audioGateMetrics, writeAtomic, padSilence, PAD_S, ROW_MIN_S, DEVICE } from './audiocheck.mjs';

// Playwright as qa/ resolves it (the box), or the path in PLAYWRIGHT (the Mac: tools/fake-capture-run.mjs passes it)
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : d; };
const FILE = arg('file'), EXP_DIR = path.resolve(arg('experiments', '')), OLD_DIR = arg('experiments-old') ? path.resolve(arg('experiments-old')) : null;
const QA = path.resolve(arg('qa', '')), OUT = path.resolve(arg('out', '')), PR = arg('pr', ''), SHA = arg('sha', ''), VS = arg('vs', '');
const { errors: bad, exp } = loadFile(FILE);
if (bad.length) { console.error(bad.join('\n')); process.exit(3); }
fs.mkdirSync(path.join(OUT, 'debug'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'stills'), { recursive: true });
fs.copyFileSync(FILE, path.join(OUT, 'experiment.json'));
const notes = [];
const note = s => { notes.push(s); console.error(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const safe = s => String(s).replace(/[^\w.@-]+/g, '-');
const AUDIO_DIR = audioDir(arg('audio-dir'));
process.env.QA_AUDIO_DIR = AUDIO_DIR;   // the check scripts below inherit it
const tracks = await Promise.all(tracksUsed(exp).map(n => trackInfo(n, AUDIO_DIR)));
const missing = tracks.filter(t => t.missing).map(t => t.name), why = Object.fromEntries(tracks.filter(t => t.missing).map(t => [t.name, t.why]));
if (tracks.length) note(`tracks: ${describe(tracks)}`);
// the rehearsal grids (#173): each <track>.ref.beats (Beat This!, qa/ref-beats.sh) → <track>.beatgrid.json when the
// grid is missing or older; served at /qa-audio/<track>.beatgrid.json for the clock's file: source. Hand edits kept.
// notes name a grid by its corpus id (a stem is a file name, R9); grids of files no corpus id maps to are only counted
if (tracks.length) {
  let idOf = {};
  try { idOf = idOfStem(loadMap(AUDIO_DIR).tracks); } catch { /* a broken map: count them all */ }
  let other = 0;
  for (const g of ensureGrids(AUDIO_DIR)) {
    const id = idOf[g.name];
    if (!id) { other++; continue; }
    note(g.error ? `grid ${id}: ${g.error}` : `grid ${id}: ${g.beats} beats from Beat This!${g.orphaned ? `, ${g.orphaned} orphaned edits` : ''}`);
  }
  if (other) note(`grids: ${other} for files no corpus id maps to in corpus-map.json`);
}
// the conductor truths' node renders (#188 PR1b): metronomes with exact grids and the Q7 playlist, in renders/
if (exp.renders) { try { const made = ensureRenders(AUDIO_DIR); note(made.length ? `renders: made ${made.join(', ')}` : 'renders: up to date'); } catch (e) { note(`renders: ${e.message}`); } }
// Q10 (#188): every request the server sees, the page's requests to other origins and its WebSockets
const REQS = [];
let ORIGIN = null;

// ---- static server: the PR's experiments/ folder (or the old one under /old/) ----
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glsl': 'text/plain' };
const server = http.createServer((req, res) => {
  if (exp.privacy) {   // writes: only a same-origin POST /log of JSON lines ≤ 64 KB is taken (privacy.mjs); GETs are logged
    if (handleWrite(req, res, { serverOrigin: ORIGIN, record: e => REQS.push(e),
      onLines: t => fs.appendFileSync(path.join(OUT, 'debug', 'conductor-log.jsonl'), t) })) return;
    REQS.push({ type: 'http', method: req.method, path: new URL(req.url, 'http://x').pathname, ok: true });
  }
  if (serveAudio(req, res, AUDIO_DIR)) return;   // /qa-audio/<corpus id>: only ids the box's map names
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
  const p = path.resolve(EXP_DIR, rel);
  if (!p.startsWith(EXP_DIR + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
ORIGIN = `http://127.0.0.1:${server.address().port}`;
const BASE = `http://127.0.0.1:${server.address().port}/${exp.page}.html`;

// ---- browser: the same GPU set-up as qa/run.mjs (kind "render": SwiftShader, the CPU renderer, #141) ----
const renderNode = '/dev/dri/renderD128', hasGpu = exp.kind !== 'render' && fs.existsSync(renderNode);
const flags = ['--autoplay-policy=no-user-gesture-required'];
// EXP_RUN_MUTE=1: no sound out of this Chrome (the Mac's rule, set by tools/fake-capture-run.mjs); the fake capture is input
if (process.env.EXP_RUN_MUTE === '1') flags.push('--mute-audio');
if (hasGpu) flags.push('--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu-rasterization');
else flags.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
const env = { ...process.env }, libRoot = path.join(os.homedir(), 'qa-libs/root');
const libs = [path.join(libRoot, 'usr/lib/x86_64-linux-gnu'), path.join(libRoot, 'lib/x86_64-linux-gnu')].filter(fs.existsSync);
if (libs.length) env.LD_LIBRARY_PATH = [...libs, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
if (hasGpu && fs.existsSync(path.join(libRoot, 'usr/share/glvnd/egl_vendor.d'))) {
  env.__EGL_VENDOR_LIBRARY_DIRS = path.join(libRoot, 'usr/share/glvnd/egl_vendor.d');
  env.LIBGL_DRIVERS_PATH = path.join(libRoot, 'usr/lib/x86_64-linux-gnu/dri');
}
const fontsConf = path.join(os.homedir(), 'qa-libs/fonts.conf');
if (!env.FONTCONFIG_FILE && fs.existsSync(fontsConf)) env.FONTCONFIG_FILE = fontsConf;
const FULL = '#wrap{width:100vw !important;height:100vh !important;aspect-ratio:auto !important;margin:0 !important}';

// ---- kind "audio" (#141): a track excerpt as the page's line input ----
// via "fake": Chromium plays the excerpt WAV as its fake capture device from the moment the page opens it (noloop:
// once, then silence). The WAV is cut once per (track, from, len) by Chromium's own decoder (no ffmpeg) and kept in
// QA_AUDIO_DIR next to the track, never committed or served. The offline analysis of the same WAV's first `len`
// seconds is the truth the page's live bands are compared with. The WAV ends in PAD_S s of silence (v2, #159): at the
// end of the file Chromium's fake capture repeats its last buffer, so the silence is what it repeats.
// 3c (#173): exp.audios may hold several excerpts (variants pick one by name); each is its own fake-capture device, so
// the runs are grouped by excerpt and each group gets its own browser. A truth excerpt (truth.mjs) starts with the
// marker lead and carries its references in a sidecar <excerpt>.json next to it (beat times only, no audio).
const AUDIOS = exp.audios || [];
const X = new Map();   // excerpt name -> { a, excerpt, wav, truth: { refs, markerAt, stepAt } | null, offlines }
const offlineFor = (x, sm) => {
  const k = Number.isFinite(sm) ? sm : 0;
  if (!x.offlines.has(k)) x.offlines.set(k, analyse(x.wav.mono.subarray(0, Math.min(x.wav.mono.length, Math.round(x.a.len * x.wav.sampleRate))), x.wav.sampleRate, { fftSize: 2048, smoothing: k }));
  return x.offlines.get(k);
};
const truthName = a => a.synth ? `${a.synth}-${a.bpm}-${a.len}.t1.wav` : `${a.track}.${a.from}-${a.len}${a.step ? '.x' + a.step : ''}.t1.wav`;
// the decoded cut [from, from + len) of a track with Chromium's own decoder (no ffmpeg) → { sr, ch, pcm: Int16Array }
async function decodeCut(a) {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', ...(process.env.EXP_RUN_MUTE === '1' ? ['--mute-audio'] : [])], env });
  try {
    const page = await b.newPage();
    await page.goto(BASE.replace(/\/[^/]*$/, '/'), { timeout: 30e3 }).catch(() => {});   // the same origin as /qa-audio/
    const got = await page.evaluate(async ({ track, from, len }) => {
      const buf = await (await fetch('/qa-audio/' + track)).arrayBuffer();
      const ab = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(buf);
      const sr = ab.sampleRate, ch = Math.min(2, ab.numberOfChannels), a0 = Math.floor(from * sr), n = Math.max(0, Math.min(ab.length - a0, Math.round(len * sr)));
      const pcm = new Int16Array(n * ch);
      for (let c = 0; c < ch; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) pcm[i * ch + c] = Math.round(Math.max(-1, Math.min(1, d[a0 + i])) * 32767); }
      const u8 = new Uint8Array(pcm.buffer); let s = '';
      for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return { sr, ch, n, b64: btoa(s) };
    }, a);
    if (!got.n) throw new Error(`the track is shorter than from ${a.from} s`);
    const raw = Buffer.from(got.b64, 'base64');
    return { sr: got.sr, ch: got.ch, n: got.n, pcm: new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2) };
  } finally { await b.close(); }
}
// a truth excerpt (truth.mjs layout) and its sidecar, made once per name/len/step and kept in QA_AUDIO_DIR
async function makeTruthExcerpt(a) {
  const dest = path.join(AUDIO_DIR, truthName(a)), side = dest.replace(/\.wav$/, '.json');
  if (!fs.existsSync(dest) || !fs.existsSync(side)) {
    let made, sr;
    if (a.synth) { sr = 48000; made = TRUTH.synthMetronome(sr, a.bpm, a.len); made.stepAt = null; }
    else {
      const src = findTrack(a.track, AUDIO_DIR), refFile = src && path.join(AUDIO_DIR, src.stem + '.ref.beats');
      if (!refFile || !fs.existsSync(refFile)) throw new Error(`no .ref.beats for ${a.track} (qa/ref-beats.sh) for the references`);
      const cut = await decodeCut(a); sr = cut.sr;
      made = TRUTH.trackTruth(TRUTH.toMono(cut.pcm, cut.ch), sr, parseRefBeats(fs.readFileSync(refFile, 'utf8')), a.from, a.len, a.step);
    }
    writeAtomic(side, JSON.stringify({ v: 1, sr, refs: made.refs.map(t => +t.toFixed(6)), markerAt: TRUTH.markerRise(sr), stepAt: made.stepAt, lead: TRUTH.LEAD_S, endAt: +(made.mono.length / sr).toFixed(6) }));
    writeAtomic(dest, wavBytes(padSilence(TRUTH.toInt16Stereo(made.mono), sr, 2), sr, 2));
    note(`audio: made ${truthName(a)} (${(made.mono.length / sr).toFixed(1)} s + ${PAD_S} s silence, ${made.refs.length} reference beats${made.stepAt ? `, step ×${a.step} at ${made.stepAt.toFixed(2)} s` : ''})`);
  }
  return { excerpt: dest, truth: JSON.parse(fs.readFileSync(side, 'utf8')) };
}
async function makeExcerpt(A) {
  const dest = excerptPath(AUDIO_DIR, A);
  if (!fs.existsSync(dest)) {
    const cut = await decodeCut(A);
    writeAtomic(dest, wavBytes(padSilence(cut.pcm, cut.sr, cut.ch), cut.sr, cut.ch));
    note(`audio: cut ${excerptName(A)} (${cut.ch} ch, ${cut.sr} Hz, ${(cut.n / cut.sr).toFixed(1)} s + ${PAD_S} s silence) with Chromium's decoder`);
  }
  return dest;
}
const audioFlags = x => ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  `--use-file-for-fake-audio-capture=${x.excerpt}${x.a.noloop ? '%noloop' : ''}`];
const needClip = exp.gates.some(g => g.metric.startsWith('clip') || g.metric.startsWith('lum'));
const shared = {};

async function measure(browser, run) {
  // before this run's page exists: the lowest of 6 readings over 3 s, so the tail of our own previous run (a 6 fps
  // page keeps the GPU busy for a while after it closes) doesn't count, and only load from outside does
  const seen = [];
  for (let i = 0; i < 6; i++) { await sleep(500); const b = readGpuBusy(); if (b !== null) seen.push(b); }
  const busy = seen.length ? Math.min(...seen) : null;
  const page = await browser.newPage({ viewport: { width: run.size.w, height: run.size.h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (exp.privacy) {
    page.on('request', q => { const u = q.url(); if (/^(data|blob|about):/.test(u)) return; let o; try { o = new URL(u).origin; } catch { o = u.slice(0, 40); } if (o !== ORIGIN) REQS.push({ type: 'request', origin: o, run: run.label }); });
    page.on('websocket', ws => REQS.push({ type: 'ws', url: ws.url(), run: run.label }));
  }
  const probes = Object.entries(exp.debug).map(([k, value]) => ({ k, p: PROBES[k], ctx: {
    page, browser, run, value, state: {}, shared, t: 0, frames: null, note: s => note(`${run.label} ${k}: ${s}`),
    path: name => path.join(OUT, 'debug', name), write: (name, data) => fs.writeFileSync(path.join(OUT, 'debug', name), data) } }));
  const call = async (phase, extra = {}) => { for (const { k, p, ctx } of probes) if (p[phase]) { Object.assign(ctx, extra); try { await p[phase](ctx); } catch (e) { note(`${run.label} probe ${k}.${phase}: ${e.message}`); } } };
  const r = { label: run.label, variant: run.variant, base: run.base, size: run.size, audio: run.audio || null, excerpt: run.audio || null, params: run.params, url: `${exp.page}.html?${query(run.params)}`, metrics: { gpuBusy: busy }, values: {}, stills: [] };
  try {
    await call('init');
    // #573: a page the tree no longer has answers 404; Playwright's Chromium shows it as an empty page with no error, so
    // the run went on and the audio gates read "no device" with errors 0. Throw, as a newer Chrome's goto does.
    assertPageServed(await page.goto(`${BASE}?${query(run.params)}`, { waitUntil: 'load', timeout: 60e3 }), exp.page);
    await page.addStyleTag({ content: FULL }).catch(() => {});
    await sleep(800);
    if (exp.play) await page.click('#play', { timeout: 3000 }).catch(() => {});
    await sleep(exp.warmup * 1000);
    await call('start');
    await page.evaluate(() => { window.__qaFT = []; window.__qaFTon = true; const f = n => { window.__qaFT.push(n); if (window.__qaFTon) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const t0 = Date.now(), ticking = probes.some(x => x.p.tick);
    while (Date.now() - t0 < exp.seconds * 1000) {
      await sleep(ticking ? 250 : Math.min(1000, exp.seconds * 1000 - (Date.now() - t0)));
      if (ticking) await call('tick', { t: (Date.now() - t0) / 1000 });
    }
    const t = await page.evaluate(() => { window.__qaFTon = false; return window.__qaFT; });
    const dt = t.slice(1).map((x, i) => x - t[i]), s = [...dt].sort((a, b) => a - b);
    if (dt.length > 1) {
      const p95 = s[Math.floor(s.length * 0.95)];
      Object.assign(r.metrics, { fps: +((t.length - 1) / ((t.at(-1) - t[0]) / 1000)).toFixed(2), 'fps.p05': +(1000 / p95).toFixed(2), 'frameMs.p95': +p95.toFixed(2),
        'frameMs.max': +s.at(-1).toFixed(2), longFrames: +(100 * dt.filter(x => x > 20).length / dt.length).toFixed(2), frames: dt.length });
    } else note(`${r.label}: no frames drawn in ${exp.seconds} s`);
    await call('end', { frames: dt.map(x => +x.toFixed(3)) });
    if (needClip) {
      const c = await page.evaluate(async secs => {
        const gl = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
        if (!gl) return null;
        const c2 = document.createElement('canvas'); c2.width = gl.width; c2.height = gl.height;
        const x = c2.getContext('2d', { willReadFrequently: true }), fr = [], lu = [], t0 = performance.now();
        // a rAF callback booked from a timer runs after the page's own callback of that frame, so it sees the drawn frame
        await new Promise(done => { const f = () => {
          x.drawImage(gl, 0, 0); const d = x.getImageData(0, 0, c2.width, c2.height).data; let clip = 0, n = 0, lum = 0;
          for (let i = 0; i < d.length; i += 8) { if (d[i] >= 254 || d[i + 1] >= 254 || d[i + 2] >= 254) clip++; lum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
          fr.push(clip / n); lu.push(lum / n / 2.55);   // luminance of the sRGB values (Rec. 709 weights), % of white
          if (performance.now() - t0 < secs * 1000) setTimeout(() => requestAnimationFrame(f), 90); else done(); }; requestAnimationFrame(f); });
        return { worst: Math.max(...fr), mean: fr.reduce((a, b) => a + b, 0) / fr.length, n: fr.length, size: [c2.width, c2.height],
                 lumMean: lu.reduce((a, b) => a + b, 0) / lu.length, lumMin: Math.min(...lu), lumMax: Math.max(...lu) };
      }, Math.min(exp.seconds, 16));
      if (c) Object.assign(r.metrics, { clip: +(100 * c.worst).toFixed(3), 'clip.mean': +(100 * c.mean).toFixed(3), clipFrames: c.n,
        'lum.mean': +c.lumMean.toFixed(2), 'lum.min': +c.lumMin.toFixed(2), 'lum.max': +c.lumMax.toFixed(2) });
      else note(`${r.label}: no canvas for the clip measure`);
    }
    for (const [k, e] of Object.entries(exp.values))
      r.values[k] = await page.evaluate(readExpr(e)).catch(err => 'error: ' + err.message);
    const x = run.audio ? X.get(run.audio) : null, A = x ? x.a : null;
    if (x && x.truth) {   // 3c: the tracker's truths from __qa.truth against the excerpt's references
      const T = await page.evaluate(() => (window.__qa && window.__qa.truth ? JSON.parse(JSON.stringify(window.__qa.truth)) : null)).catch(() => null);
      const tm = TRUTH.truthMetrics(T, x.truth);
      Object.assign(r.metrics, TRUTH.truthGateMetrics(tm));
      const { trace: _trace, ...tmHead } = tm;   // the per-beat trace goes to the debug JSON only
      r.truth = tmHead;
      note(`${r.label} truth: ${tm.anchored ? `lock ${tm.lockS ?? '–'} s · basis ${tm.basis ?? '–'} (fit residual r ${tm.fitResMs ?? '–'} ms) · phase p50 ${tm.phaseP50Ms ?? '–'} / p90 ${tm.phaseP90Ms ?? '–'} ms from lock + 4 beats, ±1 s around jumps out (${tm.measured ?? '–'} beats, ${tm.excluded ?? '–'} out) · unexcluded p50 ${tm.phaseP50AllMs ?? '–'} / p90 ${tm.phaseP90AllMs ?? '–'} ms · ${tm.jumpCount} jumps · latency p90 ${tm.latencyP90Ms ?? '–'} ms · bias p50 ${tm.biasP50Ms ?? '–'} ms (raw delay ${tm.rawDelayMs ?? '–'} ms) · bpm ${tm.bpm ?? '–'} vs ref ${tm.refBpm ?? '–'} (octave ${tm.octave ?? '–'})${x.truth.stepAt ? ` · relock ${tm.relockBeats ?? 'never'} beats, conf min ${tm.confMinStep ?? '–'} → ${tm.confAfterStep ?? '–'}` : ''} · matched ${tm.matched ?? '–'} · jumps ${JSON.stringify(tm.jumps)}` : 'no marker seen (no rise): the page never heard the excerpt'}`);
      fs.writeFileSync(path.join(OUT, 'debug', `truth-${safe(r.label)}.json`), JSON.stringify({ metrics: tm, ref: x.truth, log: T }));
    }
    if (A) {   // the audio gates' numbers: the page's per-frame log against the offline analysis of the excerpt
      const info = await page.evaluate(() => { const a = window.__qa && window.__qa.audioIn; return a ? JSON.parse(JSON.stringify(a)) : null; }).catch(() => null);
      const m = audioMetrics(info && info.log, info, x.wav && !x.truth ? offlineFor(x, info && info.smoothing) : null, A, A.via);
      Object.assign(r.metrics, audioGateMetrics(m));
      const { log: _log, ...head } = info || {};
      r.audio = { ...m, status: head.status || null, error: head.error || null, smoothing: head.smoothing ?? null, logged: info && info.log ? info.log.length : 0 };
      if (m.rowSec.length) note(`${r.label} audio rows: ${m.rowsCounted} of ${m.rowSec.length} counted (≥ ${ROW_MIN_S} s of samples); seconds [${m.rowSec.join(', ')}], corr [${m.rowCorr.map(c => (c === null ? '–' : c)).join(', ')}], lag ms [${m.rowLagMs.map(c => (c === null ? '–' : c)).join(', ')}]`);
      fs.writeFileSync(path.join(OUT, 'debug', `audio-${safe(r.label)}.json`), JSON.stringify({ audioIn: head, metrics: m, log: info ? info.log : null }));
    }
    for (let i = 0; i < exp.record.stills; i++) {
      const f = `stills/${safe(r.label)}${exp.record.stills > 1 ? '-' + (i + 1) : ''}.png`;
      await page.screenshot({ path: path.join(OUT, f) }).then(() => r.stills.push(f)).catch(e => note(`${r.label} still: ${e.message}`));
      if (i + 1 < exp.record.stills) await sleep(1000);
    }
    const qaErr = await page.evaluate(() => (window.__qa && Array.isArray(window.__qa.errors) ? window.__qa.errors.map(String) : [])).catch(() => []);
    errors.push(...qaErr);
    await call('done');
  } catch (e) {
    errors.push(`runner: ${e.message.split('\n')[0]}`);
  }
  r.metrics.errors = errors.length;
  r.errors = errors.slice(0, 20);
  await page.close().catch(() => {});
  return r;
}

function runNode(script, args) {
  return new Promise(resolve => {
    const p = spawn('node', [script, ...args], { cwd: path.dirname(QA), env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => { out = (out + d).slice(-2e6); });
    p.stderr.on('data', d => { err = (err + d).slice(-2e6); process.stderr.write(d); });
    p.on('error', e => { err += String(e); });
    p.on('close', code => resolve({ code, out, err }));
  });
}
const lastLine = s => (s.trim().split('\n').pop() || '').trim();

// ---- 1. measured runs ----
const runs = [];
if (exp.seconds > 0) for (const a of AUDIOS) {
  if (a.track && missing.includes(a.track)) continue;
  try {
    const made = a.truth ? await makeTruthExcerpt(a) : { excerpt: await makeExcerpt(a), truth: null };
    const wav = readWav(fs.readFileSync(made.excerpt));
    X.set(a.name, { a, excerpt: made.excerpt, wav, truth: made.truth, offlines: new Map() });
    note(`audio ${a.name}: excerpt ${path.basename(made.excerpt)}, ${wav.channels} ch, ${wav.sampleRate} Hz, ${(wav.mono.length / wav.sampleRate).toFixed(1)} s; fake capture ${a.noloop ? 'once (noloop)' : 'looped'}`);
  } catch (e) { note(`audio ${a.name}: no excerpt for ${a.track || a.synth} (${e.message}); its runs are skipped`); }
}
if (exp.seconds > 0) {
  // one browser per excerpt (the fake capture file is a launch flag); no audio: one browser for all
  const all = expand(exp), groups = AUDIOS.length ? AUDIOS.map(a => [a.name, all.filter(r => r.audio === a.name)]) : [[null, all]];
  for (const [name, list] of groups) {
    if (!list.length) continue;
    const x = name ? X.get(name) : null, a = name ? AUDIOS.find(y => y.name === name) : null;
    let browser = null;
    for (const run of list) {
      const skip = missing.includes(run.params.track) ? run.params.track : a && a.track && missing.includes(a.track) ? a.track : a && !x ? (a.track || a.synth) : null;
      if (skip) {   // never a fail: the user hasn't copied that track to the box yet (or its excerpt could not be made)
        // the track is there but its excerpt could not be made (no .ref.beats, a decode error; the note above says why)
        const skipLine = a && !x && !missing.includes(skip) ? `audio ${a.name} (${skip}): no excerpt made: skipped` : skipText(skip, why[skip]);
        note(`${run.label}: ${skipLine}`);
        runs.push({ label: run.label, variant: run.variant, base: run.base, size: run.size, audio: run.audio || null, excerpt: run.audio || null, params: run.params, skipped: skip, skipLine, metrics: {}, values: {}, stills: [], errors: [] });
        continue;
      }
      if (!browser) browser = await chromium.launch({ args: x ? [...flags, ...audioFlags(x)] : flags, env });
      if (a) run.params = { audio: 'line', device: DEVICE[a.via], ...run.params };   // the page opens the excerpt as its line input
      console.error(`run ${run.label}`); runs.push(await measure(browser, run));
    }
    if (browser) await browser.close();
  }
  // R4 (#95 6560018120): a truth run at ?offset=N and its partner at offset 0 (same excerpt and size) must give the
  // same latency numbers within 1 ms, because the gate is measured in raw audio time
  // (truth.mjs r4Diffs, tested in node; every pairing is noted, so a null says which side was missing)
  for (const p of TRUTH.r4Diffs(runs)) {
    const r = runs.find(o => o.label === p.label);
    if (!r || !r.truth) continue;
    r.metrics['truth.r4DiffMs'] = p.diff;
    note(`R4 ${p.label}: latency p90 ${p.a ?? '–'} ms vs ${p.base ?? 'no partner'} ${p.b ?? '–'} ms → diff ${p.diff ?? '–'} ms (offset-0 runs on this excerpt and size: ${p.candidates.join(', ') || 'none'})`);
  }
}
server.close();

// ---- 2. check scripts (from the trusted qa/ tree, never the PR) ----
const checks = [];
for (const c of exp.checks) {
  const script = path.join(QA, c.script + '.mjs');
  if (!fs.existsSync(script)) { checks.push({ script: c.script, gates: [{ name: `${c.script}: the script exists on the checks ref`, ok: false, value: 'not found' }] }); continue; }
  console.error(`check ${c.script}`);
  const r = await runNode(script, ['--experiments', EXP_DIR, ...c.args]);
  const src = path.resolve(path.dirname(QA), lastLine(r.out)), dest = path.join(OUT, 'checks', c.script);
  let gates;
  if (src.startsWith(QA + path.sep) && fs.existsSync(path.join(src, 'check.md'))) {
    fs.cpSync(src, dest, { recursive: true });
    gates = gatesFromMd(fs.readFileSync(path.join(src, 'check.md'), 'utf8')).map(g => ({ ...g, name: `${c.script}: ${g.name}` }));
    if (!gates.length) gates = [{ name: `${c.script}: check.md has gates`, ok: false, value: 'no ✅/❌ rows' }];
  } else gates = [{ name: `${c.script}: ran to the end and wrote check.md`, ok: false, value: `exit ${r.code}: ${(r.err || r.out).trim().split('\n').slice(-3).join(' / ')}` }];
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'stderr.log'), r.err.slice(-50000));
  checks.push({ script: c.script, code: r.code, dir: path.relative(OUT, dest), gates });
}

// ---- 3. swipe recording: old and new through qa/run.mjs, merged into one run for the grading page ----
let swipe = null;
if (exp.swipe) {
  const stamp = path.basename(OUT), sides = [...(OLD_DIR ? [['old', OLD_DIR]] : []), ['new', EXP_DIR]], parts = [];
  for (const [side, dir] of sides) {
    const vf = path.join(OUT, `swipe-${side}.txt`);
    fs.writeFileSync(vf, exp.variants.filter(v => exp.swipe.variants.includes(v.name)).map(v => `${side}-${v.name} :: ${query({ ...exp.params, ...v.params })}`).join('\n') + '\n');
    console.error(`swipe ${side}`);
    const r = await runNode(path.join(QA, 'run.mjs'), ['--exp', `${exp.page}.html`, '--variants', vf, '--warm', String(exp.swipe.warmup), '--dur', String(exp.swipe.seconds), '--experiments', dir, '--tag', `pr${PR}-${side}`]);
    const d = path.resolve(path.dirname(QA), lastLine(r.out));
    if (r.code === 0 && d.startsWith(QA + path.sep) && fs.existsSync(path.join(d, 'results.json'))) parts.push([side, d]);
    else note(`swipe ${side}: qa/run.mjs exit ${r.code}: ${r.err.trim().split('\n').slice(-2).join(' / ')}`);
  }
  if (parts.length === sides.length) {
    const dir = path.join(path.dirname(parts[0][1]), `${stamp}-swipe`), all = [];
    let meta = null, report = '', log = '';
    for (const [side, d] of parts) {
      const j = JSON.parse(fs.readFileSync(path.join(d, 'results.json'), 'utf8'));
      meta = j.meta;
      all.push(...j.results);
      for (const sub of ['stills', 'videos']) if (fs.existsSync(path.join(d, sub))) fs.cpSync(path.join(d, sub), path.join(dir, sub), { recursive: true });
      report += `\n## ${side} (${side === 'old' ? VS : SHA.slice(0, 7)})\n\n` + fs.readFileSync(path.join(d, 'report.md'), 'utf8');
      log += `## ${side}\n` + (fs.existsSync(path.join(d, 'console.log')) ? fs.readFileSync(path.join(d, 'console.log'), 'utf8') : '');
      fs.rmSync(d, { recursive: true, force: true });
    }
    meta.stamp = path.basename(dir); meta.swipe = { pr: +PR || null, old: VS || null, new: SHA || null };
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify({ meta, results: all }, null, 1));
    fs.writeFileSync(path.join(dir, 'report.md'), `# ${exp.page} · swipe run for #${PR}: ${VS ? `old ${VS} vs ` : ''}new ${SHA.slice(0, 7)}\n` + report);
    fs.writeFileSync(path.join(dir, 'console.log'), log);
    swipe = { dir: path.relative(QA, dir), url: `/run/${path.basename(path.dirname(path.dirname(dir)))}/${path.basename(dir)}/compare`, old: VS || null, new: SHA || null };
  }
}

// ---- 4. results ----
// knob ends (the user's rule, 1 Dec): the PR's set files name the page's knobs, so light and frame-cost gates bind at the middle only
const gates = [...evalGates(exp, runs, { missing, why, sets: readSets(EXP_DIR) }), ...checks.flatMap(c => c.gates)];
// --swipe-optional: the runner's default swipe (the file asked for none): a failed recording is a note, not a fail
if (exp.privacy) {
  const row = privacyRow(REQS);
  fs.writeFileSync(path.join(OUT, 'debug', 'requests.jsonl'), REQS.map(e => JSON.stringify(e)).join('\n') + (REQS.length ? '\n' : ''));
  gates.push({ name: 'Q10 privacy: POST only to same-origin /log (JSON lines, ≤ 64 KB), no other origin, no WebSocket', ...row });
}
if (exp.swipe && !swipe) gates.push({ name: 'swipe run recorded', ...(arg('swipe-optional') ? { ok: null, skipped: true } : { ok: false }), value: notes.filter(n => n.startsWith('swipe')).join(' / ') || 'failed' });
if (!gates.length) gates.push({ name: 'the experiment ran', ok: runs.length > 0 || checks.length > 0, value: `${runs.length} runs` });
const info = [['PR', `#${PR} @${SHA.slice(0, 7)}`], ['GPU', hasGpu ? `${renderNode} (ANGLE gl-egl)` : 'none: software GL, fps not comparable'],
  ...runs.filter(r => r.errors.length).map(r => [`errors ${r.label}`, r.errors.slice(0, 3).join(' / ')]), ...notes.map(n => ['note', n])];
fs.writeFileSync(path.join(OUT, 'check.md'), checkMd(`${exp.id} · experiment for #${PR} @${SHA.slice(0, 7)}`, gates, info));
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ id: exp.id, page: exp.page, kind: exp.kind || 'both', pr: +PR || null, sha: SHA, vs: VS || null, at: new Date().toISOString(),
  host: os.hostname(), hasGpu, runs, checks: checks.map(({ gates, ...c }) => ({ ...c, gates })), swipe, gates, notes,
  tracks: tracks.map(({ path: _p, ...t }) => t) }, null, 1));   // corpus ids and sha256 only, never a file name, the folder or the audio
const keys = Object.keys(METRICS).filter(k => runs.some(r => r.metrics[k] !== undefined && r.metrics[k] !== null));
const vkeys = Object.keys(exp.values);
fs.writeFileSync(path.join(OUT, 'report.md'), `# ${exp.id} · #${PR} @${SHA.slice(0, 7)}\n\n${exp.note ? exp.note + '\n\n' : ''}`
  + `${gates.filter(g => g.ok).length}/${gates.filter(g => !g.skipped).length} gates pass${gates.some(g => g.skipped) ? ` (${gates.filter(g => g.skipped).length} skipped)` : ''} · warm-up ${exp.warmup} s · ${exp.seconds} s per run${swipe ? ` · swipe run \`qa/${swipe.dir}\`` : ''}\n\n`
  + (runs.length ? `| run | ${[...keys, ...vkeys.map(k => 'value.' + k)].join(' | ')} |\n|---|${[...keys, ...vkeys].map(() => '---').join('|')}|\n`
    + runs.map(r => `| ${r.label} | ${[...keys.map(k => r.metrics[k] ?? '—'), ...vkeys.map(k => (JSON.stringify(r.values[k], (_, v) => (typeof v === 'number' ? +v.toPrecision(6) : v)) ?? '—').slice(0, 60))].join(' | ')} |`).join('\n') + '\n\n' : '')
  + gates.map(g => `- ${g.skipped ? 'ℹ️' : g.ok ? '✅' : '❌'} ${g.name}${g.value ? ` · ${g.value}` : ''}`).join('\n') + '\n');
console.log(OUT);
