// The conductor page (#188 Task 1, experiments/clock-conductor.html): clock.js's read-only tracker tee for the shadow
// (R3), the page's pure parts (experiments/conductor.mjs: decks, crossfade, shadow beats, bar lamp, calibrate, keys),
// the server's mark names and 64 KB line limit (R9), marks-apply's barOk report (A7b), and the page's inline module
// (its imports are served, its syntax compiles). No browser here; the headless smoke run is separate.
//   node --test qa/runner/test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as C from '../../../experiments/conductor.mjs';
import * as S from '../../conduct-serve.mjs';
import * as A from '../../marks-apply.mjs';
const require = createRequire(import.meta.url);
const Clock = require('../../../experiments/clock.js');
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function fakeContext() {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  return { currentTime: 0, sampleRate: 48000, outputLatency: 0, baseLatency: 0, destination: { connect() {} }, resume() {},
    createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
    createOscillator: () => ({ frequency: param(), connect() {}, start() {}, stop() {} }),
    createBufferSource: () => ({ buffer: null, connect() {}, start() {}, stop() {} }),
    createBiquadFilter: () => ({ type: '', frequency: { value: 0 }, connect() {} }),
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }) };
}
function stubTracker(bpm, seen) {
  const P = 60 / bpm;
  return { jumps: [], state: 'locked', confidence: 0.9, hasModel: true, get bpm() { return bpm; }, push(f) { seen.push(['tracker', f.t]); },
    beatsAt: t => t / P, timeOf: b => b * P, tap() {}, scaleTempo() { seen.push(['scale']); },
    snapshot() { return { state: 'locked', confidence: 0.9, octaveLock: null, bpm, tapped: false, lastJump: null }; } };
}

test('clock.onTrackerFrame (R3): every frame the tracker gets, in order, after it; unsubscribe; a throwing listener harms nothing; null off line', () => {
  const seen = [], ctx = fakeContext();
  const c = Clock.create({ source: 'line', settings: { bpm: 120, bpb: 4, muted: true, kick: C.KICK_QUARTERS, snare: C.SILENT, hat: C.SILENT },
    audioContext: () => ctx, timers: false, pump: true, tracker: stubTracker(120, seen), lineFeed: true, keys: false });
  c.start();
  const off = c.onTrackerFrame(f => seen.push(['tee', f.t]));
  c.onTrackerFrame(() => { throw new Error('boom'); });
  for (const t of [0.01, 0.02, 0.03]) { ctx.currentTime = t; c.lineFrame({ t, flux: 0 }); }
  off();
  ctx.currentTime = 0.04; c.lineFrame({ t: 0.04, flux: 0 });
  assert.deepEqual(seen, [['tracker', 0.01], ['tee', 0.01], ['tracker', 0.02], ['tee', 0.02], ['tracker', 0.03], ['tee', 0.03], ['tracker', 0.04]]);
  c.fix('x2', undefined, { origin: 'qa' });
  assert.deepEqual(seen.at(-1), ['scale'], 'fixes reach the clock\'s tracker only: the tee hands out frames, nothing else');
  assert.equal(Clock.create({ source: 'metronome', audioContext: fakeContext, timers: false, keys: false }).onTrackerFrame(() => {}), null);
});

test('conductor.mjs: deck positions, equal-power fade, shadow beats once each, the bar lamp on a "1"', () => {
  const d = { at: 10, offsetS: 30 };
  assert.equal(C.deckPosMs(d, 12.5), 32500);
  assert.equal(C.deckCtxAt(d, 32500), 12.5);
  for (const x of [0, 0.3, 0.5, 1]) { const [a, b] = C.xfadeGains(x); assert.ok(Math.abs(a * a + b * b - 1) < 1e-12); }
  assert.deepEqual(C.xfadeGains(0).map(v => Math.round(v * 1e9) / 1e9), [1, 0]);
  const count = C.beatCounter(), beatsAt = t => (t - 1) * 2, timeOf = b => 1 + b / 2;   // 120 BPM from t = 1 s
  assert.deepEqual(count(beatsAt, timeOf, 0.5), [], 'no model yet');
  assert.deepEqual(count(beatsAt, timeOf, 1.2), [], 'the first call only starts counting');
  assert.deepEqual(count(beatsAt, timeOf, 2.6), [1.5, 2, 2.5]);
  assert.deepEqual(count(beatsAt, timeOf, 2.7), [], 'never twice');
  const beats = [{ ms: 500, pos: 4 }, { ms: 1000, pos: 1 }, { ms: 1500, pos: 2 }];
  assert.deepEqual(C.barLamp(beats, 1050), { on: true, beat: 1 });
  assert.equal(C.barLamp(beats, 1200).on, false, 'too far from the 1');
  assert.equal(C.barLamp(beats, 1500).on, false, 'beat 2');
  assert.equal(C.barLamp([], 1000).on, false);
});

test('conductor.mjs: calibrate steps accelerate and clamp (R10); venue profiles round-trip, bad files refused', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 20].map(C.calStep), [1, 1, 2, 2, 4, 4, 8, 8, 10, 10]);
  assert.deepEqual([C.clampOffset(-500), C.clampOffset(250), C.clampOffset(750), C.clampOffset('12.4')], [-100, 250, 500, 12]);
  assert.equal(C.OFFSET_MAX, 500, 'up to +500 ms (19 Nov, for the Resolume route; removed 13 Dec, the range stays)');
  const p = { club: { offsetMs: 35 }, 'home desk': { offsetMs: -4 } };
  assert.deepEqual(C.importProfiles(C.exportProfiles(p)), p);
  assert.throws(() => C.importProfiles('{"profiles":{}}'), /version 1/);
  assert.throws(() => C.importProfiles(JSON.stringify({ version: 1, profiles: { x: { offsetMs: 'a' } } })), /profile x/);
  assert.equal(C.importProfiles(JSON.stringify({ version: 1, profiles: { far: { offsetMs: 999 } } })).far.offsetMs, C.OFFSET_MAX, 'an imported profile clamps to OFFSET_MAX (500 since 19 Nov)');
});

test('conductor.mjs pageKey: M [ ] Shift+S Space N K Alt+,/. are the page\'s; Shift + the clock\'s keys and typing are not', () => {
  const k = (code, mods = {}) => C.pageKey({ code, target: { tagName: 'BODY' }, ...mods });
  assert.deepEqual([k('KeyM'), k('BracketLeft'), k('BracketRight'), k('KeyS', { shiftKey: true }), k('Space'), k('KeyN'), k('KeyK')].map(a => a && a.type),
    ['mark', 'step', 'step', 'barOk', 'playPause', 'next', 'keyLamp']);
  assert.deepEqual([k('BracketLeft').delta, k('BracketRight').delta], [-1, 1]);
  assert.deepEqual([k('Comma', { altKey: true }).dir, k('Period', { altKey: true, repeat: true }).dir], [-1, 1], 'Alt held repeats (acceleration)');
  for (const x of [k('KeyA', { shiftKey: true }), k('Digit1', { shiftKey: true }), k('Comma', { shiftKey: true }), k('KeyM', { ctrlKey: true }), k('KeyM', { repeat: true }), k('KeyS')]) assert.equal(x, null);
  assert.equal(C.pageKey({ code: 'KeyM', target: { tagName: 'INPUT', type: 'text' } }), null, 'typing a venue name');
});

