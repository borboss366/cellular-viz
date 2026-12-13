// The stage's mix, the conductor's side (docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md): the controller reports the faders
// to the page and still bridges every one unchanged (experiments/midi-controller.js); fader 1 / 5 become slot A / B's
// level and go out as { type: 'mix', v: 1, a, b } at most every 16 ms, the last value always; every mix-ask is answered
// with the present values, and nothing before a mix fader has moved (experiments/conductor.mjs); the page wires it
// (experiments/clock-conductor.html).
//   node --test qa/runner/test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as C from '../../../experiments/conductor.mjs';
const require = createRequire(import.meta.url);
const M = require('../../../experiments/midi-controller.js');
const Clock = require('../../../experiments/clock.js');
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const MAP = JSON.parse(fs.readFileSync(path.join(REPO, 'experiments/lcxl3.map.json'), 'utf8'));
const HTML = fs.readFileSync(path.join(REPO, 'experiments/clock-conductor.html'), 'utf8');

function port(name) { return { name, state: 'connected', onmidimessage: null, sent: [], send(b) { this.sent.push([...b]); } }; }
function access({ iac = true } = {}) {
  const a = { sysexEnabled: false, inputs: new Map(), outputs: new Map(), onstatechange: null };
  if (iac) a.outputs.set('out-iac', port('IAC Driver Bus 1'));
  a.inputs.set('in-daw', port('LCXL3 1 DAW Out')); a.outputs.set('out-daw', port('LCXL3 1 DAW In'));
  return a;
}
// fake timers on one fake clock: advance(ms) runs what falls due
function timers() {
  let now = 0, list = [];
  return {
    now: () => now,
    setTimeout: (f, ms) => { list.push({ f, at: now + ms }); return list.length; },
    clearTimeout: h => { list[h - 1] = null; },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = list.filter(t => t && t.at <= end).sort((x, y) => x.at - y.at)[0];
        if (!due) break;
        now = due.at; list[list.indexOf(due)] = null; due.f();
      }
      now = end;
    },
  };
}
// the controller and the page's wiring as clock-conductor.html has it: onFader -> mixState -> mixSender -> the channel;
// the channel's messages -> the answer to mix-ask
async function rig(o = {}) {
  const a = access(o), t = timers(), posted = [], faders = [];
  const mix = C.mixState();
  const out = C.mixSender({ post: m => posted.push({ at: t.now(), m }), now: t.now, setTimeout: t.setTimeout, clearTimeout: t.clearTimeout });
  const onFader = (n, raw, all) => { faders.push([n, raw, all]); if (mix.fader(n, raw)) out.send(mix.message()); };
  const ctl = M.create({ clock: { fix() {}, read: () => ({}), trackerState: {} }, navigator: { requestMIDIAccess: async () => a },
    perfNow: t.now, setInterval: () => 1, clearInterval() {}, onFader: o.onFader || onFader });
  await ctl.start();
  const fader = (n, v) => a.inputs.get('in-daw').onmidimessage({ data: Uint8Array.from([0xBF, 4 + n, v]), timeStamp: t.now() });
  const ask = msg => mix.answer(msg);
  return { a, t, ctl, mix, posted, faders, fader, ask, iac: () => a.outputs.get('out-iac') };
}

test('the faders are the hardware-checked map: ch16 CC 5-12; fader 1 = CC 5 (slot A), fader 5 = CC 9 (slot B)', () => {
  assert.equal(MAP.faders.channel, 16);
  assert.equal(MAP.faders.verified, 'hardware 15 Nov');
  assert.deepEqual(M.MAP.FADER_CCS, [MAP.faders.ccs[0], MAP.faders.ccs[7]]);
  assert.equal(M.MAP.POT_CH, 0xB0 + MAP.faders.channel - 1);
  assert.deepEqual(C.MIX_FADERS, { 1: 'a', 5: 'b' });
  assert.equal(MAP.faders.ccs[0], 5); assert.equal(MAP.faders.ccs[4], 9);
  assert.deepEqual(M.decode([0xBF, 5, 127]), { type: 'fader', index: 0, value: 127 });
  assert.deepEqual(M.decode([0xBF, 9, 64]), { type: 'fader', index: 4, value: 64 });
  assert.deepEqual(M.decode([0xBF, 12, 0]), { type: 'fader', index: 7, value: 0 });
  assert.equal(M.decode([0xBF, 4, 64]), null, 'CC 4 is no fader');
  assert.equal(M.decode([0xB0, 5, 64]), null, 'ch1 CC 5 is no fader');
});

