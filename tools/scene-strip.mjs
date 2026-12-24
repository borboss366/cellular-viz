#!/usr/bin/env node
// tools/scene-strip.mjs: a strip of frames of one hosted scene, so a builder can look at its own scene
// (.claude/skills/webgl-scene/SKILL.md, section 5; ~/cv-phone/hc-tasks/strip-plan.md, OKed 24 Dec).
//
//   node tools/scene-strip.mjs <NN-name> [--bar N] [--port 0|8791..] [--chrome <path>]
//
// One contact sheet, out/strips/<NN-name>.png (and a quarter-size <NN-name>-quarter.jpg, the thumbnail), each frame
// 960x540 and labelled; the frames alone in out/strips/<NN-name>/. out/ is never committed. The frames:
//   locked    8 across bar N (default 5, after 4 bars of warm-up), every half beat, the metronome clock, confidence
//             not forced (beat weight 1)
//   no beat   __qa.forceConfidence(0) at the next downbeat (as qa/nobeat.mjs), one bar and 0.5 s to fade, then 4
//             frames one bar apart at the same place in the bar (beat weight 0)
//   ends      every range the scene declares at 0 and at 1, one page load each, at the first bar frame's beat
//             (how each is set: tools/scene-strip-frames.mjs)
// Time is stepped, not slept: the page runs on the STEPPER of qa/runner/test/flow-lab-proof-lib.mjs (performance.now,
// timers, rAF and the AudioContext move 1/60 s a step, the GPU finishes each frame), so a frame is on its beat to the
// frame (120 bpm: 30 frames a beat), and every label shows the beats the page itself reported. Seed 1. The first bar
// of the warm-up is stepped at the wall clock's pace, so work a page does in real time (a shader compile) lands in it.
// Each page: scene.html?s=<name>&clock=metronome&audio=clock&capture=1&seed=1&bpm=120, in this tool's own muted
// headless Chrome over this checkout's experiments/ (tools/headless-lib.mjs: never the show's port, never ?muted=1, closed on
// every exit path).
// Exit 0 when every frame was taken; 1 on a page error (an uncaught exception, __qa.errors, panic's calm fallback, a
// lost WebGL context), a black frame (its brightest pixel's luma <= 8 of 255), a range that did not take its end, a
// frame off its beat or a beat weight not 1 (locked) / 0 (no beat); 2 on bad arguments. A range the host cannot set
// (past its 12th, not a macro) gets a grey cell and a line; that is not a failure. A picture to look at, not a gate.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, EXP, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';
import { parseArgs, stripPlan, rangesOf, notOnStrip, framesTo, missed, beatLabel, USAGE, BPM, FRAMES_PER_BEAT } from './scene-strip-frames.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';

let opts;
try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`scene-strip: ${e.message}\n${USAGE}`); process.exit(2); }
const NAME = opts.scene;
if (!fs.existsSync(path.join(EXP, `${NAME}.mjs`))) { console.error(`scene-strip: no experiments/${NAME}.mjs (the tool takes scenes on the scene host)\n${USAGE}`); process.exit(2); }

const W = 960, H = 540;
// the page's own layout gives the canvas 960x540 at this width (landscape: #wrap is min(62vw, 100vh * 16/9) wide)
const VIEW = { width: Math.ceil(W / 0.62), height: H };
const BLACK_MAX_LUMA = 8;
const REAL_PACE_FRAMES = FRAMES_PER_BEAT * 4;   // one bar
const OUT = path.join(ROOT, 'out', 'strips'), FRAMES_DIR = path.join(OUT, NAME);
// the stepped clock first, then a count of lost WebGL contexts (the event does not bubble; a capture listener sees it)
const INIT = `${STEPPER}\nwindow.addEventListener('webglcontextlost', () => { window.__stripLost = (window.__stripLost || 0) + 1; }, true);`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now();
const problems = [];
const fail = msg => { problems.push(msg); console.error(`scene-strip: ${msg}`); };

const srv = await serveExperiments({ port: opts.port });
const chrome = await launchChrome({ path: opts.chrome || DEFAULT_CHROME, prefix: 'strip-', name: 'scene-strip' });
const pageErrors = new Map();   // sessionId -> [text]
chrome.on(m => {
  if (!m.sessionId) return;
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    (pageErrors.get(m.sessionId) || pageErrors.set(m.sessionId, []).get(m.sessionId)).push((d.exception && d.exception.description) || d.text);
  } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    console.log(`  console: ${m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`);
  }
});
fs.rmSync(FRAMES_DIR, { recursive: true, force: true });
fs.mkdirSync(FRAMES_DIR, { recursive: true });

