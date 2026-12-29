// Unit tests for the real-track helpers (audio.mjs) and skipped gates. No browser, no network, no real audio.
//   node --test qa/runner/test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

const A = await import('../audio.mjs');
const E = await import('../experiment.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-test-'));
const dir = path.join(tmp, 'tracks');
fs.mkdirSync(dir);

// a FLAC header with STREAMINFO at 44.1 kHz (sample rate is 20 bits at byte 18 of the file)
function flacBytes() {
  const b = Buffer.alloc(64);
  b.write('fLaC', 0, 'latin1');
  const sr = 44100;
  b[18] = (sr >> 12) & 0xff; b[19] = (sr >> 4) & 0xff; b[20] = (sr & 0x0f) << 4;
  return b;
}
// an MP3 first frame with a LAME tag: delay 576, padding 1234
function mp3Bytes() {
  const b = Buffer.alloc(256);
  b.write('LAME3.100', 100, 'latin1');
  const o = 100 + 21, delay = 576, padding = 1234;
  b[o] = delay >> 4; b[o + 1] = ((delay & 0x0f) << 4) | (padding >> 8); b[o + 2] = padding & 0xff;
  return b;
}
// an M4A with an iTunSMPB atom: priming 0x840 = 2112, padding 0x1CA = 458
function m4aBytes() {
  return Buffer.concat([Buffer.alloc(32), Buffer.from('----mean....com.apple.iTunes....name....iTunSMPB....data........ 00000000 00000840 000001CA 00000000003F31F6 00000000', 'latin1')]);
}
// the box's private map beside the tracks folder (qa/corpus.mjs loadMap): corpus id → file stem. tr-01, tr-12 and
// tr-13 have a key and a file; tr-10 has a key but no file yet; tr-05 has a file named like its id but no key; tr-02 and
// tr-03 have stems that are not bare file names.
fs.writeFileSync(path.join(tmp, 'corpus-map.json'), JSON.stringify({ version: 1, tracks: {
  'tr-01': 'stem-a', 'tr-12': 'stem-b', 'tr-13': 'stem-c', 'tr-10': 'stem-d', 'tr-02': '../secret', 'tr-03': '.hidden' } }));
fs.writeFileSync(path.join(dir, 'stem-a.flac'), flacBytes());
fs.writeFileSync(path.join(dir, 'stem-a.mp3'), mp3Bytes());   // the .flac wins
fs.writeFileSync(path.join(dir, 'stem-b.mp3'), mp3Bytes());
fs.writeFileSync(path.join(dir, 'stem-c.m4a'), m4aBytes());
fs.writeFileSync(path.join(dir, 'tr-05.flac'), flacBytes());     // a file named like an id is not found without its key
fs.writeFileSync(path.join(dir, 'not-a-track.flac'), flacBytes());
fs.writeFileSync(path.join(dir, '.hidden.flac'), flacBytes());
fs.writeFileSync(path.join(tmp, 'secret.flac'), flacBytes());           // outside the folder

test('audioDir: explicit, then $QA_AUDIO_DIR, then the default', () => {
  const old = process.env.QA_AUDIO_DIR;
  try {
    delete process.env.QA_AUDIO_DIR;
    assert.equal(A.audioDir(), A.AUDIO_DIR_DEFAULT);
    process.env.QA_AUDIO_DIR = dir;
    assert.equal(A.audioDir(), dir);
    assert.equal(A.audioDir(tmp), tmp);
    process.env.QA_AUDIO_DIR = '';
    assert.equal(A.audioDir(), A.AUDIO_DIR_DEFAULT);
  } finally { if (old === undefined) delete process.env.QA_AUDIO_DIR; else process.env.QA_AUDIO_DIR = old; }
});

test('TRACKS: the corpus ids, so an experiment names a track only by its id', () => {
  const C = JSON.parse(fs.readFileSync(new URL('../../corpus.json', import.meta.url), 'utf8'));
  assert.deepEqual(A.TRACKS, C.map(r => r.id));
  assert.ok(A.TRACKS.includes('tr-01') && A.TRACKS.includes('hc-01'));
});

