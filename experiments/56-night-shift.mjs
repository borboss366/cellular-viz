// 56 · The Night Shift: Photo Factory, version A (#515; docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md). Guests' approved
// pictures go down a night-shift photo works, side-on, and end in the centre as sent. A #85 module hosted by
// scene-host.js with no page of its own: scene.html?s=56-night-shift. Its adapter is the HOST export at the end.
// The scene's page: docs/scenes/56-night-shift.md. This is the first look (the ideas' section 3, "first look"): both belts,
// the slicer, the joiner, the press, the centre and the wall of prints. The bath, the inspector, the video machines and
// the foreman come one a pull request, each shown to the user.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; approved by the user on 29 Dec: "yes night shift is good";
// mac/factory-looks-stills, factory-looks/README.md, version A):
//   reference  33 Sushi Factory's night shift, the same side-on view, dark steel and neon strips, now a photo lab: a
//              "how it's made" film of a print works with two lines
//   palette    true black; machines steel #1b2a3a; photo belt neon amber #ffb030, video belt neon cyan #4fd3e8; the
//              joiner's glue red #e8423a on small things. All other colour comes from the pictures
//   light      thin neon strips under the belts light the pieces from below; a soft, dim spot behind the finished print;
//              the machines stay dark mid; highlights only on the lamps, the blade and the eyes
//   motion     beat: the photo belt steps on beats 1 and 3, the video belt on 2 and 4. Bar: a machine does its bit (the
//              slicer cuts, the joiner glues). Section (16 bars): one picture's trip, then the press opens, the picture
//              flies to the centre and holds 4 bars with its line while the belts slow and every eye turns to it; then
//              it goes to the wall of prints
//   kick       the machines strike on the kick (the blade, the glue nozzle, the press's ram) with dust; the neon stays
//              level. No beat: the belts crawl
// The finished picture is shown as sent: drawn last, straight to the canvas at the canvas's own resolution (not the
// render scale), with no tone mapping, no vignette and no dither, at a fixed uniform PRINT_LIGHT of its light (the brief's
// peak-light limit), capped per picture so its brightest 10-degree window stays under the box's comfort limit
// (M.printScale, worked out once on load: only a very bright picture comes out lower), at most 0.54 of the height. Pictures come only from the list (experiments/photo-factory-list.mjs,
// the seam); a list that does not load leaves an empty factory working, never a black frame.
// three.js r187, vendored flat in experiments/vendor/. Colour: three's linear sRGB working space; the factory renders
// into a 4x multisampled half-float target at the render scale, then one final pass to the canvas (the corners' vignette,
// sRGB by hand through three's colorspace chunk, ±0.5/255 dither), with NoToneMapping (nothing in the factory is
// brighter than white; the lights are set for it). The intensity macro scales the factory's lights, never a picture.
import {
  WebGLRenderer, WebGLRenderTarget, Scene, OrthographicCamera, Group, Mesh, BoxGeometry, PlaneGeometry, CylinderGeometry,
  SphereGeometry, CircleGeometry, MeshToonMaterial, MeshBasicMaterial, DirectionalLight, HemisphereLight, PointLight,
  DataTexture, Texture, CanvasTexture, VideoTexture, Color, RGBAFormat, UnsignedByteType, NearestFilter, LinearFilter,
  LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, NoToneMapping, AdditiveBlending, REVISION,
} from './vendor/three.module.js';
import { trackGL, makeTargets, floatTargets, finalPass, compileGuard, HASH12, DITHER } from './host/three-kit.js';
import { loadList, cleanText } from './photo-factory-list.mjs';
import * as M from './56-night-shift-math.mjs';
import { STATIONS } from './56-night-shift-stations.mjs';
import { GAP as SLICER_GAP } from './56-station-slicer.mjs';

export const THREE_REVISION = '187';
export const LIST_URL = new URL('./assets/photo-factory/list.json', import.meta.url).href;
export const LIST_NAME = /^[a-z0-9][a-z0-9-]{0,40}\.json$/;
const L = M.LAYOUT;
const HEX = { steel: '#1b2a3a', steelHi: '#3d5873', amber: '#ffb030', cyan: '#4fd3e8', glue: '#e8423a', card: '#efe9dc', film: '#0b0d10', wire: '#5a6270', peg: '#9a7a50', eye: '#f2efe8', pupil: '#050505', blade: '#c9d4de' };
// how many pictures may be loaded at once (the jobs around now: the belts, the centre, the wall)
const CACHE_MAX = 20;
const FILLERS = 14;
// where the press's eyes look while the joiner stops the floor: its glue nozzle
const JOINER_AT = (() => { const j = STATIONS.find(s => s.module.name === 'joiner'); return { x: L.x0 + (j ? j.at : 16) * M.STEP_DX, y: L.photoY + 0.1 }; })();
const TEXT_MAX_W = M.TEXT_MAX_W;

