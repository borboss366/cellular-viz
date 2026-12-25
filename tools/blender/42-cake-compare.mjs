#!/usr/bin/env node
// tools/blender/42-cake-compare.mjs: #609's comparison, three cakes at the same beats and the same knob settings in one
// strip: 35 ray-marched (scene.html?s=35-strawberry-cake), 42 built in code (?s=42-cake-three) and 42 made in Blender
// (?s=42-cake-three&cake=glb). A picture for the user to judge, not a gate.
//
//   node tools/blender/42-cake-compare.mjs [--port 8798] [--chrome <path>] [--no-clips]
//
// Writes out/cake-compare/ (out/ is never committed): strip.png (rows: the three cakes; columns: the whole cake, the
// halves apart, the 16ths apart, a close frame of a cut face, a close frame of a strawberry), each cell's own PNG, one
// 10 s clip per cake (<cake>.mp4: H.264, yuv420p, 1280x720, 30 fps, faststart, for a phone: beats 12 to 32, the whole
// cake cracking in half and the halves opening), and index.html listing them.
// Each page: the 1920x1080 stage (?capture=1 in a 1920x1080 window: panic.js fits it at scale 1), the metronome clock at
// 120 bpm, no audio device, seed 1, every knob at its default, each scene at its own default render scale (half). Time is
// stepped, as tools/scene-strip.mjs does (qa/runner/test/flow-lab-proof-lib.mjs STEPPER: 60 steps a second, 30 a beat),
// so every cake is shot at the same beat to the frame; the label carries the beats the page reported.
// The close frames are crops of a stage frame at the same beat (CLOSE below), not a moved camera: the scenes' cameras are
// their choreography's, and 35 and 42 share it. They come from a second load of each page at full render scale
// (?renderScale=1; 35 caps its ray march at 720x405 either way), so a crop shows what the model holds, not the half-scale
// target's blur.
// In the tool's own muted headless Chrome over this checkout's experiments/ (tools/headless-lib.mjs: never the show's
// port, never ?muted=1, closed on every exit path). Needs ffmpeg with libx264 for the clips.
// Exit 0 when every frame was taken; 1 on a page error, a black frame, a frame off its beat, or a Blender row whose
// file is not drawn (__qa.cake.model.state not 'ready': 42's own cake standing in); 2 on bad arguments.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from '../headless-lib.mjs';
import { framesTo, missed, beatLabel, FRAMES_PER_BEAT } from '../scene-strip-frames.mjs';
import { STEPPER } from '../../qa/runner/test/flow-lab-proof-lib.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(opt('--port', 8798)), CHROME = opt('--chrome', DEFAULT_CHROME), CLIPS = !args.includes('--no-clips');
if (!Number.isInteger(PORT)) { console.error('usage: node tools/blender/42-cake-compare.mjs [--port 8798] [--chrome <path>] [--no-clips]'); process.exit(2); }

export const CAKES = [
  { id: '35', label: '35 ray-marched', query: { s: '35-strawberry-cake' } },
  { id: '42-code', label: '42 built in code', query: { s: '42-cake-three' } },
  { id: '42-glb', label: '42 made in Blender', query: { s: '42-cake-three', cake: 'glb' } },
];
// the beats (the 80-beat cycle: whole 0-15, halves from 16 and open from 20, quarters 36, 8ths 52, 16ths 68, together at 80)
export const SHOTS = [
  { id: 'whole', label: 'whole', beat: 8 },
  { id: 'halves', label: 'halves apart', beat: 26 },
  { id: '16ths', label: '16ths apart', beat: 74 },
];
// the close frames: a crop of a stage frame (x, y, w, h on the 1920x1080 stage), shown at 960x540 like the others
export const CLOSE = [
  { id: 'cut', label: 'close: a cut face', from: 'halves', box: [960, 360, 560, 315] },
  { id: 'berry', label: 'close: a strawberry', from: 'whole', box: [610, 410, 320, 180] },
];
export const CLIP = { from: 12, to: 32, fps: 30, width: 1280, height: 720 };