test('findTrack: corpus id → the map\'s stem in the folder, .flac before .wav/.m4a/.mp3, no paths', () => {
  assert.equal(A.findTrack('tr-01', dir).path, path.join(dir, 'stem-a.flac'));
  assert.equal(A.findTrack('tr-01', dir).stem, 'stem-a');
  assert.equal(A.findTrack('tr-01', dir).name, 'tr-01');
  assert.equal(A.findTrack('tr-01.mp3', dir).path, path.join(dir, 'stem-a.mp3'));
  assert.equal(A.findTrack('tr-12', dir).ext, '.mp3');
  assert.equal(A.findTrack('tr-10', dir), null);                  // in the map, not copied yet
  assert.equal(A.findTrack('tr-05', dir), null);                  // a file with its name, but no key in the map
  assert.equal(A.findTrack('tr-02', dir), null);                  // a stem that is a path is refused
  assert.equal(A.findTrack('tr-03', dir), null);                  // a hidden stem is refused
  assert.equal(A.findTrack('stem-a', dir), null);                 // a stem is not an id
  assert.equal(A.findTrack('not-a-track', dir), null);                  // not a corpus id
  assert.equal(A.findTrack('../secret', dir), null);
  assert.equal(A.findTrack('../secret.flac', dir), null);
  assert.equal(A.findTrack(null, dir), null);
  assert.equal(A.findTrack('tr-01', path.join(tmp, 'nowhere')), null);   // the folder doesn't exist yet
});

test('locateTrack and skipText: an id the map lacks says so by name, never a silent skip', () => {
  assert.deepEqual(A.locateTrack('tr-05', dir), { name: 'tr-05', why: A.WHY.notInMap });
  assert.deepEqual(A.locateTrack('tr-10', dir), { name: 'tr-10', why: A.WHY.noFile });
  assert.equal(A.locateTrack('not-a-track', dir), null);
  assert.equal(A.skipText('tr-05', A.WHY.notInMap), 'track tr-05 not in corpus-map.json: skipped');
  assert.equal(A.skipText('tr-10', A.WHY.noFile), 'track tr-10 has no file in the tracks folder: skipped');
  // no map at all (a folder with no corpus-map.json beside it): every id is "not in corpus-map.json"
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-nomap-')), bt = path.join(bare, 'tracks');
  fs.mkdirSync(bt); fs.writeFileSync(path.join(bt, 'stem-a.flac'), flacBytes());
  assert.deepEqual(A.locateTrack('tr-01', bt), { name: 'tr-01', why: A.WHY.notInMap });
  // a broken map: the same, not a crash
  fs.writeFileSync(path.join(bare, 'corpus-map.json'), '{ not json');
  assert.deepEqual(A.locateTrack('tr-01', bt), { name: 'tr-01', why: A.WHY.notInMap });
  // "tracks": null (typeof null is 'object'): refused by loadMap, read as no key, never a TypeError
  fs.writeFileSync(path.join(bare, 'corpus-map.json'), JSON.stringify({ version: 1, tracks: null }));
  assert.deepEqual(A.locateTrack('tr-01', bt), { name: 'tr-01', why: A.WHY.notInMap });
  fs.rmSync(bare, { recursive: true, force: true });
});

test('scanTracks lists present and missing ids, each missing one with its reason', () => {
  const s = A.scanTracks(dir);
  assert.deepEqual(s.present, ['tr-01', 'tr-12', 'tr-13']);   // corpus.json order
  assert.ok(s.missing.includes('tr-10') && s.missing.includes('tr-05'));
  assert.equal(s.why['tr-10'], A.WHY.noFile);
  assert.equal(s.why['tr-05'], A.WHY.notInMap);
  assert.equal(s.present.length + s.missing.length, A.TRACKS.length);
  assert.deepEqual(A.scanTracks(path.join(tmp, 'nowhere')).missing, A.TRACKS);
});

test('encoder delay: LAME tag, iTunSMPB, edit list', () => {
  assert.deepEqual(A.lameDelay(mp3Bytes()), { delay: 576, padding: 1234, from: 'LAME tag' });
  assert.equal(A.lameDelay(Buffer.alloc(64)), null);
  assert.deepEqual(A.m4aDelay(m4aBytes()), { delay: 2112, padding: 458, from: 'iTunSMPB' });
  const elst = Buffer.alloc(40);   // ....elst, version 0, flags, 1 entry, segment duration, media time 1024
  elst.write('elst', 4, 'latin1'); elst[8] = 0; elst.writeUInt32BE(1, 12); elst.writeUInt32BE(5000, 16); elst.writeInt32BE(1024, 20);
  assert.equal(A.m4aDelay(elst).delay, 1024);
  assert.equal(A.m4aDelay(Buffer.alloc(64)), null);
});