const STEP = n => `(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); }
  const b = __qa.beatWeight; return { beats: __qa.beats, w: b ? b.w : null, playing: !!(__qa.clock && __qa.clock.playing) }; })()`;
const DECL = `(() => { const m = window.__sceneModule && window.__sceneModule.mod; if (!m) return null;
  return { CONTROLS: Array.isArray(m.CONTROLS) ? m.CONTROLS : null, MACROS: (m.MACROS || []).map(x => ({ name: x.name, label: x.label })) }; })()`;
const HEALTH = `(() => ({ errors: [].concat((window.__qa && __qa.errors) || []).map(String), calm: !!(window.__panic && __panic.mode === 'calm'), lost: window.__stripLost || 0 }))()`;

let shotN = 0;
// one page of the plan: loads it, sets its range, steps to each frame's beat, takes it; -> { frames: [...], decl }
async function runPage(pg) {
  const q = new URLSearchParams({ s: NAME, clock: 'metronome', audio: 'clock', capture: '1', seed: '1', bpm: String(BPM), ...pg.query });
  const url = `${srv.base}/scene.html?${q}`, started = Date.now(), out = [];
  const page = await chrome.openPage({ url, ...VIEW, init: INIT, domains: ['Runtime'] });
  const where = `${pg.name} (scene.html?${q})`;
  try {
    // the page loading is the one wait on the wall clock: the host is up once __qa has its clock
    let up = false;
    for (let i = 0; i < 150 && !up; i++) {
      up = await page.evaluate(`!!(window.__flowStep && window.__qa && window.__qa.clock && document.readyState === 'complete')`).catch(() => false);
      if (!up) { const h = await page.evaluate(HEALTH).catch(() => null); if (h && h.errors.length) break; await sleep(100); }
    }
    if (!up) {
      const thrown = (pageErrors.get(page.sessionId) || []).map(e => e.split('\n')[0]);
      fail(`${where}: the scene did not start: ${JSON.stringify(await page.evaluate(HEALTH).catch(() => null))}${thrown.length ? ` · thrown: ${thrown.join(' | ').slice(0, 600)}` : ''}`);
      return { frames: out, decl: null };
    }
    const rect = await page.evaluate(`(() => { const s = document.createElement('style'); s.textContent = '#hud { visibility: hidden !important; }'; document.head.appendChild(s);
      const r = document.getElementById('wrap').getBoundingClientRect(), c = document.getElementById('c'); return { x: r.x, y: r.y, w: r.width, h: r.height, cw: c.width, ch: c.height }; })()`);
    if (Math.round(rect.w) !== W || Math.round(rect.h) !== H) fail(`${where}: the scene's frame is ${rect.w}x${rect.h}, not ${W}x${H}`);
    const decl = await page.evaluate(DECL);
    if (pg.step) {
      const took = await page.evaluate(`__qa.clock.onStep(${JSON.stringify({ type: 'step', slot: 'A', control: pg.step.control, delta: pg.step.delta })})`);
      if (took !== true) fail(`${where}: the host did not take the knob step`);
    }
    let st = await page.evaluate(STEP(1)), forced = pg.forceAt === null;
    // the first bar at the wall clock's pace, a tenth of a second a stretch: what a page does in real time beside its
    // frames (Cake Three's shader compile, compileAsync, black until it lands, then a 1.5 s fade in) lands as it would
    // live, not at the end of a 480-frame stretch (24 Dec: every end frame of the cake was still fading in). The beats
    // stay the stepped clock's.
    const real0 = Date.now();
    for (let n = 0; n < REAL_PACE_FRAMES; n += 6) {
      st = await page.evaluate(STEP(6));
      const ahead = (n + 6) * 1000 / 60 - (Date.now() - real0);
      if (ahead > 0) await sleep(ahead);
    }
    const goTo = async target => {
      for (let i = 0; i < 4; i++) {
        const n = framesTo(st.beats, target);
        if (n === null) break;
        if (n === 0 && !missed(st.beats, target)) return;
        st = await page.evaluate(STEP(Math.max(1, n)));
      }
      if (missed(st.beats, target)) fail(`${where}: at beats ${st.beats}, not on ${target} (more than half a frame off)`);
    };
    for (const f of pg.frames) {
      if (!forced && f.beat > pg.forceAt) {
        await goTo(pg.forceAt);
        await page.evaluate(`__qa.forceConfidence(0)`);
        forced = true;
      }
      await goTo(f.beat);
      let label = `${f.label} · beats ${beatLabel(st.beats)}`;
      if (f.row !== 'ends') label += ` · w ${st.w === null ? '-' : st.w.toFixed(2)}`;
      if (f.row === 'locked' && st.w !== 1) fail(`${where}: ${f.label}: beat weight ${st.w}, not 1 (the clock is not locked)`);
      if (f.row === 'nobeat' && st.w !== 0) fail(`${where}: ${f.label}: beat weight ${st.w}, not 0 (no-beat mode did not take)`);
      if (pg.step) {
        const v = await page.evaluate(`(() => { const x = ((window.__controls || {}).controls || []).find(c => c.name === ${JSON.stringify(pg.step.name)}); return x ? x.value : undefined; })()`);
        if (v !== pg.step.end) fail(`${where}: ${pg.step.name} reads ${JSON.stringify(v)} on the host, not ${pg.step.end}`);
      }
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 } }, page.sessionId);
      const file = path.join(FRAMES_DIR, `${String(++shotN).padStart(2, '0')}-${f.label.replace(/[^\w-]+/g, '-').replace(/-+$/, '')}.png`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      out.push({ ...f, label, file, data });
    }
    const h = await page.evaluate(HEALTH);
    const errs = [...(pageErrors.get(page.sessionId) || []), ...h.errors];
    if (errs.length) fail(`${where}: page error: ${errs.map(e => e.split('\n')[0]).join(' | ').slice(0, 600)}`);
    if (h.calm) fail(`${where}: panic's calm fallback took over`);
    if (h.lost) fail(`${where}: ${h.lost} WebGL context(s) lost`);
    console.log(`${pg.name}: ${out.length} frame(s), ${((Date.now() - started) / 1000).toFixed(1)} s`);
    return { frames: out, decl };
  } finally { await page.close(); }
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function git() {
  try {
    const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--', 'experiments'], { cwd: ROOT, encoding: 'utf8' }).trim();
    return head + (dirty ? ' + changes in experiments/' : '');
  } catch { return 'no git'; }
}

