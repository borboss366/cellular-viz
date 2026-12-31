// tools/lenia55-warm.mjs: 55 Particle Lenia's satellite warm on a rosettes-knob crossing (#729), measured in muted
// headless Chrome on this Mac's GPU, for any git ref of the scene against the working tree.
//
//   node tools/lenia55-warm.mjs gpu    [--ref main] [--runs 3] [--size 1920x1080]
//       GPU time of every frame around each crossing (EXT_disjoint_timer_query_webgl2, one TIME_ELAPSED query per
//       requestAnimationFrame callback, renderScale 0.75, t = f/60: the method of #723 review 3 and of
//       qa/runner/test/particle-lenia55-values.test.mjs --gpu-timers). Prints, per crossing, the crossing frame, the
//       largest frame over the 31 frames from the crossing on (the crossing frame and the 30 after it), and the frames until the new satellites are drawn
//       (qa.view.N); and the steady p50/p95 of 240 frames with no crossing. Median over --runs.
//   node tools/lenia55-warm.mjs pixels [--ref main] [--frames 600] [--size 960x540]
//       The ref and the working tree drawn side by side on the stepped clock (t = f/60, 120 bpm, the same kicks,
//       snares and hats) with the knob held (no crossing): every 5th frame read back and compared byte for byte.
//   node tools/lenia55-warm.mjs clip   [--ref main] [--out out/lenia55-warm] [--secs 20] [--fps 30] [--size 960x540]
//       The ref (left) and the working tree (right) on the stepped clock while the knob crosses 4 -> 5 -> 6 satellites
//       and back, each side labelled with the rosettes it draws; PNG frames, then ffmpeg makes side-by-side.mp4.
// Each scene module is loaded from text (git show <ref>:..., or the working tree's file) as a blob, with its two
// imports pointed at the math module of the same ref and the served host/camera-kit.js. Nothing on disk changes.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { serveExperiments, launchChrome, ROOT } from './headless-lib.mjs';

const MODE = process.argv[2];
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const REF = arg('ref', 'main');
const SIZE = arg('size', MODE === 'gpu' ? '1920x1080' : '960x540').split('x').map(Number);
const SCENE = 'experiments/55-particle-lenia.mjs', MATH = 'experiments/55-particle-lenia-math.mjs';

if (!['gpu', 'pixels', 'clip'].includes(MODE)) {
  console.error('usage: node tools/lenia55-warm.mjs gpu|pixels|clip [--ref main] (see the head of this file)');
  process.exit(2);
}