test('trackInfo: id, format, sha256, sample rate, delay for lossy ones, no file name; missing ones say why', async () => {
  const f = await A.trackInfo('tr-01', dir);
  assert.equal(f.name, 'tr-01'); assert.equal(f.format, 'flac');
  assert.equal('file' in f, false); assert.equal('stem' in f, false);   // a stem is a file name: never in a report
  assert.equal(f.sha256, crypto.createHash('sha256').update(flacBytes()).digest('hex'));
  assert.equal(f.sampleRate, 44100);
  assert.equal(f.lossy, false);
  assert.equal(f.encoderDelay, null);
  assert.equal('path' in f, false);   // reports never carry the folder
  const m = await A.trackInfo('tr-12', dir);
  assert.equal(m.lossy, true);
  assert.equal(m.encoderDelay.delay, 576);
  assert.deepEqual(await A.trackInfo('tr-10', dir), { name: 'tr-10', missing: true, why: A.WHY.noFile });
  const n = await A.trackInfo('tr-05', dir);
  assert.deepEqual(n, { name: 'tr-05', missing: true, why: A.WHY.notInMap });
  const d = A.describe([f, m, n]);
  assert.match(d, /tr-01 flac sha256 [0-9a-f]{12} 44100 Hz · tr-12 mp3 .* encoder delay 576 samples \(LAME tag\) · track tr-05 not in corpus-map\.json: skipped/);
  assert.doesNotMatch(d, /stem-/, 'no file stem in the report');
});

test('tracksUsed: params, variants, sweep values and gate tracks', () => {
  const exp = { params: { track: 'tr-01' }, variants: [{ name: 'a', params: { track: 'tr-10' } }, { name: 'b', params: {} }],
    sweep: { track: ['tr-12', 'nope'] }, gates: [{ metric: 'fps', min: 1, track: 'tr-13' }] };
  assert.deepEqual(A.tracksUsed(exp).sort(), ['tr-01', 'tr-10', 'tr-12', 'tr-13']);
  assert.deepEqual(A.tracksUsed({ params: {}, variants: [], gates: [] }), []);
});

test('gate.track validates against the corpus ids', () => {
  const base = { version: 1, id: '13-flow-lab', seconds: 5 };
  assert.deepEqual(E.validate({ ...base, gates: [{ metric: 'fps', min: 1, track: 'tr-01' }] }).errors, []);
  assert.ok(E.validate({ ...base, gates: [{ metric: 'fps', min: 1, track: 'some-song' }] }).errors.some(e => e.includes('.track')));
});

test('gates on a missing track are skipped, not failed, and render as ℹ️', () => {
  const { exp } = E.validate({ version: 1, id: '13-flow-lab', seconds: 5,
    variants: [{ name: 'sand', params: { track: 'tr-01' } }, { name: 'jb', params: { track: 'tr-10' } }],
    gates: [{ metric: 'fps', min: 50, variant: 'sand' }, { metric: 'fps', min: 50, variant: 'jb' }, { metric: 'fps', min: 50, track: 'tr-10' }] });
  const size = { name: '1080p', w: 1920, h: 1080 };
  const runs = [{ label: 'sand@1080p', variant: 'sand', base: 'sand', size, metrics: { fps: 60 }, values: {} },
    { label: 'jb@1080p', variant: 'jb', base: 'jb', size, skipped: 'tr-10', metrics: {}, values: {} }];
  const g = E.evalGates(exp, runs, { missing: ['tr-10'], why: { 'tr-10': A.WHY.notInMap } });
  assert.equal(g[0].ok, true);
  assert.equal(g[1].ok, null); assert.equal(g[1].skipped, true); assert.equal(g[1].value, 'track tr-10 not in corpus-map.json: skipped');
  assert.equal(g[2].skipped, true); assert.equal(g[2].value, 'track tr-10 not in corpus-map.json: skipped');
  const md = E.checkMd('t', g);
  assert.match(md, /\| fps ≥ 50 \(jb\) \| ℹ️ \| track tr-10 not in corpus-map\.json: skipped/);
  // no reason given: still by name, and no reason made up
  assert.equal(E.evalGates(exp, runs, { missing: ['tr-10'] })[1].value, 'track tr-10 is missing: skipped');
  // a run skipped because its excerpt could not be made carries its own line, not "no file"
  const noEx = [runs[0], { ...runs[1], skipLine: 'audio jb (tr-10): no excerpt made: skipped' }];
  assert.equal(E.evalGates(exp, noEx, { missing: [] })[1].value, 'audio jb (tr-10): no excerpt made: skipped');
  assert.equal(E.gatesFromMd(md).length, 1);   // qa/builds.mjs only gates ✅/❌ rows: the skipped ones never fail a build
});