// ---------------------------------------------------------------- the pictures
// one entry per list item: its picture as a texture (a photo), or its clip's video element with a still of its first
// frame (a video). Loaded when a job near now needs it; the oldest unneeded entries are freed past CACHE_MAX
// sRGB byte -> linear light (the box's and tools/light-probe.mjs's reading of a frame)
const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const MEASURE_MAX = 512;   // the longest side of the copy measured: fine detail is averaged in linear light, not by the canvas
// a print's brightest comfort window at full light (M.brightestWindow), read once from a copy of the picture inside its
// card as the centre shows it; M.printScale caps the print's light by it. A picture the page cannot read back (another
// server without CORS, or no 2D canvas) gives null, which the cap treats as white
function measurePrint(doc, src, item) {
  try {
    const cs = M.centreSize(item), bd = L.centre.border, pw = cs.w + 2 * bd, ph = cs.h + 2 * bd;
    const nw = src.naturalWidth || src.videoWidth || src.width || item.w, px = nw * pw / cs.w;   // the card's width in the picture's pixels
    const scale = Math.min(1, MEASURE_MAX / Math.max(px, px * ph / pw, 1));
    const gw = Math.max(8, Math.round(px * scale)), gh = Math.max(8, Math.round(px * scale * ph / pw));
    const c = doc.createElement('canvas'); c.width = gw; c.height = gh;
    const x = c.getContext('2d');
    x.fillStyle = HEX.card; x.fillRect(0, 0, gw, gh);
    const bx = bd / pw * gw, by = bd / ph * gh;
    x.drawImage(src, bx, by, gw - 2 * bx, gh - 2 * by);
    const d = x.getImageData(0, 0, gw, gh).data, lum = new Float32Array(gw * gh);
    for (let i = 0; i < gw * gh; i++) lum[i] = 0.2126 * LIN[d[4 * i]] + 0.7152 * LIN[d[4 * i + 1]] + 0.0722 * LIN[d[4 * i + 2]];
    return M.brightestWindow(lum, gw, gh, pw, ph);
  } catch { return null; }
}
function createPictures(doc) {
  const cache = new Map();
  let loads = 0, fails = 0;
  function loadPhoto(e, item) {
    const img = doc.createElement('img');
    img.crossOrigin = 'anonymous'; img.decoding = 'async';
    img.onload = () => {
      if (e.freed) return;
      const t = new Texture(img); t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
      e.peak = measurePrint(doc, img, item); e.scale = M.printScale(e.peak);
      e.tex = t; e.still = t; e.state = 'ready'; loads++;
    };
    img.onerror = () => { if (!e.freed) { e.state = 'failed'; fails++; } };
    img.src = item.src; e.img = img;
  }
  function loadVideo(e, item) {
    const v = doc.createElement('video');
    v.crossOrigin = 'anonymous'; v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = 'auto'; v.loop = false;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    v.addEventListener('loadeddata', () => {
      if (e.freed || e.still) return;
      // a still of the first frame, for the belt, the wall and the flight in (the stations work on the first frame)
      const c = doc.createElement('canvas'); c.width = v.videoWidth || item.w; c.height = v.videoHeight || item.h;
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      const s = new CanvasTexture(c); s.colorSpace = SRGBColorSpace; s.minFilter = LinearMipmapLinearFilter; s.generateMipmaps = true;
      const t = new VideoTexture(v); t.colorSpace = SRGBColorSpace; t.minFilter = LinearFilter; t.generateMipmaps = false;
      // the cap from the first frame (the stations' frame too); a clip that brightens later is the box's video run's to see
      e.peak = measurePrint(doc, c, item); e.scale = M.printScale(e.peak);
      e.still = s; e.tex = t; e.state = 'ready'; loads++;
    });
    // three's VideoTexture updates only from requestVideoFrameCallback while it plays; a seek or the first data must
    // upload too, or it draws black
    const upload = () => { if (e.tex && e.tex.isVideoTexture) e.tex.needsUpdate = true; };
    v.addEventListener('loadeddata', upload); v.addEventListener('seeked', upload);
    v.addEventListener('error', () => { if (!e.freed) { e.state = 'failed'; fails++; } });
    v.src = item.src; v.load(); e.video = v;
  }
  function need(item, now) {
    let e = cache.get(item.id);
    if (!e) {
      e = { id: item.id, item, state: 'loading', peak: null, scale: M.PRINT_LIGHT, tex: null, still: null, video: null, img: null, freed: false, used: now, text: null, mats: {}, played: false, playK: null };
      cache.set(item.id, e);
      if (item.kind === 'video') loadVideo(e, item); else loadPhoto(e, item);
    }
    e.used = now;
    return e;
  }
  function free(e) {
    e.freed = true;
    for (const m of Object.values(e.mats)) m.dispose();
    if (e.tex) e.tex.dispose();
    if (e.still && e.still !== e.tex) e.still.dispose();
    if (e.text) e.text.tex.dispose();
    if (e.video) { e.video.pause(); e.video.removeAttribute('src'); e.video.load(); }
    if (e.img) { e.img.onload = e.img.onerror = null; e.img.src = ''; }
    cache.delete(e.id);
  }
  function trim(keep) {
    if (cache.size <= CACHE_MAX) return;
    const old = [...cache.values()].filter(e => !keep.has(e.id)).sort((a, b) => a.used - b.used);
    while (cache.size > CACHE_MAX && old.length) free(old.shift());
  }
  return { need, trim, get: id => cache.get(id), all: () => [...cache.values()], freeAll() { for (const e of [...cache.values()]) free(e); }, get loads() { return loads; }, get fails() { return fails; } };
}

// the guest's line, drawn as letters into a picture (never put into a page as HTML: the brief)
function textTexture(doc, text) {
  const c = doc.createElement('canvas'), x = c.getContext('2d'), px = 64, font = `italic 600 ${px}px Georgia, "Times New Roman", serif`;
  x.font = font;
  const w = Math.min(2048, Math.ceil(x.measureText(text).width) + 2 * px);
  c.width = Math.max(64, w); c.height = Math.round(px * 1.6);
  x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#f4ece0';
  x.fillText(text, c.width / 2, c.height / 2, c.width - px);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.minFilter = LinearFilter; t.generateMipmaps = false;
  return { tex: t, aspect: c.width / c.height };
}
// the joiner's "!" and "?" (made once)
function signTexture(doc, ch, col) {
  const c = doc.createElement('canvas'); c.width = 64; c.height = 96;
  const x = c.getContext('2d'); x.font = 'bold 80px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = col;
  x.fillText(ch, 32, 50);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.minFilter = LinearFilter; t.generateMipmaps = false;
  return t;
}

// ---------------------------------------------------------------- generated textures (nothing downloaded)
function dataTex(S, T, fn, repeat = false) {
  const d = new Uint8Array(S * T * 4);
  for (let y = 0; y < T; y++) for (let x = 0; x < S; x++) { const i = 4 * (y * S + x), c = fn(x, y); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] ?? 255; }
  const t = new DataTexture(d, S, T, RGBAFormat, UnsignedByteType);
  t.magFilter = LinearFilter; t.minFilter = LinearFilter; t.colorSpace = SRGBColorSpace;
  if (repeat) { t.wrapS = RepeatWrapping; t.wrapT = RepeatWrapping; }
  t.needsUpdate = true;
  return t;
}
// the toon ramp: three tones
function toonRamp() {
  const t = new DataTexture(new Uint8Array([70, 70, 70, 255, 150, 150, 150, 255, 255, 255, 255, 255]), 3, 1, RGBAFormat, UnsignedByteType);
  t.magFilter = NearestFilter; t.minFilter = NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
// the back wall: near black steel panels, two dim beams behind the wires, faint seams (sRGB bytes)
function wallTexture() {
  return dataTex(256, 128, (x, y) => {
    const v = y / 128, beam = [0.735, 0.47, 0.2].some(b => Math.abs(v - b) < 0.012) ? 1 : 0, seam = x % 64 === 0 ? 1 : 0;
    const k = 7 + 7 * beam + 3 * seam;
    return [k, Math.round(k * 1.25), Math.round(k * 1.6)];
  });
}
// the belt's top: dark rubber with a cleat every step (one step per texture repeat)
function beltTexture() {
  return dataTex(64, 8, x => (x < 6 ? [60, 66, 74] : [16, 18, 22]), true);
}
// film base: black with sprocket holes along both edges
function filmTexture() {
  return dataTex(32, 32, (x, y) => ((y < 6 || y > 25) && (x % 8) > 2 && (x % 8) < 6 ? [150, 150, 140] : [11, 12, 14]), true);
}
// the spot behind the finished print: a soft disc
function spotTexture() {
  return dataTex(64, 64, (x, y) => { const r = Math.hypot(x + 0.5 - 32, y + 0.5 - 32) / 32, a = Math.max(0, 1 - r); return [255, 236, 210, Math.round(255 * a * a)]; });
}
// a strip of a unit plane, for strip i of n (its uv a slice of the picture)
function stripGeometry(i, n) {
  const g = new PlaneGeometry(1, 1), uv = g.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / n);
  return g;
}