const fromRef = f => execFileSync('git', ['show', `${REF}:${f}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
const fromTree = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SOURCES = { ref: { scene: fromRef(SCENE), math: fromRef(MATH) }, tree: { scene: fromTree(SCENE), math: fromTree(MATH) } };

// Page side: S.ref and S.tree, two createScene factories from the two sources.
const loader = base => `
  const mk = (src, type = 'text/javascript') => URL.createObjectURL(new Blob([src], { type }));
  const load = async ({ scene, math }) => {
    const mathUrl = mk(math);
    const one = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('import not found once: ' + a); return s.replace(a, b); };
    let s = one(scene, "'./55-particle-lenia-math.mjs'", JSON.stringify(mathUrl));
    s = one(s, "'./host/camera-kit.js'", JSON.stringify('${base}/host/camera-kit.js'));
    return (await import(mk(s))).createScene;
  };
  const SRC = window.__SRC;
  const F = { ref: await load(SRC.ref), tree: await load(SRC.tree) };
`;

// The stepped clock both sides get: 120 bpm, kick every 2 beats, snare on the backbeat, a hat every quarter beat.
const FRAME_ARGS = `
  const frameArgs = (f, rosettes) => ({
    t: f / 60, beats: (f * 2) / 60, bpm: 120,
    kicks: f % 30 === 0 ? [0] : [], snares: f % 60 === 30 ? [0] : [], hats: f % 15 === 0 ? [0] : [],
    controls: { rosettes, beatGain: 1, intensity: 1 },
  });
`;

async function withPage(width, height, body) {
  // The server is closed whatever fails after it starts, launching Chrome included, so Node never hangs on it.
  const srv = await serveExperiments({ port: 0 });
  let C = null;
  try {
    C = await launchChrome({ prefix: 'pl55-warm-', name: 'lenia55-warm.mjs' });
    const p = await C.openPage({ url: `${srv.base}/55-particle-lenia.mjs`, width, height });
    await p.evaluate(`window.__SRC = ${JSON.stringify(SOURCES)}; true`);
    return await body(p, srv.base);
  } finally {
    if (C) await C.close();
    srv.close();
  }
}

// Knob values and the satellite counts they give (M.satelliteCountOf): 0 -> 0, 0.25 -> 2, 0.5 -> 4, 0.75 -> 5, 1 -> 6.
const KNOB = { 0: 0.0, 2: 0.25, 4: 0.5, 5: 0.75, 6: 1.0 };
const CROSSINGS = [[0, 2], [2, 4], [4, 5], [5, 4], [5, 6], [6, 4]];

async function gpu() {
  const runs = +arg('runs', 3);
  const [w, h] = SIZE;
  const all = await withPage(w, h, (p, base) => p.evaluate(`(async () => {
    ${loader(base)}
    ${FRAME_ARGS}
    const c = document.createElement('canvas');
    c.width = ${w}; c.height = ${h};
    c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
    document.body.replaceChildren(c);
    const gl = c.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false });
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!ext) throw new Error('EXT_disjoint_timer_query_webgl2 unavailable');
    const nextRaf = () => new Promise(r => requestAnimationFrame(r));
    const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };

    // One query per rAF; returns each frame's GPU ms (null when the disjoint flag was set) and qa.view.N after it.
    const timeFrames = async (S, f0, knobs) => {
      const pend = [], ms = new Array(knobs.length).fill(null), N = [];
      const poll = () => {
        while (pend.length) {
          const [i, q] = pend[0];
          if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
          const dis = gl.getParameter(ext.GPU_DISJOINT_EXT);
          const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
          gl.deleteQuery(q); pend.shift();
          if (!dis) ms[i] = ns / 1e6;
        }
      };
      gl.getParameter(ext.GPU_DISJOINT_EXT);
      for (let i = 0; i < knobs.length; i++) {
        await nextRaf(); poll();
        const q = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        S.frame(frameArgs(f0 + i, knobs[i]));
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        pend.push([i, q]);
        N.push(S.qa.view.N);
      }
      for (let d = 0; d < 30 && pend.length; d++) { await nextRaf(); poll(); }
      for (const [, q] of pend) gl.deleteQuery(q);
      return { ms, N };
    };

    const out = { ref: [], tree: [] };
    for (let run = 0; run < ${runs}; run++) {
      for (const side of ['ref', 'tree']) {
        const S = F[side]();
        S.init(gl, { width: ${w}, height: ${h}, seed: 1, renderScale: 0.75 });
        let f = 0;
        const res = { crossings: {}, steady: null };
        // Steady play at the default (4 satellites): 90 frames to settle, then 240 timed with no crossing.
        for (let i = 0; i < 90; i++) { await nextRaf(); S.frame(frameArgs(f++, 0.5)); }
        const st = await timeFrames(S, f, new Array(240).fill(0.5)); f += 240;
        const good = st.ms.filter(x => x !== null);
        res.steady = { n: good.length, p50: pct(good, 0.5), p95: pct(good, 0.95) };
        for (const [a, b] of ${JSON.stringify(CROSSINGS)}) {
          const ka = ${JSON.stringify(KNOB)}[a], kb = ${JSON.stringify(KNOB)}[b];
          for (let i = 0; i < 60; i++) { await nextRaf(); S.frame(frameArgs(f++, ka)); }
          // 10 frames before, the crossing at index 10, 30 after.
          const knobs = [...new Array(10).fill(ka), ...new Array(31).fill(kb)];
          const r = await timeFrames(S, f, knobs); f += knobs.length;
          const before = r.N[9], after = r.N[r.N.length - 1];
          const shownAt = r.N.findIndex((n, i) => i >= 10 && n === after && n !== before);
          const win = r.ms.slice(10).filter(x => x !== null);
          res.crossings[a + '->' + b] = {
            crossingMs: r.ms[10], maxMs: win.length ? Math.max(...win) : null,
            framesToShow: shownAt < 0 ? null : shownAt - 10, Nbefore: before, Nafter: after,
            preMs: pct(r.ms.slice(0, 10).filter(x => x !== null), 0.5),
          };
        }
        S.dispose();
        out[side].push(res);
      }
    }
    return out;
  })()`));

  const med = a => { const s = a.filter(x => x !== null && x !== undefined).sort((x, y) => x - y); return s.length ? s[(s.length - 1) >> 1] : null; };
  const f2 = x => (x === null || x === undefined ? '-' : x.toFixed(2));
  console.log(`${w}x${h}, renderScale 0.75, ${runs} runs (median; each run's values in brackets), ref ${REF} vs the working tree`);
  for (const side of ['ref', 'tree']) {
    const R = all[side];
    console.log(`\n${side === 'ref' ? REF : 'working tree'}:`);
    console.log(`  steady (4 satellites, no crossing, 240 frames): p50 ${f2(med(R.map(r => r.steady.p50)))} ms, p95 ${f2(med(R.map(r => r.steady.p95)))} ms  [p95 ${R.map(r => f2(r.steady.p95)).join(', ')}]`);
    for (const k of Object.keys(R[0].crossings)) {
      const c = R.map(r => r.crossings[k]);
      console.log(`  satellites ${k.padEnd(5)} (rosettes ${k.split('->').map(n => 1 + +n).join('->')}): crossing frame ${f2(med(c.map(x => x.crossingMs)))} ms [${c.map(x => f2(x.crossingMs)).join(', ')}], largest of 31 frames from it ${f2(med(c.map(x => x.maxMs)))} ms [${c.map(x => f2(x.maxMs)).join(', ')}], frame before ${f2(med(c.map(x => x.preMs)))} ms, new N ${c[0].Nbefore}->${c[0].Nafter} drawn ${c[0].framesToShow} frames after the crossing frame`);
    }
  }
}