test('gridNotes: a failed grid is noted by its corpus id with a fixed line, never its error text; others only counted', async () => {
  const { ensureGrids } = await import('../../beatgrid.mjs');
  const g = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-grids-'));
  try {
    fs.mkdirSync(path.join(g, 'stem-a.ref.beats'));                                  // a mapped track whose conversion fails
    fs.writeFileSync(path.join(g, 'stem-b.ref.beats'), '0.5\t1\n1.0\t2\n1.5\t3\n2.0\t4\n');   // a mapped track that converts
    fs.writeFileSync(path.join(g, 'stem-z.ref.beats'), '0.5\t1\n1.0\t2\n');                   // no corpus id maps to it
    const res = ensureGrids(g);
    assert.deepEqual(res.map(r => r.name).sort(), ['stem-a', 'stem-b', 'stem-z'], 'every result is named by its stem, a failed one too');
    const notes = A.gridNotes(res, { 'stem-a': 'tr-01', 'stem-b': 'tr-12' });
    assert.ok(notes.includes(`grid tr-01: ${A.GRID_FAILED}`), `the failed grid by id: ${notes.join(' | ')}`);
    assert.ok(notes.includes('grid tr-12: 4 beats from Beat This!'), notes.join(' | '));
    assert.ok(notes.includes('grids: 1 for files no corpus id maps to in corpus-map.json'), notes.join(' | '));
    // a stem with an apostrophe and an error quoting two paths: exactly the fixed line, nothing of the error
    const odd = "it's-a", leak = A.gridNotes([{ name: odd,
      error: `ENOENT: no such file or directory, rename '${path.join(g, odd + '.beatgrid.json.tmp')}' -> '${path.join(g, odd + '.beatgrid.json')}'` }], { [odd]: 'tr-01' });
    assert.deepEqual(leak, ["grid tr-01: conversion failed (details in the box's run log)"]);
    assert.ok(!leak.some(n => n.includes(odd) || n.includes(g) || n.includes('ENOENT')), 'no stem, path or error text');
    assert.ok(!notes.concat(leak).some(n => /stem-/.test(n)), 'no stem in any note');
  } finally { fs.rmSync(g, { recursive: true, force: true }); }
});

test('serveAudio: /qa-audio/<corpus id> through the map only, with Range; everything else falls through', async () => {
  const server = http.createServer((req, res) => { if (!A.serveAudio(req, res, dir)) { res.writeHead(418); res.end(); } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let r = await fetch(`${base}/qa-audio/tr-01`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'audio/flac');
    assert.equal(Buffer.from(await r.arrayBuffer()).length, 64);
    r = await fetch(`${base}/qa-audio/tr-01`, { headers: { range: 'bytes=4-7' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), 'bytes 4-7/64');
    assert.equal((await r.arrayBuffer()).byteLength, 4);
    r = await fetch(`${base}/qa-audio/tr-10`); assert.equal(r.status, 404); await r.text();
    r = await fetch(`${base}/qa-audio/..%2Fsecret.flac`); assert.equal(r.status, 404); await r.text();
    r = await fetch(`${base}/qa-audio/not-a-track`); assert.equal(r.status, 404); await r.text();
    r = await fetch(`${base}/qa-audio/stem-a`); assert.equal(r.status, 404); await r.text();      // a stem is not an id
    r = await fetch(`${base}/qa-audio/tr-05`); assert.equal(r.status, 404); await r.text();       // no key in the map
    r = await fetch(`${base}/13-flow-lab.html`); assert.equal(r.status, 418); await r.text();
    // the rehearsal grid (#173): <dir>/<track>.beatgrid.json, with or without the track's extension in the URL
    r = await fetch(`${base}/qa-audio/tr-01.beatgrid.json`); assert.equal(r.status, 404); await r.text();
    fs.writeFileSync(path.join(dir, 'stem-a.beatgrid.json'), '{"version":2,"beats":[{"ms":0,"pos":1,"conf":1},{"ms":440,"pos":2,"conf":1}]}');
    try {
      for (const u of ['tr-01.beatgrid.json', 'tr-01.flac.beatgrid.json']) {
        r = await fetch(`${base}/qa-audio/${u}`);
        assert.equal(r.status, 200, u); assert.equal(r.headers.get('content-type'), 'application/json');
        assert.equal((await r.json()).beats.length, 2);
      }
      r = await fetch(`${base}/qa-audio/not-a-track.beatgrid.json`); assert.equal(r.status, 404); await r.text();
    } finally { fs.rmSync(path.join(dir, 'stem-a.beatgrid.json'), { force: true }); }
  } finally { server.close(); }
});
