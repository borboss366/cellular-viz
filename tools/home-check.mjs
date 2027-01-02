#!/usr/bin/env node
// The home's settled count beside the raw one (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, stage 1), on fake walkers or on a
// recording, for a check by hand. Prints summary numbers only: it writes no file and prints no scan, no place, no time of
// day (a recording's own times are private; only counts and seconds come out).
//   node tools/home-check.mjs fake:<walk>[+legs] | <file.jsonl> [more] [--on 0.5] [--off 10]
// A recording: JSON lines, the first a header (skipped), then { t (s), mm } per scan (tools/scan-check.mjs's shape). No
// empty room was recorded with them, so the room is learnt from the whole file at once (learnRoom, the tracker's rule).
// Per source: how often the raw count (the home tracker's people in a scan) and the settled count (the `count` message)
// change, and how often and how long each is wrong for over 2 s. "Wrong" is against the truth on fake walkers (who is in
// the room), and on a recording, which has none, against the raw count's median over the 5 s round each scan (it looks
// 2.5 s ahead, so it is a hand check's stand-in for the truth, not something the live count could have).
import fs from 'node:fs'; import path from 'node:path';
import { createHome, roomFile, HOME } from '../lidar/home.mjs';
import { learnRoom } from '../experiments/bodies-scan.mjs'; import { fakeScans } from '../experiments/bodies-fake-scan.mjs';

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); if (i < 0) return d; const v = +argv[i + 1]; argv.splice(i, 2); return v; };
const on = opt('on', HOME.ON), off = opt('off', HOME.OFF);
if (!argv.length) { console.error('usage: node tools/home-check.mjs fake:<walk>[+legs] | <file.jsonl> [more] [--on s] [--off s]'); process.exit(2); }

function source(a) {
  if (a.startsWith('fake:')) {
    const [walks, legs] = [a.slice(5).replace('+legs', ''), a.endsWith('+legs')], f = fakeScans({ walks, legs }), e = fakeScans({ walks: 'empty' });
    return { name: a, scans: Array.from({ length: 400 }, (_, i) => f.at(i / 10)), room: learnRoom(Array.from({ length: 300 }, (_, i) => e.at(i / 10))), truth: s => f.truth(s.t).length };
  }
  const scans = fs.readFileSync(a, 'utf8').split('\n').filter(Boolean).slice(1).map(l => JSON.parse(l)).filter(s => Array.isArray(s.mm));
  return { name: path.basename(a), scans, room: learnRoom(scans), truth: null };
}
// runs where the value is not the truth, over 2 s: how many, and their seconds, too many and too few apart
function wrong(rows, key) {
  const out = { over2s: 0, seconds: 0, tooMany: 0, tooFew: 0 }; let from = null, sign = 0;
  const end = (t) => { if (from !== null && t - from > 2) { out.over2s++; out.seconds += t - from; sign > 0 ? out.tooMany++ : out.tooFew++; } from = null; };
  for (const r of rows) { const v = r[key], d = v === null ? 0 : Math.sign(v - r.truth); if (v === null || d === 0 || d !== sign) end(r.t); if (v !== null && d !== 0 && from === null) { from = r.t; sign = d; } }
  end(rows.at(-1).t + 0.1); out.seconds = +out.seconds.toFixed(1); return out;
}
const changes = (rows, key) => rows.reduce((n, r, i) => n + (i && r[key] !== null && rows[i - 1][key] !== null && r[key] !== rows[i - 1][key] ? 1 : 0), 0);

for (const a of argv) {
  const S = source(a), h = createHome({ room: roomFile(S.room), opts: { ON: on, OFF: off } }), t0 = S.scans[0].t, rows = [];
  let settled = null;
  for (const s of S.scans) {
    const ms = h.scan({ t: s.t, mm: s.mm, wall: Math.round((s.t - t0) * 1000) });
    for (const m of ms) if (m.topic === 'count') settled = m.payload.n;
    rows.push({ t: s.t - t0, raw: h.look(0).people.length, settled, truth: S.truth ? S.truth(s) : null });
  }
  if (!S.truth) rows.forEach((r, i) => { const w = rows.filter(q => Math.abs(q.t - r.t) <= 2.5).map(q => q.raw).sort((x, y) => x - y); r.truth = w[Math.floor(w.length / 2)]; });
  const secs = rows.at(-1).t;
  console.log(`${S.name}: ${rows.length} scans, ${secs.toFixed(0)} s, against ${S.truth ? 'the truth' : 'the raw count\'s 5 s median'}; ON ${on} s, OFF ${off} s`);
  console.log(`  raw:     ${changes(rows, 'raw')} changes; wrong over 2 s: ${JSON.stringify(wrong(rows, 'raw'))}`);
  console.log(`  settled: ${changes(rows, 'settled')} changes; wrong over 2 s: ${JSON.stringify(wrong(rows, 'settled'))}; unknown for the first ${(rows.find(r => r.settled !== null)?.t ?? secs).toFixed(1)} s`);
}