async function pixels() {
  const frames = +arg('frames', 600);
  const [w, h] = SIZE;
  const res = await withPage(w * 2, h, (p, base) => p.evaluate(`(async () => {
    ${loader(base)}
    ${FRAME_ARGS}
    const mkGl = () => {
      const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h};
      document.body.appendChild(c);
      return c.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    };
    document.body.replaceChildren();
    const out = [];
    for (const knob of [0.5, 0.0, 1.0, 0.75]) {
      const gls = { ref: mkGl(), tree: mkGl() };
      const S = { ref: F.ref(), tree: F.tree() };
      for (const k of ['ref', 'tree']) S[k].init(gls[k], { width: ${w}, height: ${h}, seed: 1, renderScale: 0.75 });
      const buf = { ref: new Uint8Array(${w} * ${h} * 4), tree: new Uint8Array(${w} * ${h} * 4) };
      let compared = 0, differ = 0, firstDiff = null, maxByte = 0, lit = 0;
      for (let f = 0; f < ${frames}; f++) {
        for (const k of ['ref', 'tree']) S[k].frame(frameArgs(f, knob));
        if (f % 5 !== 4) continue;
        for (const k of ['ref', 'tree']) gls[k].readPixels(0, 0, ${w}, ${h}, gls[k].RGBA, gls[k].UNSIGNED_BYTE, buf[k]);
        compared++;
        let d = 0, m = 0, l = 0;
        for (let i = 0; i < buf.ref.length; i++) {
          const x = Math.abs(buf.ref[i] - buf.tree[i]);
          if (x) { d++; if (x > m) m = x; }
          if ((i & 3) === 1 && buf.ref[i] > 40) l++;
        }
        if (l > 1000) lit++;
        if (d) { differ++; if (firstDiff === null) firstDiff = f; if (m > maxByte) maxByte = m; }
      }
      for (const k of ['ref', 'tree']) { S[k].dispose(); gls[k].canvas.remove(); }
      out.push({ knob, rosettes: 1 + [0, 2, 4, 5, 6][[0, 0.25, 0.5, 0.75, 1].indexOf(knob)], compared, lit, differ, firstDiff, maxByte });
    }
    return out;
  })()`));
  console.log(`${w}x${h}, ${frames} frames on the stepped clock (t = f/60, 120 bpm), every 5th frame read back; ref ${REF} vs the working tree`);
  for (const r of res) {
    console.log(`  rosettes knob ${r.knob} (${r.rosettes} rosettes): ${r.compared} frames compared (${r.lit} lit), ${r.differ} differ${r.differ ? ` (first at frame ${r.firstDiff}, largest byte gap ${r.maxByte})` : ', byte for byte the same'}`);
  }
  if (res.some(r => r.differ || r.lit < r.compared * 0.9)) process.exitCode = 1;
}

