#!/usr/bin/env node
// tools/blender/47-tiger/whiskers.mjs: the whiskers' three options for the user's look (#682), stills only: nothing
// here goes into tiger.glb. At 960x540 (the render scale 0.5 of the projector's 1920x1080) a whisker 0.01 body units
// wide is about 1.4 px at the drop's depth and thinner further back, so a card of real width turns to speckle; the
// options:
//   none    the file as it is
//   cards   tapered cards, a soft edge across each (an alpha map), unlit, pale, 2 x WHISKERS.n on the head bone
//   lines   the same whiskers as GL lines (three's LineBasicMaterial): one pixel of the render target at any distance
// Each held in 47's own frame (?jungle=glb, the scene's createScene, seed 1, 1920x1080 at its default render scale), at
// the look (the head to the room) and at the drop (the crossing), the whiskers hung on tiger.glb's head bone (placed in
// the head's frame from tiger.json's `mouth`), so they turn with the head. Writes out/47-tiger/whiskers/<shot>-<option>.png,
// <shot>-<option>-head.png (the head's 320x180 of the frame, three times larger: round the muzzle, where the head
// bone carries it, by 47's camera) and sheet.png (the shots down, the options across, each frame above its head crop).
//   node tools/blender/47-tiger/whiskers.mjs [--chrome <path>]
// Its own muted headless Chrome over this checkout's experiments/ (tools/headless-lib.mjs). Needs ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from '../../headless-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const OUT = path.join(ROOT, 'out', '47-tiger', 'whiskers'), W = 1920, H = 1080;
const OPTIONS = ['none', 'cards', 'lines'], SHOTS = [{ name: 'look', phase: 'look' }, { name: 'drop', phase: 'drop' }];
// in the head's frame (f ahead, u up, s to the near side; head units, tiger.json's mouth.HB): the roots on the muzzle's
// pad, each whisker out to the side, fanned from up to down, LEN long, ROOT_W wide at the root (cards) tapering to 0
export const WHISKERS = { n: 5, root: { f: 0.47, u: -0.03, s: 0.13 }, rootStep: 0.018, len: 0.5, fan: [0.35, -0.3], ahead: 0.15, droop: 0.06,
  rootW: 0.012, colour: [0.82, 0.78, 0.68] };
const J = JSON.parse(fs.readFileSync(path.join(ROOT, 'experiments/assets/47/tiger.json'), 'utf8')).mouth;

