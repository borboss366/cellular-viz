#!/usr/bin/env node
// tools/beat-light.mjs: the beat-light row of qa/check-shared.mjs (#598) on the Mac, with the same arithmetic
// (qa/beat-light.mjs): over one bar, the frame's mean L with the beat on (?beatGain=1) against off (0), same seed 1 and
// the same stepped metronome clock at 120 bpm, the largest gap per frame in units of white (limit 0.03, report-only);
// with a control load (beat on twice), and the fold over 8 bars for a scene that does not repeat (qa/beat-light.mjs).
// The table's "control": the control's gap of the same kind as "gap" (one bar, or the folded shape).
//
//   node tools/beat-light.mjs <NN-name>[?k=v&k=v] ...   one or more hosted scenes, each with its own query
//   node tools/beat-light.mjs --sets [--extra]           every entry of experiments/set.json and test-set.json;
//                                                        --extra adds the hosted scenes in neither list
//        [--port 8798|0|8791..] [--out file.json] [--chrome <path>]
//   node tools/beat-light.mjs --table file.json          the table again from a run's --out, with this checkout's verdicts
//
// Prints one line per scene and a markdown table at the end; --out writes every frame of both curves as JSON.
// An approximation of the box: 960x540 (?capture=1 fits the 1920x1080 stage at scale 0.5), the Mac's GPU (ANGLE on
// Metal). Its own muted headless Chrome over this checkout's experiments/, never the show's port, never ?muted=1,
// closed on every exit path (tools/headless-lib.mjs). Exit 0 when every scene was measured (a gap over the limit
// is reported, not a failure: the row is report-only until the user decides, #598), 1 when one could not be, 2 on
// bad arguments.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, EXP, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';
import { beatLight, row, verdictOf, whereInBar, LIMIT, W, H } from '../qa/beat-light.mjs';

const USAGE = 'usage: node tools/beat-light.mjs <NN-name>[?query] ... | --sets [--extra]  [--port 8798] [--out file.json] [--chrome path]';

/** the set files' entries as { label, page, query } (a null value in a set's query is dropped, as the sets page does) */
export function setEntries(exp = EXP) {
  const out = [];
  for (const f of ['set.json', 'test-set.json']) {
    const j = JSON.parse(fs.readFileSync(path.join(exp, f), 'utf8'));
    for (const s of j.scenes) {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(s.query || {})) if (v !== null && v !== undefined) q.set(k, String(v));
      out.push({ label: `${s.query && s.query.s ? s.query.s : s.page.replace(/\.html$/, '')}${s.query && s.query.recipe ? ` ${s.query.recipe}` : ''}`, set: f, page: s.page, query: q.toString() });
    }
  }
  return out;
}
/** hosted scenes named in neither set: a module the host loads exports HOST (the host's three adapters, 18, 28 and
 *  29, are in set.json); an old page's module (24's) does not */
export function extraScenes(entries, exp = EXP) {
  const have = new Set(entries.map(e => new URLSearchParams(e.query).get('s')).filter(Boolean));
  return fs.readdirSync(exp).filter(f => /^\d\d-[\w-]+\.mjs$/.test(f) && !/-(math|check|set|beat|lib|host)\.mjs$/.test(f))
    .map(f => f.replace(/\.mjs$/, '')).filter(n => !have.has(n) && /^export (const|let|function) HOST\b/m.test(fs.readFileSync(path.join(exp, `${n}.mjs`), 'utf8')))
    .map(n => ({ label: n, set: 'neither', page: 'scene.html', query: `s=${n}` }));
}

export function parseArgs(argv) {
  const a = { scenes: [], sets: false, extra: false, port: 8798, out: null, chrome: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => { if (i + 1 >= argv.length) throw new Error(`${k} needs a value`); return argv[++i]; };
    if (k === '--sets') a.sets = true; else if (k === '--extra') a.extra = true;
    else if (k === '--port') a.port = +v(); else if (k === '--out') a.out = v(); else if (k === '--chrome') a.chrome = v();
    else if (k.startsWith('--')) throw new Error(`unknown option ${k}`);
    else {
      const [name, q = ''] = k.split('?');
      if (!/^\d\d-[\w-]+$/.test(name)) throw new Error(`not a scene id: ${k}`);
      a.scenes.push({ label: k, set: 'asked', page: 'scene.html', query: new URLSearchParams({ s: name, ...Object.fromEntries(new URLSearchParams(q)) }).toString() });
    }
  }
  if (a.extra && !a.sets) throw new Error('--extra goes with --sets');
  if (!a.sets && !a.scenes.length) throw new Error('name a scene, or --sets');
  return a;
}