// ---------------------------------------------------------------- the final pass
const FINAL_FS = `uniform sampler2D tScene;
uniform float uFade, uFrame;
varying vec2 vUv;
${HASH12}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  // only the corners go dark: the centre, where the finished print hangs, is untouched (it is drawn over this anyway)
  float d = length(vUv - 0.5) * 1.42;
  c *= 1.0 - 0.85 * smoothstep(0.62, 1.0, d);
  gl_FragColor = vec4(c * uFade, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(gl_FragColor.rgb + ${DITHER}, 0.0);
}`;

export { trackGL };

// listFn: how the list is read (loadList, the seam; a test passes its own). docFn: the document (a test passes a stand-in)
export function createScene({ listFn = loadList, doc: docIn = null } = {}) {
  let gl = null, R3 = null, W = 0, H_ = 0, scale = 0.5, target = null, targetScale = 0, floatOk = false, ready = false, built = null, frames = 0, failed = null, tracked = null, leftAtDispose = 0;
  let list = { state: 'none', items: [], skipped: 0, error: null, url: null }, pics = null, seed = 1, lastKick = -1e9, kicks = 0, readyAt = null;
  const guard = compileGuard();
  const qa = { view: null, metrics: {}, triggerLog: [], triggerEnv: [0, 0] };
  const tally = { stops: 0, lastStop: null, cuts: 0, fixes: 0, releases: 0, holds: 0, centreMaxH: 0, playingMax: 0, photoSteps: 0, videoSteps: 0, lastCut: null, lastFix: null, lastRelease: null, firstHeld: null };
  const doc = () => docIn || globalThis.document;

  // ------------------------------------------------------------ building the factory
  function build() {
    const scene = new Scene(), over = new Scene();
    const camera = new OrthographicCamera(0, M.ASPECT, 1, 0, -10, 10);
    camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0);
    const own = { geos: [], mats: [], texs: [] };
    const G = g => (own.geos.push(g), g), Mt = m => (own.mats.push(m), m), Tx = t => (own.texs.push(t), t);
    const ramp = Tx(toonRamp());
    const toon = (hex, extra = {}) => Mt(new MeshToonMaterial({ color: new Color(hex), gradientMap: ramp, ...extra }));
    const basic = (hex, extra = {}) => Mt(new MeshBasicMaterial({ color: new Color(hex), ...extra }));
    const box = G(new BoxGeometry(1, 1, 1)), plane = G(new PlaneGeometry(1, 1)), cyl = G(new CylinderGeometry(0.5, 0.5, 1, 24)), ball = G(new SphereGeometry(0.5, 20, 14)), disc = G(new CircleGeometry(0.5, 24));
    const strips = Array.from({ length: M.STRIPS }, (_, i) => G(stripGeometry(i, M.STRIPS)));
    const steel = toon(HEX.steel), rimM = basic(HEX.steelHi), cardM = toon(HEX.card), filmMat = () => Mt(new MeshBasicMaterial({ map: Tx(filmTexture()), color: 0xffffff }));   // one each: a strip sets its texture's repeat
    const at = (geo, mat, x, y, z, sx, sy, sz, parent = scene) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); parent.add(m); return m; };
    // a steel part with a thin lit edge behind it, so a dark machine still reads on a projector (33's lit edges)
    const part = (x, y, z, w, h, d, parent = scene, mat = steel) => {
      const g = new Group(); g.position.set(x, y, z); parent.add(g);
      at(box, mat, 0, 0, 0, w, h, d, g); at(box, rimM, 0, 0, -d / 2 - 0.002, w + 0.008, h + 0.008, 0.001, g);
      return g;
    };
    const eye = (x, y, z, r, parent) => {
      const g = new Group(); g.position.set(x, y, z); parent.add(g);
      at(ball, basic(HEX.eye), 0, 0, 0, 2 * r, 2 * r, r, g);
      const p = at(disc, basic(HEX.pupil), 0, 0, r * 0.55, r * 0.95, r * 0.95, 1, g);
      return { g, p, r };
    };

    // the back wall
    const wallTex = Tx(wallTexture());
    at(plane, basic('#ffffff', { map: wallTex }), M.ASPECT / 2, 0.5, -2, 4, 1.2);
    // the spot behind the finished print
    const spot = at(plane, Mt(new MeshBasicMaterial({ map: Tx(spotTexture()), color: new Color(0, 0, 0), transparent: true, blending: AdditiveBlending, depthWrite: false })), L.centre.x, L.centre.y, -1.5, 1.1, 1.1);

    // the belts: a steel body, a moving top with cleats, two rollers, a neon strip under it, its lights
    const belts = {};
    for (const [name, y, neonHex] of [['photo', L.photoY, HEX.amber], ['video', L.videoY, HEX.cyan]]) {
      const x0 = -0.2, x1 = L.press.x0 + 0.02, len = x1 - x0, cx = (x0 + x1) / 2;
      part(cx, y - 0.016, 0, len, 0.024, 0.12);
      const topTex = Tx(beltTexture()); topTex.repeat.set(len / M.STEP_DX, 1);
      const top = at(plane, Mt(new MeshBasicMaterial({ map: topTex, color: new Color(0.55, 0.55, 0.55) })), cx, y - 0.002, 0.062, len, 0.008, 1);
      const rollers = [x0 + 0.03, x1 - 0.03, cx].map(rx => { const r = at(cyl, toon(HEX.steelHi), rx, y - 0.016, 0.065, 0.026, 0.004, 0.026); r.rotation.x = Math.PI / 2; return r; });
      const neonM = basic(neonHex);
      const neon = at(box, neonM, cx, y - 0.034, 0.04, len, 0.005, 0.01);
      const lights = [0.25, 0.75].map(f => { const l = new PointLight(new Color(neonHex), 0, 0.45, 1.2); l.position.set(x0 + len * f, y - 0.03, 0.2); scene.add(l); return l; });
      // legs down to the floor of the frame / up to the ceiling
      for (const lx of [0.1, 0.6, 1.1]) part(lx, name === 'photo' ? (y + 1) / 2 + 0.06 : y / 2 - 0.02, -0.2, 0.012, name === 'photo' ? 1 - y : y, 0.02);
      belts[name] = { y, top, topTex, rollers, neon, neonM, neonHex, lights };
    }

    // the stations on the photo belt (56-night-shift-stations.mjs): each builds its own machine with this kit
    const signMat = ch => Mt(new MeshBasicMaterial({ map: Tx(signTexture(doc(), ch, '#ffffff')), transparent: true, depthWrite: false }));
    const stations = STATIONS.map(({ module, at: where }) => {
      const group = new Group(); scene.add(group);
      const kit = {
        hex: HEX, group, box, ball, toon, basic,
        part: (x, y, z, w, h, d, parent = group) => part(x, y, z, w, h, d, parent),
        mesh: (geo, mat, x, y, z, sx, sy, sz, parent = group) => at(geo, mat, x, y, z, sx, sy, sz, parent),
        child: (x, y, z) => { const g = new Group(); g.position.set(x, y, z); group.add(g); return g; },
        eye: (x, y, z, r) => eye(x, y, z, r, group),
        sign: (ch, x, y) => at(plane, signMat(ch), x, y, 0.1, 0.03, 0.045, 1, group),
        lookAt: (es, look) => lookAtCentre(es, look, L.centre.x, L.centre.y),
      };
      return { station: module.createStation(kit, where), at: where };
    });

    // the press: one tall housing on the right where both belts end, a ram, two mouths with their lamps, two eyes
    const P = L.press, pcx = (P.x0 + P.x1) / 2, ph = P.y1 - P.y0;
    const press = new Group(); scene.add(press);
    part(pcx, (P.y0 + P.y1) / 2, -0.05, P.x1 - P.x0, ph, 0.1, press);
    for (const y of [L.photoY, L.videoY]) at(box, basic('#020304'), P.x0 + 0.03, y + 0.055, 0.005, 0.05, 0.11, 0.01, press);   // the mouths
    const ramG = new Group(); ramG.position.set(pcx + 0.04, 0.6, 0.02); press.add(ramG);
    at(box, toon(HEX.steelHi), 0, 0.1, 0, 0.018, 0.22, 0.02, ramG);
    part(0, -0.02, 0, 0.12, 0.08, 0.04, ramG, toon('#24384d'));
    const lamps = { photo: at(ball, basic(HEX.amber), P.x0 + 0.1, L.photoY + 0.06, 0.03, 0.02, 0.02, 0.01, press), video: at(ball, basic(HEX.cyan), P.x0 + 0.1, L.videoY + 0.06, 0.03, 0.02, 0.02, 0.01, press) };
    const pEyes = [eye(pcx - 0.02, 0.8, 0.03, 0.02, press), eye(pcx + 0.035, 0.8, 0.03, 0.02, press)];

    // dust: small flecks thrown on a strike (instanced as plain meshes: there are few)
    const dustM = basic('#8a8070', { transparent: true, depthWrite: false });
    const dust = Array.from({ length: 16 }, () => at(box, dustM, 0, -1, 0.1, 0.006, 0.006, 0.002));

    // the wall of prints: two wires, eight cells, each a card, its picture and a peg
    const wireM = basic(HEX.wire);
    for (const y of L.wall.rows) at(box, wireM, L.wall.x0 + L.wall.cellW * L.wall.perRow / 2, y, -0.3, L.wall.cellW * L.wall.perRow + 0.04, 0.004, 0.002);
    const cells = Array.from({ length: M.WALL_CELLS }, () => {
      const g = new Group(); g.position.z = -0.25; scene.add(g);
      const card = at(box, cardM, 0, 0, -0.003, 1, 1, 0.004, g), pic = at(plane, basic('#ffffff'), 0, 0, 0.001, 1, 1, 1, g), peg = at(box, toon(HEX.peg), 0, 0, 0.01, 0.01, 0.024, 0.006, g);
      g.visible = false;
      return { g, card, pic, peg };
    });

    // a print on the photo belt: five strip cards and five strip pictures (whole when they touch)
    const printOnBelt = () => {
      const g = new Group(); g.position.z = 0.09; scene.add(g);
      const parts = strips.map(geo => ({ card: at(box, cardM, 0, 0, -0.004, 1, 1, 0.004, g), pic: at(geo, basic('#ffffff'), 0, 0, 0, 1, 1, 1, g) }));
      g.visible = false;
      return { g, parts };
    };
    const photoJob = printOnBelt();
    // a film strip on the video belt: film base with sprockets, frames of the clip's first frame in its windows
    const filmOnBelt = n => {
      const g = new Group(); g.position.z = 0.09; scene.add(g);
      const base = at(plane, filmMat(), 0, 0, -0.002, 1, 1, 1, g), wins = Array.from({ length: n }, () => at(plane, basic('#ffffff'), 0, 0, 0, 1, 1, 1, g));
      g.visible = false;
      return { g, base, wins };
    };
    const videoJob = filmOnBelt(L.film.frames);
    // the belts' load: empty trays with a blank sheet (photos), offcuts of film (videos)
    const trayM = toon('#2a3646'), sheetM = toon('#cfc8b8');
    const trays = Array.from({ length: FILLERS }, () => { const g = new Group(); g.position.z = 0.08; scene.add(g); at(box, trayM, 0, 0.006, 0, 0.09, 0.012, 0.05, g); at(box, sheetM, 0, 0.016, 0.01, 0.075, 0.006, 0.03, g); g.visible = false; return g; });
    const offcuts = Array.from({ length: FILLERS }, () => filmOnBelt(1));   // one frame each: two would overlap at a filler's spacing
    const emptyWin = basic('#101418');

    // the finished print and its line: their own scene, drawn last at the canvas's resolution (see the header)
    const flyG = new Group(); over.add(flyG);
    const flyCard = at(plane, Mt(new MeshBasicMaterial({ color: new Color(1, 1, 1), toneMapped: false, depthTest: false, depthWrite: false })), 0, 0, 0, 1, 1, 1, flyG);
    const flyPic = at(plane, Mt(new MeshBasicMaterial({ color: new Color(1, 1, 1), toneMapped: false, depthTest: false, depthWrite: false })), 0, 0, 0.01, 1, 1, 1, flyG);
    flyCard.renderOrder = 1; flyPic.renderOrder = 2;
    const textM = Mt(new MeshBasicMaterial({ color: new Color(1, 1, 1), transparent: true, opacity: 0, toneMapped: false, depthTest: false, depthWrite: false }));
    const textMesh = at(plane, textM, L.centre.x, L.textY, 0.02, 1, 0.06, 1, over); textMesh.renderOrder = 3;
    flyG.visible = false; textMesh.visible = false;

    // the lights: a dim key from the upper left front, a dim sky
    const key = new DirectionalLight(0xffffff, 1.1); key.position.set(-1, 2, 3); scene.add(key); scene.add(key.target);
    const hemi = new HemisphereLight(0x8090a0, 0x000000, 0.5); scene.add(hemi);

    const fin = finalPass({ fragmentShader: FINAL_FS, uniforms: { tScene: { value: null }, uFade: { value: 1 }, uFrame: { value: 0 } } });
    Mt(fin.material); G(fin.geometry);
    return { scene, over, camera, own, belts, stations, ramG, lamps, pEyes, dust, cells, photoJob, videoJob, trays, offcuts, emptyWin, flyG, flyCard, flyPic, textMesh, textM, spot, key, hemi, fin };
  }

  // ------------------------------------------------------------ targets, size, init
  function makeTarget(w, h) {
    if (target) target.dispose();
    const made = makeTargets(R3, gl, floatOk, type => {
      target = new WebGLRenderTarget(w, h, { type, samples: 4, depthBuffer: true, stencilBuffer: false });
      target.texture.minFilter = LinearFilter; target.texture.magFilter = LinearFilter;
      return [target];
    }, () => { target.dispose(); target = null; });
    if (!made) { floatOk = false; failed = `56 night shift: the ${w}x${h} 8-bit render target is incomplete or was not made`; return false; }
    floatOk = made.float;
    return true;
  }
  // the camera keeps the frame's height (0..1) and centres the 16:9 layout on any window
  function frameCamera(w, h) {
    const C = built.camera, a = w / h;
    C.left = M.ASPECT / 2 - a / 2; C.right = M.ASPECT / 2 + a / 2; C.top = 1; C.bottom = 0; C.updateProjectionMatrix();
  }
  function resize(w, h) {
    if (!R3 || !(w > 0 && h > 0) || failed) return;
    if (target && W === w && H_ === h && targetScale === scale) return;
    W = w; H_ = h;
    R3.setSize(w, h, false);
    if (!makeTarget(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))) return;
    targetScale = scale;
    frameCamera(w, h);
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (R3 && W && H_) { const w = W, h = H_; W = 0; resize(w, h); } } return scale; }

  function init(g, { width, height, seed: sd = 1, renderScale = 0.5, list: listUrl = 'list.json' } = {}) {
    if (R3) dispose();
    scale = Number.isFinite(+renderScale) ? Math.max(0.25, Math.min(1, +renderScale)) : 0.5;
    gl = g; ready = false; failed = null; frames = 0; leftAtDispose = 0; lastKick = -1e9; kicks = 0; readyAt = null;
    for (const k of Object.keys(tally)) tally[k] = typeof tally[k] === 'number' ? 0 : null;
    seed = Math.max(1, Math.round(+sd) || 1);
    const my = guard.next();
    tracked = trackGL(gl);
    try {
      R3 = new WebGLRenderer({ canvas: gl.canvas, context: gl, antialias: false, depth: true, stencil: false, alpha: false });
      R3.setPixelRatio(1); R3.outputColorSpace = SRGBColorSpace; R3.toneMapping = NoToneMapping; R3.autoClear = false;
      R3.debug.checkShaderErrors = true;
      R3.debug.onShaderError = (ctx, program, vs, fs) => { failed = '56 night shift shader: ' + (ctx.getProgramInfoLog(program) || '') + (ctx.getShaderInfoLog(vs) || '') + (ctx.getShaderInfoLog(fs) || ''); };
      floatOk = floatTargets(gl);
      built = build();
      pics = createPictures(doc());
      resize(width, height);
      if (failed) throw new Error(failed);
    } catch (e) {
      guard.drop();
      try { teardown(); } catch (e2) { /* the first error is the one to report */ }
      throw e;
    }
    // the list, through the seam's module only; until it answers (or if it fails) the factory runs empty
    // ?list=: another list file in the same folder only (a name, never a path or an address)
    const url = typeof listUrl === 'string' && LIST_NAME.test(listUrl) ? new URL(listUrl, LIST_URL).href : LIST_URL;
    list = { state: 'loading', items: [], skipped: 0, error: null, url };
    const L0 = list;
    Promise.resolve().then(() => listFn(url)).then(r => {
      if (list !== L0 || !guard.current(my)) return;
      list = { ...L0, state: 'loaded', items: r.items.map(it => ({ ...it, text: cleanText(it.text) })), skipped: r.skipped.length };
    }, e => { if (list === L0 && guard.current(my)) list = { ...L0, state: 'error', error: String(e && e.message || e) }; });
    const B = built;
    guard.settle(Promise.all([R3.compileAsync(B.scene, B.camera), R3.compileAsync(B.over, B.camera), R3.compileAsync(B.fin.scene, B.fin.camera)]), my, () => !!R3 && built === B, () => { ready = true; }, e => { failed = e; });
  }
  function reset() { }
  function press() { return false; }
  function release() { return true; }

  // ------------------------------------------------------------ one frame
  // a film strip (filmOnBelt's) laid out w wide: its base with sprockets one a height, its windows left to right
  function layFilm(strip, w, fs, mat) {
    strip.base.scale.set(w, fs.h, 1); strip.base.material.map.repeat.set(w / fs.h, 1);
    strip.wins.forEach((m, i) => { m.material = mat; m.scale.set(fs.frame.w, fs.frame.h, 1); m.position.set(-w / 2 + L.film.gap + fs.frame.w / 2 + i * (fs.frame.w + L.film.gap), 0, 0); });
  }
  // a picture's material for an item (its still, or its playing clip for the centre); a blank card's grey until it loads
  function picMat(e, live = false) {
    const key = live ? 'live' : 'still', tex = e && e.state === 'ready' ? (live ? e.tex : e.still) : null;
    if (!tex) return built.emptyWin;
    if (!e.mats[key]) e.mats[key] = new MeshBasicMaterial({ map: tex, color: new Color(e.scale, e.scale, e.scale) });
    return e.mats[key];
  }
  function overMat(e, live) {
    const key = live ? 'overLive' : 'overStill', tex = e && e.state === 'ready' ? (live ? e.tex : e.still) : null;
    if (!tex) return null;
    if (!e.mats[key]) e.mats[key] = new MeshBasicMaterial({ map: tex, color: new Color(1, 1, 1), toneMapped: false, depthTest: false, depthWrite: false });
    return e.mats[key];
  }
  // eyes look from where they look now (down at the belt, or with from > 0 already where they were turned) toward (toX, toY)
  const lookAtCentre = (eyes, look, toX, toY, from = 0) => {
    for (const E of eyes) {
      const wx = E.g.parent.position.x + E.g.position.x, wy = E.g.parent.position.y + E.g.position.y;
      const dx = toX - wx, dy = toY - wy, d = Math.hypot(dx, dy) || 1;
      const pr = Math.hypot(E.p.position.x, E.p.position.y) || 1;
      const ix = from > 0 ? E.p.position.x / pr : 0, iy = from > 0 ? E.p.position.y / pr : -1;
      const ox = M.mix(ix, dx / d, look), oy = M.mix(iy, dy / d, look), od = Math.hypot(ox, oy) || 1;
      E.p.position.x = (ox / od) * E.r * 0.45; E.p.position.y = (oy / od) * E.r * 0.45;
    }
  };

  function frame({ t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = 0, kicks: kickAges, beatWeight }) {
    if (!R3) return;
    resize(W, H_);
    if (failed || !target) { const f = failed || '56 night shift: no render target'; failed = null; throw new Error(f); }
    const B = built, tNow = Number.isFinite(t) ? t : now / 1000, b = Number.isFinite(beats) ? beats : 0, bp = bpb > 0 ? Math.round(bpb) : 4;
    const BT = M.beatTerms(ctl.beatGain ?? 1), w = M.clamp01(Number.isFinite(beatWeight) ? beatWeight : 1);
    if (Array.isArray(kickAges) && kickAges.length) { lastKick = tNow - Math.min(...kickAges); kicks += kickAges.length; }
    const dust = M.dustOf(tNow - lastKick) * BT.strike, load = M.loadOf(ctl.load), neon = M.neonOf(ctl.neon), light = Number.isFinite(ctl.intensity) ? ctl.intensity : 1;
    const opacity = Number.isFinite(ctl.opacity) ? M.clamp01(ctl.opacity) : 1;
    const items = list.items, F = M.factoryAt(b, items, { bpb: bp, w, over: BT.overshoot });

    // the pictures the jobs around now need (the belts, the centre, the wall), loaded; the rest may go
    const keep = new Set();
    for (let j = F.sec.k - M.WALL_CELLS - 1; j <= F.sec.k + 1 && items.length; j++) { const it = M.itemOf(items, j); keep.add(it.id); pics.need(it, frames); }
    for (const name of M.BELTS) for (const j of F[name].jobs) { keep.add(j.item.id); pics.need(j.item, frames); }   // a job can ride sections ahead of its turn
    pics.trim(keep);

    // the light: the key and the neon scaled by the intensity macro (never the pictures)
    B.key.intensity = 1.1 * light; B.hemi.intensity = 0.5 * light;
    for (const name of M.BELTS) {
      const bl = B.belts[name], st = F[name];
      bl.neonM.color.set(bl.neonHex).multiplyScalar(neon * light);
      for (const l of bl.lights) l.intensity = 0.25 * neon * light;
      bl.topTex.offset.x = -st.pos;   // one cleat a step
      for (const r of bl.rollers) r.rotation.y = -st.pos * M.STEP_DX / 0.013;
      if (name === 'photo') tally.photoSteps = st.n; else tally.videoSteps = st.n;
    }

    // ---- the photo belt's job: a print the stations work on (56-night-shift-stations.mjs), each in turn
    const pj = F.photo.jobs[0], PJ = B.photoJob, st = F.photo;
    const stationsAt = d => M.runStations(B.stations, pj ? pj.u : null, pj ? pj.slot : 0, { dwell: st.dwell, gap: st.gap, w, dust: d, look: F.look, strike: BT.strike }, pj ? M.beltSize(pj.item).w : undefined);
    let run = stationsAt(dust);
    // a station that stops the floor (the joiner's beat: "everybody stops one beat"): no machine taps the kick, the strips
    // stop bobbing, the press's eyes turn to it. The belts are still then anyway: the video belt steps after that beat
    const stop = Math.max(0, ...run.results.map(r => r.stop || 0)), hush = dust * (1 - stop);
    if (stop > 0) run = stationsAt(hush);
    const piece = run.piece;
    if (pj) {
      const e = pics.get(pj.item.id), s = M.beltSize(pj.item), bd = L.belt.border;
      const sw = s.w / M.STRIPS, total = s.w + piece.gap * (M.STRIPS - 1), shake = piece.shake * 0.006 * BT.strike;
      PJ.g.visible = true; PJ.g.position.set(pj.x, L.photoY + 0.004 + s.h / 2 + bd, 0.09);
      const mat = picMat(e);
      PJ.parts.forEach((p, i) => {
        const cx = -total / 2 + sw / 2 + piece.place[i] * (sw + piece.gap) + (i % 2 ? shake : -shake);
        const bob = piece.cut ? 0.003 * Math.sin(b * Math.PI + i * 1.7) * (piece.gap / SLICER_GAP) * (1 - stop) : 0;
        p.pic.material = mat; p.pic.position.set(cx, bob, 0); p.pic.scale.set(sw, s.h, 1);
        const edgeL = piece.place[i] < 0.5 ? bd : 0, edgeR = piece.place[i] > M.STRIPS - 1.5 ? bd : 0;
        p.card.position.set(cx + (edgeR - edgeL) / 2, bob, -0.004); p.card.scale.set(sw + edgeL + edgeR + 0.0005, s.h + 2 * bd, 0.004);
      });
      if (piece.cut && tally.lastCut !== pj.k) { tally.cuts++; tally.lastCut = pj.k; }
      if (piece.fixed && tally.lastFix !== pj.k) { tally.fixes++; tally.lastFix = pj.k; }
      if (stop >= 1 && tally.lastStop !== pj.k) { tally.stops++; tally.lastStop = pj.k; }
    } else PJ.g.visible = false;

    // ---- the video belt's job: a film strip of the clip's first frame
    const vj = F.video.jobs[0], VJ = B.videoJob;
    if (vj) {
      const e = pics.get(vj.item.id), fs = M.filmSize(vj.item), mat = picMat(e);
      VJ.g.visible = true; VJ.g.position.set(vj.x, L.videoY + 0.004 + fs.h / 2, 0.09);
      layFilm(VJ, fs.w, fs, mat);
    } else VJ.g.visible = false;

    // ---- the belts' load: trays and film offcuts between the jobs
    const lastVideo = (() => { for (let j = F.sec.k; j > F.sec.k - 64 && items.length; j--) { const it = M.itemOf(items, j); if (it.kind === 'video') return pics.get(it.id); } return null; })();
    const tagsOf = belt => F[belt].jobs.map(j => j.tag);
    const pf = M.fillerTags('photo', F.photo.pos, load, seed, tagsOf('photo')), vf = M.fillerTags('video', F.video.pos, load, seed, tagsOf('video'));
    B.trays.forEach((g, i) => { const f = pf[i]; g.visible = !!f; if (f) g.position.set(f.x, L.photoY, 0.08); });
    const offMat = lastVideo ? picMat(lastVideo) : B.emptyWin, ofs = M.filmSize(lastVideo ? lastVideo.item : null), ow = ofs.frame.w + 2 * L.film.gap;
    B.offcuts.forEach((o, i) => {
      const f = vf[i]; o.g.visible = !!f; if (!f) return;
      o.g.position.set(f.x, L.videoY + 0.004 + ofs.h / 2, 0.08); layFilm(o, ow, ofs, offMat);
    });

    // ---- the press: the ram slams on the release, taps on the kick; the lamps of the waiting jobs
    B.ramG.position.y = 0.6 - 0.09 * F.press.slam - 0.01 * hush;
    B.lamps.photo.material.color.set(HEX.amber).multiplyScalar(F.press.lamps.photo ? 1.0 : 0.1);
    B.lamps.video.material.color.set(HEX.cyan).multiplyScalar(F.press.lamps.video ? 1.0 : 0.1);
    const rb = b - M.releaseBeat(F.sec.k, bp);
    if (rb >= 0 && rb < 4 && tally.lastRelease !== F.sec.k) { tally.releases++; tally.lastRelease = F.sec.k; }

    // ---- dust: from the blade's foot on a cut, from the press on its slam (seeded directions)
    const sDust = stop > 0 ? null : run.results.find(r => r.dust), dSrc = sDust ? [sDust.dust.x, sDust.dust.y, sDust.dust.t] : F.press.slam > 0 ? [L.press.x0 + 0.03, 0.56, rb] : null;
    B.dust.forEach((m, i) => {
      if (!dSrc || dSrc[2] < 0 || dSrc[2] > 1.2) { m.visible = false; return; }
      const a = M.unit(seed, 500 + i) * Math.PI, r = (0.02 + 0.05 * M.unit(seed, 600 + i)) * Math.min(1, dSrc[2] * 2) * BT.strike;
      m.visible = BT.strike > 0; m.position.set(dSrc[0] + Math.cos(a) * r, dSrc[1] + Math.sin(a) * r * 0.6 - 0.02 * dSrc[2] * dSrc[2], 0.12);
    });
    B.dust[0].material.opacity = dSrc ? 0.8 * (1 - M.smooth(0.4, 1.2, dSrc[2])) : 0;

    // ---- the wall of prints
    B.cells.forEach(c => { c.g.visible = false; });
    for (const wj of F.wall) {
      const c = B.cells[wj.cell], e = pics.get(wj.item.id), bd = 0.006;
      c.g.visible = true; c.g.position.set(wj.x, wj.y, -0.25); c.g.rotation.z = (M.unit(seed, 900 + wj.j) - 0.5) * 0.06;
      c.card.scale.set(wj.w + 2 * bd, wj.h + 2 * bd, 0.004); c.pic.scale.set(wj.w, wj.h, 1); c.pic.material = picMat(e);
      c.peg.position.set(0, wj.h / 2 + bd, 0.01);
    }

    // ---- the flight and the finished print (drawn last, as sent)
    let centreH = 0, playing = 0, videoT = null, centreLive = false, centreScale = null;
    // the overlay comes up with the final pass's fade (the first half second after the programs are ready), not before it
    const fadeIn = ready && readyAt !== null ? M.smooth(0, 0.5, tNow - readyAt) : 0;
    const fl = F.flight;
    for (const e of pics.all()) if (e.video && !(fl && fl.item && fl.item.id === e.id && fl.stage === 'hold')) { if (!e.video.paused) e.video.pause(); }
    if (fl && fl.item) {
      const it = fl.item, e = pics.get(it.id), cs = M.centreSize(it), bd = L.centre.border;
      const C = { x: L.centre.x, y: L.centre.y, w: cs.w, h: cs.h };
      let at = C, spin = 0;
      if (fl.stage === 'in') {
        const bs = it.kind === 'video' ? M.filmSize(it).frame : M.beltSize(it), y0 = (it.kind === 'video' ? L.videoY : L.photoY) + 0.06;
        const f = M.flyBetween({ x: L.mouthX, y: y0, w: bs.w, h: bs.h }, C, fl.t); at = f; spin = f.spin;
      } else if (fl.stage === 'out') {
        const wp = M.wallPlace(fl.k, it), f = M.flyBetween(C, wp, fl.t); at = f; spin = f.spin;
      }
      // a clip plays in the centre while it holds: once, muted, at most 10 s; its time follows the clock
      let live = false;
      if (it.kind === 'video' && e && e.state === 'ready' && e.video) {
        const v = e.video, dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : M.VIDEO_MAX_S, end = Math.min(M.VIDEO_MAX_S, dur);
        // a new round of this clip (another job): what it showed last round does not count, and its flight in takes it
        // back to the start, so the texture never shows the last round's end frame (the brief: no flashing)
        if (e.playK !== fl.k) { e.playK = fl.k; e.played = false; }
        if (fl.stage === 'in' && !e.played && v.currentTime > 0.05) v.currentTime = 0;
        if (fl.stage === 'hold') {
          const want = Math.min(end, fl.held * 60 / (bpm > 0 ? bpm : 120));
          videoT = want;
          if (want >= end - 0.05) { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - end) > 0.1) v.currentTime = Math.max(0, end - 0.04); }
          else {
            if (Math.abs(v.currentTime - want) > 0.3) v.currentTime = want;
            if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
          }
        }
        // the clip's own frame only once it has shown one (it played, or seeked, here); before that its first-frame still,
        // never the black of a VideoTexture with nothing uploaded (a start or a seek straight into its flight out)
        if (!e.played && v.readyState >= 2 && v.currentTime > 0 && !v.seeking) e.played = true;
        live = e.played && (fl.stage === 'hold' || fl.stage === 'out');   // it leaves showing where it stopped
      }
      const m = overMat(e, live); centreLive = live;
      B.flyG.visible = true; B.flyG.position.set(at.x, at.y, 0); B.flyG.rotation.z = fl.stage === 'hold' ? 0 : spin;
      B.flyCard.scale.set(at.w + 2 * bd * (at.w / cs.w), at.h + 2 * bd * (at.h / cs.h), 1);
      const printLight = e ? e.scale : M.PRINT_LIGHT; centreScale = printLight;
      B.flyCard.material.color.set(HEX.card).multiplyScalar(printLight * opacity * fadeIn);
      B.flyPic.visible = !!m; if (m) { B.flyPic.material = m; m.color.setScalar(printLight * opacity * fadeIn); }
      B.flyPic.scale.set(at.w, at.h, 1);
      if (fl.stage === 'hold') { centreH = at.h + 2 * bd; tally.centreMaxH = Math.max(tally.centreMaxH, centreH); if (tally.firstHeld === null) tally.firstHeld = it.id; }
      // the line under it, while it holds
      const tf = fl.stage === 'hold' ? M.smooth(0, 0.06, fl.t) * (1 - M.smooth(0.94, 1, fl.t)) : 0;
      if (e && it.text) {
        if (!e.text) e.text = textTexture(doc(), it.text);
        B.textM.map = e.text.tex; B.textM.needsUpdate = B.textM.userData.tex !== e.text.tex; B.textM.userData.tex = e.text.tex;
        const th = 0.06, tw = Math.min(TEXT_MAX_W, th * e.text.aspect); B.textMesh.scale.set(tw, tw / e.text.aspect, 1);
        B.textMesh.position.y = Math.min(L.textY, L.centre.y - cs.h / 2 - bd - 0.05);
        B.textM.opacity = tf * opacity * fadeIn; B.textMesh.visible = tf > 0.001;
      } else B.textMesh.visible = false;
      B.spot.material.color.setScalar(0.06 * F.look * light);
      B.spot.scale.set(cs.w + 0.5, cs.h + 0.5, 1);
    } else { B.flyG.visible = false; B.textMesh.visible = false; B.spot.material.color.setScalar(0); }
    for (const e of pics.all()) if (e.video && !e.video.paused) playing++;
    tally.playingMax = Math.max(tally.playingMax, playing);
    if (fl && fl.stage === 'hold' && fl.t < 0.02) tally.holds = Math.max(tally.holds, fl.k + 1);
    // every eye turns to the picture; while the joiner stops the floor, the press's eyes turn to the joiner
    lookAtCentre(B.pEyes, F.look, L.centre.x, L.centre.y);
    if (stop > 0) lookAtCentre(B.pEyes, stop, JOINER_AT.x, JOINER_AT.y, F.look);

    // ---- draw
    if (!ready) {
      R3.setRenderTarget(null); R3.setClearColor(0x000000, 1); R3.clear(true, true, false);
    } else {
      if (readyAt === null) readyAt = tNow;
      R3.setRenderTarget(target); R3.setClearColor(0x000000, 1); R3.clear(true, true, false);
      R3.render(B.scene, B.camera);
      R3.setRenderTarget(null);
      const u = B.fin.material.uniforms;
      u.tScene.value = target.texture; u.uFade.value = opacity * fadeIn; u.uFrame.value = frames % 1024;
      R3.render(B.fin.scene, B.fin.camera);
      R3.clear(false, true, false);
      R3.render(B.over, B.camera);
    }
    frames++;
    const loadedNeeded = [...keep].every(id => { const e = pics.get(id); return e && e.state !== 'loading'; });
    qa.metrics = {
      w, g: BT.g, frames, compiled: ready, list: list.state, listError: list.error, items: items.length, skipped: list.skipped,
      ready: ready && list.state !== 'loading' && loadedNeeded, loads: pics.loads, fails: pics.fails,
      job: F.sec.k, sb: F.sec.sb, stage: fl ? fl.stage : 'trip', centre: fl && fl.item ? fl.item.id : null, centreKind: fl && fl.item ? fl.item.kind : null,
      centreH, centreMaxH: tally.centreMaxH, firstHeld: tally.firstHeld, firstScale: (fh => (fh && fh.state === 'ready' ? fh.scale : null))(tally.firstHeld !== null && pics ? pics.get(tally.firstHeld) : null), playing, playingMax: tally.playingMax, videoT, centreLive, centreScale,
      photoPos: F.photo.pos, videoPos: F.video.pos, photoSteps: tally.photoSteps, videoSteps: tally.videoSteps,
      cuts: tally.cuts, fixes: tally.fixes, releases: tally.releases, holds: tally.holds, look: F.look, slam: F.press.slam, lamps: { ...F.press.lamps },
      wall: F.wall.length, load, neon, intensity: light, kicks, dust, stop, stops: tally.stops,
      // host/qa.js gives beat.g as __qa.beat.g: the knob's own gain (0..3); the scene's terms cap it at 2 (g above)
      beat: { g: Number.isFinite(ctl.beatGain) ? ctl.beatGain : 1, capped: BT.g, overshoot: BT.overshoot, strike: BT.strike },
    };
    qa.view = { render: target ? [target.width, target.height] : [0, 0], canvas: [W, H_], floatTargets: floatOk, three: REVISION, calls: R3.info.render.calls };
  }

  function dispose() {
    if (!R3 && !tracked) return;
    guard.drop();
    teardown();
  }
  function teardown() {
    if (pics) { pics.freeAll(); pics = null; }
    const B = built;
    if (B) {
      for (const g of B.own.geos) g.dispose();
      for (const m of B.own.mats) m.dispose();
      for (const t of B.own.texs) t.dispose();
      for (const name of M.BELTS) for (const l of B.belts[name].lights) l.dispose();
      B.key.dispose(); B.hemi.dispose();
    }
    if (target) target.dispose();
    if (R3) { R3.setRenderTarget(null); R3.resetState(); R3.dispose(); }
    leftAtDispose = tracked ? tracked.release() : 0; tracked = null;
    list = { state: 'none', items: [], skipped: 0, error: null, url: null };
    R3 = null; built = null; target = null; gl = null; W = H_ = 0; ready = false;
  }

  return {
    id: '56-night-shift', title: '56 · The Night Shift',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger() { return false; },
    qa: { get view() { return qa.view; }, get metrics() { return qa.metrics; }, get triggerLog() { return qa.triggerLog; }, get triggerEnv() { return qa.triggerEnv; },
      get frames() { return frames; }, get renderScale() { return scale; }, get renderer() { return R3; },
      get glLive() { return tracked ? tracked.live : 0; }, get compiled() { return ready; }, get leftAtDispose() { return leftAtDispose; }, get list() { return { ...list, items: list.items.length }; } },
  };
}

