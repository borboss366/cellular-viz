// tools/lenia-ab.mjs: 06 Lenia Effects' backbeat hold, today's picture against the held one on the same frame
// (docs/done/CELLULAR_VIZ_BRIEF_LENIA_RISE.md, stage 2; #590). The scene module is served patched, in memory (nothing on disk
// changes): every frame is drawn a second time with the hold skipped (uAB = 1, which leaves today's lines as they are),
// both are read back, and the page compares them on the gate's luminance (sRGB decoded, Rec. 709, as
// qa/check-shared.mjs): pixels that differ, the frame mean, the 91 10° windows (160×120 at step 40 on the stage's
// 640×360) and each one's rise in 100 ms, as the gate counts it. Math.random is seeded (Lenia has no seed of its own).
//
//   node tools/lenia-ab.mjs [--secs 60] [--port 8799] [--query 'kick=x.......x.......&snare=....x.......x...']
//                           [--label four] [--stills] [--chrome <path>]
// Prints the rows below (A = today's path, B = the hold). --stills writes, to out/lenia-ab/<label>/, the frame of
// today's worst rise drawn both ways (still-before.png, still-after.png), a frame 300 ms later in the held tail
// (tail-before.png, tail-after.png), and the 1.5 s around the worst as 192² frames
// (clip/a###.png, clip/b###.png; ffmpeg makes the quarter-speed clip from them, the command is printed).
// The query is the shared gate's for this scene (qa/runner/shared.mjs, Lenia Effects' variant: beat strength 1,
// lights on), plus --query. A 10 s warm-up, then --secs recorded.
import fs from 'node:fs';
import path from 'node:path';
import { serveExperiments, launchChrome, ROOT, EXP } from './headless-lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const SECS = +arg('secs', 60), PORT = arg('port', 8799), EXTRA = arg('query', ''), LABEL = arg('label', EXTRA ? 'custom' : 'four'), STILLS = !!arg('stills', false);
const OUT = path.join(ROOT, 'out', 'lenia-ab', LABEL);
const BASE_QUERY = 'capture=1&beatKnob=1&s=06-lenia-effects&lights=1&map=';

// ---------- the patch: an exact replacement each, or the tool stops (the scene changed under it) ----------
export function patchScene(src) {
  let s = src;
  const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('lenia-ab: the scene changed, not found once: ' + a.slice(0, 80)); s = s.replace(a, b); };
  rep('uniform float uBloomBase;', 'uniform float uBloomBase;\nuniform int uAB;   // [lenia-ab] 1: the hold skipped (today\'s path)');
  rep('  if (uBackbeat > 0.0 && uSnare > 0.0 && uBloom > uBloomBase)\n', '  if (uAB == 0 && uBackbeat > 0.0 && uSnare > 0.0 && uBloom > uBloomBase)\n');
  rep(`    gl.uniform3f(drawProg.u.uSpotCol, spot.col[0], spot.col[1], spot.col[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
`, `    gl.uniform3f(drawProg.u.uSpotCol, spot.col[0], spot.col[1], spot.col[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    abFrame(fbNext, { now, kick: L.kick, snare: L.snare, w: bbW, hits: (due && due.length ? due : []).map(h => h.lane).join('+') });   // [lenia-ab]
`);
  rep('  function frame({ now, clock, audio: audioIn }) {', `${PAGE_SIDE}\n  function frame({ now, clock, audio: audioIn }) {`);
  return s;
}

