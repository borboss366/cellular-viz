// tools/lenia-box-split.mjs: the rise row of 06 Lenia Effects split by hit kind (#590). Per clock hit (the beat log,
// page time t in s), the largest window rise the gate saw in the frames from the hit to 100 ms after it, and that
// window's level before it. Kinds: a kick alone, a kick and a snare in one hit (the backbeat), a snare alone. Reads a
// check.json written by the copy tools/lenia-split-shared.mjs makes (flash.riseAll, flash.beatLog); the row's worst
// is the gate's own number.
//   node tools/lenia-box-split.mjs <out dir> …
import fs from 'node:fs';
for (const d of process.argv.slice(2)) {
  const f = JSON.parse(fs.readFileSync(d + '/check.json', 'utf8')).flash, ra = f.riseAll;
  const hits = new Map(); for (const e of f.beatLog) { const k = Math.round(e.t * 1000); (hits.get(k) || hits.set(k, new Set()).get(k)).add(e.lane); }
  const out = { kick: [], both: [], snare: [] };
  for (const [ms, s] of hits) { const kind = s.has('kick') && s.has('snare') ? 'both' : s.has('kick') ? 'kick' : s.has('snare') ? 'snare' : null; if (!kind || ms < f.t0) continue;
    let b = [0, 0, 0]; for (const r of ra) if (r[0] >= ms - 1 && r[0] <= ms + 100 && r[1] > b[1]) b = r; out[kind].push(b); }
  const all = Math.max(...ra.map(r => r[1]));
  console.log(d.split('/').pop().padEnd(6), `row worst ${all.toFixed(4)} |`, Object.entries(out).filter(([, a]) => a.length).map(([k, a]) => { const w = a.reduce((p, q) => q[1] > p[1] ? q : p); return `${k}: ${a.length} hits, worst ${w[1].toFixed(4)} (level before ${w[2].toFixed(3)}), over 0.25: ${a.filter(x => x[1] > 0.25).length}`; }).join(' | '));
}
