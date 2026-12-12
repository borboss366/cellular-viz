// A set entry's knobs as the scene's page resolves them (controls brief, stage 1): set.json's hosted entries carry a
// map, not *Knob params, so the proofs that turn "the entry's knobs" read them through experiments/host/map.js, the
// same code the page runs. Slot A's numbers, the beat left out: { dive: 2, glint: 3 }.
// The scene's module is imported in a child node, not in the proof's own process: a proof loads its own copies of the
// module and its classic scripts per run (frozen-hodge: 16-dive.js), and an earlier import here would be shared with them.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SetLib = require('../../../experiments/set.js');
const EXP = fileURLToPath(new URL('../../../experiments/', import.meta.url));

const CHILD = `
import { createRequire } from 'node:module';
const [search, s, exp] = process.argv.slice(1);
// Hodge's module reads window.Dive (16-dive.js, a classic script on its page): the stand-in for the import
globalThis.Dive = createRequire(exp)('./16-dive.js');
const { resolveMap } = await import(exp + 'host/map.js'), { adapterFor } = await import(exp + 'host/adapters.js');
const mod = await import(exp + s + '.mjs');
const r = resolveMap({ search, mod, adapter: adapterFor(s) || mod.HOST });
console.log(JSON.stringify(Object.fromEntries(r.list.filter(x => x.knob && x.name !== 'beat').map(x => [x.name, x.knob]))));
`;

export function entryKnobs(set, entry) {
  const search = new URL(SetLib.buildUrl(set, entry), 'http://x/').search, s = new URLSearchParams(search).get('s');
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', CHILD, search, s, EXP], { encoding: 'utf8' });
  return JSON.parse(out.trim().split('\n').pop());
}

// Controls, stage 3: the entry's ranges and the control each is on, as the page resolves them, slot A's names:
// { beat: 'fader2', glint: 'knob1', dive: 'fader4', ... }. The proofs move a value with moveTo below.
export function entryControls(set, entry) {
  const search = new URL(SetLib.buildUrl(set, entry), 'http://x/').search, s = new URLSearchParams(search).get('s');
  const child = CHILD.replace(/console\.log\([^\n]*\n/, "console.log(JSON.stringify(Object.fromEntries(r.list.filter(x => x.control && x.kind === 'range').map(x => [x.name, x.control]))));\n");
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', child, search, s, EXP], { encoding: 'utf8' });
  return JSON.parse(out.trim().split('\n').pop());
}
// a value to its end (v 0 or 1) from the conductor, as the controller moves it in stage 3: a fader's position (the env's
// faders, published on its next feed), or a relative knob turned all the way (one step message, delta +-1: the host
// clamps it at the end). The env gives faders: [8] and step(control, delta) (Clock.publish's step, slot A).
export function moveTo(shared, control, v) {
  const f = /^fader([2-4])$/.exec(control);
  if (f) { shared.faders[+f[1] - 1] = v; return; }
  if (!/^knob([1-9]|1[0-2])$/.test(control)) throw new Error(`moveTo: ${control} is not a knob or a fader`);
  shared.step(control, v >= 1 ? 1 : -1);
}
// the env's two stage 3 parts, for a showEnv that has pub: faders (sent once one is known) and step
export const stage3Env = pub => ({
  faders: Array(8).fill(null),
  step(control, delta) { pub.step('A', control, Math.round(delta * 64), delta); },
  feedFaders() { if (this.faders.some(x => x !== null)) pub.setFaders(this.faders); },
});
