// Controls, stage 2: "the beat page behaves as today, byte for byte to the device" (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md,
// Checks). One fixed run of the controller (experiments/midi-controller.js) against a fake MIDIAccess on the beat page:
// start, beat flashes booked on a live clock, every lower button pressed and released, restart held past and short of
// its second, a rejected tap, the upper row, panic, knobs, faders, the slots' controls, the Mode Select page, a replug,
// stop. Every send to the device's output is recorded as hex plus its timestamp. recordBeatRun(api, { paging }) runs it
// on any copy of the controller: the fixture fixtures/controls2/beat-page-main.json is main 0ac52b7's run, made with
//   node qa/runner/test/controls2-beat-run.mjs <main's midi-controller.js> > qa/runner/test/fixtures/controls2/beat-page-main.json
// (git show 0ac52b7:experiments/midi-controller.js gives that file).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

function port(name) {
  return { name, state: 'connected', onmidimessage: null, sent: [], send(b, at) { this.sent.push([[...b], at]); } };
}
function access() {
  const a = { sysexEnabled: true, inputs: new Map(), outputs: new Map(), onstatechange: null };
  a.inputs.set('in-daw', port('LCXL3 1 DAW Out')); a.outputs.set('out-daw', port('LCXL3 1 DAW In'));
  a.outputs.set('out-iac', port('IAC Driver Bus 1'));
  return a;
}

// paging: the conductor's options (onSceneButton given, so the controller pages); scenePresses collects its calls
export async function recordBeatRun(M, { paging = false } = {}) {
  const a = access(), log = [], timers = [], scenePresses = [];
  let now = 1000, panic = 'clear';
  const clock = { playing: true, trackerState: { state: 'locked' }, autoHold: false, r: { bpm: 124, confidence: 0.82 }, live: { b0: 10.1, t0: 1000 }, fixes: [],
    read() { const beats = this.live.b0 + (now - this.live.t0) * this.r.bpm / 60000; return { ...this.r, beats, phase: beats - Math.floor(beats) }; },
    fix(kind, arg, o) { this.fixes.push([kind, arg, o.origin]); if (kind === 'hold') this.trackerState = { ...this.trackerState, held: { on: !(this.trackerState.held && this.trackerState.held.on) } }; return kind === 'tap' && this.fixes.filter(f => f[0] === 'tap').length === 2 ? { rejected: true } : {}; } };
  const opts = { clock, navigator: { requestMIDIAccess: async () => a }, perfNow: () => now, lastFix: () => 'tap', storage: null,
    toggleAutoHold: () => { clock.autoHold = !clock.autoHold; }, onKnob: () => {}, onSlot: () => {}, onFader: () => {}, onSource: () => {},
    onPanic: m => { panic = panic === m ? 'clear' : m; }, panicMode: () => panic, log: () => {},
    setInterval: () => 1, clearInterval: () => {}, setTimeout: (f, ms) => { timers.push({ f, at: now + ms }); return timers.length; }, clearTimeout: h => { timers[h - 1] = null; } };
  if (paging) opts.onSceneButton = (n, down) => scenePresses.push([n, down]);
  const ctl = M.create(opts);
  await ctl.start();
  const out = a.outputs.get('out-daw');
  const send = (data, ts = now) => a.inputs.get('in-daw').onmidimessage({ data, timeStamp: ts });
  const run = ms => { for (const end = now + ms; now < end;) { now += 50; for (const t of timers) if (t && t.at <= now) { timers[timers.indexOf(t)] = null; t.f(); } ctl.tick(); } };
  const press = (cc, holdMs = 100) => { send([0xB0, cc, 127]); run(holdMs); send([0xB0, cc, 0]); run(100); };

  run(1000);
  for (const cc of [45, 46, 47, 48, 49, 50, 51]) press(cc);
  press(45);   // the third tap fix: rejected (red flash)
  press(52, 1300);   // restart held past its second: fires
  press(52, 400);   // let go before: nothing
  for (const cc of [37, 38, 39, 40, 41, 42, 43, 44, 118, 116, 118]) press(cc);
  for (let i = 0; i < 8; i++) { send([0xBF, 13 + i, i * 16]); send([0xBF, 5 + i, 127 - i * 16]); send([0xBF, 21 + i, i]); }
  run(200);
  // the slots' controls: knobs (and, from stage 2, buttons, which the beat page does not show)
  ctl.setControls({ A: { controls: [{ knob: 1, name: 'beat' }, { knob: 2, name: 'dive' }], buttons: [{ button: 1, name: 'nextShape', kind: 'action', on: false }, { button: 2, name: 'diveIn', kind: 'switch', on: true }] },
    B: { controls: [{ knob: 5, name: 'beat' }], buttons: [{ button: 5, name: 'burst', kind: 'action', on: false }] } });
  run(500);
  clock.trackerState = { state: 'acquire' }; run(800);
  clock.trackerState = { state: 'free-run' }; run(800);
  clock.trackerState = { state: 'locked' }; run(300);
  send([0xB6, 30, 6]); run(400);   // the Mode Select page
  send([0xB6, 30, 1]); run(3500);
  // a replug: every LED and line again
  for (const p of [...a.inputs.values(), ...a.outputs.values()]) if (/LCXL3/.test(p.name)) p.state = 'disconnected';
  a.onstatechange({}); run(200);
  for (const p of [...a.inputs.values(), ...a.outputs.values()]) p.state = 'connected';
  a.onstatechange({}); run(1000);
  clock.playing = false; run(500);
  ctl.stop();
  for (const [bytes, at] of out.sent) log.push(bytes.map(x => x.toString(16).padStart(2, '0')).join(' ') + (at === undefined ? '' : ' @' + at.toFixed(3)));
  return { log, fixes: clock.fixes, scenePresses, forwarded: ctl.forwarded };
}

// a message to the page buttons (Page up / down, CC 106 / 107): the bytes a paging controller adds on the beat page
export const pageButtonBytes = line => /^(b0|b1|b2) (6a|6b) /.test(line);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const require = createRequire(import.meta.url);
  const M = require(path.resolve(process.argv[2]));
  const r = await recordBeatRun(M);
  process.stdout.write(JSON.stringify({ made: 'main 0ac52b7 experiments/midi-controller.js, recordBeatRun (controls2-beat-run.mjs)', ...r }, null, 1) + '\n');
}
