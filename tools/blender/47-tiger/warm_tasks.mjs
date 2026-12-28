// 47 · the Blender jungle's warm-up, task by task (#691: the box's light rows found a warm task of 250-320 ms at 1080p).
//   node tools/blender/47-tiger/warm_tasks.mjs [--loads 10] [--angle metal|gl|swiftshader] [--over 20] [--chrome <path>]
//
// Loads 47 with ?jungle=glb as the box's 691.json variant g1 does (1920x1080, the default render scale), each load a
// fresh page, waits for the jungle's state, and prints per load its longest warm task and every step over --over ms
// (the files' own steps and the jungle's), then the longest of all loads and the steps that were ever the longest.
// --angle picks ANGLE's back end (the Mac's default is Metal; the box draws through OpenGL on its own GPU).
import { serveExperiments, launchChrome, DEFAULT_CHROME } from '../../headless-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const LOADS = Math.max(1, +opt('--loads', '10') || 10), OVER = +opt('--over', '20'), ANGLE = opt('--angle', undefined);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const Q = 's=47-tiger-leaves&capture=1&labels=0&seed=1&beatKnob=1&densityKnob=2&windKnob=3&rainKnob=4&jungle=glb&clock=metronome&audio=clock&bpm=120';
const STATE = `(() => { const j = window.__qa && window.__qa.tiger && window.__qa.tiger.jungle; if (!j) return null;
  const w = j.warm, steps = w ? Object.entries(w.files).flatMap(([f, s]) => s.steps.map((n, i) => [f + ' ' + n, s.stepMs[i]])).concat(w.steps.map((n, i) => ['jungle ' + n, w.stepMs[i]])) : [];
  return { state: j.state, error: j.error, ms: j.ms && Math.round(j.ms), longest: w && +w.longestMs.toFixed(1), tasks: w && w.tasks, steps }; })()`;

const srv = await serveExperiments();
const chrome = await launchChrome({ path: opt('--chrome', DEFAULT_CHROME), prefix: 'warm-tasks-', name: 'warm_tasks', ...(ANGLE ? { angle: ANGLE } : {}) });
const worst = [], loads = [], top = new Map();
try {
  for (let n = 1; n <= LOADS; n++) {
    const page = await chrome.openPage({ url: `${srv.base}/scene.html?${Q}`, width: 1920, height: 1080, domains: ['Runtime'] });
    let s = null;
    for (let i = 0; i < 300; i++) { s = await page.evaluate(STATE); if (s && s.state !== 'loading') break; await sleep(100); }
    await page.close();
    if (!s || s.state !== 'glb') { console.log(`load ${n}: ${s ? s.state + ' ' + (s.error || '') : 'no jungle'}`); continue; }
    const slow = s.steps.filter(x => x[1] > OVER).sort((a, b) => b[1] - a[1]), first = s.steps.reduce((a, b) => b[1] > a[1] ? b : a);
    worst.push(s.longest); loads.push(s.ms); top.set(first[0], (top.get(first[0]) || 0) + 1);
    console.log(`load ${n}: longest ${s.longest} ms (${first[0]}), ${s.tasks} tasks, ${s.ms} ms; over ${OVER} ms: ${slow.map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`);
  }
  worst.sort((a, b) => a - b); loads.sort((a, b) => a - b);
  console.log(`warm_tasks (angle ${ANGLE || 'default'}): ${worst.length} loads, the longest task ${worst[0]} to ${worst[worst.length - 1]} ms, median ${worst[worst.length >> 1]}; the load ${loads[0]} to ${loads[loads.length - 1]} ms, median ${loads[loads.length >> 1]}; the longest step: ${[...top].map(([k, v]) => `${k} ${v}x`).join(', ')}`);
} finally { await chrome.close(); srv.close(); }
