// The dancing machine's game: the teacher, the player, the beat and the marks. The scoring is score.js.
//   ?player=demo  a made-up player (the default away from serve.mjs)      ?walk=15  seconds to walk back before the claps
import { MOVES, CLAP, poseAt, joints } from './moves.js';
import { BEAT, createTrack, poseFromLine, beatMark, delayFrom } from './score.js';
import { fakePlayer } from './player.js';
const $ = i => document.getElementById(i), Q = new URLSearchParams(location.search);
const live = Q.get('player') !== 'demo' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const WALK = Math.round(Number(Q.get('walk') ?? (live ? 15 : 3)) / BEAT / 4) * 4 || 4;
const ORDER = ['arms-up', 'side-punch', 'step-touch', 'robot', 'disco', 'star'];
// the demo's player: what goes wrong, move by move, so that every mark is seen
const DEMO = [{}, { late: 0.12 }, {}, { other: true }, { size: 0.62 }, {}];
const PARTS = []; { let at = 0; const add = (kind, n, move, i) => { PARTS.push({ kind, n, move, i, from: at }); at += n; };
  add('walk', WALK); add('clap', 8, CLAP); ORDER.forEach((id, i) => { const m = MOVES.find(x => x.id === id); add('watch', 8, m, i); add('do', 16, m, i); }); add('end', 4); }
const END = PARTS[PARTS.length - 1].from + 2, WORD = { great: 'Great!', good: 'Good', miss: 'Missed', unseen: '' }, POINTS = { great: 100, good: 60, miss: 0, unseen: 0 };
$('who').textContent = live ? 'Stand 2 to 3 m from the camera, whole body in the picture.' : 'This is a demo with a made-up player. It plays well, late, on the wrong side and half-heartedly, to show the marks.';
if (!live) $('go').textContent = 'Play the demo';

let ac = null, t0 = 0, wall = 0, sent = 0, track = createTrack(), pose = null, held = {}, delay = 0.1, marks = [], judged = null, streak = 0, best = 0, points = 0, part = null, popAt = -9, view = { s: null, x: 0, y: 0 }, fakeAt = 0;
const now = () => Date.now() / 1000;
function take(d) { const p = poseFromLine(d); if (!p) return; track.add(p); pose = p; for (const n in p.j) held[n] = [p.j[n], p.t]; }
if (live) new EventSource('events').onmessage = e => { try { take(JSON.parse(e.data)); } catch {} };
const fakes = DEMO.map((o, i) => fakePlayer({ ...o, seed: i + 3 }));

function hit(t, strong) { const o = ac.createOscillator(), v = ac.createGain(); o.frequency.setValueAtTime(strong ? 190 : 140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); v.gain.setValueAtTime(strong ? 0.9 : 0.65, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.25); }
function tick(t, hz, a) { const o = ac.createOscillator(), v = ac.createGain(); o.type = 'square'; o.frequency.value = hz; v.gain.setValueAtTime(a, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.05); o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.06); }
function sound() { while (ac && sent < END && t0 + sent * BEAT < ac.currentTime + 0.3) { const q = PARTS.find(x => sent < x.from + x.n), i = sent - q.from, t = t0 + sent * BEAT; hit(t, i % 4 === 0); tick(t + BEAT / 2, 6000, 0.05); if (q.kind === 'watch' && i >= 4) tick(t, 1100, 0.14); sent++; } }

