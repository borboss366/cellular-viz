#!/usr/bin/env node
// tools/play-hint-check.mjs: the click test of scene.html's "▶ Play starts the clock" line (#583,
// experiments/scene-play-hint.js), in this tool's own muted headless Chrome over this checkout's experiments/
// (tools/headless-lib.mjs: never the show's port, never ?muted=1, Chrome closed on every exit path; the server too).
//
//   node tools/play-hint-check.mjs [--port 8796] [--chrome <path>]
//
// Pages, each in a 1280x800 window, scene.html?s=13-flow-lab&recipe=vortex&clock=metronome (the issue's address):
//   stopped   after the host is up: the line is shown and the button reads ▶ Play
//   play      a real mouse click on #play (Input.dispatchMouseEvent at its centre): the clock runs, the line is gone,
//             the canvas's rect is the same as before the click
//   stop      a second click: the clock stops, the line is back
//   capture   the same address with &capture=1: the line's visibility sampled every 20 ms from before the page's
//             own scripts until 3 s after the host is up; never shown (and panic.js has pressed Play)
//   failed    scene.html?s=99-no-such-scene: bootHost's fail path; the line never shown
// Prints every number it checks; exit 0 when all hold, 1 when one does not, 2 on bad arguments.
import { serveExperiments, launchChrome, checkPort, DEFAULT_CHROME } from './headless-lib.mjs';

const USAGE = 'usage: node tools/play-hint-check.mjs [--port 8796] [--chrome <path>]';
let port = 8796, chromePath = DEFAULT_CHROME;
try {
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--port') port = checkPort(a[++i]);
    else if (a[i] === '--chrome' && a[i + 1]) chromePath = a[++i];
    else throw new Error(`unknown argument ${a[i]}`);
  }
} catch (e) { console.error(`play-hint-check: ${e.message}\n${USAGE}`); process.exit(2); }

const W = 1280, H = 800, SCENE = 's=13-flow-lab&recipe=vortex&clock=metronome';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// from before the page's own scripts: every 20 ms, whether the line is on screen
const INIT = `window.__hintSamples = { n: 0, shown: 0 };
setInterval(() => { const h = document.getElementById('playHint'); window.__hintSamples.n++;
  if (h && !h.hidden && h.getBoundingClientRect().height > 0) window.__hintSamples.shown++; }, 20);`;
const STATE = `(() => { const h = document.getElementById('playHint'), r = h ? h.getBoundingClientRect() : null, c = document.getElementById('c').getBoundingClientRect(),
  p = document.getElementById('play'), pr = p.getBoundingClientRect();
  return { shown: !!(h && !h.hidden && r.height > 0), hintHeight: r ? Math.round(r.height) : null, play: p.textContent,
    playAt: [pr.x + pr.width / 2, pr.y + pr.height / 2], playing: !!(window.__qa && __qa.clock && __qa.clock.playing),
    canvas: [c.x, c.y, c.width, c.height].map(Math.round).join(','), samples: window.__hintSamples,
    captureHidden: document.querySelectorAll('.captureHidden').length, errors: [].concat((window.__qa && __qa.errors) || []).length }; })()`;
const UP = `!!(document.readyState === 'complete' && window.__qa && (window.__qa.clock || (window.__qa.errors && window.__qa.errors.length)))`;

const results = [];
const check = (what, ok, detail) => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${detail}`); };

const srv = await serveExperiments({ port });
process.on('exit', () => srv.close());
const chrome = await launchChrome({ path: chromePath, prefix: 'play-hint-', name: 'play-hint-check' });

async function open(query) {
  const page = await chrome.openPage({ url: `${srv.base}/scene.html?${query}`, width: W, height: H, init: INIT });
  let up = false;
  for (let i = 0; i < 150 && !up; i++) { up = await page.evaluate(UP).catch(() => false); if (!up) await sleep(100); }
  if (!up) throw new Error(`scene.html?${query}: the host did not come up in 15 s`);
  await sleep(500);   // the line is wired once bootHost's promise settles
  return page;
}
async function click(page, [x, y]) {
  for (const type of ['mousePressed', 'mouseReleased'])
    await chrome.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, page.sessionId);
  await sleep(500);
}

let code = 0;
try {
  console.log(`play-hint-check: ${srv.base}/scene.html?${SCENE}, ${W}x${H}`);
  const page = await open(SCENE);
  const a = await page.evaluate(STATE);
  check('stopped', a.shown && !a.playing && a.play === '▶ Play', `line shown ${a.shown}, height ${a.hintHeight} px, clock playing ${a.playing}, button "${a.play}", canvas ${a.canvas}, __qa.errors ${a.errors}`);
  await click(page, a.playAt);
  const b = await page.evaluate(STATE);
  check('play', !b.shown && b.playing && b.canvas === a.canvas, `line shown ${b.shown}, clock playing ${b.playing}, button "${b.play}", canvas ${b.canvas} (before the click ${a.canvas})`);
  await click(page, b.playAt);
  const c = await page.evaluate(STATE);
  check('stop', c.shown && !c.playing, `line shown ${c.shown}, clock playing ${c.playing}, button "${c.play}"`);
  await page.close();

  const cap = await open(`${SCENE}&capture=1`);
  await sleep(3000);
  const d = await cap.evaluate(STATE);
  check('capture', d.samples.shown === 0 && d.samples.n > 0 && d.playing, `line shown in ${d.samples.shown} of ${d.samples.n} samples (every 20 ms from load), clock playing ${d.playing}, button "${d.play}", captureHidden ${d.captureHidden}, canvas ${d.canvas}, __qa.errors ${d.errors}`);
  await cap.close();

  const bad = await open('s=99-no-such-scene');
  const e = await bad.evaluate(STATE);
  check('failed', e.samples.shown === 0 && e.errors > 0, `line shown in ${e.samples.shown} of ${e.samples.n} samples, __qa.errors ${e.errors}`);
  await bad.close();
} catch (err) {
  console.error(`play-hint-check: ${err.message}`);
  code = 1;
}
await chrome.close();
srv.close();
const failed = results.filter(x => !x).length;
console.log(`play-hint-check: ${results.length - failed} of ${results.length} held`);
process.exit(code || (failed ? 1 : 0));
