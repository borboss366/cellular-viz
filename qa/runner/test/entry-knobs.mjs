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