test('the bridge still gets every fader (all eight) unchanged, and the page hears each of them', async () => {
  const r = await rig();
  const sent = [];
  for (let n = 1; n <= 8; n++) for (const v of [0, 37, 127]) { sent.push([0xBF, 4 + n, v]); r.fader(n, v); }
  assert.deepEqual(r.iac().sent, sent, 'the same bytes, in order, on the IAC bus');
  assert.equal(r.ctl.forwarded, 24);
  assert.deepEqual(r.faders.map(f => [f[0], f[1]]), sent.map(d => [d[1] - 4, d[2]]), 'onFader(n 1-8, raw 0..127)');
  assert.deepEqual(r.ctl.faders, new Array(8).fill(127));
  assert.deepEqual(r.faders[0][2], [0, null, null, null, null, null, null, null], 'with all 8, null until moved');
  assert.deepEqual(r.a.outputs.get('out-daw').sent.filter(d => d[0] === 0xBF), [], 'nothing goes back to the device');
});

test('without a bus the faders still reach the page; a throwing onFader never stops the bridge', async () => {
  const r = await rig({ iac: false });
  assert.equal(r.ctl.bridge, 'off');
  r.fader(1, 100);
  assert.deepEqual(r.faders.map(f => [f[0], f[1]]), [[1, 100]]);
  const bad = await rig({ onFader: () => { throw new Error('page'); } });
  bad.fader(1, 10); bad.fader(5, 20);
  assert.deepEqual(bad.iac().sent, [[0xBF, 5, 10], [0xBF, 9, 20]]);
  assert.deepEqual(bad.ctl.faders.slice(0, 5), [10, null, null, null, 20]);
});

test('fader 1 and fader 5 publish the mix ({ type: mix, v: 1, a, b }, 0..1); faders 2-4 and 6-8 do not', async () => {
  const r = await rig();
  for (const n of [2, 3, 4, 6, 7, 8]) { r.fader(n, 90); r.t.advance(20); }
  assert.deepEqual(r.posted, [], 'no mix from faders 2-4, 6-8');
  assert.equal(r.ask(C.MIX_ASK), null, 'they do not count as a mix fader moved');
  r.fader(1, 127); r.t.advance(20);
  r.fader(5, 0); r.t.advance(20);   // fader 5 at the bottom, where B already is: no change, nothing sent
  r.fader(5, 127); r.t.advance(20);
  r.fader(1, 0); r.t.advance(20);
  r.fader(5, 64); r.t.advance(20);
  assert.deepEqual(r.posted.map(p => p.m), [
    { type: 'mix', v: 1, a: 1, b: 0 }, { type: 'mix', v: 1, a: 1, b: 1 },
    { type: 'mix', v: 1, a: 0, b: 1 }, { type: 'mix', v: 1, a: 0, b: 64 / 127 }]);
  for (const { m } of r.posted) assert.deepEqual(Object.keys(m).sort(), ['a', 'b', 'type', 'v'], 'exactly the brief\'s fields');
  r.fader(5, 64); r.t.advance(20);
  assert.equal(r.posted.length, 4, 'the same value again sends nothing');
  r.fader(3, 5); r.t.advance(20);
  assert.equal(r.posted.length, 4);
});

test('the answer to mix-ask: nothing before a mix fader has moved, then the present values; other messages get none', async () => {
  const r = await rig();
  assert.equal(r.ask({ type: 'mix-ask', v: 1 }), null, 'before any move: no answer (the stage keeps A 1, B 0 or its ?a= / ?b=)');
  r.fader(5, 127);
  assert.deepEqual(r.ask({ type: 'mix-ask', v: 1 }), { type: 'mix', v: 1, a: 1, b: 1 }, 'fader 1 not moved yet: A at the stage\'s start, 1');
  r.fader(1, 32);
  assert.deepEqual(r.ask(C.MIX_ASK), { type: 'mix', v: 1, a: 32 / 127, b: 1 });
  for (const m of [null, 'mix-ask', {}, { type: 'mix', v: 1, a: 0, b: 0 }, { type: 'controls-ask', v: 1 }, { type: 'clock', v: 1 }]) assert.equal(r.ask(m), null, JSON.stringify(m));
  // twice asked, twice answered
  assert.deepEqual(r.ask(C.MIX_ASK), r.ask(C.MIX_ASK));
});

