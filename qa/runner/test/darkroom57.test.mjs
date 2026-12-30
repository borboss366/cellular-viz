// 57 The Darkroom (#515; its scene page in docs/scenes): the brief's rules for the finished picture, checked.
//   1. its place: uncropped, its own shape, at most 60 % of the height, in the frame (M.printRect), for every made
//      picture and for extreme shapes
//   2. its life: while it holds, lock is exactly 1 and the swirl exactly 0 (no displacement), on any beat, at any hold
//      length; lock reaches 1 on the downbeat that starts the hold; the leaving starts from the held picture
//   3. never the same picture twice in a row, with any skips of the next action; the drops land beside the print, never
//      on it; a change of the hold takes effect at the next turn, never cutting a picture
//   4. the shaders: the hold branch draws the picture where it lies, scaled only by the peak light; no pow(x, 2.0), no
//      smoothstep with reversed number ends; the scene reads only the Photo Factory's list
//   5. in a browser (headless Chrome of the test's own, muted; skipped without Chrome; stepped time): two frames of one
//      hold, 1.5 s apart while the tray moves, have the same pixels over the print, and the test card's bars come out as sent,
//      scaled by the peak light; the made clip plays in its hold and arrives again on its first frame (?only=clip)
//   node --test qa/runner/test/darkroom57.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as M from '../../../experiments/57-darkroom-math.mjs';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';
import { STEPPER } from './flow-lab-proof-lib.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SRC = fs.readFileSync(path.join(REPO, 'experiments/57-darkroom.mjs'), 'utf8');
const LIST = JSON.parse(fs.readFileSync(path.join(REPO, 'experiments/assets/photo-factory/list.json'), 'utf8'));
const CHROME_LIMIT_MS = 120e3;

test('darkroom 57: the print is uncropped, its own shape, at most 60 % of the height, inside the frame', () => {
  const shapes = [...LIST.items.map(i => [i.w, i.h]), [10, 1000], [1000, 10], [1, 1], [4000, 3000], [NaN, 5]];
  for (const [fw, fh] of [[1920, 1080], [960, 540], [1080, 1920], [1000, 1000]]) for (const [w, h] of shapes) {
    const r = M.printRect(w, h, fw, fh), tag = `${w}x${h} in ${fw}x${fh}`;
    assert.ok(r.h <= M.MAX_HEIGHT + 1e-12 && r.h > 0, `${tag}: height ${r.h}`);
    assert.ok(r.x >= 0 && r.x + r.w <= 1 + 1e-12 && r.y >= 0 && r.y + r.h <= 1 + 1e-12, `${tag}: inside the frame ${JSON.stringify(r)}`);
    if (Number.isFinite(w)) assert.ok(Math.abs((r.w * fw) / (r.h * fh) - w / h) < 1e-9, `${tag}: its own shape`);
    assert.ok(Math.abs(r.x + r.w / 2 - 0.5) < 1e-12, `${tag}: centred across`);
    assert.ok(r.y >= 0.08, `${tag}: room for the line under it`);
  }
});

test('darkroom 57: while it holds, lock 1 and swirl 0 exactly on every beat; lock lands on the hold\'s downbeat; leaving starts from the held picture', () => {
  for (const hold of [4, 6, 8]) for (const bpb of [3, 4]) {
    const len = (M.ARRIVE_BARS + hold + M.LEAVE_BARS) * bpb;
    let holds = 0;
    for (let b = -2 * len; b < 3 * len; b += 1 / 30) {
      const t = M.timeline(b, { bpb, hold });
      assert.ok(t.lock >= 0 && t.lock <= 1 && t.swirl >= 0 && t.swirl <= 1, `${b}: in range`);
      if (t.phase === M.PHASE.hold) { holds++; assert.equal(t.lock, 1); assert.equal(t.swirl, 0); assert.equal(t.leave, 0); }
    }
    assert.ok(holds > 0);
    const start = M.ARRIVE_BARS * bpb, end = start + hold * bpb;
    assert.equal(M.timeline(start, { bpb, hold }).phase, M.PHASE.hold, 'the hold starts on its downbeat');
    assert.ok(M.timeline(start - 1e-6, { bpb, hold }).lock > 0.999999, 'lock all but 1 just before');
    assert.equal(M.timeline(end, { bpb, hold }).phase, M.PHASE.leave);
    assert.equal(M.timeline(end, { bpb, hold }).swirl, 0, 'the leaving starts with no swirl');
    assert.equal(M.timeline(end, { bpb, hold }).lock, 1, 'and the picture whole');
    assert.equal(M.timeline(start - bpb - 1e-6, { bpb, hold }).lock, 0, 'threads only before the lock bar');
  }
  assert.equal(M.holdBars(undefined), 4, 'the brief: 4 bars at the default');
  assert.equal(M.holdBars(0), 4); assert.equal(M.holdBars(1), 8);
});