// the page side, inside createScene (gl, canvas, targets, cur, drawProg in scope)
const PAGE_SIDE = String.raw`  // [lenia-ab] the harness
  const AB = window.__ab = { frames: [], stills: null, clip: [], worst: -1 };
  let abFbo = null, abW = 0, abH = 0, pxA = null, pxB = null;
  const LUT = new Float32Array(256).map((_, i) => { const c = i / 255; return c >= 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; });
  const S = 256, NX = 13, NY = 7, hist = [], ww = Math.round(S / 4), wh = Math.round(S / 3);   // L on S×S; the gate's 91 windows
  const LA = new Float32Array(S * S), LB = new Float32Array(S * S);
  function lumOf(px, out) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (Math.floor((y + 0.5) * abH / S) * abW + Math.floor((x + 0.5) * abW / S)) * 4;
      out[y * S + x] = 0.2126 * LUT[px[i]] + 0.7152 * LUT[px[i + 1]] + 0.0722 * LUT[px[i + 2]];
    }
  }
  function winMeans(Lm) {
    const I = new Float64Array((S + 1) * (S + 1));
    for (let y = 0; y < S; y++) { let r = 0; for (let x = 0; x < S; x++) { r += Lm[y * S + x]; I[(y + 1) * (S + 1) + x + 1] = I[y * (S + 1) + x + 1] + r; } }
    const m = new Float32Array(NX * NY);
    for (let wy = 0; wy < NY; wy++) for (let wx = 0; wx < NX; wx++) {
      const x0 = Math.round(wx * S / 16), y0 = Math.round(wy * S / 9), x1 = x0 + ww, y1 = y0 + wh;
      m[wy * NX + wx] = (I[y1 * (S + 1) + x1] - I[y0 * (S + 1) + x1] - I[y1 * (S + 1) + x0] + I[y0 * (S + 1) + x0]) / (ww * wh);
    }
    return m;
  }
  const small = px => { const o = new Uint8Array(192 * 192 * 3); for (let y = 0; y < 192; y++) for (let x = 0; x < 192; x++) {
    const i = ((abH - 1 - Math.floor((y + 0.5) * abH / 192)) * abW + Math.floor((x + 0.5) * abW / 192)) * 4, k = (y * 192 + x) * 3; o[k] = px[i]; o[k + 1] = px[i + 1]; o[k + 2] = px[i + 2]; } return o; };
  function abFrame(fbB, info) {
    const w = canvas.width, h = canvas.height;
    if (!abFbo || abW !== w || abH !== h) {
      abW = w; abH = h; const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      abFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, abFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      pxA = new Uint8Array(w * h * 4); pxB = new Uint8Array(w * h * 4);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, abFbo);
    gl.uniform1i(drawProg.u.uAB, 1); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.uniform1i(drawProg.u.uAB, 0);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pxA);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbB.fbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pxB);
    let nd = 0;
    for (let i = 0; i < pxA.length; i += 4) if (pxA[i] !== pxB[i] || pxA[i + 1] !== pxB[i + 1] || pxA[i + 2] !== pxB[i + 2]) nd++;
    lumOf(pxA, LA); lumOf(pxB, LB);
    let fa = 0, fb = 0; for (let i = 0; i < S * S; i++) { fa += LA[i]; fb += LB[i]; } fa /= S * S; fb /= S * S;
    const mA = winMeans(LA), mB = winMeans(LB);
    hist.push([info.now, mA, mB]); while (hist.length && hist[0][0] < info.now - 100) hist.shift();
    let rA = 0, rB = 0, wA = 0, wB = 0, dW = 0;
    for (let k = 0; k < mA.length; k++) {
      let loA = mA[k], loB = mB[k]; for (const [, a, b] of hist) { if (a[k] < loA) loA = a[k]; if (b[k] < loB) loB = b[k]; }
      rA = Math.max(rA, mA[k] - loA); rB = Math.max(rB, mB[k] - loB);
      wA = Math.max(wA, mA[k]); wB = Math.max(wB, mB[k]); dW = Math.max(dW, Math.abs(mA[k] - mB[k]));
    }
    AB.frames.push([info.now, info.kick, info.snare, info.w, info.hits, nd, fa, fb, rA, rB, wA, wB, dW]);
    AB.clip.push([info.now, small(pxA), small(pxB)]); if (AB.clip.length > 90) AB.clip.shift();
    if (rA > AB.worst && info.now > 12000) { AB.worst = rA; AB.worstAt = info.now; AB.keep = 30; AB.stills = { w, h, a: pxA.slice(), b: pxB.slice() }; AB.snap = null; AB.tail = null; }
    // the held tail's still: the first frame 300 ms after today's worst rise, both ways (if the hold is still on)
    if (AB.worstAt && !AB.tail && info.now >= AB.worstAt + 300) AB.tail = { now: info.now, on: info.w, w, h, a: pxA.slice(), b: pxB.slice() };
    if (AB.keep > 0 && --AB.keep === 0) AB.snap = AB.clip.slice();
    if (AB.frames.length > 20000) AB.frames.shift();
  }
  AB.export = () => {
    const png = (w, h, px, ch, flip) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), im = x.createImageData(w, h);
      for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { const s = ((flip ? h - 1 - y : y) * w + i) * ch, d = (y * w + i) * 4; im.data[d] = px[s]; im.data[d + 1] = px[s + 1]; im.data[d + 2] = px[s + 2]; im.data[d + 3] = 255; }
      x.putImageData(im, 0, 0); return c.toDataURL('image/png'); };
    const st = AB.stills;
    const tl = AB.tail;
    return { worstAt: AB.worstAt, stills: st && { a: png(st.w, st.h, st.a, 4, true), b: png(st.w, st.h, st.b, 4, true) },
      tail: tl && { now: tl.now, on: tl.on, a: png(tl.w, tl.h, tl.a, 4, true), b: png(tl.w, tl.h, tl.b, 4, true) },
      clip: (AB.snap || AB.clip).map(([t, a, b]) => [t, png(192, 192, a, 3, false), png(192, 192, b, 3, false)]) };
  };`;