test('conduct-serve: mark names from corpus.json in /api/tracks, a line over 64 KB refused (R9); marks-apply reports barOk, never writes it to corpus', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'conduct-page-')), tracks = path.join(root, 'tracks');
  fs.mkdirSync(tracks);
  fs.writeFileSync(path.join(tracks, 'some-stem.flac'), Buffer.alloc(16));
  fs.writeFileSync(path.join(root, 'corpus-map.json'), JSON.stringify({ version: 1, tracks: { 'one-more-time': 'some-stem' } }));
  const srv = http.createServer(S.createHandler({ tracksDir: tracks, sessionsDir: path.join(root, 'sessions') }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const [t] = await (await fetch(`${base}/api/tracks`)).json();
    assert.deepEqual([t.id, t.marks], ['one-more-time', ['breakdownIn', 'kickBack']]);
    const big = JSON.stringify({ type: 'key', ctx: 1, shown: false, pad: 'x'.repeat(70000) });
    const r = await fetch(`${base}/log/conductor-20261109-170000`, { method: 'POST', body: big + '\n' });
    assert.equal(r.status, 400);
    assert.match((await r.json()).lines[0], /over 64 KB/);
    assert.equal((await fetch(`${base}/experiments/conductor.mjs`)).status, 200, 'the page\'s module is served');
  } finally { await new Promise(r => srv.close(r)); fs.rmSync(root, { recursive: true, force: true }); }
  const marks = [{ id: 'opus', name: 'barOk', beat: 96, atMs: 45000, rawMs: 45020, markSource: 'key' }];
  const text = fs.readFileSync(path.join(REPO, 'qa', 'corpus.json'), 'utf8');
  const c = A.applyToCorpus(text, marks);
  assert.equal(c.text, text, 'barOk never goes to corpus.json');
  assert.deepEqual(A.barOkLines(marks), ['grid opus: barOk confirmed with Shift+S on beat 96 (set barOk: true in its sidecar on the box)']);
});

test('clock-conductor.html: its module imports are files the server serves, the inline module compiles, the scripts it loads exist', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  const mod = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const imports = [...mod.matchAll(/from '([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(imports.sort(), ['../qa/conduct-log.mjs', '../qa/conduct-rec.mjs', '../qa/marks.mjs', './conductor.mjs', './corrections.mjs', './sources.mjs']);   // sources.mjs: the beat sources board (#327)
  for (const i of imports) {
    if (i.startsWith('../qa/')) assert.ok(S.BROWSER_MODULES.includes(path.basename(i)), `${i} is served`);
    assert.ok(fs.existsSync(path.join(REPO, 'experiments', i)), `${i} exists`);
  }
  for (const s of [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1])) assert.ok(fs.existsSync(path.join(REPO, 'experiments', s)), s);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'conduct-html-')), f = path.join(tmp, 'page.mjs');
  try {
    fs.writeFileSync(f, mod);
    execFileSync(process.execPath, ['--check', f], { encoding: 'utf8' });   // throws with the syntax error
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  for (const id of ['lampBeat', 'lampKick', 'lampBar', 'bpmShadow', 'offset', 'profiles', 'markName']) assert.ok(html.includes(`id="${id}"`), id);
});

test('clock-conductor.html Help: a Help button and a hidden panel with the guide steps, ? toggles it, plain ASCII only (#205 font rule)', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  const btn = /<button id="help"[^>]*>([^<]*)<\/button>/.exec(html);
  assert.ok(btn, 'a Help button in the header');
  assert.equal(btn[1], 'Help');
  const panel = /<div id="helpPanel" hidden>([\s\S]*?)<\/div>/.exec(html);
  assert.ok(panel, 'the panel starts hidden');
  for (const s of ['Load to NEXT', 'Play / pause', 'Crossfade', 'Shift+F', 'Shift+S', 'Download log']) assert.ok(panel[1].includes(s), s);
  assert.ok(/^[\x20-\x7e\n\t]*$/.test(btn[0] + panel[1]), 'no glyph outside ASCII in the new labels');
  assert.match(html, /\$\('help'\)\.onclick = toggleHelp/);
  assert.match(html, /a\.type === 'help'\) toggleHelp\(\)/);
  const k = C.pageKey({ key: '?', code: 'Slash', shiftKey: true, target: { tagName: 'BODY' } });
  assert.equal(k && k.type, 'help');
  assert.equal(C.pageKey({ key: '?', code: 'Slash', shiftKey: true, target: { tagName: 'INPUT', type: 'text' } }), null, 'typing a ? in the venue name');
  assert.ok(fs.existsSync(path.join(REPO, 'qa', 'CONDUCTOR_GUIDE.md')), 'the full guide');
});

