// tools/study-bench (#616, stage 2): the bench's arithmetic and its list. No browser, no GPU, no glsl-studies clone:
// the bench itself runs on the Mac by hand and on the box by tools/study-bench/box-run.sh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quantile, brightness, meanAbsDiff, popTimes, popAt, repeatOf, summarise, STEP, POP_CONTROL } from '../../../tools/study-bench/bench-lib.mjs';
import os from 'node:os';
import { readList, slug, table, readStudy, StudyError } from '../../../tools/study-bench/run.mjs';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../tools/study-bench');

test('study-bench: quantiles', () => {
  assert.equal(quantile([], 0.5), null);
  assert.equal(quantile([3, 1, 2], 0.5), 2);
  assert.equal(quantile([0, 10], 0.95), 9.5);
  assert.equal(quantile([1, NaN, 3], 0.5), 2);
});

test('study-bench: brightness is the comfort row\'s mean L and black-share\'s black rule', () => {
  const px = (...rgb) => new Uint8Array(rgb.flatMap(c => [c, c, c, 255]));
  assert.deepEqual(brightness(px(0, 0)), { meanL: 0, black: 100, near: 100, meanLuma: 0 });
  const w = brightness(px(255));
  assert.ok(Math.abs(w.meanL - 1) < 1e-9 && w.black === 0);
  assert.ok(Math.abs(brightness(px(188)).meanL - 0.5) < 0.01, 'sRGB 188 is about half the light');
  assert.equal(brightness(px(8, 9)).black, 50, 'luma 8 is black, 9 is not');
  assert.equal(brightness(px(20, 21)).near, 50);
});

test('study-bench: the pop test', () => {
  const t = popTimes(3);
  assert.equal(t.length, 7);
  assert.ok(t[3] < 3 && t[4] > 3 && Math.abs(t[4] - t[3] - STEP) < 1e-12, 'the boundary falls between the 4th and 5th time');
  assert.equal(popAt([3, 3, 3, 3, 3, 3]).pop, false);
  assert.equal(popAt([3, 3, 3, 40, 3, 3]).pop, true);
  assert.equal(popAt([0.1, 0.1, 0.1, 1, 0.1, 0.1]).pop, false, 'a near-still picture\'s noise is not a pop');
  assert.equal(meanAbsDiff(new Uint8Array([0, 0, 0, 255]), new Uint8Array([3, 6, 9, 0])), 6);
});

test('study-bench: summary and table', () => {
  assert.equal(repeatOf([{ lag: 3, diff: 0 }, { lag: 30, diff: 0.2 }], 5).repeats, true);
  assert.equal(repeatOf([{ lag: 3, diff: 4 }, { lag: 30, diff: 0.2 }], 5).repeats, false);
  const ok = { compiled: true, frame: { method: 'GPU timer', ms: [1, 2, 3, 4] }, raf: [16.7], samples: [{ meanL: 0.2, black: 10 }, { meanL: 0.4, black: 30 }],
    pops: [{ B: 3, ratio: 1, pop: false }, { B: POP_CONTROL, ratio: 9, pop: true }], repeat: { repeats: true } };
  const m = summarise(ok);
  assert.equal(m.pop, false, 'the control is not a boundary');
  assert.equal(m.popRatio, 1);
  assert.ok(Math.abs(m.meanL - 0.3) < 1e-12 && m.black === 20 && m.repeats === true);
  const t = table([{ s: { n: 7, key: 'fluids/02' }, r: ok }, { s: { n: 9, key: 'fluids/05' }, r: { compiled: false, log: 'ERROR: 0:12: x | y\nmore' } }]);
  assert.match(t, /\| 7 \| `fluids\/02` \| ✅ \| 2\.50 \/ 3\.85 \| repeats every 3 s, no pop/);
  assert.match(t, /07-fluids-02\/07-fluids-02-1\.2s\.jpg/);
  assert.match(t, /\| 9 \| `fluids\/05` \| ❌ ERROR: 0:12: x \/ y \|/);
  assert.equal(slug({ n: 3, key: 'vfx_realistic/04' }), '03-vfx_realistic-04');
});

test('study-bench: the list is the 28 left after the user\'s strikes (26 Dec), and holds no shader text', () => {
  const text = fs.readFileSync(path.join(DIR, 'list-616.txt'), 'utf8');
  const list = readList(text), struck = [2, 4, 6, 11, 12, 13, 17, 19, 20, 26, 29, 32, 35, 36, 41, 43, 44];
  assert.equal(list.length, 28);
  assert.deepEqual(list.map(s => s.n), Array.from({ length: 45 }, (_, i) => i + 1).filter(n => !struck.includes(n)));
  assert.equal(new Set(list.map(s => s.key)).size, 28);
  assert.throws(() => readList('1 liquids/2'), /not "<number> <collection>\/<nn>"/);
  // nothing of the studies is in the bench's folder: no GLSL beyond the bench's own full-screen triangle
  for (const f of fs.readdirSync(DIR)) {
    assert.ok(!/\.(glsl|frag|jpe?g|png)$/.test(f), `${f}: no study files or stills in the repo`);
    assert.doesNotMatch(fs.readFileSync(path.join(DIR, f), 'utf8'), /fragColor\s*=|uniform\s+float\s+uOpen/, `${f}: no study shader text`);
  }
});