async function clip() {
  const secs = +arg('secs', 20), fps = +arg('fps', 30);
  const out = path.resolve(ROOT, arg('out', 'out/lenia55-warm'));
  const [w, h] = SIZE;
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'frames'), { recursive: true });
  // The knob, by second: 4 satellites, then 5 at 3 s, 6 at 7 s, back to 5 at 11 s, 4 at 15 s.
  const KNOBS = [[0, 0.5], [3, 0.75], [7, 1.0], [11, 0.75], [15, 0.5]];
  const total = secs * 60, every = Math.round(60 / fps);
  await withPage(w * 2, h, async (p, base) => {
    await p.evaluate(`(async () => {
      ${loader(base)}
      ${FRAME_ARGS}
      document.body.replaceChildren();
      const mkGl = () => {
        const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h};
        document.body.appendChild(c);
        return c.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true });
      };
      const gls = { ref: mkGl(), tree: mkGl() };
      const S = { ref: F.ref(), tree: F.tree() };
      for (const k of ['ref', 'tree']) S[k].init(gls[k], { width: ${w}, height: ${h}, seed: 1, renderScale: 0.75 });
      const KN = ${JSON.stringify(KNOBS)};
      const knobAt = f => { let v = KN[0][1]; for (const [s, k] of KN) if (f >= s * 60) v = k; return v; };
      // Ten seconds of play before the clip starts, at the first knob value.
      for (let f = -600; f < 0; f++) for (const k of ['ref', 'tree']) S[k].frame(frameArgs(f + 600, KN[0][1]));
      // Each frame: both sides on one 2D canvas, labelled with the side and the rosettes each one draws.
      const comp = document.createElement('canvas'); comp.width = ${w * 2}; comp.height = ${h};
      const cx = comp.getContext('2d');
      const shot = () => {
        cx.drawImage(gls.ref.canvas, 0, 0); cx.drawImage(gls.tree.canvas, ${w}, 0);
        cx.font = '26px sans-serif'; cx.fillStyle = '#fff';
        cx.fillText(${JSON.stringify(REF)} + ': ' + S.ref.qa.view.rosettes + ' rosettes', 16, 36);
        cx.fillText('this branch: ' + S.tree.qa.view.rosettes + ' rosettes', ${w} + 16, 36);
        return comp.toDataURL('image/png');
      };
      window.__clip = { S, gls, knobAt, frameArgs, shot };
      return true;
    })()`);
    for (let f = 0; f < total; f++) {
      const want = f % every === 0;
      const shots = await p.evaluate(`(() => {
        const { S, knobAt, frameArgs, shot } = window.__clip;
        const f = ${f};
        for (const k of ['ref', 'tree']) S[k].frame(frameArgs(f + 600, knobAt(f)));
        if (!${want}) return null;
        return shot();
      })()`);
      if (!shots) continue;
      const n = String(f / every).padStart(4, '0');
      fs.writeFileSync(path.join(out, 'frames', `f${n}.png`), Buffer.from(shots.split(',')[1], 'base64'));
    }
  });
  const mp4 = path.join(out, 'side-by-side.mp4');
  const ff = ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(out, 'frames', 'f%04d.png'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', mp4];
  console.log('ffmpeg ' + ff.join(' '));
  const r = spawnSync('ffmpeg', ff, { stdio: 'inherit' });
  if (r.status !== 0) { console.error('ffmpeg failed'); process.exit(1); }
  console.log(`${mp4}: ${secs} s at ${fps} fps, ${w * 2}x${h}; the knob: 4 satellites, 5 at 3 s, 6 at 7 s, 5 at 11 s, 4 at 15 s`);
}

await ({ gpu, pixels, clip })[MODE]();