test('darkroom 57: never the same picture twice in a row; the drops land beside the print, never on it', () => {
  for (const count of [2, 3, 7]) for (let n = -20; n < 40; n++) assert.notEqual(M.itemAt(n, count), M.itemAt(n + 1, count));
  assert.equal(M.itemAt(5, 0), -1);
  for (const it of LIST.items) {
    const r = M.printRect(it.w, it.h, 1920, 1080);
    for (let k = 0; k < 400; k++) {
      const d = M.dropAt(k, 1, r);
      assert.ok(d.x > 0 && d.x < 1 && d.y > 0 && d.y < 1, `${it.id} drop ${k}: in the frame`);
      const inside = d.x >= r.x - M.DROP_MARGIN && d.x <= r.x + r.w + M.DROP_MARGIN && d.y >= r.y - M.DROP_MARGIN && d.y <= r.y + r.h + M.DROP_MARGIN;
      assert.ok(!inside, `${it.id} drop ${k} (${d.x}, ${d.y}) is not on the print`);
    }
  }
});

test('darkroom 57: the next action never brings the picture just shown back; the one due next is the one loaded', () => {
  for (const count of [2, 3, 7]) for (let skips = 0; skips < 12; skips++) {
    let offset = 0, prev = -1, idx = -1;
    for (let n = 0; n < 40; n++) {
      if (n === 5) offset += skips;                                   // presses during turn 4, applied at turn 5
      const p = M.pickItem(n, offset, count, prev); offset = p.offset;
      assert.notEqual(p.idx, prev, `count ${count}, ${skips} skips, turn ${n}`);
      assert.ok(p.idx >= 0 && p.idx < count);
      prev = idx = p.idx;
    }
  }
  assert.deepEqual(M.pickItem(3, 0, 0, -1), { idx: -1, offset: 0 });
  assert.equal(M.pickItem(3, 0, 1, 0).idx, 0, 'one item: it, every turn');
});

test('darkroom 57: a change of the hold takes effect at the next turn; the held picture is never cut', () => {
  for (const bpb of [3, 4]) {
    let keep = null, prev = null, changedAt = null;
    for (let b = 0; b < 120; b += 1 / 30) {
      const hold = b < 13 ? 4 : 8, r = M.turnAt(keep, b, { bpb, hold }); keep = r.keep;
      if (prev && prev.phase === M.PHASE.hold && r.tl.n === prev.n) assert.notEqual(r.tl.phase, M.PHASE.arrive, `${b}: not back to arriving`);
      if (prev && r.tl.n === prev.n) assert.ok(r.tl.u >= prev.u - 1e-9, `${b}: a turn runs forward`);
      if (prev && r.tl.n !== prev.n) { assert.equal(r.tl.n, prev.n + 1, `${b}: one turn after another`); assert.equal(prev.phase, M.PHASE.leave, `${b}: a turn ends after leaving`); }
      if (hold === 8 && changedAt === null) changedAt = r.tl.n;
      if (b >= 13 && r.tl.n > changedAt) assert.equal(keep.hold, 8, `${b}: the new hold from the next turn`);
      if (r.tl.n === 0) assert.equal(keep.hold, 4, `${b}: turn 0 keeps its hold`);
      prev = r.tl;
    }
  }
  // unchanged, it is the timeline itself; a jump of the clock starts again from the beats
  let keep = null;
  for (let b = 0; b < 300; b += 0.37) { const r = M.turnAt(keep, b, { hold: 4 }); keep = r.keep; const t = M.timeline(b, { hold: 4 }); assert.equal(r.tl.n, t.n); assert.equal(r.tl.phase, t.phase); assert.ok(Math.abs(r.tl.lock - t.lock) < 1e-9); }
  const j = M.turnAt(keep, 1000, { hold: 8 }); assert.equal(j.tl.n, M.timeline(1000, { hold: 8 }).n);
  const back = M.turnAt(j.keep, 12, { hold: 8 }); assert.equal(back.tl.n, M.timeline(12, { hold: 8 }).n);
});

