#!/usr/bin/env node
// Scores a take recorded with the recording page (its script: take-script.json), one table a person: the clean moves,
// then the same moves done late, small and on the wrong side. Prints numbers only, writes nothing.
//   node prototype/dance-machine/score-take.mjs joints.jsonl
import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
import { MOVES, CLAP } from './moves.js'; import { BEAT, beatMark, createTrack, delayFrom, findStart, poseFromLine } from './score.js'; import { readTake } from './serve.mjs';
const SCRIPT = JSON.parse(fs.readFileSync(new URL('take-script.json', import.meta.url), 'utf8')), move = id => (id === 'clap' ? CLAP : MOVES.find(m => m.id === id));
export function scoreTake(lines) {
  const ids = new Map(); for (const d of lines) for (const a of d.p) if (a[0] > 0) ids.set(a[0], (ids.get(a[0]) || 0) + 1);
  const all = SCRIPT.parts.filter(p => p.kind === 'do').map(p => ({ ...p, move: move(p.move) })), out = [];
  for (const [k, n] of ids) {
    if (n < 900) continue;   // under half a minute: not a player
    const tr = createTrack(); for (const d of lines) tr.add(poseFromLine(d, k));
    const a = tr.t[0] - 30, b = Math.max(a + 1, tr.t[tr.t.length - 1] - 60), { start, err } = findStart(tr, all.filter(p => !p.tag), a, b);
    const clap = all[0], c = delayFrom(tr, CLAP, 1, 8, start + clap.from * BEAT), rows = [];
    for (const p of all) { if (p.move === CLAP) continue; const m = []; for (let i = 1; i < p.n; i++) m.push(beatMark(tr, p.move, i, start + p.from * BEAT, c.delay));
      const s = m.filter(x => x.mark !== 'unseen'), mean = q => +(s.reduce((z, x) => z + x[q], 0) / (s.length || 1)).toFixed(2);
      rows.push({ move: p.move.id, how: p.tag || 'clean', score: mean('score'), shape: mean('shape'), lag: mean('lag'), effort: mean('effort'), great: s.filter(x => x.mark === 'great').length, good: s.filter(x => x.mark === 'good').length, missed: s.filter(x => x.mark === 'miss').length, unseen: m.length - s.length }); }
    out.push({ person: k, pictures: n, start, err, delay: c, rows });
  }
  return out;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error('which file?'); process.exit(2); }
  for (const r of scoreTake(readTake(process.argv[2]))) { console.log(`person ${r.person}: ${r.pictures} pictures, script starts at ${r.start.toFixed(2)}, ${r.err.toFixed(0)} degrees off, delay ${r.delay.ok ? r.delay.delay.toFixed(2) + ' s' : 'not found'}`); console.table(r.rows); }
}