test('the rate: a fader\'s burst goes out at most every 16 ms, the newest value, and the last value always', async () => {
  const r = await rig();
  for (let v = 0; v <= 127; v++) { r.fader(1, v); r.t.advance(1); }   // a fast push: one CC a millisecond
  r.t.advance(50);
  const at = r.posted.map(p => p.at);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= C.MIX_MS, `gap ${at[i] - at[i - 1]} ms`);
  assert.ok(r.posted.length <= Math.ceil(128 / C.MIX_MS) + 1, `${r.posted.length} messages for 128 CCs`);
  assert.equal(r.posted[0].at, 0, 'the first move goes out at once');
  assert.deepEqual(r.posted.at(-1).m, { type: 'mix', v: 1, a: 1, b: 0 }, 'the true end arrives');
  // each message is the newest value at its time, never an old one
  for (const p of r.posted.slice(1)) assert.ok(p.m.a >= (Math.min(127, p.at - 1)) / 127 - 1e-9, `at ${p.at} ms a = ${p.m.a}`);
  // a slow move (every 30 ms) goes out at once, each one
  const s = await rig();
  for (const v of [10, 20, 30]) { s.fader(5, v); s.t.advance(30); }
  assert.deepEqual(s.posted.map(p => [p.at, p.m.b]), [[0, 10 / 127], [30, 20 / 127], [60, 30 / 127]]);
});

test('the pure parts: faderLevel clamps to 0..1; mixSender.stop drops a held message; the line', () => {
  assert.equal(C.faderLevel(0), 0); assert.equal(C.faderLevel(127), 1); assert.equal(C.faderLevel(200), 1);
  assert.equal(C.faderLevel(-3), 0); assert.equal(C.faderLevel('x'), 0); assert.equal(C.faderLevel(63.5), 0.5);
  assert.deepEqual(C.MIX_START, { a: 1, b: 0 }, 'the brief\'s start values');
  const t = timers(), posted = [];
  const s = C.mixSender({ post: m => posted.push(m), now: t.now, setTimeout: t.setTimeout, clearTimeout: t.clearTimeout });
  s.send(1); s.send(2);
  assert.equal(s.pending, true);
  s.stop(); t.advance(100);
  assert.deepEqual(posted, [1]);
  const st = C.mixState();
  assert.equal(C.mixLine(st), 'mix (faders 1 / 5): not moved yet (the stage starts A 100 . B 0)');
  st.fader(5, 127); st.fader(1, 64);
  assert.equal(C.mixLine(st), 'mix (faders 1 / 5): A 50 . B 100');
  assert.equal(st.fader(2, 1), false);
});

// 9 Dec: a hidden conductor (minimised, or a background tab) gets its timers about once a second from Chrome, so a held
// mix message waited up to 1 s and fades reached the stage in steps. Hidden, every fader move goes at once.
function slowTimers(lateMs) {   // Chrome's hidden-page timers: each one fires about lateMs after it was asked for
  const t = timers();
  return { ...t, setTimeout: (f, ms) => t.setTimeout(f, Math.max(ms, lateMs)) };
}
function sweep(hidden) {   // a fader moved over 400 ms, one MIDI step every 4 ms, with 1 s timers
  const t = slowTimers(1000), posted = [];
  const s = C.mixSender({ post: m => posted.push({ at: t.now(), m }), now: t.now, setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, hidden: () => hidden });
  const sent = [];
  for (let i = 0; i <= 100; i++) { sent.push({ at: t.now(), m: i }); s.send(i); t.advance(4); }
  t.advance(2000);
  // the stage's lag: for each move, the time until a message with it (or a later one) was posted
  const lag = sent.map(x => { const p = posted.find(p => p.m >= x.m); return p ? p.at - x.at : Infinity; });
  return { posted, maxLag: Math.max(...lag), last: posted.at(-1).m };
}
test('a hidden conductor sends every fader move at once (Chrome slows a hidden page\'s timers to about 1 s)', () => {
  const hid = sweep(true);
  assert.equal(hid.maxLag, 0, 'no move waits');
  assert.equal(hid.posted.length, 101, 'every move posted');
  assert.equal(hid.last, 100, 'the fader\'s true end');
  const vis = sweep(false);   // what the hidden page did before: the same sender, its timer slowed
  assert.ok(vis.maxLag >= 900, `with the slowed timer a move waited ${vis.maxLag} ms (the 9 Dec fault)`);
  assert.equal(vis.last, 100, 'held, never dropped');
  assert.match(HTML, /C\.mixSender\(\{[^]*?hidden: \(\) => document\.hidden \}\);/, 'the page tells the sender when it is hidden');
});
test('hidden after a held message: the next move replaces it and goes at once; the slow timer then sends nothing', () => {
  let hidden = false;
  const t = slowTimers(1000), posted = [];
  const s = C.mixSender({ post: m => posted.push(m), now: t.now, setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, hidden: () => hidden });
  s.send(1); s.send(2);
  assert.deepEqual(posted, [1]); assert.equal(s.pending, true);
  hidden = true; s.send(3);
  assert.deepEqual(posted, [1, 3]); assert.equal(s.pending, false);
  t.advance(2000);
  assert.deepEqual(posted, [1, 3]);
});