test('darkroom 57: the threads never jump at a turn: they fade out into the pigment by the leave\'s end and grow from 0 in the next arrival', () => {
  for (const hold of [4, 8]) {
    let prev = null;
    for (let b = 0; b < 4 * (M.ARRIVE_BARS + hold + M.LEAVE_BARS) * 4; b += 1 / 30) {
      const tl = M.timeline(b, { hold }), th = M.threadsOf(tl);
      assert.ok(th >= 0 && th <= 1);
      if (prev !== null) assert.ok(Math.abs(th - prev) < 0.06, `beat ${b.toFixed(3)}: ${prev} -> ${th}`);
      prev = th;
    }
  }
  assert.equal(M.threadsOf({ phase: M.PHASE.leave, leave: 1 }), 0);
  assert.equal(M.threadsOf({ phase: M.PHASE.arrive, arrive: 0 }), 0);
  assert.match(SRC, /\* 0\.95 \* uThreads;/, 'the final pass multiplies the threads in');
  assert.match(SRC, /uThreads: tv\.threads,/); assert.match(SRC, /const tv = M\.viewOf\(tl, late\.lock\);/);
});

test('darkroom 57: a picture late for its hold arrives as threads over two beats, never at full light in one frame', () => {
  const H = M.PHASE.hold, L = M.PHASE.leave, A = M.PHASE.arrive;
  // ready in time: the timeline's own
  let r = M.lateEntry(null, { n: 0, phase: A, ready: true, beats: 1 }); r = M.lateEntry(r.keep, { n: 0, phase: H, ready: true, beats: 12 });
  assert.deepEqual([r.show, r.lock], [true, null]);
  // not ready on the hold's first frame: out, then from the beat it is ready, lock 0 to 1 over LATE_BEATS
  r = M.lateEntry(null, { n: 1, phase: H, ready: false, beats: 44 }); assert.deepEqual([r.show, r.lock], [false, 0]);
  r = M.lateEntry(r.keep, { n: 1, phase: H, ready: true, beats: 45 }); assert.deepEqual([r.show, r.lock], [true, 0]);
  let k = r.keep, prev = 0;
  for (let b = 45; b <= 45 + M.LATE_BEATS + 1; b += 1 / 30) { const x = M.lateEntry(k, { n: 1, phase: H, ready: true, beats: b }); k = x.keep; assert.ok(x.lock >= prev - 1e-12 && x.lock - prev < 0.05, `${b}: a gradual lock`); prev = x.lock; }
  assert.equal(prev, 1);
  // still not ready when the leave starts: it stays out for the turn; the next turn starts afresh
  r = M.lateEntry(null, { n: 2, phase: H, ready: false, beats: 76 }); r = M.lateEntry(r.keep, { n: 2, phase: L, ready: true, beats: 92 });
  assert.equal(r.show, false);
  r = M.lateEntry(r.keep, { n: 3, phase: A, ready: true, beats: 96 }); assert.deepEqual([r.show, r.lock], [true, null]);
  assert.match(SRC, /const hold = has && tl\.phase === M\.PHASE\.hold && tv\.lock >= 1 \? 1 : 0;/, 'exact only once locked');
});