// the sheet: an HTML page of the frames in the same Chrome, each frame's brightest pixel measured there, then shot
async function sheet(groups, header) {
  const cell = c => c.none
    ? `<div class="cell"><div class="none">${esc(c.label)}</div><div class="label">${esc(c.label)}</div></div>`
    : `<div class="cell"><img src="data:image/png;base64,${c.data}"><div class="label">${esc(c.label)}</div></div>`;
  const html = `<!doctype html><html><head><style>
    body { margin: 0; padding: 12px; background: #111; color: #ddd; font: 20px/1.3 system-ui, sans-serif; width: max-content; }
    .head { font-size: 24px; margin: 0 0 10px; } .head small { display: block; color: #999; font-size: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, ${W}px); gap: 8px; }
    .row { grid-column: 1 / -1; margin: 10px 0 0; color: #9fd; font-size: 22px; }
    .cell img, .none { display: block; width: ${W}px; height: ${H}px; }
    .none { background: #444; color: #ccc; display: flex; align-items: center; justify-content: center; text-align: center; padding: 40px; box-sizing: border-box; }
    .label { height: 36px; line-height: 36px; padding: 0 8px; background: #000; font-family: ui-monospace, Menlo, monospace; white-space: nowrap; overflow: hidden; }
    .label.black { background: #a00; color: #fff; }
  </style></head><body><div class="head">${header.map((h, i) => (i ? `<small>${esc(h)}</small>` : esc(h))).join('')}</div><div class="grid">
  ${groups.map(g => `<div class="row">${esc(g.title)}</div>${g.cells.map(cell).join('')}`).join('')}</div></body></html>`;
  const page = await chrome.openPage({ url: 'about:blank', width: 4 * W + 3 * 8 + 24, height: 800 });
  try {
    const { frameTree } = await chrome.send('Page.getFrameTree', {}, page.sessionId);
    await chrome.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html }, page.sessionId);
    // the brightest pixel's luma (Rec. 601) of each frame; a frame with none above BLACK_MAX_LUMA is black
    const lumas = await page.evaluate(`(async () => {
      const imgs = [...document.querySelectorAll('.cell img')]; await Promise.all(imgs.map(i => i.decode()));
      const c = document.createElement('canvas'); c.width = ${W}; c.height = ${H}; const g = c.getContext('2d', { willReadFrequently: true });
      return imgs.map(img => { g.clearRect(0, 0, ${W}, ${H}); g.drawImage(img, 0, 0, ${W}, ${H}); const d = g.getImageData(0, 0, ${W}, ${H}).data; let m = 0;
        for (let i = 0; i < d.length; i += 4) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; if (y > m) m = y; }
        if (m <= ${BLACK_MAX_LUMA}) img.nextElementSibling.classList.add('black'); return m; }); })()`);
    const size = await page.evaluate(`({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })`);
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 1, mobile: false }, page.sessionId);
    const clip = { x: 0, y: 0, width: size.w, height: size.h };
    const full = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } }, page.sessionId);
    const quarter = await chrome.send('Page.captureScreenshot', { format: 'jpeg', quality: 85, clip: { ...clip, scale: 0.25 } }, page.sessionId);
    return { lumas, png: Buffer.from(full.data, 'base64'), jpg: Buffer.from(quarter.data, 'base64') };
  } finally { await page.close(); }
}