test('a second channel object on the conductor reaches another window\'s channel, and hears its mix-ask; not its own', async () => {
  assert.equal(Clock.SHARED_CHANNEL, 'cellular-viz-clock');
  // the conductor holds the publisher's object and its own (controls, mix); the stage holds one more
  const publisher = new BroadcastChannel(Clock.SHARED_CHANNEL), conductor = new BroadcastChannel(Clock.SHARED_CHANNEL);
  const stage = new BroadcastChannel(Clock.SHARED_CHANNEL);
  const heard = { publisher: [], conductor: [], stage: [] };
  publisher.onmessage = e => heard.publisher.push(e.data);
  stage.onmessage = e => heard.stage.push(e.data);
  const mix = C.mixState();
  mix.fader(1, 127);
  conductor.onmessage = e => { heard.conductor.push(e.data); const ans = mix.answer(e.data); if (ans) conductor.postMessage(ans); };
  try {
    conductor.postMessage(mix.message());
    stage.postMessage(C.MIX_ASK);
    await new Promise(res => setTimeout(res, 50));
    assert.deepEqual(heard.stage, [{ type: 'mix', v: 1, a: 1, b: 0 }, { type: 'mix', v: 1, a: 1, b: 0 }], 'the mix, then the answer');
    assert.deepEqual(heard.conductor, [C.MIX_ASK], 'the ask; never its own mix');
    assert.ok(heard.publisher.some(m => m.type === 'mix-ask'), 'the publisher\'s object hears it too and has nothing to do with it');
  } finally { publisher.close(); conductor.close(); stage.close(); }
});

test('the conductor page wires it: onFader to the controller, the mix on its own channel object, every mix-ask answered, the line', () => {
  assert.match(HTML, /MidiController\.create\(\{[^\n]*onKnob, onSlot, onFader,/);
  assert.match(HTML, /const mix = C\.mixState\(\);/);
  assert.match(HTML, /C\.mixSender\(\{ post: m => \{ try \{ controlsChannel\.postMessage\(m\); \}/);
  // controls, stage 3: every fader to the scenes first (kept, on the display), then the mix as before
  assert.match(HTML, /function onFader\(n, raw\) \{[^}]*publisher\.setFaders\(faderPos\);[\s\S]*?if \(!mix\.fader\(n, raw\)\) return;\s*\$\('mix'\)\.textContent = C\.mixLine\(mix\);\s*if \(controlsChannel\) mixOut\.send\(mix\.message\(\)\);/);
  assert.match(HTML, /const answer = mix\.answer\(msg\);\s*if \(answer && controlsChannel\) \{ try \{ controlsChannel\.postMessage\(answer\); \}/);
  assert.match(HTML, /controlsChannel\.onmessage = e => onChannel\(e && e\.data\);/);
  assert.match(HTML, /<small id="mix"[^>]*>mix \(faders 1 \/ 5\): not moved yet/);
  assert.ok(HTML.indexOf('const mix = C.mixState();') < HTML.indexOf('const controller = MidiController.create('), 'the mix exists before the controller');
  assert.doesNotMatch(HTML, /publisher\.(mix|send)\(/, 'clock.js is not asked for a send it does not have');
});