test('darkroom 57: the late path, frame by frame: ready at any point of a turn, its lock, threads and line never jump (review 4 of #725)', () => {
  const bpb = 4, hold = 4, len = (M.ARRIVE_BARS + hold + M.LEAVE_BARS) * bpb, dt = 1 / 30;
  // the turn's first frame without the picture; ready from readyAt (beats into the turn) on
  for (let readyAt = 0.5; readyAt < len; readyAt += 0.25) {
    let keep = null, prev = null, held = false;
    for (let u = 0; u < len - 1e-9; u += dt) {
      const tl = M.timeline(len + u, { bpb, hold }), r = M.lateEntry(keep, { n: tl.n, phase: tl.phase, ready: u >= readyAt, beats: len + u }); keep = r.keep;
      const v = r.show ? M.viewOf(tl, r.lock) : { lock: 0, threads: 0, caption: 0 };
      if (prev) for (const k of ['lock', 'threads', 'caption']) assert.ok(v[k] - prev[k] < 0.08, `ready at ${readyAt}, beat ${u.toFixed(3)} (${tl.phase}): ${k} ${prev[k]} -> ${v[k]}`);
      if (r.show && tl.phase === M.PHASE.hold && v.lock >= 1) held = true;
      prev = v;
    }
    // ready by two beats before the hold ends: it holds as sent before the leave
    if (readyAt < M.ARRIVE_BARS * bpb + hold * bpb - M.LATE_BEATS - 0.1) assert.ok(held, `ready at ${readyAt}: it held`);
  }
  // ready in time (on the turn's first frame): the timeline's own
  const tl = M.timeline(12, { hold: 4 }), r = M.lateEntry(null, { n: tl.n, phase: tl.phase, ready: true, beats: 12 });
  assert.equal(r.lock, null); assert.deepEqual(M.viewOf(tl, r.lock), { ...tl, threads: 1 });
});

test('darkroom 57: the shaders: the hold draws the picture where it lies, only scaled by the peak light; GLSL rules; the list is the only source', () => {
  assert.ok(M.PEAK > 0.5 && M.PEAK < 0.95, 'a peak light limit below white');
  // the hold branch: pic() at the pixel's own place in the print, times uPeak (and the slot's opacity), returned at once
  assert.match(SRC, /if \(uHas > 0\.5 && uHold > 0\.5 && inRect\(vUv, uRect\)\) \{ o = vec4\(pic\(\(vUv - uRect\.xy\) \/ uRect\.zw\) \* uPeak \* uOpacity, 1\.0\); return; \}/);
  assert.match(SRC, /vec3 pic\(vec2 pu\) \{ return textureGrad\(uPic, vec2\(pu\.x, 1\.0 - pu\.y\), gX, gY\)\.rgb; \}/);
  assert.doesNotMatch(SRC, /pow\([^()]*,\s*2\.0?\)/, 'no pow(x, 2.0): square with sq()');
  for (const m of SRC.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)) assert.ok(+m[1] < +m[2], `smoothstep(${m[1]}, ${m[2]}, …) has its ends reversed`);
  assert.doesNotMatch(SRC, /Math\.random|Date\.now/, 'seeded and on the clock');
  assert.match(SRC, /new URL\('\.\/assets\/photo-factory\/list\.json', import\.meta\.url\)/);
  assert.match(SRC, /import \{ loadList, KIND \} from '\.\/photo-factory-list\.mjs'/);
  assert.doesNotMatch(SRC, /cv-shows/);
  assert.doesNotMatch(SRC, /innerHTML|insertAdjacentHTML/, 'the line is drawn as text, never as HTML');
});

test('darkroom 57: the module: its HOST passes the host\'s check; the ranges and actions', async () => {
  const mod = await import('../../../experiments/57-darkroom.mjs');
  const { checkAdapter } = await import('../../../experiments/host/adapters.js');
  assert.equal(checkAdapter(mod.HOST), null);
  assert.deepEqual(mod.MACROS.map(m => m.name), ['hold', 'wild', 'drops', 'light', 'intensity']);
  assert.equal(mod.MACROS.find(m => m.name === 'hold').default, 0, 'hold at 4 bars by default');
  assert.deepEqual(mod.TRIGGERS.map(t => t.name), ['drop', 'next']);
  assert.deepEqual(mod.HOST.detail.find(d => d[0] === 'only'), ['only', ''], '?only=<id>: one item, every turn; none without it');
  // the host's reading of it (review 2 of #725: ['only', 'text'] made 'text' the default)
  const { readOptions } = await import('../../../experiments/host/options.js');
  assert.equal(readOptions('', { MACROS: mod.MACROS, adapter: mod.HOST }).params.only, '');
  assert.equal(readOptions('?only=bright', { MACROS: mod.MACROS, adapter: mod.HOST }).params.only, 'bright');
  assert.match(SRC, /if \(land\(200000 \+ st\.eRise, Math\.min\(M\.BEAT\.G_MAX, g\) \* \(1 - w\)\)\) st\.energyN\+\+/, 'the beat knob scales the energy drops; only a drop that landed counts');
  assert.match(SRC, /max\(uRect\.zw, vec2\(1e-4\)\)/); assert.match(SRC, /max\(uCapRect\.zw, vec2\(1e-4\)\)/);
  assert.match(SRC, /energy && energy\.kick/, 'below the beat\'s confidence, the energy envelope');
  assert.match(mod.LIST_URL, /\/experiments\/assets\/photo-factory\/list\.json$/);
});

