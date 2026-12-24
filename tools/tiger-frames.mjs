#!/usr/bin/env node
// tools/tiger-frames.mjs: held frames of 47 Tiger in the Leaves, for its plan and its look loop, and the numbers said
// about them. A picture to look at, not a gate. Each frame is the scene host's page in this tool's own muted headless
// Chrome over this checkout's experiments/ (tools/headless-lib.mjs: never the show's port, never ?muted=1, closed on
// every exit path), 960x540 under ?capture=1, the metronome clock, seed 1, the state held with the scene's ?qaPhase=.
//
//   node tools/tiger-frames.mjs [--out <dir>] [--port 0|8791..] [--only <prefix>]   the four stills and the stride sheet
//   node tools/tiger-frames.mjs --gpu [--port …]                                      GPU time a frame (below)
//   node tools/tiger-frames.mjs --values <qa/experiments/N.json> [--seconds 20] [--port …]   its value gates (below)
//
// Out (default out/tiger47/, never committed): still-1-jungle, still-2-verse, still-3-drop, still-4-look (.png) and
// stride-sheet.png (8 poses of one stride, 1/8 apart, the tiger alone, black on grey, its far legs dark grey so the
// stride's two halves differ). For each still it prints the share of pixels at luma <= 8 and <= 20 of 255 (black),
// and the share in the tiger's orange (r > 150, 70 < g < 170, b < 90).
// --gpu: EXT_disjoint_timer_query_webgl2 round each requestAnimationFrame callback (the scene's whole frame), the last
// 120 frames' p50 and p95 in ms, for 47 at its default, held on the drop, at density 1, and 42 Cake Three as the
// reference whose box number is known (scene skill, section 1a); canvas 1920x1080, render scale 0.5 (the default).
// --values: each variant of the experiment file on this Mac (metronome clock, 1920x1080 page, the file's own params),
// its value rows read after --seconds, and each value.* gate said pass or FAIL: a check before the box, not the box.
// Needs ffmpeg (the sheet, the counts).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'out', 'tiger47'))), ONLY = opt('--only', null), GPU = args.includes('--gpu'), VALUES = opt('--values', null), SECS = Number(opt('--seconds', '20'));
const PORT = +opt('--port', 0) || 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASEQ = 'clock=metronome&audio=clock&capture=1&seed=1&bpm=120';

// luma and orange shares of a PNG, from ffmpeg's raw RGB
function shares(png) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
  let k8 = 0, k20 = 0, or = 0; const n = b.length / 3;
  for (let i = 0; i < b.length; i += 3) {
    const r = b[i], g = b[i + 1], bl = b[i + 2], y = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    if (y <= 8) k8++; if (y <= 20) k20++;
    if (r > 150 && g > 70 && g < 170 && bl < 90) or++;
  }
  return { black8: 100 * k8 / n, black20: 100 * k20 / n, orange: 100 * or / n };
}