test('clock-conductor.html layout: long text cannot widen a column or push the header buttons away', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.match(css, /main\{[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/, 'columns may shrink below their content');
  assert.match(css, /section\{[^}]*min-width:0/);
  assert.match(css, /\.banner,\.badge\{[^}]*max-width:22ch[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/, 'badges cut long text');
  assert.match(css, /\.actions\{[^}]*margin-left:auto[^}]*flex:none/, 'the buttons never shrink or wrap away');
  assert.match(css, /\.deck \.name,#msg,#lastFix,#bar1,#tail\{overflow-wrap:anywhere\}/);
  const actions = /<span class="actions">([\s\S]*?)<\/span>/.exec(html);
  assert.ok(actions, 'the header buttons sit in one group');
  for (const id of ['start', 'download', 'help']) assert.ok(actions[1].includes(`id="${id}"`), id);
  for (const id of ['input', 'session', 'scored', 'logState']) assert.match(html, new RegExp(`\\$\\('${id}'\\)\\.textContent = \\$\\('${id}'\\)\\.title =`), `${id} keeps its full text in title`);
});

test('clock-conductor.html band bars: a fixed ASCII label row from Clock.BANDS, built once, the kick label marked', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /<div class="bands" id="bands"><\/div>\s*<div class="bandLabels" id="bandLabels"><\/div>/, 'the labels sit right under the bars');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.match(css, /\.bandLabels\{display:flex;gap:4px/, 'the same flex and gap as the bars, so each label lines up with its bar');
  assert.match(css, /\.bandLabels>span\{flex:1;min-width:0/);
  const map = /const BAND_LABELS = (\{[^}]*\});/.exec(html);
  assert.ok(map, 'one label per band');
  const labels = Function(`return ${map[1]}`)();
  assert.deepEqual(Clock.BANDS.map(b => labels[b]), ['sub', 'kick', 'low', 'lo-mid', 'mid', 'hi-mid', 'pres', 'air']);
  assert.ok(Object.values(labels).every(s => /^[\x20-\x7e]+$/.test(s)), 'ASCII only (#205)');
  const mod = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  assert.equal((mod.match(/\$\('bandLabels'\)\.innerHTML/g) || []).length, 1, 'built once');
  assert.ok(!/function monitor[\s\S]*bandLabels[\s\S]*function drawWheel/.test(mod), 'not in the per-frame monitor');
  assert.match(mod, /b === 'kick' \? ' class="k"'/, 'the kick label is marked');
});

test('clock-conductor: a red "Clock is off" banner when the page is not a secure context or the tracker failed; ASCII text', () => {
  assert.equal(C.clockWarning({ secure: true, status: 'listening' }), null, 'localhost / https: no banner');
  assert.equal(C.clockWarning({ secure: true }), null, 'before the audio starts: no banner');
  const lan = C.clockWarning({ secure: false });   // window.isSecureContext stubbed false: http://<LAN address>
  assert.equal(lan, 'Clock is off: this address is not secure. Open http://localhost:8790/ from the pin of the show (sh tools/start-show.sh <pin>; the ssh tunnel is the fallback, see Help).');
  assert.equal(C.clockWarning({ secure: false, status: 'error', error: 'AudioWorklet is not available' }), `${lan} (AudioWorklet is not available)`);
  assert.match(C.clockWarning({ secure: true, status: 'error', error: 'boom \u2192 x' }), /^Clock is off: the tracker did not start\. Reload the page\. \(boom \? x\)$/);
  for (const w of [lan, C.clockWarning({ secure: true, status: 'error', error: 'caf\u00e9 \u2014 \u00d7' })]) assert.ok(/^[\x20-\x7e]+$/.test(w), `ASCII (#205): ${w}`);
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /<body>\s*<!--[^>]*-->\s*<div id="clockOff" class="clockOff" hidden><\/div>\s*<header>/, 'the banner sits at the top, hidden until needed');
  assert.match(html, /C\.clockWarning\(\{ secure: window\.isSecureContext, status: ts\.status, error: ts\.error \}\)/);
  assert.match(html, /\nshowClockOff\(\);/, 'checked when the page opens, before any audio');
  assert.match(html, /\$\('state'\)\.classList\.toggle\('err', ts\.status === 'error'\)/, 'the State field turns red on error');
  assert.match(html.match(/<style>([\s\S]*?)<\/style>/)[1], /\.err\{color:#ff5a6e/);
});

test('clock-conductor: the band bars are blank without live tracker frames, never full from the all-zero placeholder', () => {
  const B = Clock.BANDS, zeros = Object.fromEntries(B.map(b => [b, 0]));
  assert.deepEqual(C.bandHeights(zeros, B, true), B.map(() => 0), 'the clock reports all 0 before any frame: blank, not 70 px');
  assert.deepEqual(C.bandHeights(undefined, B, true), B.map(() => 0));
  const real = { sub: -20, kick: -10, low: -30, lowMid: -40, mid: -50, upperMid: -60, presence: -70, air: -90 };
  assert.deepEqual(C.bandHeights(real, B, false), B.map(() => 0), 'no frames (status error): blank');
  assert.deepEqual(C.bandHeights(real, B, true), [54, 63, 45, 36, 27, 18, 9, 0]);
  assert.deepEqual(C.bandHeights({ ...real, kick: NaN, air: 5 }, B, true).slice(0, 2), [54, 0], 'NaN draws empty');
  assert.equal(C.bandHeights({ ...real, air: 5 }, B, true)[7], C.BAND_MAX_PX, 'a real loud band still reaches the top');
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /const bandsLive = ts\.status === 'listening' && performance\.now\(\) - lastFrameMs < 1000;/);
  assert.match(html, /C\.bandHeights\(r\.bands, Clock\.BANDS, bandsLive\)/);
  assert.ok(!/r\.bands\[b\] \|\| 0\) \+ 80/.test(html), 'the old 0 -> full-height mapping is gone');
});

test('clock-conductor.html: no function shadows the page\'s top-level state (a local `live` read decks[live] in its TDZ, #208)', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  const mod = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const top = new Set();
  for (const m of mod.matchAll(/^(?:let|const) ([^;=]+(?:=[^;]*)?);/gm)) for (const part of m[1].split(',')) { const n = /^\s*([A-Za-z_$][\w$]*)\s*(=|$)/.exec(part); if (n) top.add(n[1]); }
  for (const name of ['live', 'fade', 'decks', 'tracks', 'clock', 'log']) assert.ok(top.has(name), `${name} is top-level state`);
  const inner = [...mod.matchAll(/^[ \t]+(?:let|const) ([A-Za-z_$][\w$]*)\b/gm)].map(m => m[1]);
  const shadows = inner.filter(n => ['live', 'fade', 'decks', 'tracks', 'clock', 'log', 'shadow', 'ctx'].includes(n));
  assert.deepEqual(shadows, [], `locals shadowing page state: ${shadows.join(', ')}`);
});