// ---- in a browser
function readPng(buf) {
  let i = 8, w = 0, h = 0, ch = 4; const idat = [];
  while (i < buf.length) {
    const len = buf.readUInt32BE(i), type = buf.toString('latin1', i + 4, i + 8), d = buf.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ch = d[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') idat.push(d);
    i += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = w * ch, px = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], src = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)), o = y * row;
    for (let x = 0; x < row; x++) {
      const a = x >= ch ? px[o + x - ch] : 0, up = y ? px[o - row + x] : 0, c = x >= ch && y ? px[o - row + x - ch] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      px[o + x] = (src[x] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f]) & 255;
    }
  }
  return { w, h, ch, px };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hasChrome = fs.existsSync(DEFAULT_CHROME);
test('darkroom 57: in a browser, two frames of one hold have the same pixels over the print, and the card\'s bars come out as sent × the peak light', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async () => {
  const srv = await serveExperiments({ port: 0 });
  let chrome = null;
  try {
    chrome = await launchChrome({ prefix: 'darkroom57-', name: 'darkroom57.test.mjs', limitMs: CHROME_LIMIT_MS });
    // stepped time (headless Chrome here starts no audio clock): from bar 2, the test card's lock bar, into its hold
    // (bars 3-6); the picture loads in real time, so each step waits a little
    const W = 1280, H = 720;
    const page = await chrome.openPage({ url: `${srv.base}/scene.html?s=57-darkroom&capture=1&seed=1&bpm=120&startBar=2`, width: W, height: H, init: STEPPER });
    const read = () => page.evaluate('JSON.stringify((window.__qa && window.__qa.darkroom) || null)').then(JSON.parse).catch(e => { if (chrome.failed) throw chrome.failed; return null; });
    const step = async (n = 1, ms = 16) => { for (let i = 0; i < n; i++) { await page.evaluate('window.__flowStep && (__flowStep.advance(), __flowStep.frame())'); if (ms) await sleep(ms); } };
    let q = null;
    for (let i = 0; i < 400 && !(q && q.exact && q.item === 'colour-card'); i++) { await step(1, 25); q = await read(); }
    assert.ok(q && q.exact && q.item === 'colour-card', `the test card holds (${JSON.stringify(q && { item: q.item, phase: q.phase, list: q.list })})`);
    const shot = async () => { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.sessionId); return readPng(Buffer.from(data, 'base64')); };
    const a = await shot(), qa = await read();
    await step(90, 0);
    const b = await shot(), qb = await read();
    assert.ok(qa.exact && qb.exact && qa.item === qb.item && qa.n === qb.n, `both frames in the same hold (${qa.beats} and ${qb.beats})`);
    // the print's pixels in the screenshot (uv y up; one pixel in from each edge for the scaled canvas)
    const r = qa.rect, x0 = Math.ceil(r.x * a.w) + 1, x1 = Math.floor((r.x + r.w) * a.w) - 1, y0 = Math.ceil((1 - r.y - r.h) * a.h) + 1, y1 = Math.floor((1 - r.y) * a.h) - 1;
    let diff = 0, outside = 0;
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const i = (y * a.w + x) * a.ch, d = Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]);
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) diff += d; else outside += d > 6 ? 1 : 0;
    }
    assert.equal(diff, 0, 'the print does not change while it holds');
    assert.ok(outside > 500, `the tray moved meanwhile (${outside} pixels changed outside the print)`);
    // the bars: the card's top two thirds, seven bars; each one's middle against its colour × the peak
    const bars = [[192, 192, 192], [192, 192, 0], [0, 192, 192], [0, 192, 0], [192, 0, 192], [192, 0, 0], [0, 0, 192]];
    bars.forEach((c, k) => {
      const x = Math.round(x0 + (x1 - x0) * (k + 0.5) / 7), y = Math.round(y0 + (y1 - y0) * 0.33), i = (y * a.w + x) * a.ch;
      const got = [a.px[i], a.px[i + 1], a.px[i + 2]], want = c.map(v => v * M.PEAK);
      got.forEach((g, j) => assert.ok(Math.abs(g - want[j]) <= 3, `bar ${k}: ${got} against ${want.map(v => v.toFixed(1))}`));
    });
    await page.close();
  } finally {
    try { if (chrome) await chrome.close(); } finally { srv.close(); }
  }
});

