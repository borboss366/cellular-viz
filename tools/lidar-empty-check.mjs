#!/usr/bin/env node
// Is the room really empty? (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, before "The room is empty now" is pressed on the real
// lidar.) Reads c1.py's scans on stdin, learns a room from the first LEARN s in memory only, then runs the show's tracker
// (the bridge's, learning all the time) and the home's (that room, fixed) on every later scan. Prints counts only, once a
// minute and at the end: no scan, no place, no file.
//   python3 lidar/c1.py <port> | node tools/lidar-empty-check.mjs [--minutes 4] [--learn 30]
// A person, or anything that is not the room, shows as tracks; one that moves shows as metres walked. An empty room
// gives no track that walks (a chair or a curtain may give a still one: it is named as still, under WALK m walked).
import { createInterface } from 'node:readline';
import { createScanTracker, learnRoom } from '../experiments/bodies-scan.mjs';
import { ROOM } from '../lidar/bridge.mjs';

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? +argv[i + 1] : d; };
const MINUTES = opt('minutes', 4), LEARN = opt('learn', 30), WALK = 0.5;
const first = [], show = createScanTracker(ROOM); let home = null, t0 = null, lastMin = 0;
const life = { show: new Map(), home: new Map() }, scans = { all: 0, checked: 0 };
const note = (m, tracks) => { for (const T of tracks) { const L = m.get(T.k) || m.set(T.k, { n: 0, walked: 0, at: null, far: 0 }).get(T.k); L.n++; if (L.at) L.walked += Math.hypot(T.x - L.at[0], T.y - L.at[1]); L.at = [T.x, T.y]; L.far = Math.max(L.far, Math.hypot(T.x, T.y)); } };
const sum = m => { const v = [...m.values()].filter(L => L.n >= 10); return { tracks: v.length, walking: v.filter(L => L.walked > WALK).length, still: v.filter(L => L.walked <= WALK).length, mostWalked: +Math.max(0, ...v.map(L => L.walked)).toFixed(2) }; };
const report = w => console.log(`${w}: ${scans.all} scans, ${scans.checked} checked; the show's tracker ${JSON.stringify(sum(life.show))}; the home's ${JSON.stringify(sum(life.home))}`);

const rl = createInterface({ input: process.stdin });
rl.on('line', l => {
  let s; try { s = JSON.parse(l); } catch { return; } if (!Array.isArray(s?.mm)) return;
  scans.all++; t0 ??= s.t; const dt = s.t - t0;
  note(life.show, show.scan(s));
  if (dt < LEARN) { first.push(s); return; }
  home ??= createScanTracker({ room: learnRoom(first) });
  scans.checked++; note(life.home, home.scan(s));
  if (dt - LEARN >= (lastMin + 1) * 60) { lastMin++; report(`minute ${lastMin}`); }
  if (dt - LEARN >= MINUTES * 60) { report('done'); process.exit(0); }
});
rl.on('close', () => { report('the scans ended'); process.exit(0); });