test('hand-held mode on the page (#239): Shift+U is the page\'s auto-hold key, Shift+L the clock\'s hold; the HOLD / SUSPECT lamps and the mode line; auto-hold kept in localStorage, default off', () => {
  const k = (code, mods = {}) => C.pageKey({ code, target: { tagName: 'BODY' }, ...mods });
  assert.equal(k('KeyU', { shiftKey: true }).type, 'autoHold');
  assert.equal(k('KeyL', { shiftKey: true }), null, 'the page leaves Shift+L to the clock (FIX_KEYS)');
  assert.equal(k('KeyU'), null, 'U alone does nothing');
  const src = fs.readFileSync(path.join(REPO, 'experiments', 'clock.js'), 'utf8');
  assert.match(src, /KeyL: \['hold'\]/);
  assert.doesNotMatch(src, /KeyU:/, 'Shift+U is free in the clock');
  assert.deepEqual(C.holdLamps({ held: { on: true, suspect: false } }, false), { hold: true, suspect: false, mode: 'auto-hold: off' });
  assert.deepEqual(C.holdLamps({ held: { on: true, suspect: true } }, true), { hold: true, suspect: true, mode: 'auto-hold: on' });
  assert.deepEqual(C.holdLamps({ held: { on: false, suspect: true } }, false), { hold: false, suspect: false, mode: 'auto-hold: off' }, 'not held: no suspect lamp');
  assert.deepEqual(C.holdLamps({}, undefined), { hold: false, suspect: false, mode: 'auto-hold: off' });
  assert.deepEqual([C.autoHoldStored('on'), C.autoHoldStored('off'), C.autoHoldStored(null), C.autoHoldStored('true')], [true, false, false, false], 'default off');
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  for (const id of ['lampHold', 'lampSuspect', 'autoHoldMode', 'autoHold']) assert.ok(html.includes(`id="${id}"`), id);
  const hold = /<button data-fix="hold"[^>]*>([^<]*)<\/button>/.exec(html), auto = /<button id="autoHold"[^>]*>([^<]*)<\/button>/.exec(html);
  assert.ok(hold && auto, 'the hold and auto-hold buttons');
  assert.ok(/^[\x20-\x7e]+$/.test(hold[0] + auto[0]), 'ASCII labels (#205)');
  assert.equal(hold[1], 'hold Shift+L'); assert.equal(auto[1], 'auto-hold Shift+U');
  const panel = /<div id="helpPanel" hidden>([\s\S]*?)<\/div>/.exec(html)[1];
  for (const s of ['Shift+L', 'Shift+U', 'Suspect lamp']) assert.ok(panel.includes(s), `Help: ${s}`);
  assert.match(html, /a\.type === 'autoHold'\) toggleAutoHold\(\)/, 'the key is wired');
  assert.match(html, /pageStorage\.setItem\(C\.AUTO_HOLD_KEY, clock\.autoHold \? 'on' : 'off'\)/, 'the choice is kept');
  assert.match(html, /if \(C\.autoHoldStored\(autoHoldSaved\)\) setAutoHold\(true, 'fix:key', true\)/, 'restored at load (logged as restored), else off');
  assert.match(html, /MidiController\.create\(\{[^\n]*toggleAutoHold/, 'the controller button goes through the page (kept too)');
  assert.match(html, /\$\('lampHold'\)\.classList\.toggle\('on', hl\.hold\)/);
  assert.match(html, /\$\('lampSuspect'\)\.classList\.toggle\('on', hl\.suspect\)/);
  // c3 (log v3): the clock's hold / holdSuspect when they change, and every hold / auto-hold press, never as a 'fix'
  assert.match(html, /if \(heldOn !== lastHeld\) \{ log\.add\('hold', \{ on: heldOn \}\)/);
  assert.match(html, /if \(suspectOn !== lastSuspect\) \{ log\.add\('holdSuspect', \{ on: suspectOn \}\)/);
  assert.match(html, /log\.add\('holdPress', \{ kind, origin, on: !!j\.on, idx:/);
  assert.equal(C.FIX_KIND.hold, undefined, 'hold is not a hand fix kind');
  assert.equal(C.FIX_KIND.autoHold, undefined);
});

test('conductor monitor (9 Nov sitting): the beat side as 0 or 1/2, "octave hold N bpm" only while held and red when far off', () => {
  assert.deepEqual([C.sideText({ offset: 0 }), C.sideText({ offset: 0.5 }), C.sideText(null), C.sideText({ last: { t: 1 } })], ['0', '1/2', '-', '-']);
  const ts = { lane: { lane: 'broad', side: { offset: 0.5, last: { t: 9, phase: 0.1 } } }, octaveLock: 1088.21 };
  const l = C.laneLine(ts, 55.7);
  assert.equal(l.text, 'lane broad . side 1/2 . octave hold 1088 bpm');
  assert.equal(l.warn, true, '1088 against 55.7: red');
  assert.ok(!/object Object/.test(l.text));
  assert.deepEqual(C.laneLine({ ...ts, octaveLock: null }, 136), { text: 'lane broad . side 1/2', warn: false }, 'no hold: no octave text');
  assert.deepEqual(C.octaveText(136, 136.1), { text: 'octave hold 136 bpm', warn: false });
  assert.equal(C.octaveText(272, 136).warn, true, '2x: red');
  assert.equal(C.octaveText(68, 136).warn, true, '0.5x: red');
  assert.equal(C.laneLine({}, 120).text, '');
  for (const s of [l.text, C.laneLine({ lane: { lane: 'low', side: { offset: 0 } } }, 0).text]) assert.ok(/^[\x20-\x7e]*$/.test(s), 'ASCII (#205)');
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /const ll = C\.laneLine\(ts, r\.bpm\);/);
  assert.match(html, /\$\('lane'\)\.classList\.toggle\('err', ll\.warn\)/);
  assert.ok(!/side\.last/.test(html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]), 'the page no longer prints side.last (an object)');
});

test('conductor decks: an empty deck shows "-", never LIVE; LIVE while playing or as the live deck with a track', () => {
  const deck = (n, o = {}) => ({ n, buffer: null, track: null, playing: false, ...o });
  const full = { buffer: {}, track: { idx: 0 } };
  assert.equal(C.deckTag(deck(0), 0), '-', 'the empty live-index deck before anything plays');
  assert.equal(C.deckTag(deck(1, full), 0), 'NEXT');
  assert.equal(C.deckTag(deck(0, full), 0), 'LIVE');
  assert.equal(C.deckTag(deck(1, { ...full, playing: true }), 0), 'LIVE', 'the outgoing deck still playing in a fade');
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /const tag = C\.deckTag\(d, live\);/);
  assert.equal((html.match(/<span class="tag">-<\/span>/g) || []).length, 2, 'both decks start as "-" (ASCII)');
});

test('conductor load(): a failed fetch or decode says "could not load <name>: <reason>" and logs track/loadError', async () => {
  assert.equal(C.loadErrorText('artist-a', new Error('HTTP 404')), 'could not load artist-a: HTTP 404');
  assert.equal(C.loadErrorText('caf\u00e9', { name: 'EncodingError' }), 'could not load caf?: EncodingError');
  assert.equal(C.loadErrorText('x', undefined), 'could not load x: unknown error');
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  const load = html.match(/async function load\(i, d = nextDeck\(\)\) \{([\s\S]*?)\n\}/)[1];
  assert.match(load, /try \{[\s\S]*decodeAudioData[\s\S]*\} catch \(e\) \{/, 'fetch and decode inside try');
  assert.match(load, /if \(!r\.ok\) throw new Error\(`HTTP \$\{r\.status\}`\)/, 'an HTTP error is an error, not a decode of an error page');
  assert.match(load, /C\.loadErrorText\(want\.label, e\)/);
  assert.match(load, /textContent = text; say\(text\);/, 'on the deck line and in the message line');
  assert.match(load, /event: 'loadError'/);
  const { checkRecord } = await import('../../conduct-score.mjs');
  assert.deepEqual(checkRecord({ type: 'track', ctx: 1.5, idx: 0, event: 'loadError', file: 'a', error: 'HTTP 404' }), [], 'the server takes it (schema v1)');
});

test('conductor state line: written once per change, one line each for state and lane (no overlap)', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  const mod = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  assert.match(mod, /function setText\(id, s\) \{ if \(textCache\[id\] === s\) return;/);
  assert.match(mod, /setText\('state', /);
  assert.match(mod, /setText\('lane', ll\.text\)/);
  assert.ok(!/\$\('(state|lane)'\)\.textContent =/.test(mod), 'no direct per-frame writes left');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.match(css, /#state,#lane\{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1\.3;min-height:1\.3em\}/);
  assert.match(html, /<div class="stateBox"><small>state<\/small><div id="state">-<\/div><small id="lane"><\/small><\/div>/);
});

test('conductor restart (Shift+R): the button and key are wired, it logs a fix record "restart", the guide and Help say when to use it', async () => {
  assert.equal(C.FIX_KIND.restart, 'restart', 'logged as a fix the scorer reads');
  const { checkRecord } = await import('../../conduct-score.mjs');
  assert.deepEqual(checkRecord({ type: 'fix', ctx: 12.5, id: 3, kind: 'restart', origin: 'fix:key', idx: 0, landedCtx: 12.5 }), [], 'schema v1 takes it');
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  const btn = /<button data-fix="restart"[^>]*>([^<]*)<\/button>/.exec(html);
  assert.ok(btn, 'a restart button among the fix buttons');
  assert.ok(/^[\x20-\x7e]+$/.test(btn[0]), `ASCII label (#205): ${btn[0]}`);
  assert.match(html, /if \(j\.kind === 'restart'\) return ' \(the clock starts again\)'/, '"last fix" reads it without fromBeats');
  const src = fs.readFileSync(path.join(REPO, 'experiments', 'clock.js'), 'utf8');
  assert.match(src, /KeyR: \['restart'\]/, 'Shift+R is a clock hand-fix key (origin fix:key, logged by the page like the others)');
  assert.equal(C.pageKey({ code: 'KeyR', shiftKey: true, target: { tagName: 'BODY' } }), null, 'the page leaves Shift+R to the clock');
  const panel = /<div id="helpPanel" hidden>([\s\S]*?)<\/div>/.exec(html)[1];
  assert.match(panel, /If the tempo or the octave hold is wrong and a tap does not fix it, push Shift\+R \(restart\)\. The clock starts again; the music does not stop\./);
  assert.match(panel, /Cmd\+R/, 'the reload stays as a fallback');
  const guide = fs.readFileSync(path.join(REPO, 'qa', 'CONDUCTOR_GUIDE.md'), 'utf8');
  assert.match(guide, /If the tempo or the octave hold is wrong and a tap does not fix it, push "restart" \(Shift\+R\)\. The clock starts again;\n  the music does not stop\./);
  assert.match(guide, /If that does not help: reload the page \(Cmd\+R\)/);
});

test('D4 on the conductor page: an uneven tap logs a rejected fix and flashes the tap button red; a release is marked; guide and Help say how', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /if \(j && j\.rejected\) \{ rec\.rejected = j\.rejected; rec\.spreadPct = j\.spreadPct; flashReject\(\); \}/, 'the rejected tap is logged with its spread and flashes');
  assert.match(html, /else if \(j && j\.type === 'release-scheduled'\) rec\.release = true;/, 'a second x2 / half press is marked as a release');
  assert.match(html, /button\.reject\{background:#c0182b/, 'the red flash style');
  assert.match(html, /querySelector\('\[data-fix="tap"\]'\)/, 'on the tap button');
  assert.match(html, /REJECTED: \$\{j\.tapError === 'double' \? 'double' : 'missed'\} tap/, 'the last-fix line says which tap was wrong');
  // the last tap set next to "last fix": its tempo and count, or why it was rejected (the user 20:27)
  assert.match(html, /<small>last taps:<\/small> <span id="lastTap">/);
  assert.match(html, /if \(kind === 'tap' && j && \(j\.tapBpm \|\| j\.rejected\)\) \$\('lastTap'\)\.textContent = tapNote\(j\);/);
  assert.match(html, /return `rejected: \$\{j\.tapError === 'double' \? 'double' : 'missed'\} tap`;/);
  assert.match(html, /return `\$\{j\.tapBpm\.toFixed\(1\)\} bpm \(\$\{j\.taps\} taps\)`;/);
  assert.match(html, /b\.onclick = e => clock\.fix\([^\n]*eventTs: e\.timeStamp \}\)/, 'the tap button times the tap at its click event');
  const panel = /<div id="helpPanel" hidden>([\s\S]*?)<\/div>/.exec(html)[1];
  assert.match(panel, /Press \/2 again to release it/);
  assert.match(panel, /Tap 4 to 8 times on the beat\. Small timing errors are averaged\./);
  assert.match(panel, /A red flash means a missed or a double tap/);
  assert.ok(/^[\x20-\x7e\s]*$/.test(panel.replace(/<[^>]+>/g, '')), 'Help stays plain ASCII (#205)');
  const guide = fs.readFileSync(path.join(REPO, 'qa', 'CONDUCTOR_GUIDE.md'), 'utf8');
  assert.match(guide, /Press ÷2 again to release it\./);
  assert.match(guide, /Tap 4 to 8 times on the beat\. Small timing errors are averaged\./);
  assert.match(guide, /A red flash means a missed or a double tap/);
  assert.doesNotMatch(guide, /Tap evenly, four or more/, 'the old even-taps rule is gone');
});

// ---------- the phase wheel (the user 10 Nov 20:46; VIZ research): C.phaseWheel on synthetic kicks ----------
// kicks are places on the clock's beat count (b); 136 bpm, 4 beats a bar, the last 8 bars
const W136 = { bpm: 136, bpb: 4, state: 'locked' };
const beatsOf = ms => ms / 1000 * 136 / 60;   // ms at 136 bpm -> beats
const fourOnFloor = (shift = 0, rate = 1, n = 32) => Array.from({ length: n }, (_, k) => ({ b: k * rate + shift + ((k * 7) % 5 - 2) * 0.004 }));
const wheelOf = (ks, o = {}) => C.phaseWheel(ks, { ...W136, ...o });

test('phase wheel: kicks on the clock beat -> marker at 12 o\'clock, "on the beat"', () => {
  const w = wheelOf(fourOnFloor());
  console.log(`wheel on the beat: ${JSON.stringify({ ...w, bins: undefined })}`);
  assert.equal(w.kind, 'on'); assert.equal(w.hint, 'on the beat');
  assert.ok(Math.abs(w.medianMs) <= 5, `${w.medianMs} ms`);
  assert.equal(w.sixShare, 0);
  assert.ok(w.driftDegPerBar !== null && Math.abs(w.driftDegPerBar) < 5, `drift ${w.driftDegPerBar}`);
  assert.equal(w.bins.length, 48); assert.ok(w.bins[0] > 0, 'the ring sits at 12 o\'clock');
});

test('phase wheel: kicks 40 ms BEFORE the clock beat (the clock is late) -> "+10 (Shift+.) about 4 times"', () => {
  const w = wheelOf(fourOnFloor(-beatsOf(40)));
  assert.ok(Math.abs(w.medianMs + 40) <= 4, `${w.medianMs} ms`);
  assert.equal(w.kind, 'nudge'); assert.equal(w.hint, '+10 (Shift+.) about 4 times', 'nudge + = clock ahead');
  const after = wheelOf(fourOnFloor(beatsOf(30)));
  assert.equal(after.hint, '-10 (Shift+,) about 3 times', 'kicks after the beat (the clock is early): -10');
});

test('phase wheel: half a beat off -> the main lobe at 6 o\'clock, "half a beat off: flip (Shift+F)"', () => {
  const w = wheelOf(fourOnFloor(0.5));
  assert.ok(w.sixShare > 0.9, `six ${w.sixShare}`);
  assert.equal(w.kind, 'flip'); assert.equal(w.hint, 'half a beat off: flip (Shift+F)');
  assert.ok(w.bins[24] > 0, 'the lobe at 6 o\'clock (bin 24 of 48)');
});

test('phase wheel: the tempo 3 % off -> the ring turns (> 30 degrees a bar), "tempo wrong: tap 6 to 8 times (Shift+A)"', () => {
  const w = wheelOf(fourOnFloor(0, 1.03));
  console.log(`wheel tempo 3 % off: drift ${w.driftDegPerBar} deg/bar over ${w.driftBars} bars`);
  assert.ok(Math.abs(w.driftDegPerBar) > 30, `drift ${w.driftDegPerBar}`);
  assert.equal(w.kind, 'tap'); assert.equal(w.hint, 'tempo wrong: tap 6 to 8 times (Shift+A)');
  const slow = wheelOf(fourOnFloor(0, 0.97));
  assert.equal(slow.kind, 'tap', `3 % slow too: drift ${slow.driftDegPerBar}`);
  assert.ok(slow.driftDegPerBar < 0 && w.driftDegPerBar > 0, 'the sign shows which way it turns');
});

test('phase wheel: free-run (not locked) -> grey, the state word instead of a hint', () => {
  for (const s of ['acquire', 'free-run']) {
    const w = wheelOf(fourOnFloor(), { state: s });
    assert.equal(w.grey, true); assert.equal(w.kind, 'state'); assert.equal(w.hint, s);
  }
  assert.equal(wheelOf(fourOnFloor(), { state: null }).hint, 'no clock');
});

test('phase wheel: a 2-step kick (1 and the and of 3) with a correct clock -> marker at 12, "on the beat", no flip, no tap', () => {
  const ks = [];
  for (let bar = 0; bar < 8; bar++) ks.push({ b: bar * 4 }, { b: bar * 4 + 2.5 });
  const w = wheelOf(ks);
  console.log(`wheel 2-step: ${JSON.stringify({ ...w, bins: undefined })}`);
  assert.equal(w.medianMs, 0, 'marker at 12 o\'clock');
  assert.equal(w.hint, 'on the beat');
  assert.ok(w.six > 0 && w.twelve > 0, 'two lobes: 12 and 6 (the groove)');
  assert.equal(w.driftDegPerBar, null, 'bars pointing two ways do not count as drift');
});

test('the conductor page draws the wheel instead of the dots, exposes its numbers on __qa, ASCII text; Help and guide say how to read it', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /<canvas id="wheel" width="220" height="220"><\/canvas>/);
  assert.doesNotMatch(html, /id="scatter"/, 'the orange-dot strip is gone');
  assert.match(html, /const wv = C\.phaseWheel\(kicks, \{ bpm: /, 'the numbers come from the tested module');
  assert.match(html, /wheel: \(\) => wheelNow && \{ medianMs: wheelNow\.medianMs, sixShare: wheelNow\.sixShare/, '__qa.conductor.wheel()');
  assert.match(html, /driftDegPerBar: wheelNow\.driftDegPerBar, hint: wheelNow\.hint/);
  const fn = /function drawWheel\(ts\) \{([\s\S]*?)\n\}/.exec(html)[1];
  for (const s of fn.match(/fillText\(([^;]*)\)/g) || []) assert.ok(/^[\x20-\x7e]*$/.test(s), `canvas text is ASCII: ${s}`);
  const legend = /<div class="wheelLegend">([\s\S]*?)<\/div>/.exec(html)[1].replace(/<[^>]+>/g, '');
  assert.ok(/^[\x20-\x7e\s]*$/.test(legend), 'the legend is ASCII (#205)');
  assert.match(legend, /Top = the clock beat/);
  const panel = /<div id="helpPanel" hidden>([\s\S]*?)<\/div>/.exec(html)[1];
  assert.match(panel, /Read the wheel: top = the clock beat\. The line under it names the key to push\./);
  assert.doesNotMatch(panel, /Dots at the two edges/);
  const guide = fs.readFileSync(path.join(REPO, 'qa', 'CONDUCTOR_GUIDE.md'), 'utf8');
  assert.match(guide, /Phase wheel \(it replaces the orange dots\)/);
  assert.match(guide, /"tempo wrong: tap 6 to 8 times \(Shift\+A\)"/);
  assert.doesNotMatch(guide, /^- Orange dots/m);
  // every hint the module can give is ASCII
  for (const h of ['on the beat', '+10 (Shift+.) about 4 times', 'half a beat off: flip (Shift+F)', 'tempo wrong: tap 6 to 8 times (Shift+A)']) {
    assert.ok(/^[\x20-\x7e]+$/.test(h));
  }
});

// ---------- the wheel hint in the session log (the user 10 Nov 22:27) ----------
test('wheel log: a hint that holds 0.5 s writes exactly one record (ctx = when it began); a flicker shorter than 0.5 s writes none', () => {
  const log = C.wheelHintLog();
  const on = { kind: 'on', hint: 'on the beat', medianMs: 3, sixShare: 0, driftDegPerBar: 1, grey: false };
  const flip = { kind: 'flip', hint: 'half a beat off: flip (Shift+F)', medianMs: null, sixShare: 0.9, driftDegPerBar: 0, grey: false };
  const tap = { kind: 'tap', hint: 'tempo wrong: tap 6 to 8 times (Shift+A)', medianMs: 40, sixShare: 0.3, driftDegPerBar: 45, grey: false };
  const grey = { kind: 'state', hint: 'acquire', medianMs: null, sixShare: 0, driftDegPerBar: null, grey: true };
  const recs = [];
  const run = (w, from, to) => { for (let t = from; t < to - 1e-9; t += 1 / 60) { const r = log(+t.toFixed(4), w); if (r) recs.push(r); } };
  run(on, 10, 11.5);               // on the beat for 1.5 s: one record
  assert.equal(recs.length, 1);
  assert.equal(recs[0].kind, 'on'); assert.equal(recs[0].hint, 'on the beat'); assert.ok(Math.abs(recs[0].ctx - 10) < 1e-6, `ctx = when it began: ${recs[0].ctx}`);
  assert.deepEqual([recs[0].medianMs, recs[0].sixShare, recs[0].driftDegPerBar], [3, 0, 1]);
  run(flip, 11.5, 11.8);           // a 0.3 s flicker: nothing
  run(on, 11.8, 13);               // back to the logged hint: nothing
  assert.equal(recs.length, 1, 'a flicker shorter than 0.5 s writes no record');
  run(tap, 13, 13.7);              // tap holds 0.7 s: one record
  assert.equal(recs.length, 2); assert.equal(recs[1].kind, 'tap'); assert.ok(Math.abs(recs[1].ctx - 13) < 1e-6);
  run(grey, 13.7, 15);             // not locked: kind grey, the state word
  assert.equal(recs.length, 3); assert.equal(recs[2].kind, 'grey'); assert.equal(recs[2].hint, 'acquire');
  run(grey, 15, 20);
  assert.equal(recs.length, 3, 'the same hint is never logged twice in a row');
  assert.equal(C.WHEEL_HOLD_S, 0.5);
  assert.deepEqual([C.wheelKind(on), C.wheelKind(grey), C.wheelKind(null)], ['on', 'grey', 'none']);
});

test('wheel log on the page: a "wheel" record through log.add with the state, the LIVE track and posMs; samples carry wheel { kind, ms }; the log takes it (v2)', async () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /const wheelLog = C\.wheelHintLog\(\);/);
  assert.match(html, /const wrec = wheelLog\(ctx\.currentTime, wv\);/, 'fed every frame, debounced in the module');
  assert.match(html, /log\.add\('wheel', \{ \.\.\.wrec, state: ts\.state \|\| null, idx: tr \? tr\.idx : undefined, id: tr \? tr\.id \|\| undefined : undefined,/);
  assert.match(html, /posMs: tr && dl\.playing \? Math\.round\(posMs\(dl, wrec\.ctx\)\) : null/);
  assert.match(html, /wheel: wheelNow \? \{ kind: C\.wheelKind\(wheelNow\), ms: wheelNow\.medianMs \} : null \}\);/, 'the sample record carries the wheel');
  const L = await import('../../conduct-log.mjs');
  assert.equal(L.SCHEMA_V, 3);   // v3 (#239): hold, holdSuspect, holdPress
  for (const k of ['hold', 'holdSuspect', 'holdPress']) assert.ok(L.TYPES.includes(k), k);
  assert.ok(L.TYPES.includes('wheel'));
  const log = new L.ConductLog({ id: 'conductor-20261110-222700', now: () => 3 });
  const r = log.add('wheel', { ctx: 2.5, kind: 'flip', hint: 'half a beat off: flip (Shift+F)', medianMs: null, sixShare: 0.8, driftDegPerBar: 2, state: 'locked', idx: 0, id: 'hc-07', posMs: 61000 });
  const { checkRecord } = await import('../../conduct-score.mjs');
  assert.deepEqual(checkRecord(r), [], 'the server (checkRecord) takes a wheel record');
  assert.deepEqual(checkRecord(log.all[0]), [], 'and the v2 session head');
});

test('conductor load() by name (14 Nov: hc-09 logged while another track played): list again, /audio/s/<stem>, the X-Track-Stem check, loadError and a new list on a change', () => {
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  const load = html.match(/async function load\(i, d = nextDeck\(\)\) \{([\s\S]*?)\n\}/)[1];
  assert.match(load, /await loadTracks\(want\.label\);\s*t = tracks\.find\(x => x\.label === want\.label\);/, 'the list is fetched again before each load and the track found by its stem');
  assert.match(load, /fetch\(`\/audio\/s\/\$\{key\}`\)/, 'the audio by stem');
  assert.match(load, /fetch\(`\/grid\/s\/\$\{key\}`\)/, 'the grid by stem');
  assert.doesNotMatch(load, /fetch\(`\/audio\/\$\{i\}`\)|fetch\(`\/grid\/\$\{i\}`\)/, 'never by place');
  assert.match(load, /r\.headers\.get\('x-track-stem'\)/, 'the server says what it sent');
  assert.match(load, /decodeURIComponent\(s\) !== stem\) throw new Error\('track list changed'\)/);
  assert.match(load, /if \(r\.status === 409\) throw new Error\('track list changed'\)/);
  assert.match(load, /if \(changed\) \{ try \{ await loadTracks\(\); \}/, 'a change draws the list again');
  assert.match(load, /log\.add\('track', \{ idx: t \? t\.idx : i, event: 'loadError', file: want\.label/);
  assert.match(html, /log\.add\('track', \{ idx: t\.idx, event: 'load', file: t\.label/, 'the load record names the track found by stem');
  assert.match(html, /if \(k\) \$\('tracks'\)\.value = String\(k\.idx\);/, 'the selection stays on the same track');
});

test('conductor: the knobs per slot (20 Nov): controls messages from the slot windows -> one plain ASCII line per slot; the page asks once and keeps the latest', () => {
  assert.equal(C.controlsLine({}), 'A: - | B: -');
  const a = C.controlsFrom({ type: 'controls', v: 1, slot: 'A', scene: 'Hodge Kaleidoscope', controls: [{ knob: 3, name: 'glint' }, { knob: 1, name: 'beat' }, { knob: 2, name: 'dive' }] });
  const k = (knob, name) => ({ knob, row: 1, name, control: null, value: null });   // stage 3: a knob's row (1 when not given), its control and value
  assert.deepEqual(a, { slot: 'A', scene: 'Hodge Kaleidoscope', at: null, of: null, steps: null, w: null, n: null, t: null, controls: [k(1, 'beat'), k(2, 'dive'), k(3, 'glint')], buttons: [], faders: [] });
  const b = C.controlsFrom({ type: 'controls', v: 1, slot: 'B', scene: 'Paint Pour', controls: [{ knob: 5, name: 'beat' }, { knob: 6, name: 'pulse' }, { knob: 9, name: 'bad' }, null, { knob: 7 }] });
  assert.deepEqual(b.controls, [k(5, 'beat'), k(6, 'pulse')], 'bad entries dropped');
  assert.equal(C.controlsLine({ A: a, B: b }), 'A: 1 beat . 2 dive . 3 glint | B: 5 beat . 6 pulse');
  assert.equal(C.controlsLine({ B: { slot: 'B', scene: 'EQ', controls: [] } }), 'A: - | B: no knobs');
  // stage 3: rows 2 and 3 and the faders in the line
  const h = C.controlsFrom({ type: 'controls', v: 1, slot: 'A', scene: 'Hodge', controls: [{ knob: 1, row: 2, name: 'trail', control: 'knob5', value: 0.4 }, { knob: 1, name: 'glint', control: 'knob1', value: null }, { knob: 2, row: 4, name: 'x' }],
    faders: [{ fader: 4, name: 'dive', control: 'fader4', value: 0.5 }, { fader: 2, name: 'beat', control: 'fader2', value: null }, { fader: 9, name: 'bad' }] });
  assert.deepEqual(h.controls.map(x => [x.row, x.knob, x.control, x.value]), [[1, 1, 'knob1', null], [2, 1, 'knob5', 0.4]], 'row 4: dropped');
  assert.equal(C.controlsLine({ A: h }), 'A: 1 glint . r2:1 trail . f2 beat . f4 dive | B: -');
  for (const m of [null, 'x', { type: 'clock' }, { type: 'controls', slot: 'C', controls: [] }, { type: 'controls', slot: 'A' }, { type: 'controls-ask', v: 1 }])
    assert.equal(C.controlsFrom(m), null, JSON.stringify(m));
  assert.ok(/^[\x20-\x7e]+$/.test(C.controlsLine({ A: C.controlsFrom({ type: 'controls', slot: 'A', controls: [{ knob: 1, name: 'b\u00e9at' }] }) })), 'ASCII only (#205)');
  assert.deepEqual(C.CONTROLS_ASK, { type: 'controls-ask', v: 1 });
  // one half of the device per slot (20 Nov 15:47): the buttons from the controller's map, the knobs as slot.js numbers them
  const M = require('../../../experiments/midi-controller.js'), SlotLib = require('../../../experiments/slot.js');
  const lay = C.slotLayout(M.MAP.SLOT_CCS);
  assert.deepEqual(lay, { A: { buttons: [3, 4], knobs: [1, 4] }, B: { buttons: [7, 8], knobs: [5, 8] } });
  for (const s of ['A', 'B']) assert.deepEqual(lay[s].knobs, [1 + SlotLib.KNOB_OFFSET[s], SlotLib.SLOT_KNOBS + SlotLib.KNOB_OFFSET[s]], `${s}: the knobs slot.js uses`);
  assert.equal(C.controlsLine({}, lay), 'A (btn 3/4, knobs 1-4): - | B (btn 7/8, knobs 5-8): -');
  assert.equal(C.controlsLine({ A: a, B: b }, lay), 'A (btn 3/4, knobs 1-4): 1 beat . 2 dive . 3 glint | B (btn 7/8, knobs 5-8): 5 beat . 6 pulse');
  assert.equal(C.controlsLine({}, C.slotLayout(null)), 'A (knobs 1-4): - | B (knobs 5-8): -', 'no controller map: knobs only');
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /<small id="controls"[^>]*>slot knobs: A \(btn 3\/4, knobs 1-4\): - \| B \(btn 7\/8, knobs 5-8\): -<\/small>/, 'the line under the knobs');
  assert.match(html, /new BroadcastChannel\(Clock\.SHARED_CHANNEL\)/);
  assert.match(html, /const c = C\.controlsFrom\(msg\);/);
  assert.match(html, /const slotLayout = C\.slotLayout\(typeof MidiController === 'object' && MidiController\.MAP \? MidiController\.MAP\.SLOT_CCS : null\);/);
  assert.match(html, /\$\('controls'\)\.textContent = 'slot knobs: ' \+ C\.controlsLine\(slotControls, slotLayout\)/);
  assert.match(html, /controlsChannel\.postMessage\(C\.CONTROLS_ASK\)/, 'asks the slot windows once on load');
});

test('conductor: the Stage button (#584): a relative stage.html with only the page\'s in=; shown only when /api/pin says not pinned', () => {
  const StageLib = require('../../../experiments/stage.js');
  assert.equal(C.stageUrl(''), 'stage.html');
  assert.equal(C.stageUrl(undefined), 'stage.html');
  assert.equal(C.stageUrl('?clock=line&rec=0'), 'stage.html');
  assert.equal(C.stageUrl('?in='), 'stage.html');
  assert.equal(C.stageUrl('?clock=line&in=BlackHole&rec=0'), 'stage.html?in=BlackHole');
  // the conductor's own keys and scene keys never go along: the set's scenes as they are
  assert.equal(C.stageUrl('?in=X&click=1&knobTurn=fine&sceneA=15&set=test'), 'stage.html?in=X');
  for (const label of ['USB AUDIO', 'Audio (2)', 'a&b=c', 'x+y']) {
    const url = C.stageUrl(`?in=${encodeURIComponent(label)}&rec=0`);
    assert.match(url, /^stage\.html(\?|$)/, 'relative: no scheme, host or port');
    const q = StageLib.parseQuery(url.slice('stage.html'.length));
    assert.deepEqual(q.pass, [['in', label]], `${label}: the stage passes the same in= to its slots`);
    assert.deepEqual(q.scene, { A: null, B: null });
  }
  // resolved against any port it stays on that port
  for (const port of [8791, 8797, 8790]) {
    const u = new URL(C.stageUrl('?in=BlackHole'), `http://localhost:${port}/experiments/clock-conductor.html?in=BlackHole`);
    assert.equal(u.href, `http://localhost:${port}/experiments/stage.html?in=BlackHole`);
  }
  assert.equal(C.stageButtonShown({ pinned: false, commit: 'a1b2c3d' }), true);
  assert.equal(C.stageButtonShown({ pinned: false, label: 'box' }), true);
  assert.equal(C.stageButtonShown({ pinned: true, name: 'party-dec' }), false);
  for (const x of [null, undefined, {}, 'pinned', { pinned: 'false' }]) assert.equal(C.stageButtonShown(x), false);
  assert.deepEqual(C.STAGE_WINDOW, { name: 'cv-stage', features: 'popup,width=1280,height=720' });
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /<button id="stageOpen" type="button" hidden /, 'hidden until /api/pin says not pinned');
  assert.match(html, /stageBtn\.win = C\.openStage\(window, location\.search, stageBtn\.win\)/);
  assert.match(html, /if \(!stageBtn\.win\) say\(C\.STAGE_BLOCKED_TEXT\)/, 'a blocked popup says so');
  assert.match(html, /function onChannel\(msg\) \{\n  stageBtn\.heard\(msg\);/, 'every channel message, before the mix answer returns');
  assert.match(html, /\$\('stageOpen'\)\.hidden = !C\.stageButtonShown\(info\)/);
});

test('conductor: a second Stage press never loads the stage again (review 1 of #587): focus the open one; a cv-stage window that is a page is only focused', () => {
  // a fake browser: named windows, each with a location; open('', name) returns the existing one as it is
  function browser({ block = false } = {}) {
    const named = new Map(), calls = [];
    const make = () => { const w = { closed: false, focused: 0, loads: [], focus() { this.focused++; } };
      w.location = { href: 'about:blank', replace(u) { w.loads.push(u); this.href = u; } }; return w; };
    return { named, calls, open(url, name, features) { calls.push([url, name, features]); if (block) return null;
      let w = named.get(name); if (!w || w.closed) { w = make(); named.set(name, w); }
      if (url) w.location.replace(url); return w; } };
  }
  const b = browser();
  const w1 = C.openStage(b, '?clock=line&in=BlackHole&rec=0', null);
  assert.deepEqual(b.calls, [['', 'cv-stage', C.STAGE_WINDOW.features]], 'the url never goes to window.open');
  assert.deepEqual(w1.loads, ['stage.html?in=BlackHole'], 'a new, blank window gets the stage once');
  const w2 = C.openStage(b, '?clock=line&in=BlackHole&rec=0', w1);
  assert.equal(w2, w1); assert.equal(b.calls.length, 1, 'the open window: no window.open at all');
  assert.deepEqual(w1.loads, ['stage.html?in=BlackHole'], 'not loaded again'); assert.equal(w1.focused, 2);
  // the conductor reloaded (handle lost): the named window is a page already; found by name and focused, not loaded
  const w3 = C.openStage(b, '?in=BlackHole', null);
  assert.equal(w3, w1); assert.deepEqual(w1.loads, ['stage.html?in=BlackHole']); assert.equal(w1.focused, 3);
  // closed: a new one, loaded once
  w1.closed = true;
  const w4 = C.openStage(b, '', w1);
  assert.notEqual(w4, w1); assert.deepEqual(w4.loads, ['stage.html']);
  // a blocked popup: null, nothing thrown
  assert.equal(C.openStage(browser({ block: true }), '?in=X', null), null);
  assert.equal(C.openStage({ open() { throw new Error('no'); } }, '?in=X', null), null);
});

test('conductor: a stage it did not open (its mix-ask heard) makes the first Stage press a 3 s warning (#587 review 1)', () => {
  for (const t of [C.STAGE_TEXT, C.STAGE_WARN_TEXT, C.STAGE_BLOCKED_TEXT]) assert.match(t, /^[ -~]+$/, 'plain ASCII (#205)');
  const b = C.stageButton();
  assert.equal(b.press(0), 'open', 'no stage heard: opens at once');
  const own = { closed: false };
  b.win = own;
  b.heard(C.MIX_ASK);
  assert.equal(b.otherHeard, false, 'the ask of the stage this page opened is not another stage');
  assert.equal(b.press(10), 'open', 'its own open stage: focus, no warning');
  own.closed = true;
  b.heard({ type: 'mix', v: 1, a: 1, b: 0 }); b.heard(null); b.heard(C.CONTROLS_ASK);
  assert.equal(b.otherHeard, false, 'only a mix-ask counts');
  b.heard(C.MIX_ASK);
  assert.equal(b.otherHeard, true);
  assert.equal(b.press(1000), 'warn', 'first press: the warning');
  assert.equal(b.press(1000 + C.STAGE_WARN_MS - 1), 'open', 'again within 3 s: opens');
  assert.equal(b.press(9000), 'warn', 'later: warns again');
  assert.equal(b.press(9000 + C.STAGE_WARN_MS), 'warn', 'after the 3 s: warns again, not opens');
  b.win = { closed: false };
  assert.equal(b.press(20000), 'open', 'once a stage of its own is open, a press only focuses it');
  assert.equal(C.STAGE_WARN_MS, 3000);
});
