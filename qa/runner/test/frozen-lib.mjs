// Frozen records of the scene host's GL calls (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "After a scene has been played
// on the host"): once a scene's old page is deleted, its proof cannot compare the host with the page any more, so it
// compares the host with a record of what the host drew while the page still existed and the two were identical.
//
// A record is qa/runner/test/fixtures/frozen/<short>.json: per case, the number of GL calls, one hash per frame (the
// frame's calls with their arguments, in the order made, as the test's recording stand-in serialises them), and one
// hash per other part the proof compared (the __qa rows, the drop hook, the bars each frame drew, ...). A hash is the
// first 16 hex digits of the sha256 of the JSON. Paths are made relative to the repo first, so the record holds on any
// checkout.
//
// Every number is rounded to float32 (Math.fround) before hashing, so the record holds across machines. V8's doubles
// differ in the last bits between arm64 (this Mac) and x86_64 (the box): the first record, hashed at full double
// precision, failed on the box (#489, 11 Dec): e.g. Little Bang Tunnel's uniform3fv(uColA) at frame 1 was
// 0.013702087905376942 here and ...886 there. GL takes uniforms and vertex data as float32 anyway, so the rounding loses
// nothing the GPU sees.
//
// Regenerating: FROZEN_RECORD=<short> node --test qa/runner/test/frozen-<short>.test.mjs
// That is a decision that the scene's picture changed on purpose (or that the recording itself changed): say so in the
// pull request. A normal run never writes the record.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../../../', import.meta.url);
const ROOT_PATH = fileURLToPath(ROOT);

// the JSON of a value, its numbers at float32, with the checkout's location and the tests' per-run cache-busters taken out
const f32 = (k, v) => (typeof v === 'number' ? Math.fround(v) : v);
const stable = v => JSON.stringify(v, f32)
  .split(ROOT.href).join('<repo>/').split(ROOT_PATH).join('<repo>/')
  .replace(/\?(?:host|old)-\d+/g, '');
export const hash = v => crypto.createHash('sha256').update(stable(v)).digest('hex').slice(0, 16);

export function frozen(short) {
  const file = new URL(`fixtures/frozen/${short}.json`, import.meta.url);
  const recording = process.env.FROZEN_RECORD === short;
  const want = recording ? null : JSON.parse(fs.readFileSync(file, 'utf8'));
  const got = {};

  // FROZEN_DUMP=<dir>: also write each case's frames, one JSON line per frame as hashed, to diff two machines' runs
  const dump = (name, frames, parts) => {
    if (!process.env.FROZEN_DUMP) return;
    fs.mkdirSync(process.env.FROZEN_DUMP, { recursive: true });
    fs.writeFileSync(`${process.env.FROZEN_DUMP}/${short}--${name.replace(/[^\w.=-]+/g, '_')}.jsonl`, frames.map(stable).join('\n') + '\n');
    fs.writeFileSync(`${process.env.FROZEN_DUMP}/${short}--${name.replace(/[^\w.=-]+/g, '_')}.parts.json`, stable(parts));
  };
  const hashed = (frames, parts) => ({
    calls: frames.reduce((n, f) => n + f.length, 0),
    parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, hash(v)])),
    frames: frames.map(hash),
  });
  // one case: frames is the list of frames, each a list of GL calls; parts the other things the proof compared
  function check(name, frames, parts = {}) {
    assert.ok(!(name in got), `case "${name}" checked twice`);
    dump(name, frames, parts);
    const rec = hashed(frames, parts);
    got[name] = rec;
    if (recording) return rec;
    compare(name, rec);
    return rec;
  }
  // a red-check: a run that must not match the recorded case `name`; the message of the mismatch, which it asserts
  function mismatch(name, frames, parts = {}) {
    assert.ok(!recording, 'red-checks do not run while recording');
    try { compare(name, hashed(frames, parts)); } catch (e) { return e.message; }
    assert.fail(`${short}: the red-check run matches the record of "${name}"`);
  }
  function compare(name, rec) {
    const w = want.cases[name];
    assert.ok(w, `${short}: case "${name}" is not in the frozen record (${Object.keys(want.cases).length} cases)`);
    const f = rec.frames.findIndex((h, i) => h !== w.frames[i]);
    assert.ok(f < 0 && rec.frames.length === w.frames.length,
      `${short}, case "${name}": ` + (f >= 0
        ? `frame ${f}${f === 0 ? ' (init, before the first frame)' : ''} differs from the record (${w.frames.length} frames recorded at ${want.recordedAt.slice(0, 7)})`
        : `${rec.frames.length} frames, the record has ${w.frames.length}`));
    assert.equal(rec.calls, w.calls, `${short}, case "${name}": the number of GL calls`);
    assert.deepEqual(Object.keys(rec.parts).sort(), Object.keys(w.parts).sort(), `${short}, case "${name}": the parts compared`);
    for (const k of Object.keys(w.parts)) assert.equal(rec.parts[k], w.parts[k], `${short}, case "${name}": ${k} differs from the record`);
  }

  // the last test of the file: writes the record when regenerating, else checks that every recorded case ran
  function finish(about) {
    if (recording) {
      const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT_PATH, encoding: 'utf8' }).trim();
      fs.mkdirSync(new URL('.', file), { recursive: true });
      fs.writeFileSync(file, format({ about, recordedAt: commit, cases: got }));
      console.log(`# FROZEN_RECORD: wrote ${fileURLToPath(file)}, ${Object.keys(got).length} cases at ${commit.slice(0, 7)}`);
      return;
    }
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want.cases).sort(), `${short}: the cases run are the cases recorded`);
    const calls = Object.values(got).reduce((n, c) => n + c.calls, 0), frames = Object.values(got).reduce((n, c) => n + c.frames.length, 0);
    console.log(`# ${short}: ${Object.keys(got).length} cases, ${frames} frames, ${calls} GL calls identical to the record of ${want.recordedAt.slice(0, 7)}`);
  }
  return { check, mismatch, finish, recording };
}

// one case per block, eight frame hashes to a line: small enough to read and to diff
function format({ about, recordedAt, cases }) {
  const q = JSON.stringify;
  const out = ['{', `  "about": ${q(about)},`, `  "hash": "the first 16 hex digits of the sha256 of the JSON of each frame's GL calls (index 0: init, before the first frame) and of each other part; every number rounded to float32, paths relative to the repo",`,
    `  "regenerate": "FROZEN_RECORD=<short> node --test qa/runner/test/frozen-<short>.test.mjs, only when the picture changed on purpose",`,
    `  "recordedAt": ${q(recordedAt)},`, '  "cases": {'];
  const names = Object.keys(cases);
  names.forEach((n, ci) => {
    const c = cases[n], rows = [];
    for (let i = 0; i < c.frames.length; i += 8) rows.push('        ' + c.frames.slice(i, i + 8).map(q).join(', '));
    out.push(`    ${q(n)}: {`, `      "calls": ${c.calls},`, `      "parts": ${q(c.parts)},`, '      "frames": [', rows.join(',\n'), '      ]', `    }${ci < names.length - 1 ? ',' : ''}`);
  });
  out.push('  }', '}', '');
  return out.join('\n');
}