const cv = $('stage'), g = cv.getContext('2d');
function figure(j, cx, fy, u, body, L, R) {
  const at = n => [cx + j[n][0] * u, fy - j[n][1] * u];
  const line = (c, w, ...k) => { k = k.filter(n => j[n]); if (k.length < 2) return; g.strokeStyle = c; g.lineWidth = w * u; g.lineCap = g.lineJoin = 'round'; g.beginPath(); k.forEach((n, i) => g[i ? 'lineTo' : 'moveTo'](...at(n))); g.stroke(); };
  line(body, 0.15, 'hl', 'kl', 'fl'); line(body, 0.15, 'hr', 'kr', 'fr');
  if (j.sl && j.sr && j.hl && j.hr) { g.fillStyle = g.strokeStyle = body; g.lineWidth = 0.13 * u; g.beginPath(); ['sl', 'sr', 'hr', 'hl'].forEach((n, i) => g[i ? 'lineTo' : 'moveTo'](...at(n))); g.closePath(); g.stroke(); g.fill(); }
  line(L, 0.115, 'sl', 'el', 'wl'); line(R, 0.115, 'sr', 'er', 'wr');
  if (j.head) { g.fillStyle = body; g.beginPath(); g.arc(...at('head'), 0.125 * u, 0, 7); g.fill(); }
}
// the player's joints at the teacher's size, feet on the same floor
function mine() {
  if (!pose || now() - pose.t > 1) return null;
  const j = {}; for (const n in held) if (pose.t - held[n][1] < 0.35) j[n] = held[n][0];
  if (!(j.sl && j.sr && j.hl && j.hr)) return null;
  const mx = (a, b, k) => (a[k] + b[k]) / 2, hx = mx(j.hl, j.hr, 0), sy = mx(j.sl, j.sr, 1), hy = mx(j.hl, j.hr, 1), body = Math.hypot(mx(j.sl, j.sr, 0) - hx, sy - hy), low = Math.min(j.fl ? j.fl[1] : hy - 1.76 * body, j.fr ? j.fr[1] : hy - 1.76 * body);
  const k = view.s === null ? 1 : 0.04; view.s = (view.s ?? 0) + k * (0.5 / body - (view.s ?? 0)); view.x += (k === 1 ? 1 : 0.01) * (hx - view.x); view.y += (k === 1 ? 1 : 0.08) * (low - view.y);
  const o = {}; for (const n in j) o[n] = [(j[n][0] - view.x) * view.s, (j[n][1] - view.y) * view.s + 0.06];
  const s = [mx(o.sl, o.sr, 0), mx(o.sl, o.sr, 1)], h = [mx(o.hl, o.hr, 0), mx(o.hl, o.hr, 1)]; o.head = [s[0] + 0.5 * (s[0] - h[0]), s[1] + 0.26]; return o;
}
function dots(p) { $('beats').innerHTML = '<i></i>'.repeat(15); $('beats').hidden = false; }
function judge(b) {   // every beat once, when its two beats and the delay are over
  for (const p of PARTS) { if (p.kind !== 'do') continue; for (let k = 1; k < 16; k++) { const key = p.i * 100 + k; if (key <= judged || b < p.from + k + 0.6 + delay / BEAT) continue; judged = key;
    const r = beatMark(track, p.move, k, wall + p.from * BEAT, delay); marks.push({ i: p.i, k, mark: r.mark, lag: r.lag });
    if (r.mark !== 'unseen') { streak = r.mark === 'miss' ? 0 : streak + 1; best = Math.max(best, streak); } points += POINTS[r.mark];
    if (part && part.i === p.i && $('beats').children[k - 1]) $('beats').children[k - 1].className = r.mark;
    $('mark').textContent = WORD[r.mark]; $('mark').style.color = { great: '#ffd91f', good: '#7df0d0', miss: '#ff9c82' }[r.mark] || '#fff'; popAt = b; } }
  $('points').textContent = points; $('streak').textContent = streak > 2 ? streak + ' in a row' : '';
}
function enter(p) {
  part = p; $('title').textContent = { walk: 'Take your place', clap: 'Clap above your head', end: 'Done' }[p.kind] || p.move.name;
  $('how').textContent = { walk: 'Whole body in the picture, facing the screen', clap: CLAP.how + '. This sets the timing', watch: 'Watch: ' + (p.move?.how || ''), do: 'Your turn', end: '' }[p.kind];
  if (p.kind === 'watch') dots(); $('mark').textContent = '';
}
function frame() {
  requestAnimationFrame(frame);
  const d = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  const u = Math.min(h * 0.28, w * 0.19), fy = h * 0.88, b = ac ? (now() - wall) / BEAT : performance.now() / 1000 / BEAT;
  let p = ac ? PARTS.find(x => b < x.from + x.n) || PARTS[PARTS.length - 1] : null;
  if (ac && p !== part) enter(p);
  const i = p ? b - p.from : b, move = p ? p.move : MOVES[Math.floor(b / 8) % 8];
  if (!live && now() - fakeAt > 1 / 31) { fakeAt = now(); const f = fakes[p?.i ?? 0]; take(f.line(now(), p && (p.kind === 'do' || p.kind === 'clap') ? move : null, i)); }
  if (ac && p.kind === 'watch' && p.i === 0 && i < 1) { const c = PARTS[1], r = delayFrom(track, CLAP, 1, 8, wall + c.from * BEAT); delay = r.delay; }
  if (ac) judge(b);
  g.fillStyle = '#0f2496'; for (const x of [0.33, 0.7]) { g.beginPath(); g.ellipse(w * x, fy, u * 1.0, u * 0.13, 0, 0, 7); g.fill(); }
  figure(joints(move ? poseAt(move, Math.max(0, i)) : poseAt(CLAP, 0, 0)), w * 0.33, fy, u, '#ffd91f', '#ff7a59', '#ffffff');
  const me = mine(); if (me) { g.globalAlpha = p && p.kind === 'watch' ? 0.45 : 1; figure(me, w * 0.7, fy, u, '#7df0d0', '#ff7a59', '#ffffff'); g.globalAlpha = 1; }
  $('big').textContent = !p ? '' : p.kind === 'walk' ? Math.ceil((p.n - i) * BEAT) : p.kind === 'watch' && i >= 4 ? 8 - Math.floor(i) : p.kind === 'clap' ? Math.floor(Math.max(0, i)) % 8 + 1 : '';
  $('mark').style.opacity = ac && b - popAt < 0.9 ? 1 : 0;
  if (ac && b >= END) finish();
}
function finish() {
  ac.close(); ac = null; part = null; $('title').textContent = 'You scored ' + points; $('how').textContent = ''; $('tally').hidden = $('beats').hidden = true; $('mark').textContent = '';
  const row = ORDER.map((id, i) => { const m = marks.filter(x => x.i === i && x.mark !== 'unseen'); return { name: MOVES.find(x => x.id === id).name, n: m.length, v: m.length ? m.reduce((a, x) => a + POINTS[x.mark], 0) / m.length : 0 }; });
  const hits = marks.filter(x => x.mark === 'great' || x.mark === 'good').map(x => x.lag).sort((a, b) => a - b), lag = hits.length ? Math.round(1000 * hits[hits.length >> 1]) : null;
  $('text').innerHTML = `<ul>${row.map(r => `<li><span>${r.name}</span><b style="width:${r.v}%"></b><span>${r.n ? Math.round(r.v) + '%' : '–'}</span></li>`).join('')}</ul><p>Longest streak: ${best} beats. ${lag === null ? '' : Math.abs(lag) < 25 ? 'Your timing is right on the beat.' : `You run about ${Math.abs(lag)} ms ${lag > 0 ? 'late' : 'early'}.`}</p>`;
  $('go').textContent = 'Play again'; $('panel').hidden = false; window.result = { points, best, lag, delay, row, marks };
}
$('go').onclick = () => {
  if (live) document.documentElement.requestFullscreen?.()?.catch(() => {});
  ac = new AudioContext(); ac.resume(); t0 = ac.currentTime + 0.25; wall = now() + 0.25 + (ac.outputLatency || ac.baseLatency || 0); sent = 0;
  marks = []; judged = -1; streak = best = points = 0; popAt = -9; track = createTrack(); delay = 0.1; $('panel').hidden = true; $('tally').hidden = false; $('beats').hidden = true;
};
setInterval(sound, 60); frame();
