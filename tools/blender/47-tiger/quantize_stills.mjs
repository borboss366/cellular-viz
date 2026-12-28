#!/usr/bin/env node
// tools/blender/47-tiger/quantize_stills.mjs: what quantize.mjs changes, seen (stage 4, #609; t10's ask on the PR):
// the tiger and a leaf drawn at 960x540 from the factory's file (out/47-tiger/model/) and from the quantized one
// (experiments/assets/47/), the same pose, light and camera, then compared pixel by pixel.
//   the tiger   tiger.glb, walk at beat 0.5 with growl at 0.6 (its face keys, its jaw), three-quarter view, the moon's
//               light and a fill
//   the leaf    leaves.glb leaf_monstera_v1 with its four keys at push 0.6, gust 1, droop 0.4, curl 0.35 (the half-
//               length normals at their furthest), filling the frame, lit from behind and the front at once
// Writes out/47-tiger-quantize/<name>-before.png, -after.png, -diff.png (the difference times 16) and prints, for each,
// the largest difference in 8-bit levels, the pixels that differ by more than 1 and by more than 4 level(s).
//   node tools/blender/47-tiger/quantize_stills.mjs [--chrome <path>]
// Its own muted headless Chrome over this checkout's experiments/ (tools/headless-lib.mjs), closed on every exit path.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from '../../headless-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CHROME = opt('--chrome', DEFAULT_CHROME), W = 960, H = 540, OUT = path.join(ROOT, 'out/47-tiger-quantize');
const FILES = { tiger: 'tiger.glb', leaf: 'leaves.glb' };

const PAGE = `window.__draw = async (b64, what) => {
  const T = await import('/vendor/three.module.js'), { GLTFLoader } = await import('/vendor/GLTFLoader.js');
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
  const gltf = await new Promise((r, j) => new GLTFLoader().parse(bytes, '', r, j));
  document.body.innerHTML = ''; document.body.style.margin = '0'; document.body.style.background = '#000';
  const c = document.createElement('canvas'); c.width = ${W}; c.height = ${H}; document.body.appendChild(c);
  const R = new T.WebGLRenderer({ canvas: c, antialias: false, preserveDrawingBuffer: true }); R.setPixelRatio(1); R.setSize(${W}, ${H}, false);
  const S = new T.Scene(); S.background = new T.Color(0.02, 0.03, 0.04);
  const cam = new T.PerspectiveCamera(30, ${W} / ${H}, 0.05, 100);
  const key = new T.DirectionalLight(0xc8d8ff, 2.2), fill = new T.DirectionalLight(0xffe0b0, 0.8);
  S.add(key, key.target, fill, fill.target, new T.AmbientLight(0x404850, 0.6));
  if (what === 'tiger') {
    S.add(gltf.scene); key.position.set(-3, 6, 4); fill.position.set(4, 1, 3);
    const mx = new T.AnimationMixer(gltf.scene);
    for (const [n, w, t] of [['walk', 1, 0.5], ['growl', 0.6 / 0.4, 0.6]]) { const a = mx.clipAction(gltf.animations.find(x => x.name === n)); a.play(); a.setEffectiveWeight(w); a.time = t; a.paused = true; }
    mx.update(0);
    const box = new T.Box3().setFromObject(gltf.scene), ctr = box.getCenter(new T.Vector3()), sz = box.getSize(new T.Vector3()).length();
    cam.position.copy(ctr).add(new T.Vector3(0.75, 0.25, 0.95).normalize().multiplyScalar(sz * 1.55)); cam.lookAt(ctr);
  } else {
    const node = gltf.scene.getObjectByName('leaf_monstera_v1');
    const mesh = node.isMesh ? node : node.children.find(o => o.isMesh);
    const keys = { push: 0.6, gust: 1, droop: 0.4, curl: 0.35 };
    for (const [k, v] of Object.entries(keys)) mesh.morphTargetInfluences[mesh.morphTargetDictionary[k]] = v;
    node.removeFromParent(); node.position.set(0, 0, 0); node.rotation.set(-0.5, 0.4, 0.2); S.add(node);
    key.position.set(0.5, 1, -3); fill.position.set(-1, 2, 3);
    node.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(node, true), ctr = box.getCenter(new T.Vector3()), sz = box.getSize(new T.Vector3()).length();
    cam.position.copy(ctr).add(new T.Vector3(0, 0.2, 1).normalize().multiplyScalar(sz * 1.5)); cam.lookAt(ctr);
  }
  key.target.position.set(0, 0, 0); fill.target.position.set(0, 0, 0);
  R.render(S, cam); R.getContext().finish();
  return true;
};`;

const levels = (a, b) => {
  const A = execFileSync('ffmpeg', ['-v', 'error', '-i', a, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 24 });
  const B = execFileSync('ffmpeg', ['-v', 'error', '-i', b, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 24 });
  let max = 0, over1 = 0, over4 = 0;
  for (let i = 0; i < A.length; i += 3) {
    const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
    max = Math.max(max, d); if (d > 1) over1++; if (d > 4) over4++;
  }
  return { max, over1, over4, px: A.length / 3 };
};

const srv = await serveExperiments();
const chrome = await launchChrome({ path: CHROME, prefix: 'tiger47q-', name: 'quantize_stills' });
let failed = 0;
try {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  for (const [what, file] of Object.entries(FILES)) {
    const shots = {};
    for (const [when, dir] of [['before', 'out/47-tiger/model'], ['after', 'experiments/assets/47']]) {
      const p = await chrome.openPage({ url: `${srv.base}/47-tiger-leaves-math.mjs`, width: W, height: H, domains: ['Runtime'] });
      chrome.on(m => { if (m.sessionId === p.sessionId && m.method === 'Runtime.exceptionThrown') { failed = 1; console.error(`${what} ${when}: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`); } });
      for (let i = 0; i < 50; i++) { try { if (await p.evaluate('document.readyState') === 'complete') break; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); }
      await p.evaluate(PAGE);
      await p.evaluate(`window.__draw(${JSON.stringify(fs.readFileSync(path.join(ROOT, dir, file)).toString('base64'))}, ${JSON.stringify(what)})`);
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, p.sessionId);
      shots[when] = path.join(OUT, `${what}-${when}.png`); fs.writeFileSync(shots[when], Buffer.from(data, 'base64'));
      await p.close();
    }
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', shots.before, '-i', shots.after, '-filter_complex', 'blend=all_mode=difference,lutrgb=r=val*16:g=val*16:b=val*16', path.join(OUT, `${what}-diff.png`)]);
    const d = levels(shots.before, shots.after);
    console.log(`${what}: the largest difference ${d.max} level(s) of 255; ${d.over1} pixel(s) differ by more than 1, ${d.over4} by more than 4, of ${d.px}`);
  }
} finally { srv.close(); await chrome.close(); }
process.exit(failed);