const SW = 1920, SH = 1080, BLACK_MAX_LUMA = 8, READY_TIMEOUT_MS = 15000;
const OUT = path.join(ROOT, 'out', 'cake-compare');
const INIT = `${STEPPER}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [];
const fail = msg => { problems.push(msg); console.error(`42-cake-compare: ${msg}`); };
const STEP = n => `(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); }
  const c = document.getElementById('c'), t = window.__cmpLuma || (window.__cmpLuma = document.createElement('canvas'));
  t.width = 160; t.height = 90; const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 160, 90);
  const d = g.getImageData(0, 0, 160, 90).data; let max = 0, sum = 0;
  for (let i = 0; i < d.length; i += 4) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; sum += y; if (y > max) max = y; }
  return { beats: __qa.beats, max, mean: sum / (d.length / 4), errors: [].concat(__qa.errors || []).map(String) }; })()`;

if (import.meta.url === `file://${process.argv[1]}`) await main();

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serveExperiments({ port: PORT });
  const chrome = await launchChrome({ path: CHROME, prefix: 'cake-compare-', name: '42-cake-compare' });
  const thrown = new Map();
  chrome.on(m => { if (m.method === 'Runtime.exceptionThrown' && m.sessionId) (thrown.get(m.sessionId) || thrown.set(m.sessionId, []).get(m.sessionId)).push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
  const cells = {};
  try {
    for (const cake of CAKES) {
      cells[cake.id] = await runCake(chrome, srv, cake, thrown);
      cells[cake.id].full = (await runCake(chrome, srv, cake, thrown, { full: true })).shots;
    }
    await strip(chrome, srv, cells);
  } finally { await chrome.close(); srv.close(); }
  index(cells);
  console.log(`42-cake-compare: ${problems.length ? `${problems.length} problem(s)` : 'every frame taken'}; out/cake-compare/`);
  process.exit(problems.length ? 1 : 0);
}

async function runCake(chrome, srv, cake, thrown, { full = false } = {}) {
  const q = new URLSearchParams({ ...cake.query, clock: 'metronome', audio: 'clock', capture: '1', seed: '1', bpm: '120', labels: '0', ...(full ? { renderScale: '1' } : {}) });
  const clips = CLIPS && !full, shots = full ? SHOTS.filter(s => CLOSE.some(c => c.from === s.id)) : SHOTS;
  const url = `${srv.base}/scene.html?${q}`, page = await chrome.openPage({ url, width: SW, height: SH, init: INIT, domains: ['Runtime'] });
  const out = { shots: {}, model: null };
  const clipDir = path.join(OUT, `${cake.id}-clip`);
  try {
    let up = false;
    for (let i = 0; i < 150 && !up; i++) { up = await page.evaluate(`!!(window.__flowStep && window.__qa && window.__qa.clock && document.readyState === 'complete')`).catch(() => false); if (!up) await sleep(100); }
    if (!up) { fail(`${cake.label}: the scene did not start (${(thrown.get(page.sessionId) || []).join(' | ').slice(0, 400)})`); return out; }
    // lit (the compile, and for the glb the file, land in real time), then the fade in, stepped
    let st = await page.evaluate(STEP(1));
    const t0 = Date.now();
    while (st.max <= BLACK_MAX_LUMA && Date.now() - t0 < READY_TIMEOUT_MS) { await sleep(50); st = await page.evaluate(STEP(6)); }
    if (st.max <= BLACK_MAX_LUMA) { fail(`${cake.label}: black for ${READY_TIMEOUT_MS} ms`); return out; }
    for (let n = 0, prev = st.mean; n < 600; n += 15) { st = await page.evaluate(STEP(15)); if (st.mean <= prev * 1.02 + 0.5) break; prev = st.mean; }
    out.model = await page.evaluate(`(window.__qa.cake && window.__qa.cake.model) || null`);
    // a Blender row that is not the file (42's own cake standing in, or still loading) would put the code-built cake in
    // its place: a false comparison, so a failure with the reason, and no frames from it
    if (cake.query.cake === 'glb' && !(out.model && out.model.state === 'ready')) {
      fail(`${cake.label}: the file is not drawn (model ${JSON.stringify(out.model)}): the strip would show 42's own cake in its row`);
      return out;
    }
    const goTo = async target => {
      for (let i = 0; i < 4; i++) { const n = framesTo(st.beats, target); if (n === null) break; if (n === 0 && !missed(st.beats, target)) return; st = await page.evaluate(STEP(Math.max(1, n))); }
      if (missed(st.beats, target)) fail(`${cake.label}: at beats ${st.beats}, not on ${target}`);
    };
    const shoot = async (file, { scale = 1, format = 'png' } = {}) => {
      const { data } = await chrome.send('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality: 92 } : {}), clip: { x: 0, y: 0, width: SW, height: SH, scale } }, page.sessionId);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    };
    if (clips) fs.mkdirSync(clipDir, { recursive: true });
    // in beat order: the shots, and the clip's frames between its two beats (one every other stepped frame: 30 fps)
    const plan = [...shots.map(s => ({ beat: s.beat, shot: s })), ...(clips ? Array.from({ length: (CLIP.to - CLIP.from) * FRAMES_PER_BEAT / 2 }, (_, k) => ({ beat: CLIP.from + k * 2 / FRAMES_PER_BEAT, clip: k })) : [])]
      .sort((a, b) => a.beat - b.beat || (a.shot ? -1 : 1));
    if (st.beats > plan[0].beat - 0.5) fail(`${cake.label}: settled at beat ${beatLabel(st.beats)}, after the first shot's beat ${plan[0].beat}`);
    for (const p of plan) {
      await goTo(p.beat);
      if (p.shot) {
        const file = path.join(OUT, `${cake.id}-${p.shot.id}${full ? '-full' : ''}.png`);
        await shoot(file);
        out.shots[p.shot.id] = { file, beats: st.beats };
        if (st.max <= BLACK_MAX_LUMA) fail(`${cake.label}: ${p.shot.label} is black`);
      } else await shoot(path.join(clipDir, `${String(p.clip).padStart(4, '0')}.jpg`), { scale: CLIP.width / SW, format: 'jpeg' });
    }
    const errs = [...(thrown.get(page.sessionId) || []), ...st.errors];
    if (errs.length) fail(`${cake.label}: page error: ${errs.join(' | ').slice(0, 400)}`);
    console.log(`${cake.label}${full ? ' (full scale)' : ''}: ${Object.keys(out.shots).length} stills${clips ? ', clip frames' : ''}${out.model ? ` · model ${JSON.stringify(out.model)}` : ''}`);
  } finally { await page.close(); }
  if (clips && !fs.existsSync(clipDir)) return out;
  if (clips && !fs.readdirSync(clipDir).length) { fs.rmSync(clipDir, { recursive: true, force: true }); return out; }   // no frames: no clip
  if (clips) {
    const mp4 = path.join(OUT, `${cake.id}.mp4`);
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(CLIP.fps), '-i', path.join(clipDir, '%04d.jpg'),
      '-vf', 'scale=out_range=tv,format=yuv420p', '-color_range', 'tv', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', mp4]);
    fs.rmSync(clipDir, { recursive: true, force: true });
    out.clip = mp4;
  }
  return out;
}

// the strip: an HTML page of the cells in the same Chrome, shot whole
async function strip(chrome, srv, cells) {
  const CW = 640, CH = 360, LW = 190, cols = [...SHOTS.map(s => ({ ...s, kind: 'shot' })), ...CLOSE.map(c => ({ ...c, kind: 'close' }))];
  const img = (file, box) => {
    const src = `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
    if (!box) return `<div class="c"><img src="${src}" style="width:${CW}px;height:${CH}px"></div>`;
    const [x, y, w, h] = box, k = CW / w;
    return `<div class="c"><img src="${src}" style="position:absolute;width:${SW * k}px;height:${SH * k}px;left:${-x * k}px;top:${-y * k}px"></div>`;
  };
  const rows = CAKES.map(cake => {
    const S = cells[cake.id].shots;
    return `<div class="r"><div class="l">${cake.label}${cells[cake.id].model ? `<br><small>file: ${cells[cake.id].model.state}</small>` : ''}</div>${cols.map(c => {
      const sh = c.kind === 'shot' ? S[c.id] : (cells[cake.id].full || {})[c.from];
      return sh ? img(sh.file, c.kind === 'close' ? c.box : null) : '<div class="c"></div>';
    }).join('')}</div>`;
  }).join('');
  const head = `<div class="r h"><div class="l"></div>${cols.map(c => `<div class="c">${c.label} · beat ${c.kind === 'shot' ? c.beat : `${SHOTS.find(s => s.id === c.from).beat}, full scale`}</div>`).join('')}</div>`;
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#111;color:#eee;font:16px system-ui}.r{display:flex}.l{width:${LW}px;padding:8px;box-sizing:border-box}
    .c{width:${CW}px;height:${CH}px;position:relative;overflow:hidden;margin:2px}.h .c{height:28px;line-height:28px;text-align:center}small{color:#aaa}</style>${head}${rows}`;
  const file = path.join(OUT, 'strip.html');
  fs.writeFileSync(file, html);
  const W = LW + cols.length * (CW + 4), H = 32 + CAKES.length * (CH + 4);
  const page = await chrome.openPage({ url: `file://${file}`, width: W, height: H });
  await sleep(1500);
  const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, page.sessionId);
  fs.writeFileSync(path.join(OUT, 'strip.png'), Buffer.from(data, 'base64'));
  await page.close();
  fs.rmSync(file);
}

function index(cells) {
  const links = [['strip.png', 'the strip: three cakes, same beats and knobs'], ...CAKES.flatMap(c => [[`${c.id}.mp4`, `${c.label}: 10 s clip`], ...SHOTS.map(s => [`${c.id}-${s.id}.png`, `${c.label}: ${s.label}`])])]
    .filter(([f]) => fs.existsSync(path.join(OUT, f)));
  fs.writeFileSync(path.join(OUT, 'index.html'), `<!doctype html><meta charset="utf-8"><title>three cakes</title><body style="background:#111;color:#eee;font:16px system-ui">
<h1>Three cakes (#609)</h1><img src="strip.png" style="max-width:100%"><ul>${links.map(([f, l]) => `<li><a style="color:#8cf" href="${f}">${l}</a></li>`).join('')}</ul>`);
}
