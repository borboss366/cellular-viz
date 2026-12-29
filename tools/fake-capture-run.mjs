#!/usr/bin/env node
// tools/fake-capture-run.mjs: an audio experiment file (kind "audio", via "fake") run on this Mac the way the box's
// runner runs it, qa/runner/exp-run.mjs with its fake-capture Chrome flags, but heard from a generated test tone in
// place of each track (#573). No real track is read or written: every track the file names gets the same tone, under
// the track's name in --out, which must be outside the repo.
//
//   PLAYWRIGHT=~/cv-phone/slot-smoke-local/qa/node_modules/playwright/index.mjs \
//     node tools/fake-capture-run.mjs --out <dir outside the repo> [--file qa/experiments/159.json]
//
// The tone (tonePcm): 60 s, 48 kHz, stereo, a 60 Hz pulse twice a second, a slowly swept sine and short noise bursts,
// from a fixed seed, so every band moves and every run hears the same samples. Each excerpt is cut from it here with
// audiocheck.mjs's own helpers (exp-run skips its own cut when the file exists: on this Mac's Chrome that cut cannot
// fetch from the empty 404 page it starts on). exp-run then runs with EXP_RUN_MUTE=1 (no sound out, the Mac's rule) in
// Playwright's own Chromium, as on the box. Prints check.md's gate rows (gateRows: every ✅/❌ row, and the errors
// rows, whose detail row is ℹ️) and the --out folder.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadFile } from '../qa/runner/experiment.mjs';
import { excerptPath, wavBytes, padSilence } from '../qa/runner/audiocheck.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: PLAYWRIGHT=<playwright/index.mjs> node tools/fake-capture-run.mjs --out <dir outside the repo> [--file qa/experiments/159.json]';
const fail = why => { console.error(`fake-capture-run: ${why}`); console.error(USAGE); process.exit(2); };
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); if (i < 0) return d; const v = process.argv[i + 1]; if (v === undefined || v.startsWith('--')) fail(`--${k} needs a value`); return v; };

export const TONE = { sr: 48000, ch: 2, seconds: 60, seed: 1 };
/** the test tone as 16-bit interleaved PCM (TONE's rate, channels and length) */
export function tonePcm({ sr, ch, seconds, seed } = TONE) {
  const n = sr * seconds, pcm = new Int16Array(n * ch);
  let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const v = 0.3 * Math.sin(2 * Math.PI * 60 * t) * Math.exp(-((t * 2) % 1) * 6)
      + 0.15 * Math.sin(2 * Math.PI * (300 + 200 * Math.sin(t)) * t)
      + 0.08 * rnd() * Math.exp(-((t * 4) % 1) * 10);
    const s = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
    for (let c = 0; c < ch; c++) pcm[i * ch + c] = s;
  }
  return pcm;
}
/** the excerpt exp-run would cut, [from, from + len) of the tone, with its PAD_S s of silence */
export function toneExcerpt(a, tone = TONE, pcm = tonePcm(tone)) {
  if (a.from + a.len > tone.seconds) throw new Error(`the excerpt ends at ${a.from + a.len} s, the tone at ${tone.seconds} s`);
  const cut = pcm.slice(a.from * tone.sr * tone.ch, (a.from + a.len) * tone.sr * tone.ch);
  return wavBytes(padSilence(cut, tone.sr, tone.ch), tone.sr, tone.ch);
}
/** check.md's table rows that gate (✅ or ❌, whatever the gate is called) and the errors rows (the detail one is ℹ️) */
export const gateRows = md => md.split('\n').filter(l => /^\| [^|]+ \| (?:✅|❌) \|/.test(l) || /^\| errors\b/.test(l));
/** true when p is inside the repo (the folder --out must not be) */
export const insideRepo = p => { const rel = path.relative(ROOT, path.resolve(p)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = arg('out'), file = path.resolve(arg('file', path.join(ROOT, 'qa/experiments/159.json')));
  if (!out) fail('--out is needed');
  if (insideRepo(out)) fail(`--out ${out} is inside the repo; give a folder outside it`);
  if (!process.env.PLAYWRIGHT) fail('PLAYWRIGHT: the path of playwright/index.mjs (the Mac: ~/cv-phone/slot-smoke-local/qa/node_modules/playwright/index.mjs)');
  const { errors, exp } = loadFile(file);
  if (errors.length) fail(`${path.basename(file)}: ${errors.join('; ')}`);
  if (exp.kind !== 'audio' || !exp.audios.length) fail(`${path.basename(file)} is not kind "audio"`);
  const audio = path.resolve(out, 'audio'), run = path.resolve(out, 'run');
  fs.mkdirSync(audio, { recursive: true }); fs.rmSync(run, { recursive: true, force: true });
  const pcm = tonePcm(), toneFile = wavBytes(pcm, TONE.sr, TONE.ch);
  for (const a of exp.audios) {
    if (a.truth || !a.track) fail(`audio ${a.name}: a truth or synth excerpt; this tool makes track excerpts only`);
    if (a.via !== 'fake') fail(`audio ${a.name}: via "${a.via}"; this tool runs the fake capture only`);
    fs.writeFileSync(path.join(audio, a.track + '.wav'), toneFile);   // the tone under the track's name, so exp-run serves it
    fs.writeFileSync(excerptPath(audio, a), toneExcerpt(a, TONE, pcm));
  }
  const r = spawnSync(process.execPath, [path.join(ROOT, 'qa/runner/exp-run.mjs'), '--file', file, '--experiments', path.join(ROOT, 'experiments'),
    '--qa', path.join(ROOT, 'qa'), '--out', run, '--audio-dir', audio], { env: { ...process.env, EXP_RUN_MUTE: '1' }, stdio: ['ignore', 'inherit', 'inherit'] });
  const md = path.join(run, 'check.md');
  if (!fs.existsSync(md)) { console.error(`fake-capture-run: exp-run exited ${r.status} with no check.md`); process.exit(1); }
  for (const l of gateRows(fs.readFileSync(md, 'utf8'))) console.log(l);
  console.log(run);
}