// the first page: the bar and the no-beat frames, and the scene's declaration, from which the end pages follow
const first = stripPlan({}, { bar: opts.bar }).pages[0];
const main = await runPage(first);
// a scene that did not start (not on the host, a module that throws) stops here: every other page would fail the same way
if (!main.decl) {
  fail('no strip: the first page did not run the scene (see above)');
  fs.rmSync(FRAMES_DIR, { recursive: true, force: true });
  await chrome.close(); srv.close();
  process.exit(1);
}
const decl = main.decl;
const d = { CONTROLS: decl.CONTROLS === null ? undefined : decl.CONTROLS, MACROS: decl.MACROS };
const plan = stripPlan(d, { bar: opts.bar }), ranges = rangesOf(d);
const ends = [];
for (const pg of plan.pages.slice(1)) ends.push(...(await runPage(pg)).frames);
for (const c of plan.cells) console.log(`scene-strip: ${c.label}`);

// the ends in the scene's own order of ranges, 0 then 1, the cells no page could take in their places
const endCells = ranges.flatMap(r => [0, 1].map(e => ends.find(f => f.range === r.name && f.end === e) || plan.cells.find(c => c.range === r.name && c.end === e)).filter(Boolean));
const groups = [
  { title: `locked: bar ${opts.bar}, every half beat (the metronome clock, confidence not forced)`, cells: main.frames.filter(f => f.row === 'locked') },
  { title: 'no beat: __qa.forceConfidence(0) at the next downbeat, 5 beats to fade, then one bar apart', cells: main.frames.filter(f => f.row === 'nobeat') },
  { title: `ends: each range at 0 and at 1, one page each, at beat ${4 * (opts.bar - 1)}`, cells: endCells },
];
const off = notOnStrip(d);
const header = [
  `${NAME} · scene strip`,
  `${git()} · seed 1 · ${BPM} bpm · stepped clock, ${FRAMES_PER_BEAT} frames a beat · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  `ranges: ${ranges.map(r => `${r.name} (${r.how === 'beatGain' ? '?beatGain 0 / 3' : r.how === 'knob' ? 'knob step' : r.how === 'macro' ? `?macro${r.macro}` : 'no way'})`).join(', ')}`,
  `not on the strip: ${[...off, 'DETAIL options'].join(', ')} · stills show no motion`,
];
const sh = await sheet(groups, header);
const shot = groups.flatMap(g => g.cells).filter(c => !c.none);
sh.lumas.forEach((m, i) => { if (m <= BLACK_MAX_LUMA) fail(`black frame: ${shot[i].label} (brightest luma ${m.toFixed(1)})`); });
fs.writeFileSync(path.join(OUT, `${NAME}.png`), sh.png);
fs.writeFileSync(path.join(OUT, `${NAME}-quarter.jpg`), sh.jpg);
console.log(`scene-strip: ${path.relative(ROOT, path.join(OUT, `${NAME}.png`))} (${(sh.png.length / 1048576).toFixed(1)} MB), ${NAME}-quarter.jpg, ${shot.length} frames in ${path.relative(ROOT, FRAMES_DIR)}/; `
  + `brightest luma ${Math.min(...sh.lumas).toFixed(0)}..${Math.max(...sh.lumas).toFixed(0)}; ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await chrome.close(); srv.close();
if (problems.length) console.error(`scene-strip: ${problems.length} problem(s), see above`);
process.exit(problems.length ? 1 : 0);