// ---------- the sums: rows from the frames ----------
const C = { now: 0, kick: 1, snare: 2, w: 3, hits: 4, px: 5, fA: 6, fB: 7, rA: 8, rB: 9, wA: 10, wB: 11, dW: 12 };
export function summarise(frames) {
  const F = frames.filter(f => f[C.now] >= frames[0][C.now] + 10000);   // after the 10 s warm-up, as the gate's flash pass
  const kind = f => { const k = /kick/.test(f[C.hits]), s = /snare/.test(f[C.hits]); return k && s ? 'backbeat' : k ? 'lone kick' : s ? 'lone snare' : null; };
  const mx = (a, i) => a.length ? Math.max(...a.map(f => f[i])) : NaN, f4 = v => Number.isFinite(v) ? v.toFixed(4) : '–';
  const lines = [`${F.length} frames · ${((F.length - 1) / ((F.at(-1)[C.now] - F[0][C.now]) / 1000)).toFixed(1)} fps`,
    `rise row, worst in 100 ms: A ${f4(mx(F, C.rA))}  B ${f4(mx(F, C.rB))} · frames over 0.25: A ${F.filter(f => f[C.rA] > 0.25).length}  B ${F.filter(f => f[C.rB] > 0.25).length}`,
    `frame mean, max: A ${f4(mx(F, C.fA))}  B ${f4(mx(F, C.fB))} · brightest window: A ${f4(mx(F, C.wA))}  B ${f4(mx(F, C.wB))}`,
    `frames where any pixel differs: ${F.filter(f => f[C.px] > 0).length} of ${F.length} · while the hold is on (w = 1): ${F.filter(f => f[C.w] === 1).length} · differ with w = 0: ${F.filter(f => f[C.px] > 0 && f[C.w] === 0).length}`];
  // per hit: the 150 ms from its frame: the brightest window on A and B, the largest window difference, the worst rise
  const ev = {};
  F.forEach((f, i) => { const k = kind(f); if (!k) return;
    const e = { pA: 0, pB: 0, dW: 0, rA: 0, rB: 0, px: 0 };
    for (let j = i; j < F.length && F[j][C.now] <= f[C.now] + 150; j++) { const g = F[j];
      e.pA = Math.max(e.pA, g[C.wA]); e.pB = Math.max(e.pB, g[C.wB]); e.dW = Math.max(e.dW, g[C.dW]); e.rA = Math.max(e.rA, g[C.rA]); e.rB = Math.max(e.rB, g[C.rB]); e.px = Math.max(e.px, g[C.px]); }
    (ev[k] ||= []).push(e); });
  for (const k of ['lone kick', 'lone snare', 'backbeat']) {
    const a = ev[k]; if (!a) { lines.push(`${k}: none in this pattern`); continue; }
    const m = g => Math.max(...a.map(g));
    lines.push(`${k}: ${a.length} hits · brightest window after it: A ${f4(m(e => e.pA))}  B ${f4(m(e => e.pB))} · peak A−B max ${f4(m(e => e.pA - e.pB))} · window A−B max ${f4(m(e => e.dW))} · pixels that differ, max ${m(e => e.px)} · worst rise A ${f4(m(e => e.rA))}  B ${f4(m(e => e.rB))}`);
  }
  // the held tail: from 200 to 500 ms after a backbeat
  let last = -1e9; const tail = [];
  for (const f of F) { if (kind(f) === 'backbeat') last = f[C.now]; const dt = f[C.now] - last; if (dt >= 200 && dt < 500) tail.push(f); }
  const avg = (a, g) => a.reduce((s, f) => s + g(f), 0) / a.length;
  if (tail.length) lines.push(`the held tail, 200-500 ms after a backbeat: brightest window A ${f4(mx(tail, C.wA))}  B ${f4(mx(tail, C.wB))} · window A−B max ${f4(mx(tail, C.dW))} · frame mean, average: A ${f4(avg(tail, f => f[C.fA]))}  B ${f4(avg(tail, f => f[C.fB]))}`);
  // the switch as the rule states it: on at every backbeat, off at every lone hit (no beat-side or clock gaps here)
  const at = k => F.filter(f => kind(f) === k);
  lines.push(`the switch: on at ${at('backbeat').filter(f => f[C.w] === 1).length} of ${at('backbeat').length} backbeats · off at ${[...at('lone kick'), ...at('lone snare')].filter(f => f[C.w] === 0).length} of ${at('lone kick').length + at('lone snare').length} lone hits`);
  return lines;
}