test('darkroom 57: in a browser, ?only=clip: the made clip plays in its hold, clear, and the next turn arrives on its first frame', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async () => {
  const srv = await serveExperiments({ port: 0 });
  let chrome = null;
  try {
    chrome = await launchChrome({ prefix: 'darkroom57v-', name: 'darkroom57.test.mjs', limitMs: CHROME_LIMIT_MS });
    // stepped time (headless Chrome here starts no audio clock; the beats then run from the page's start, 60 frames a
    // second as stepped). Turn 0 holds bars 3-6 (8 s at 120 bpm): from bar 5, two bars of it, then the leave and turn 1.
    // The video plays in real time, so each step waits about a frame.
    const page = await chrome.openPage({ url: `${srv.base}/scene.html?s=57-darkroom&capture=1&seed=1&bpm=120&startBar=5&only=clip`, width: 960, height: 540, init: STEPPER });
    const read = () => page.evaluate('JSON.stringify((window.__qa && window.__qa.darkroom) || null)').then(JSON.parse).catch(e => { if (chrome.failed) throw chrome.failed; return null; });
    const step = async (n = 1, ms = 16) => { for (let i = 0; i < n; i++) { await page.evaluate('window.__flowStep && (__flowStep.advance(), __flowStep.frame())'); if (ms) await sleep(ms); } };
    let q = null;
    for (let i = 0; i < 400 && !(q && q.exact && q.kind === 'video'); i++) { await step(1, 25); q = await read(); }
    assert.ok(q && q.exact && q.kind === 'video' && q.items === 1, `the clip alone, in its hold (${JSON.stringify(q && { item: q.item, phase: q.phase, items: q.items })})`);
    const shot = async () => { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.sessionId); return readPng(Buffer.from(data, 'base64')); };
    await step(20);
    const a = await shot(); await step(60); const b = await shot(), qb = await read();
    assert.ok(qb.exact && qb.kind === 'video' && qb.turn === q.turn, `still the same hold (${qb.beats})`);
    const r = q.rect, x0 = Math.ceil(r.x * a.w) + 1, x1 = Math.floor((r.x + r.w) * a.w) - 1, y0 = Math.ceil((1 - r.y - r.h) * a.h) + 1, y1 = Math.floor((1 - r.y) * a.h) - 1;
    let changed = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = (y * a.w + x) * a.ch; if (Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]) > 30) changed++; }
    assert.ok(changed > 200, `the clip moved over the print (${changed} pixels changed)`);
    assert.ok(qb.played > 0.5, `it played (${qb.played} s)`);
    // the next turn: the same clip again (the only item), arriving on its first frame
    let n = null;
    for (let i = 0; i < 900 && !(n && n.turn === q.turn + 1 && n.phase === 'arrive' && n.videoAt === 0); i++) { await step(1, 4); n = await read(); }
    assert.ok(n && n.turn === q.turn + 1 && n.phase === 'arrive', `the next turn arrives (${JSON.stringify(n && { turn: n.turn, phase: n.phase, beats: n.beats })})`);
    assert.equal(n.videoAt, 0, 'on the clip\'s first frame');
    await page.close();
  } finally {
    try { if (chrome) await chrome.close(); } finally { srv.close(); }
  }
});