// the #85 manifest. The amount (the brief: "the factory's pace") is the belts' load in this first look: a pace that
// changed a trip's length mid-trip would jump the pictures; the docs page says so
export const MACROS = [
  { slot: 'macro1', name: 'load', label: 'belt load', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'neon', label: 'neon', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [];
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'load', label: 'belt load', kind: 'range', default: 0.5, amount: true },
  { name: 'neon', label: 'neon', kind: 'range', default: 0.5 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.5 },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
export const intensityOf = M.intensityOf;
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};
// the scene host's adapter (experiments/host/adapters.js has the shape). Knobs: beat on 1 (the host's), load 2, neon 3;
// the drop: a section is one finished picture (16 bars), its release at bar 11
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '56 · The Night Shift', hudName: '56 night shift', surface: 'factory',
  theme: { text: '#f4ece0', h3: '#ffb030', label: '#d6cbbd', border: '#1b2a3a', button: '#0a0f15', on: '#1b2a3a', onBorder: '#4fd3e8', link: '#ffb030' },
  drop: [M.SECTION, M.RELEASE_BAR], lanes: ['kick'], knobs: { load: 2, neon: 3 }, macroAliases: ['load', 'neon'],
  // half scale unless the address says; ?list=<name>.json another list (the seam's shape) in the same folder, a name only
  detail: [['renderScale', 0.25, 1, 0.5, 'real'], ['list', 'list.json']],
  hud: m => ` · job ${m.job} ${m.stage} · ${m.items} pictures (${m.list}) · beat ${(m.w ?? 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get nightShift() {
      const m = S.metrics || {}, v = S.view || {};
      return { ...m, render: v.render, three: v.three, calls: v.calls, knobs: knobsOf(params, ['load', 'neon']), controls: state.ctlNow };
    },
  }),
};
