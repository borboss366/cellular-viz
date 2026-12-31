#!/usr/bin/env node
// Scan to bodies on a recording, for a check by hand (52's PR 3b): runs experiments/bodies-scan.mjs over a file of
// scans and prints summary numbers only. The recordings it was made for are private and stay out of the repo; this
// tool keeps nothing of them (it writes no file and prints no scan, no place).
//   node tools/scan-check.mjs <file.jsonl> [more files]
// A file: JSON lines, the first a header (skipped), then { t (s), mm: [distances in mm, 0 = no return] } per scan, beam i
// at -180 + 0.72 i deg (bodies-scan.mjs's shape). Read only as JSON text.
// Prints per file: scans, how many scans had 0, 1, 2... bodies, the tracks (ks) by length (scans, seconds, metres
// walked), how many are under 10 scans, and the tracker's counts.
import fs from 'node:fs';
import path from 'node:path';
import { createScanTracker } from '../experiments/bodies-scan.mjs';

const files = process.argv.slice(2);
if (!files.length) { console.error('usage: node tools/scan-check.mjs <file.jsonl> [more files]'); process.exit(2); }
for (const f of files) {
  const scans = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).slice(1).map(l => JSON.parse(l));
  const tr = createScanTracker(), life = new Map(), perScan = {};
  for (const s of scans) {
    const b = tr.scan(s); perScan[b.length] = (perScan[b.length] || 0) + 1;
    for (const x of b) {
      const L = life.get(x.k) || life.set(x.k, { n: 0, t0: s.t, t1: s.t, walked: 0, at: null }).get(x.k);
      L.n++; L.t1 = s.t; if (L.at) L.walked += Math.hypot(x.x - L.at[0], x.y - L.at[1]); L.at = [x.x, x.y];
    }
  }
  const ks = [...life.values()].sort((a, b) => b.n - a.n);
  console.log(`${path.basename(f)}: ${scans.length} scans; scans by bodies in them ${JSON.stringify(perScan)}; ${ks.length} ks, ${ks.filter(L => L.n < 10).length} of them under 10 scans`);
  for (const L of ks) console.log(`  k: ${L.n} scans, ${(L.t1 - L.t0).toFixed(1)} s, ${L.walked.toFixed(1)} m walked`);
  console.log(`  tracker: ${JSON.stringify(tr.view)}`);
}