/** the audit's markdown table from the results ([{ label, set, result }]) */
export function table(results) {
  const lines = [`| scene | set | counts | gap (L) | at beat | control | one-bar gap | Y′ one-bar gap | folded swing gap (8 bars) | kick step | kick + snare step | mean L on / off |\n|---|---|---|---|---|---|---|---|---|---|---|---|`];
  const s3 = x => (x === null || x === undefined ? '–' : (x >= 0 ? '+' : '') + x.toFixed(3));
  for (const x of results) {
    const r = x.result;
    if (r.error) { lines.push(`| ${x.label} | ${x.set} | not measured: ${r.error} | | | | | | | | | |`); continue; }
    const v = verdictOf(r), k = r.noise && !r.noise.error ? r.noise : null;
    lines.push(`| ${x.label} | ${x.set} | ${v.kind === 'one bar' ? 'one bar' : `${v.kind}, folded ${r.fold.bars} bars`} | ${v.value.toFixed(3)}${v.kind !== 'inconclusive' && v.value > LIMIT ? ' ⚠️' : ''} | ${whereInBar(v.at)} | ${v.noise === null ? '–' : v.noise.toFixed(3)}`
      + ` | ${r.gap.toFixed(3)} | ${r.gapY.toFixed(3)} | ${r.fold.shape.toFixed(3)} at ${whereInBar(r.fold.shapeAt)} | ${s3(r.kick)} | ${s3(r.kickSnare)} | ${r.meanOn.toFixed(3)} / ${r.meanOff.toFixed(3)} |`);
  }
  return lines.join('\n');
}

async function main(argv) {
  // --table file.json: the table again from a run's --out, read with this checkout's verdicts; no browser
  const ti = argv.indexOf('--table');
  if (ti > 0) {
    if (!argv[ti + 1]) { console.error(`beat-light: --table needs a file\n${USAGE}`); return 2; }
    const saved = JSON.parse(fs.readFileSync(path.resolve(argv[ti + 1]), 'utf8'));
    console.log(table(saved.map(({ label, set, ...result }) => ({ label, set, result }))));
    return 0;
  }
  let a; try { a = parseArgs(argv.slice(2)); } catch (e) { console.error(`beat-light: ${e.message}\n${USAGE}`); return 2; }
  const list = [...a.scenes];
  if (a.sets) { const s = setEntries(); list.push(...s); if (a.extra) list.push(...extraScenes(s)); }
  for (const e of list) if (e.page === 'scene.html' && !fs.existsSync(path.join(EXP, `${new URLSearchParams(e.query).get('s')}.mjs`))) { console.error(`beat-light: no experiments/${new URLSearchParams(e.query).get('s')}.mjs`); return 2; }
  const srv = await serveExperiments({ port: a.port });
  const chrome = await launchChrome({ path: a.chrome || DEFAULT_CHROME, prefix: 'beat-light-', name: 'beat-light' });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const results = [];
  try {
    for (const e of list) {
      const t0 = Date.now();
      const open = async query => {
        const p = await chrome.openPage({ url: `${srv.base}/${e.page}?${query}`, width: W, height: H, init: STEPPER, domains: ['Runtime'] });
        // every call under a time limit: a page that stops answering ends its scene with a message, not a hang
        const evaluate = (expr, ms = 30000) => { let timer;
          const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`the page did not answer in ${ms / 1000} s`)), ms); });
          return Promise.race([p.evaluate(expr), late]).finally(() => clearTimeout(timer)); };
        return { evaluate, sleep, close: () => p.close() };
      };
      let r; try { r = await beatLight(open, e.query); } catch (err) { r = { error: String(err && err.message || err).slice(0, 200) }; }
      const rw = row(r);
      results.push({ ...e, result: r, row: rw });
      console.log(`${e.label} (${e.set}): ${rw.detail} · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
  } finally { srv.close(); await chrome.close(); }
  console.log(`\n${table(results)}`);
  if (a.out) fs.writeFileSync(path.resolve(a.out), JSON.stringify(results.map(x => ({ label: x.label, set: x.set, page: x.page, query: x.query, ...x.result })), null, 0));
  return results.some(x => x.result.error) ? 1 : 0;
}

// run only as a command: imported (for its tests), it starts nothing
if (process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv);