const PAGE = `
window.__W = ${JSON.stringify(WHISKERS)}; window.__M = ${JSON.stringify(J)};
window.__rig = async (phase, option) => {
  const T = await import('/vendor/three.module.js');
  // the tiger's root as the jungle adds it (the first object with a skinned mesh holding a 'head' bone)
  const add = T.Object3D.prototype.add;
  T.Object3D.prototype.add = function (...o) {
    for (const c of o) if (!window.__tiger && c && c.traverse) c.traverse(x => { if (x.isSkinnedMesh && x.skeleton && x.skeleton.bones.some(b => b.name === 'head')) window.__tiger = x; });
    return add.apply(this, o);
  };
  // 47's camera (its only perspective camera: three's render is an own property of each renderer, so the camera is
  // caught as it sets its projection)
  const proj = T.PerspectiveCamera.prototype.updateProjectionMatrix;
  T.PerspectiveCamera.prototype.updateProjectionMatrix = function () { window.__cam = this; return proj.call(this); };
  const S = await import('/47-tiger-leaves.mjs');
  document.body.innerHTML = ''; document.body.style.margin = '0'; document.body.style.background = '#000';
  const c = document.createElement('canvas'); c.width = ${W}; c.height = ${H}; document.body.appendChild(c);
  const gl = c.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  const sc = S.createScene(); sc.init(gl, { width: ${W}, height: ${H}, seed: 1 });
  const ctl = { beatGain: 0, density: 0.5, wind: 0, rain: 0, eyes: 0.5, tiger: 0.5, qa: { phase, k: 0, jungle: 'glb' } };
  let f = 0;
  const frame = () => { const b = f / 60; sc.frame({ t: b / 2, beats: b, bpb: 4, bpm: 120, now: b * 500, kicks: [], hats: [], beatWeight: 0,
    energy: { kick: 0, level: 0.3, bands: {} }, controls: ctl }); f++; };
  for (let i = 0; i < 600; i++) { frame(); const j = sc.qa.view && sc.qa.view.jungle; if (sc.qa.compiled && j && j.state !== 'loading') break; await new Promise(r => setTimeout(r, 50)); }
  const j = sc.qa.view && sc.qa.view.jungle;
  if (!j || j.state !== 'glb') return { error: 'jungle ' + (j && j.state) + ' ' + (j && j.error) };
  if (!window.__tiger) return { error: 'no tiger found' };
  if (option !== 'none') {
    const m = window.__tiger, sk = m.skeleton, hi = sk.bones.findIndex(b => b.name === 'head'), head = sk.bones[hi];
    const Wh = window.__W, M = window.__M, at = (fh, u, s) => new T.Vector3(...M.origin).add(new T.Vector3(...M.f).multiplyScalar(fh * M.HB))
      .add(new T.Vector3(...M.u).multiplyScalar(u * M.HB)).add(new T.Vector3(...M.s).multiplyScalar(s * M.HB));
    const pos = [], uv = [], idx = [], line = [], SEG = 4, room = new T.Vector3(...M.s);
    for (const side of [1, -1]) for (let i = 0; i < Wh.n; i++) {
      const t = i / (Wh.n - 1), up = Wh.fan[0] + (Wh.fan[1] - Wh.fan[0]) * t;
      const r = Wh.root, p0 = at(r.f - 0.01 * i, r.u - Wh.rootStep * (i - (Wh.n - 1) / 2), side * r.s);
      // out to the side, a little ahead, fanned up to down, drooping along its length (a gentle curve)
      const dir = new T.Vector3(...M.s).multiplyScalar(side).add(new T.Vector3(...M.f).multiplyScalar(Wh.ahead)).add(new T.Vector3(...M.u).multiplyScalar(up)).normalize();
      const pts = []; for (let k = 0; k <= SEG; k++) { const q = k / SEG; pts.push(p0.clone().addScaledVector(dir, Wh.len * M.HB * q).addScaledVector(new T.Vector3(...M.u), -Wh.droop * M.HB * q * q)); }
      for (let k = 0; k < SEG; k++) line.push(...pts[k].toArray(), ...pts[k + 1].toArray());
      // the card: across the whisker in the plane facing the room, tapering to the tip
      const base = pos.length / 3;
      for (let k = 0; k <= SEG; k++) {
        const q = k / SEG, d = (k < SEG ? pts[k + 1].clone().sub(pts[k]) : pts[k].clone().sub(pts[k - 1])).normalize();
        const across = new T.Vector3().crossVectors(d, room).normalize().multiplyScalar(Wh.rootW * M.HB * (1 - q) / 2 + 1e-4);
        pos.push(...pts[k].clone().add(across).toArray(), ...pts[k].clone().sub(across).toArray()); uv.push(0, q, 1, q);
        if (k < SEG) { const a = base + 2 * k; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
    const col = new T.Color().setRGB(...Wh.colour);
    let obj;
    if (option === 'cards') {
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const a = new Uint8Array(64 * 4); for (let x = 0; x < 64; x++) { const v = Math.round(255 * Math.sin(Math.PI * (x + 0.5) / 64)); a.set([v, v, v, 255], 4 * x); }
      const am = new T.DataTexture(a, 64, 1); am.needsUpdate = true;
      obj = new T.Mesh(g, new T.MeshBasicMaterial({ color: col, alphaMap: am, transparent: true, depthWrite: false, side: T.DoubleSide }));
    } else {
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(line, 3));
      obj = new T.LineSegments(g, new T.LineBasicMaterial({ color: col }));
    }
    // on the head bone: the file's bind space taken to the bone's own (its inverse bind matrix after the mesh's bind)
    obj.matrixAutoUpdate = false; obj.matrix.copy(sk.boneInverses[hi]).multiply(m.bindMatrix); obj.frustumCulled = false;
    head.add(obj);
  }
  for (let i = 0; i < 240; i++) frame();
  gl.finish();
  // the crop's middle: the muzzle (the head frame's f 0.3, the whiskers' roots' height) where the head bone carries it,
  // by 47's camera
  const sk = window.__tiger.skeleton, hi = sk.bones.findIndex(b => b.name === 'head'), hb = sk.bones[hi], M = window.__M;
  hb.updateWorldMatrix(true, false);
  const w = new T.Vector3(...M.origin).addScaledVector(new T.Vector3(...M.f), 0.3 * M.HB).addScaledVector(new T.Vector3(...M.u), window.__W.root.u * M.HB)
    .applyMatrix4(window.__tiger.bindMatrix).applyMatrix4(sk.boneInverses[hi]).applyMatrix4(hb.matrixWorld);
  const ndc = w.project(window.__cam);
  return { ok: true, frames: f, head: [(ndc.x + 1) / 2 * ${W}, (1 - ndc.y) / 2 * ${H}] };
};`;