const srv = await serveExperiments({ port: PORT });
const chrome = await launchChrome({ path: opt('--chrome', DEFAULT_CHROME), prefix: 'tiger-frames-', name: 'tiger-frames' });
const errs = [];
chrome.on(m => {
  if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errs.push(m.params.args.map(a => a.value || a.description).join(' '));
});
let code = 0;
try {
  if (VALUES) {
    const X = JSON.parse(fs.readFileSync(path.resolve(VALUES), 'utf8')), rows = Object.entries(X.values);
    const inV = (g, n) => !g.variant || (Array.isArray(g.variant) ? g.variant.includes(n) : g.variant === n);
    let fails = 0;
    for (const v of X.variants) {
      const q = new URLSearchParams({ ...X.params, ...v.params, clock: 'metronome', audio: 'clock', bpm: '120' });
      const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: 1920, height: 1080, domains: ['Runtime'] });
      await sleep(SECS * 1000);
      const got = await page.evaluate(`(() => { const __qa = window.__qa || {}; const o = {}; ${rows.map(([k, e]) => `try { o[${JSON.stringify(k)}] = (${e}); } catch (e) { o[${JSON.stringify(k)}] = 'error'; }`).join(' ')} return o; })()`);
      await page.close();
      const out = [];
      for (const g of X.gates.filter(g => g.metric.startsWith('value.') && inV(g, v.name))) {
        const k = g.metric.slice(6), x = got[k];
        const ok = ('equals' in g ? x === g.equals : true) && ('min' in g ? x >= g.min : true) && ('max' in g ? x <= g.max : true);
        if (!ok) { out.push(`  ${g.report ? 'report' : 'FAIL'} ${k} = ${x}: ${g.name}`); if (!g.report) fails++; }
      }
      console.log(`${v.name}: ${rows.map(([k]) => `${k} ${typeof got[k] === 'number' ? +got[k].toFixed(4) : got[k]}`).join(', ')}`);
      for (const l of out) console.log(l);
    }
    console.log(fails ? `${fails} value gate(s) failed` : 'every value gate passed');
    if (fails) code = 1;
  } else if (GPU) {
    const INIT = `(() => { const gp = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, o) { const g = gp.call(this, k, o);
      if (k === 'webgl2' && g && !window.__tq) { const ext = g.getExtension('EXT_disjoint_timer_query_webgl2'); window.__tq = { ext, ms: [] };
        const raf = window.requestAnimationFrame.bind(window), pend = [];
        window.requestAnimationFrame = cb => raf(t => { if (!ext) return cb(t);
          for (const p of pend.slice()) if (g.getQueryParameter(p, g.QUERY_RESULT_AVAILABLE)) { if (!g.getParameter(ext.GPU_DISJOINT_EXT)) window.__tq.ms.push(g.getQueryParameter(p, g.QUERY_RESULT) / 1e6); g.deleteQuery(p); pend.splice(pend.indexOf(p), 1); }
          const q = g.createQuery(); g.beginQuery(ext.TIME_ELAPSED_EXT, q); try { cb(t); } finally { g.endQuery(ext.TIME_ELAPSED_EXT); pend.push(q); } }); }
      return g; }; })();`;
    for (const [label, q] of [['47 default', 's=47-tiger-leaves'], ['47 held drop', 's=47-tiger-leaves&qaPhase=drop'], ['47 density 1', 's=47-tiger-leaves&density=1'], ['42 cake (reference)', 's=42-cake-three']]) {
      const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}&${BASEQ}`, width: 1920, height: 1080, init: INIT, domains: ['Runtime'] });
      await sleep(7000);
      const r = await page.evaluate(`(() => { const t = window.__tq; if (!t || !t.ext) return null; const m = t.ms.slice(-120).sort((a, b) => a - b);
        const c = document.querySelector('canvas'); return { n: m.length, p50: m[m.length >> 1], p95: m[Math.floor(m.length * 0.95)], canvas: [c.width, c.height] }; })()`);
      if (!r) { console.log(`${label}: no timer query on this GPU`); code = 1; }
      else console.log(`${label}: p50 ${r.p50.toFixed(2)} ms, p95 ${r.p95.toFixed(2)} ms (${r.n} frames, canvas ${r.canvas.join('x')})`);
      await page.close();
    }
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    const shots = [['still-1-jungle', 'jungle'], ['still-2-verse', 'verse'], ['still-3-drop', 'drop'], ['still-4-look', 'look'],
      ...Array.from({ length: 8 }, (_, k) => [`stride-${k}`, 'stride', `&qaK=${k}`])].filter(s => !ONLY || s[0].startsWith(ONLY));
    const tmp = fs.mkdtempSync(path.join(chrome.prof, 'f-'));
    for (const [name, ph, extra = ''] of shots) {
      const page = await chrome.openPage({ url: `${srv.base}/scene.html?s=47-tiger-leaves&${BASEQ}&qaPhase=${ph}${extra}`, domains: ['Runtime'] });
      await sleep(4500);
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
      const file = path.join(name.startsWith('stride') ? tmp : OUT, `${name}.png`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      await page.close();
      if (!name.startsWith('stride')) {
        const s = shares(file);
        console.log(`${name}: black ${s.black8.toFixed(1)} % (luma <= 8), ${s.black20.toFixed(1)} % (<= 20); orange ${s.orange.toFixed(1)} %`);
      }
    }
    if (!ONLY || ONLY.startsWith('stride')) {
      const ins = [], f = [];
      for (let k = 0; k < 8; k++) { ins.push('-i', path.join(tmp, `stride-${k}.png`)); f.push(`[${k}]crop=560:300:200:230[c${k}]`); }
      execFileSync('ffmpeg', ['-v', 'error', '-y', ...ins, '-filter_complex', `${f.join(';')};[c0][c1][c2][c3]hstack=4[r0];[c4][c5][c6][c7]hstack=4[r1];[r0][r1]vstack`, path.join(OUT, 'stride-sheet.png')]);
      console.log(`stride-sheet: ${path.join(OUT, 'stride-sheet.png')}`);
    }
  }
} finally { await chrome.close(); srv.close(); }
if (errs.length) { console.error('page errors:\n' + [...new Set(errs)].slice(0, 10).join('\n')); code = 1; }
process.exit(code);
