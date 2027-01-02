#!/usr/bin/env node
// Is the room really empty? (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, before "The room is empty now" is pressed on the real
// lidar.) Reads c1.py's scans on stdin, learns a room from the first LEARN s in memory only, then runs the show's tracker
// (the bridge's, learning all the time) and the home's (that room, fixed) on every later scan. Prints counts only, once a
// minute and at the end: no scan, no place, no file.
//   python3 lidar/c1.py <port> | node tools/lidar-empty-check.mjs [--minutes 4] [--learn 30]
// A person, or anything that is not the room, shows as tracks. A track "moves" when it got over MOVED m from where it
// was first seen (metres walked, summed scan to scan, also grow with a still track's jitter, so they are only printed
// beside it). An empty room gives no track that moves; a chair or a curtain may give a still one.
import { createInterface } from 'node:readline';
import { createScanTracker, learnRoom } from '../experiments/bodies-scan.mjs';
import { ROOM } from '../lidar/bridge.mjs';

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? +argv[i + 1] : d; };
const MINUTES = opt('minutes', 4), LEARN = opt('learn', 30), MOVED = 0.5;
const first = [], show = createScanTracker(ROOM); let home = null, t0 = null, lastMin = 0;
const life = { show: new Map(), home: new Map() }, scans = { all: 0, checked: 0 };
const note = (m, tracks, t) => { for (const T of tracks) { const L = m.get(T.k) || m.set(T.k, { n: 0, walked: 0, at: null, from: [T.x, T.y], span: 0, t0: t, t1: t }).get(T.k); L.n++; L.t1 = t; if (L.at) L.walked += Math.hypot(T.x - L.at[0], T.y - L.at[1]); L.at = [T.x, T.y]; L.span = Math.max(L.span, Math.hypot(T.x - L.from[0], T.y - L.from[1])); } };
const f2 = v => +v.toFixed(2), sum = m => { const v = [...m.values()].filter(L => L.n >= 10); return { tracks: v.length, moving: v.filter(L => L.span > MOVED).length, still: v.filter(L => L.span <= MOVED).length, farthestFromStart: f2(Math.max(0, ...v.map(L => L.span))), mostWalked: f2(Math.max(0, ...v.map(L => L.walked))), longestS: f2(Math.max(0, ...v.map(L => L.t1 - L.t0))) }; };
const report = w => console.log(`${w}: ${scans.all} scans, ${scans.checked} checked; the show's tracker ${JSON.stringify(sum(life.show))}; the home's ${JSON.stringify(sum(life.home))}`);

const rl = createInterface({ input: process.stdin });
rl.on('line', l => {
  let s; try { s = JSON.parse(l); } catch { return; } if (!Array.isArray(s?.mm)) return;
  scans.all++; t0 ??= s.t; const dt = s.t - t0;
  note(life.show, show.scan(s), dt);
  if (dt < LEARN) { first.push(s); return; }
  home ??= createScanTracker({ room: learnRoom(first) });
  scans.checked++; note(life.home, home.scan(s), dt);
  if (dt - LEARN >= (lastMin + 1) * 60) { lastMin++; report(`minute ${lastMin}`); }
  if (dt - LEARN >= MINUTES * 60) { report('done'); process.exit(0); }
});
rl.on('close', () => { report('the scans ended'); process.exit(0); });