// ---------- the run ----------
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const patched = patchScene(fs.readFileSync(path.join(EXP, '06-lenia-effects.mjs'), 'utf8'));
  const srv = await serveExperiments({ port: PORT });
  process.on('exit', () => srv.close());
  const chrome = await launchChrome({ path: arg('chrome', undefined), prefix: 'lenia-ab-', name: 'lenia-ab' });
  try {
    // the patched module, from memory: every request pauses; the scene's module is answered, the rest go on
    chrome.on(m => {
      if (m.method !== 'Fetch.requestPaused') return;
      const { requestId, request } = m.params, sid = m.sessionId;
      if (new URL(request.url).pathname.endsWith('/06-lenia-effects.mjs'))
        chrome.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/javascript' }], body: Buffer.from(patched).toString('base64') }, sid).catch(() => {});
      else chrome.send('Fetch.continueRequest', { requestId }, sid).catch(() => {});
    });
    const SEED = 'let a = 1 >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };';
    const query = [BASE_QUERY, EXTRA].filter(Boolean).join('&');
    const page = await chrome.openPage({ url: `${srv.base}/scene.html?${query}`, width: 1920, height: 1080, init: SEED, domains: ['Fetch'] });
    await new Promise(r => setTimeout(r, (10 + SECS) * 1000));
    const frames = await page.evaluate('window.__ab && window.__ab.frames');
    if (!frames || frames.length < 60) throw new Error('lenia-ab: no frames recorded (did the scene load?)');
    console.log(`lenia-ab · ${LABEL} · scene.html?${query} · seed 1 · ${SECS} s after a 10 s warm-up`);
    for (const l of summarise(frames)) console.log('  ' + l);
    if (STILLS) {
      const ex = await page.evaluate('window.__ab.export()'), dec = u => Buffer.from(u.split(',')[1], 'base64');
      fs.mkdirSync(path.join(OUT, 'clip'), { recursive: true });
      if (ex.stills) { fs.writeFileSync(path.join(OUT, 'still-before.png'), dec(ex.stills.a)); fs.writeFileSync(path.join(OUT, 'still-after.png'), dec(ex.stills.b)); }
      ex.clip.forEach(([, a, b], i) => { const n = String(i).padStart(3, '0'); fs.writeFileSync(path.join(OUT, 'clip', `a${n}.png`), dec(a)); fs.writeFileSync(path.join(OUT, 'clip', `b${n}.png`), dec(b)); });
      if (ex.tail) { fs.writeFileSync(path.join(OUT, 'tail-before.png'), dec(ex.tail.a)); fs.writeFileSync(path.join(OUT, 'tail-after.png'), dec(ex.tail.b)); }
      console.log(`  stills and clip frames (today's worst rise, at ${(ex.worstAt / 1000).toFixed(2)} s): ${path.relative(ROOT, OUT)}/`);
      if (ex.tail) console.log(`  the held tail's stills (${(ex.tail.now - ex.worstAt).toFixed(0)} ms later, hold ${ex.tail.on ? 'on' : 'off'}): tail-before.png, tail-after.png`);
      console.log(`  quarter speed (60 fps drawn, 15 played): ffmpeg -framerate 15 -i ${path.relative(ROOT, OUT)}/clip/a%03d.png -framerate 15 -i ${path.relative(ROOT, OUT)}/clip/b%03d.png -filter_complex "[0:v]pad=196:192[a];[a][1:v]hstack" -pix_fmt yuv420p ${path.relative(ROOT, OUT)}/clip.mp4`);
    }
  } finally { await chrome.close(); srv.close(); }
}