test('study-bench: a lost WebGL context gives a row with no numbers', () => {
  const lost = { compiled: true, lost: 'stills', frame: { method: 'GPU timer', ms: [1, 2] }, samples: [{ meanL: 0, black: 100 }] };
  assert.deepEqual(summarise(lost), { compiles: true, lost: 'stills' });
  const t = table([{ s: { n: 14, key: 'vfx_realistic/04' }, r: lost }]);
  assert.match(t, /\| 14 \| `vfx_realistic\/04` \| ✅ ⚠️ WebGL context lost \(stills\): no numbers \| – \| – \| – \| – \| – \|/);
  assert.doesNotMatch(t, /100\.0/, 'the black readback after a loss is not reported');
  // lost while compiling: compiled is false, and it is still a lost context (exit 4), not a study that does not compile
  const atCompile = { compiled: false, lost: 'compile', log: '' };
  assert.deepEqual(summarise(atCompile), { compiles: false, lost: 'compile' });
  const tc = table([{ s: { n: 21, key: 'fungi_marine/03' }, r: atCompile }]);
  assert.match(tc, /\| 21 \| `fungi_marine\/03` \| ⚠️ WebGL context lost \(compile\): no numbers \|/);
  assert.doesNotMatch(tc, /❌|✅/);
  const js = fs.readFileSync(path.join(DIR, 'bench.js'), 'utf8');
  const comp = js.slice(js.indexOf('function compile('), js.indexOf('function target('));
  assert.ok(comp.indexOf('isLost()') > 0 && comp.indexOf('isLost()') < comp.indexOf('if (!linked)'), 'compile() asks isLost() before it takes a failed link as a compile error');
  assert.match(js, /if \(c\.lost\) out\.lost = 'compile';/);
});

test('study-bench: readStudy reads the live file as studies.py source does at fbd8580, as data', () => {
  const C = fs.mkdtempSync(path.join(os.tmpdir(), 'study-bench-clone-'));
  try {
    const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(C, f)), { recursive: true }); fs.writeFileSync(path.join(C, f), text); };
    put('liquids/lib/00_common.glsl', 'float common;\n');
    put('liquids/lib/02_wave.glsl', '#version 300 es\nstandalone\n');
    put('fur/lib/03_tuft.glsl', 'float tuft();\n');                 // a module: the live file is under animated/
    put('fur/animated/03_tuft.glsl', '#version 300 es\nhosted\n');
    put('fur/lib/04_gone.glsl', 'float gone();\n');
    put('fur/lib/05_empty.glsl', 'float empty();\n');
    put('fur/animated/05_empty.glsl', ' \n');
    assert.deepEqual(readStudy(C, 'liquids/02'), { src: '#version 300 es\nstandalone\n', from: 'liquids/lib/02_wave.glsl' });
    assert.deepEqual(readStudy(C, 'fur/03'), { src: '#version 300 es\nhosted\n', from: 'fur/animated/03_tuft.glsl' });
    assert.throws(() => readStudy(C, 'fur/04'), e => e instanceof StudyError && /animated\/04_gone\.glsl is missing/.test(e.message));
    assert.throws(() => readStudy(C, 'fur/05'), e => e instanceof StudyError && /is empty/.test(e.message));
    assert.throws(() => readStudy(C, 'liquids/09'), e => e instanceof StudyError && /0 files/.test(e.message));
    assert.throws(() => readStudy(C, '../x/01'), e => e instanceof StudyError && /not a key/.test(e.message));
    assert.throws(() => readStudy(C, 'liquids/00'), StudyError, 'the collection\'s 00_ file is not a study');
  } finally { fs.rmSync(C, { recursive: true, force: true }); }
});

test('study-bench: the runner runs nothing of the clone, and the box run waits for an idle GPU with sync compile', () => {
  const run = fs.readFileSync(path.join(DIR, 'run.mjs'), 'utf8');
  assert.doesNotMatch(run, /python3|studies\.py'/, 'no clone script is run');
  assert.deepEqual([...run.matchAll(/execFileSync\('(\w+)'/g)].map(m => m[1]), ['git']);
  const sh = fs.readFileSync(path.join(DIR, 'box-run.sh'), 'utf8');
  assert.match(sh, /export radeonsi_sync_compile="\$\{radeonsi_sync_compile:-true\}"/);
  assert.match(sh, /gpu-idle\.mjs wait/);
  assert.match(sh, /gpu-idle\.mjs now/);
  assert.match(sh, /trap 'exit 143' TERM INT/);
  assert.match(sh, /exit \$RC\s*$/);
  assert.ok(sh.indexOf('echo "packed') < sh.indexOf('end, exit $RC"'), 'the outcome is the log\'s last lines, after the table and "packed"');
});