const srv = await serveExperiments();
const chrome = await launchChrome({ path: opt('--chrome', DEFAULT_CHROME), prefix: 'tiger47whiskers-', name: 'whiskers-47' });
let failed = 0;
try {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const rows = [];
  for (const s of SHOTS) {
    const row = [];
    for (const o of OPTIONS) {
      const p = await chrome.openPage({ url: `${srv.base}/47-tiger-leaves-math.mjs`, width: W, height: H, domains: ['Runtime'] });
      chrome.on(m => { if (m.sessionId === p.sessionId && m.method === 'Runtime.exceptionThrown') { failed = 1; console.error(`${s.name} ${o}: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`); } });
      for (let i = 0; i < 50; i++) { try { if (await p.evaluate('document.readyState') === 'complete') break; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); }
      await p.evaluate(PAGE);
      const r = await p.evaluate(`window.__rig(${JSON.stringify(s.phase)}, ${JSON.stringify(o)})`);
      if (!r || !r.ok) { failed = 1; console.error(`${s.name} ${o}: ${JSON.stringify(r)}`); await p.close(); continue; }
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, p.sessionId);
      const file = path.join(OUT, `${s.name}-${o}.png`); fs.writeFileSync(file, Buffer.from(data, 'base64'));
      const cw = 320, ch = 180, cx = Math.round(Math.min(W - cw, Math.max(0, r.head[0] - cw / 2))), cy = Math.round(Math.min(H - ch, Math.max(0, r.head[1] - ch / 2)));
      const crop = path.join(OUT, `${s.name}-${o}-head.png`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', `crop=${cw}:${ch}:${cx}:${cy},scale=${3 * cw}:${3 * ch}:flags=neighbor`, crop]);
      row.push(file, crop); console.log(`${s.name} ${o}: ${path.relative(ROOT, file)}, the head at (${r.head.map(Math.round)})`);
      await p.close();
    }
    rows.push(row);
  }
  // the sheet: each still and its head crop at half size, the options across, the shots down (a still above its crop)
  if (!failed) {
    const all = rows.flat(), ins = all.flatMap(f => ['-i', f]), n = OPTIONS.length;
    const lay = all.map((_, i) => { const o = Math.floor(i / 2) % n, shot = Math.floor(i / (2 * n)); return `${960 * o}_${1080 * shot + 540 * (i % 2)}`; }).join('|');
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...ins, '-filter_complex', `${all.map((_, i) => `[${i}]scale=960:540[s${i}]`).join(';')};${all.map((_, i) => `[s${i}]`).join('')}xstack=inputs=${all.length}:layout=${lay}`, path.join(OUT, 'sheet.png')]);
    console.log(`whiskers: ${path.relative(ROOT, path.join(OUT, 'sheet.png'))}`);
  }
} finally { srv.close(); await chrome.close(); }
process.exit(failed);
