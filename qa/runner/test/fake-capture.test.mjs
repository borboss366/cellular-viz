// #573: a page that answers an HTTP error ends the run (exp-run.mjs), and tools/fake-capture-run.mjs, the Mac loop that
// runs an audio experiment through exp-run with a generated tone. node --test qa/runner/test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assertPageServed } from '../experiment.mjs';
import { readWav, PAD_S } from '../audiocheck.mjs';
import { TONE, tonePcm, toneExcerpt, insideRepo, gateRows } from '../../../tools/fake-capture-run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const resp = status => ({ status: () => status });

test('assertPageServed: an HTTP error throws and names the page; 2xx, 3xx and no response pass', () => {
  assert.throws(() => assertPageServed(resp(404), '16-hodge-kaleidoscope'), /16-hodge-kaleidoscope\.html answered HTTP 404/);
  assert.throws(() => assertPageServed(resp(500), 'scene'), /scene\.html answered HTTP 500/);
  assert.throws(() => assertPageServed(resp(400), 'scene'), /HTTP 400/);
  for (const s of [200, 204, 304, 399]) assert.doesNotThrow(() => assertPageServed(resp(s), 'scene'), String(s));
  assert.doesNotThrow(() => assertPageServed(null, 'scene'), 'a same-document goto gives null');
});

test('exp-run.mjs checks the measured page\'s goto with assertPageServed, inside the run\'s try', () => {
  const s = fs.readFileSync(path.join(ROOT, 'qa/runner/exp-run.mjs'), 'utf8');
  const i = s.indexOf('async function measure('), body = s.slice(i, s.indexOf('\nfunction ', i));
  assert.match(body, /assertPageServed\(await page\.goto\(`\$\{BASE\}\?\$\{query\(run\.params\)\}`[^\n]*\), exp\.page\);/);
  const at = body.indexOf('assertPageServed(');
  assert.ok(body.lastIndexOf('\n  try {', at) > 0 && at < body.lastIndexOf('\n  } catch (e) {'), 'thrown inside the try: the catch records it as a runner error');
});

test('fake-capture-run: the tone is fixed, the excerpt is the runner\'s shape, --out stays outside the repo', () => {
  const a = tonePcm(), b = tonePcm();
  assert.equal(a.length, TONE.sr * TONE.seconds * TONE.ch);
  assert.equal(crypto.createHash('sha256').update(a).digest('hex'), crypto.createHash('sha256').update(b).digest('hex'), 'the same samples every run');
  assert.ok(a.some(v => v !== 0) && a.every(v => v >= -32768 && v <= 32767));
  const w = readWav(toneExcerpt({ from: 30, len: 14 }, TONE, a));
  assert.equal(w.sampleRate, 48000); assert.equal(w.channels, 2);
  assert.equal(w.mono.length, (14 + PAD_S) * 48000, 'len + the runner\'s silence pad');
  assert.ok(w.mono.slice(-48000).every(v => v === 0), 'ends in silence');
  assert.throws(() => toneExcerpt({ from: 50, len: 14 }, TONE, a), /ends at 64 s/);
  assert.ok(insideRepo(ROOT) && insideRepo(path.join(ROOT, 'qa', 'x')));
  assert.ok(!insideRepo(path.dirname(ROOT)) && !insideRepo('/tmp/x') && !insideRepo(ROOT + '-other'));
});

test('fake-capture-run: gateRows prints every ✅/❌ row whatever its name, and the errors rows', () => {
  const md = ['# check', '| gate | result | detail |', '|---|---|---|',
    '| gate 1: the page opened the fake capture device | ✅ | default@1080p 1 |',
    '| level while the excerpt plays > -40 dBFS | ❌ | fails on default@1080p · default@1080p null |',
    '| frames ≥ 100 | ✅ | default@1080p 812 |',
    '| errors ≤ 0 | ❌ | fails on default@1080p · default@1080p 1 |',
    '| errors default@1080p | ℹ️ | runner: x.html answered HTTP 404 (not on this tree?) |',
    '| knob end, the user\'s call | ℹ️ | would pass |', 'gate 1 in prose', '- ✅ a list row'].join('\n');
  assert.deepEqual(gateRows(md).map(l => l.split(' | ')[0].slice(2)),
    ['gate 1: the page opened the fake capture device', 'level while the excerpt plays > -40 dBFS', 'frames ≥ 100', 'errors ≤ 0', 'errors default@1080p']);
});
