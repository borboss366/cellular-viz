// The Mac setup check (the user, 16 Nov 15:57): experiments/setup-check.mjs (the browser page's rules) with fake port and
// device lists, the page itself (plain ASCII, the shared clock channel), and tools/mac-check.sh: `sh -n`, then a run
// with a fake Mac (MAC_CHECK_FAKE canned command output, MAC_CHECK_ROOT a fake /Applications) whose --json parses.
//   node --test qa/runner/test/setup-check.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), REPO = path.join(here, '..', '..', '..');
// every run of the script has a timeout: it names headless Chrome (it looks for one; it starts none), and a test that
// spawns such a tool waits under a limit (#707, qa/runner/test/headless-tools.test.mjs)
const EXP = path.join(REPO, 'experiments'), SCRIPT = path.join(REPO, 'tools', 'mac-check.sh');
const S = await import('../../../experiments/setup-check.mjs');

// no IAC bus row since 13 Dec: the bridge to Resolume was removed (the stage window is the only route)
test('setup-check: MIDI ports -> the LCXL3 DAW ports, PASS or FAIL with a fix step; no IAC bus row', () => {
  const good = S.classifyMidi({ inputs: ['LCXL3 1 MIDI Out', 'LCXL3 1 DAW Out', 'IAC Driver Bus 1'], outputs: ['LCXL3 1 MIDI In', 'LCXL3 1 DAW In', 'IAC Driver Bus 1'] });
  assert.deepEqual(good.map(r => [r.item, r.status]), [['LCXL3 DAW ports', 'PASS']]);
  assert.ok(good.every(r => r.fix === ''), 'no fix step on PASS');
  assert.equal(good[0].hint, undefined);
  assert.deepEqual(S.classifyMidi({ inputs: ['LCXL3 1 DAW Out'], outputs: ['LCXL3 1 DAW In'] }).map(r => r.status), ['PASS'], 'no IAC bus: nothing missing');
  const noDaw = S.classifyMidi({ inputs: ['LCXL3 1 MIDI Out'], outputs: ['LCXL3 1 MIDI In'] });
  assert.deepEqual(noDaw.map(r => r.status), ['FAIL'], 'the MIDI port alone is not the DAW port');
  assert.match(noDaw[0].detail, /input and output not found/);
  assert.match(S.classifyMidi({ inputs: ['LCXL3 1 DAW Out'], outputs: [] })[0].detail, /DAW output not found/);
  const none = S.classifyMidi({ error: 'SecurityError' });
  assert.equal(none.length, 1); assert.equal(none[0].status, 'FAIL'); assert.match(none[0].fix, /Allow MIDI with system exclusive/);
});

// 14 Dec: the line passed on BlackHole while the user played into the M-Track ("why it is blackhole when i connected
// through codec?"). Without ?in= it says it checks the playlist's route only; with ?in= it names the input that matches.
test('setup-check: "Audio input" says what it checks; with ?in= it names the line input the conductor matches', () => {
  const labels = ['MacBook Pro Microphone', 'BlackHole 2ch (Virtual)', 'USB Audio CODEC'];
  const plain = S.classifyAudioInputs(labels);
  assert.equal(plain.status, 'PASS');
  assert.match(plain.detail, /the playlist's route; this does not check a line input/);
  assert.match(plain.detail, /\?in=<input>/);
  const line = S.classifyAudioInputs(labels, { want: 'codec' });
  assert.equal(line.status, 'PASS', JSON.stringify(line));
  assert.equal(line.detail, 'line input in=codec is "USB Audio CODEC" (the conductor\'s in= and beatd\'s --in must name the same)');
  const gone = S.classifyAudioInputs(['MacBook Pro Microphone', 'BlackHole 2ch (Virtual)'], { want: 'CODEC' });
  assert.equal(gone.status, 'FAIL'); assert.match(gone.detail, /^line input in=CODEC not found in 2 inputs: MacBook Pro Microphone \| BlackHole 2ch/);
  const html = fs.readFileSync(path.join(EXP, 'setup-check.html'), 'utf8');
  assert.match(html, /classifyAudioInputs\(labels, \{ want: new URLSearchParams\(location\.search\)\.get\('in'\) \|\| null \}\)/, 'the page passes its ?in=');
});

test('setup-check: audio input labels -> BlackHole; WebGL2, secure context, clock and panic rows; the summary', () => {
  assert.equal(S.classifyAudioInputs(['MacBook Pro Microphone', 'BlackHole 2ch (Virtual)']).status, 'PASS');
  const missing = S.classifyAudioInputs(['MacBook Pro Microphone']);
  assert.equal(missing.status, 'FAIL'); assert.match(missing.fix, /Install BlackHole 2ch from existential\.audio/);
  assert.equal(S.classifyAudioInputs(['', '']).status, 'WARN', 'no labels: no permission yet');
  assert.equal(S.classifyAudioInputs([], { permission: false, error: 'NotAllowedError' }).status, 'FAIL');
  assert.equal(S.classifyWebgl(true, 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)').status, 'PASS');
  assert.equal(S.classifyWebgl(true, 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)').status, 'WARN');
  assert.equal(S.classifyWebgl(false, null).status, 'FAIL');
  assert.equal(S.classifySecure(true).status, 'PASS');
  assert.equal(S.classifySecure(false, 'http://192.168.8.164:8790/').status, 'FAIL');
  const clockMsg = { type: 'clock', v: 1, t: 1, beats: 12.5, bpm: 128, phase: 0.5, bar: 3, beatInBar: 0, bpb: 4, confidence: 0.9, state: 'locked', offsetMs: 0 };
  assert.equal(S.classifyClock([{ type: 'jump', v: 1 }, clockMsg]).status, 'PASS');
  assert.match(S.classifyClock([clockMsg]).detail, /128\.0 bpm, state locked/);
  const silent = S.classifyClock([{ type: 'panic', v: 1, mode: 'clear' }]);
  assert.equal(silent.status, 'FAIL'); assert.match(silent.fix, /Open the conductor page/);
  assert.equal(S.classifyPanic(true).status, 'PASS'); assert.equal(S.classifyPanic(false, 'x').status, 'FAIL');
  assert.deepEqual(S.summary([{ status: 'PASS' }, { status: 'WARN' }, { status: 'FAIL' }, { status: 'PASS' }]), { pass: 2, warn: 1, fail: 1, ok: false });
  assert.equal(S.summary([{ status: 'PASS' }]).ok, true);
});

test('setup-check: the channel is the shared clock\'s (clock.js and panic.js), and the clock message shape is clock.js publish()', () => {
  const clock = fs.readFileSync(path.join(EXP, 'clock.js'), 'utf8'), panic = fs.readFileSync(path.join(EXP, 'panic.js'), 'utf8');
  assert.equal(/SHARED_CHANNEL = '([^']+)'/.exec(clock)[1], S.CLOCK_CHANNEL);
  assert.equal(/CHANNEL = '([^']+)'/.exec(panic)[1], S.CLOCK_CHANNEL);
  assert.match(clock, /const m = \{ type: 'clock', v: 1, t: e, beats: r\.beats, bpm: r\.bpm/, 'the message classifyClock reads');
  // the controller's port rule (midi-controller.js): the DAW port by name
  const midi = fs.readFileSync(path.join(EXP, 'midi-controller.js'), 'utf8');
  assert.match(midi, /\/DAW\/\.test\(p\.name/);
});

test('setup-check: set.json -> the pages to check, every one a file in experiments/; the page is plain ASCII and served by name', () => {
  const set = JSON.parse(fs.readFileSync(path.join(EXP, 'set.json'), 'utf8'));
  const urls = S.setUrls(set);
  assert.deepEqual(urls.slice(0, 3), ['/experiments/clock-conductor.html', '/experiments/set.html', '/experiments/set.json']);
  // each page once: hosted scenes share scene.html (Glyph Rain and Crab Walk, ?s=), so count the pages, not the scenes
  assert.equal(urls.length, 3 + new Set(set.scenes.map(s => s.page)).size);
  for (const u of urls) assert.ok(fs.existsSync(path.join(EXP, u.replace('/experiments/', ''))), `${u} exists`);
  assert.deepEqual(S.setUrls({ scenes: [{ page: 'a.html' }, { page: 'a.html' }, {}, null] }), ['/experiments/clock-conductor.html', '/experiments/set.html', '/experiments/set.json', '/experiments/a.html']);
  assert.equal(S.setUrls(null).length, 3);
  const html = fs.readFileSync(path.join(EXP, 'setup-check.html'), 'utf8');
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(html), 'setup-check.html is plain ASCII (#205)');
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(fs.readFileSync(path.join(EXP, 'setup-check.mjs'), 'utf8')), 'setup-check.mjs is plain ASCII');
  assert.match(html, /import \* as S from '\.\/setup-check\.mjs';/);
  assert.match(html, /new BroadcastChannel\(S\.CLOCK_CHANNEL\)/);
  assert.match(html, /requestMIDIAccess\(\{ sysex: true \}\)/);
  assert.match(html, /<button id="run">Run checks<\/button>/);
  const serve = fs.readFileSync(path.join(REPO, 'qa', 'conduct-serve.mjs'), 'utf8'), safe = new RegExp(/SAFE_FILE = \/(.+)\/;/.exec(serve)[1]);
  for (const f of ['setup-check.html', 'setup-check.mjs']) assert.ok(safe.test(f), `${f} is served by conduct-serve`);
});

test('setup-check timeouts (beat server task 4): a silent check answers with its fallback, a late answer is dropped; every check in the page is timed', async () => {
  assert.equal(await S.withTimeout(() => 7, 50, () => 'late'), 7, 'a value at once');
  assert.equal(await S.withTimeout(new Promise(r => setTimeout(() => r('ok'), 10)), 200, () => 'late'), 'ok');
  const never = new Promise(() => {});   // a MIDI prompt that never shows
  const t0 = Date.now();
  const row = await S.withTimeout(never, 60, () => S.classifyTimeout('MIDI access', 15000));
  assert.ok(Date.now() - t0 < 1000, 'it does not wait for the silent check');
  assert.deepEqual([row.item, row.status], ['MIDI access', 'WARN']);
  assert.match(row.detail, /no answer in 15 s/); assert.equal(row.fix, 'In Chrome, answer the permission prompt. Then push Run checks again');
  assert.equal(await S.withTimeout(() => { throw new Error('boom'); }, 50, () => 'late', e => `caught ${e.message}`), 'caught boom');
  await assert.rejects(S.withTimeout(Promise.reject(new Error('x')), 50, () => 'late'), /x/, 'no onError: the rejection stays');
  let lateRan = false;
  assert.equal(await S.withTimeout(new Promise(r => setTimeout(() => { lateRan = true; r('too late'); }, 80)), 20, () => 'fallback'), 'fallback');
  await new Promise(r => setTimeout(r, 100));
  assert.ok(lateRan, 'the slow check finished later; its answer was dropped');
  for (const k of ['webgl', 'midi', 'audio', 'clock', 'server']) assert.ok(S.TIMEOUTS[k] > 0, `${k} has a timeout`);
  assert.ok(S.TIMEOUTS.clock > S.LISTEN_MS, 'the clock check may listen its full 3 s');
  const html = fs.readFileSync(path.join(EXP, 'setup-check.html'), 'utf8');
  for (const [name, fn] of [['webgl', 'webgl'], ['midi', 'midi'], ['audio', 'audioIn'], ['clock', 'clockAndPanic'], ['server', 'server']]) {
    assert.match(html, new RegExp(`add\\(await timed\\('${name}', '[^']+', ${fn}\\)\\)`), `${fn} runs through its timeout`);
  }
  assert.ok(!/add\(await (midi|audioIn|clockAndPanic)\(\)\)/.test(html), 'no untimed check is left');
});

test('setup-check server line: PASS against conduct-serve\'s relay; FAIL with no relay or another version; WARN when the socket does not open', async () => {
  const R = await import('../../beat-relay.mjs');
  const CS = await import('../../conduct-serve.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-relay-'));
  fs.mkdirSync(path.join(root, 'tracks'));
  const { server, relay } = CS.makeServer({ tracksDir: path.join(root, 'tracks'), sessionsDir: path.join(root, 'sessions') });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const host = `127.0.0.1:${server.address().port}`;
  try {
    const stats = await (await fetch(`http://${host}${S.RELAY_STATS}`)).json();
    const c = await R.connect(`ws://${host}${S.RELAY_PATH}?v=${S.RELAY_VERSION}`);
    const hello = await c.wait(m => m.type === 'hello');
    const ok = S.classifyServer({ stats, hello });
    assert.equal(ok.status, 'PASS', ok.detail);
    assert.match(ok.detail, /relay v1, 1 page\(s\) on the socket, clock not heard yet/);
    c.peer.destroy();
  } finally {
    relay.close();
    await new Promise(r => server.close(r));
    fs.rmSync(root, { recursive: true, force: true });
  }
  const none = S.classifyServer({ statsError: 'HTTP 404' });
  assert.equal(none.status, 'FAIL'); assert.match(none.detail, /does not answer \/api\/relay: HTTP 404/); assert.match(none.fix, /Start the show from its pin \(sh tools\/start-show\.sh <pin>\)/);
  assert.equal(S.classifyServer({ stats: { version: 1, label: 'mac', state: { clock: true } }, hello: { ok: true, clients: 2 } }).detail, 'relay v1 on the mac, 2 page(s) on the socket, clock heard', 'the --label (task 7 item 3)');
  assert.equal(S.classifyServer({ stats: { version: 1, label: 'my.host.lan' }, hello: { ok: true, clients: 1 } }).detail, 'relay v1, 1 page(s) on the socket, clock not heard yet', 'a label that is not a short word is not shown');
  assert.equal(S.classifyServer({ stats: { version: 2 } }).status, 'FAIL', 'another relay version');
  assert.equal(S.classifyServer({ stats: { version: 1 }, helloError: 'no hello in 4 s' }).status, 'WARN');
  assert.equal(S.classifyServer({ stats: { version: 1 }, hello: { ok: false, error: 'version' } }).status, 'FAIL');
  assert.equal(S.classifyServer({ stats: { version: 1, state: { clock: true } }, hello: { ok: true, clients: 3 } }).detail, 'relay v1, 3 page(s) on the socket, clock heard');
  const html = fs.readFileSync(path.join(EXP, 'setup-check.html'), 'utf8');
  assert.match(html, /fetch\(S\.RELAY_STATS/); assert.match(html, /new WebSocket\(/);
});

/** a fake Mac: canned command output and a fake /Applications, then the script with the given flags */
function fakeMac({ pin = '{"pinned":true,"name":"party-dec","set":"show","commit":"a1b2c3d4e5f6","date":"2026-12-14","offsetProfile":null,"label":"mac"}', pages404 = [], noBlackHole = false, wifiOn = false, obs = null, usb = 'USB:\n    Launch Control XL 3:\n      Product ID: 0x0001\n', chromePs = null, chromeTree = null, conn8790 = null, lineIn = 'USB Audio CODEC', mic = false } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-check-')), cmd = path.join(d, 'cmd'), root = path.join(d, 'root');
  const mk = p => fs.mkdirSync(path.join(root, p), { recursive: true });
  fs.mkdirSync(cmd, { recursive: true });
  mk('Applications/Google Chrome.app/Contents'); mk('Applications/Resolume Arena/Arena.app/Contents'); mk('Applications/NDI Tools/NDI Scan Converter.app');
  fs.writeFileSync(path.join(root, 'Applications/Google Chrome.app/Contents/Info.plist'), 'CFBundleShortVersionString=131.0.6778.86\n');
  fs.writeFileSync(path.join(root, 'Applications/Resolume Arena/Arena.app/Contents/Info.plist'), 'CFBundleShortVersionString=7.21.0\n');
  if (obs) { mk('Applications/OBS.app/Contents'); fs.writeFileSync(path.join(root, 'Applications/OBS.app/Contents/Info.plist'), `CFBundleShortVersionString=${obs}\n`); }
  const w = (n, s) => fs.writeFileSync(path.join(cmd, n), s);
  w('sw_vers', '14.5\n'); w('arm64', 'yes\n'); w('cpu', 'Apple M2\n'); w('tunnel', 'yes\n');
  w('wifi_ports', 'Hardware Port: Ethernet\nDevice: en1\nEthernet Address: 00:00:00:00:00:01\n\nHardware Port: Wi-Fi\nDevice: en0\nEthernet Address: 00:00:00:00:00:02\n');
  w('wifi_power', `Wi-Fi Power (en0): ${wifiOn ? 'On' : 'Off'}\n`);
  w('sp_audio', ['Audio:', '', '    Devices:', '', ...(noBlackHole ? [] : ['        BlackHole 2ch:', '', '          Input Channels: 2', '']),
    ...(lineIn ? [`        ${lineIn}:`, '', '          Input Channels: 2', '          Manufacturer: Generic', '          Output Channels: 2', ''] : []),
    ...(mic ? ['        MacBook Pro Microphone:', '', '          Default Input Device: Yes', '          Input Channels: 1', ''] : []),
    '        Multi-Output Device:', '', '          Default Output Device: Yes', '          Output Channels: 2', '', '        MacBook Pro Speakers:', '', '          Output Channels: 2', ''].join('\n'));
  w('sp_usb', usb);
  if (chromePs !== null) w('chrome_ps', chromePs);
  if (chromeTree !== null) w('chrome_tree', chromeTree);
  if (conn8790 !== null) w('conn_8790', conn8790);
  w('sp_displays', 'Graphics/Displays:\n    Apple M2:\n      Displays:\n        Color LCD:\n          Resolution: 3024 x 1964 Retina\n        Projector:\n          Resolution: 1920 x 1080 (1080p FHD - Full High Definition)\n');
  const set = fs.readFileSync(path.join(EXP, 'set.json'), 'utf8');
  w('set_json', set); w('pin_json', pin);
  w('http', S.setUrls(JSON.parse(set)).map(u => `${u} ${pages404.includes(u) ? 404 : 200}`).join('\n') + '\n');
  return { d, env: { ...process.env, MAC_CHECK_FAKE: cmd, MAC_CHECK_ROOT: root, MAC_CHECK_HOME: '/nohome' } };
}

test('mac-check.sh: sh -n passes; with a fake Mac --json parses, every row has a status, and a FAIL makes exit code 1', () => {
  const n = spawnSync('sh', ['-n', SCRIPT], { encoding: 'utf8', timeout: 60e3 });
  assert.equal(n.status, 0, `sh -n: ${n.stderr}`);
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(src), 'plain ASCII');
  assert.match(src, /\(fallback: the tunnel, \$TUNNEL\)/); assert.match(src, /TUNNEL='ssh -L 8790:localhost:8790 puggie@192\.168\.8\.164'/);
  const a = fakeMac();
  try {
    const r = spawnSync('sh', [SCRIPT, '--json', '--no-open'], { encoding: 'utf8', env: a.env, timeout: 60e3 });
    let j;
    assert.doesNotThrow(() => { j = JSON.parse(r.stdout); }, `--json output parses: ${r.stdout} ${r.stderr}`);
    assert.equal(j.tool, 'mac-check');
    assert.ok(j.results.every(x => ['PASS', 'WARN', 'FAIL', 'INFO'].includes(x.status) && x.item && typeof x.detail === 'string'));
    const by = Object.fromEntries(j.results.map(x => [x.item, x]));
    for (const k of ['macOS', 'Google Chrome', 'BlackHole 2ch', 'Multi-Output Device', 'Default output', 'Line input', 'LCXL3 on USB', 'Displays', 'Show server', 'Pages']) assert.equal(by[k] && by[k].status, 'PASS', `${k}: ${JSON.stringify(by[k])}`);
    // no Resolume, capture route (NDI, OBS, Syphon) or NDI network rows since 13 Dec, though the fake Mac has Resolume
    // and NDI Tools installed: the stage window is the only route
    assert.deepEqual(j.results.filter(x => /Resolume|Capture route|Scan Converter|OBS|NDI|Wi-Fi|Local Network/.test(x.item)).map(x => x.item), []);
    assert.match(by['Google Chrome'].detail, /131\.0\.6778\.86/); assert.match(by.Displays.detail, /^2 displays/);
    assert.deepEqual(j.summary, { pass: j.results.filter(x => x.status === 'PASS').length, warn: 0, fail: 0 });
    assert.equal(r.status, 0, 'no FAIL: exit code 0');
    assert.equal(j.browserCheck, 'http://localhost:8790/experiments/setup-check.html');
    assert.doesNotMatch(JSON.stringify(j), /IAC|Resolume|OBS|NDI/, 'nothing in the output names the removed route (review #503)');
  } finally { fs.rmSync(a.d, { recursive: true, force: true }); }
  const b = fakeMac({ noBlackHole: true, pages404: ['/experiments/24-paint-pour.html'] });   // a page of set.json (12 left the set, 19 Nov; Hodge and Lenia on scene.html since 10 Dec)
  try {
    const r = spawnSync('sh', [SCRIPT, '--no-open'], { encoding: 'utf8', env: b.env, timeout: 60e3 });
    assert.equal(r.status, 1, 'a FAIL: exit code 1');
    assert.match(r.stdout, /^FAIL BlackHole 2ch: not found\. Install BlackHole 2ch from existential\.audio$/m);
    assert.match(r.stdout, /^FAIL Page 24-paint-pour\.html: HTTP 404\. /m);
    assert.match(r.stdout, /^Summary: \d+ PASS, 0 WARN, 2 FAIL$/m);
    assert.match(r.stdout, /^Browser check: http:\/\/localhost:8790\/experiments\/setup-check\.html$/m);
  } finally { fs.rmSync(b.d, { recursive: true, force: true }); }
});

test('mac-check.sh: the show server line says what serves 8790 (a pin, the box through the tunnel, a working copy)', () => {
  const cases = [
    ['{"pinned":false,"commit":"1234567890ab","label":"box"}', /^WARN Show server: the box's conductor through the tunnel \(the fallback\), not a pin\. Close the tunnel\. Then start the show from its pin: sh tools\/start-show\.sh <pin>$/m],
    ['{"pinned":false,"commit":"1234567890ab","label":null}', /^WARN Show server: a working copy on port 8790 \(not pinned, 1234567\)\. Stop it\./m],
    ['', /^WARN Show server: port 8790 answers, but not with \/api\/pin/m],
  ];
  for (const [pin, want] of cases) {
    const m = fakeMac({ pin });
    try { assert.match(spawnSync('sh', [SCRIPT, '--no-open'], { encoding: 'utf8', env: m.env, timeout: 60e3 }).stdout, want); }
    finally { fs.rmSync(m.d, { recursive: true, force: true }); }
  }
});

test('mac-check.sh: nothing on 8790 is a FAIL with the start-show step (the tunnel as the fallback); an unknown option exits 2', () => {
  const c = fakeMac({ wifiOn: true, obs: '30.2.3' });
  try {
    fs.rmSync(path.join(c.env.MAC_CHECK_FAKE, 'tunnel'));
    const r = spawnSync('sh', [SCRIPT, '--no-open'], { encoding: 'utf8', env: c.env, timeout: 60e3 });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^FAIL Show server: nothing serves port 8790 on localhost\. Start the show from its pin: sh tools\/start-show\.sh <pin> \(fallback: the tunnel, ssh -L 8790:localhost:8790 puggie@192\.168\.8\.164\)$/m);
    assert.doesNotMatch(r.stdout, /Wi-Fi|OBS|NDI|Resolume/, 'an old OBS and Wi-Fi on: no rows (13 Dec)');
    assert.equal(spawnSync('sh', [SCRIPT, '--bogus'], { encoding: 'utf8', env: c.env, timeout: 60e3 }).status, 2);
  } finally { fs.rmSync(c.d, { recursive: true, force: true }); }
});

/** the fake Mac's --json rows by item */
function macRows(opts) {
  const m = fakeMac(opts);
  try {
    const r = spawnSync('sh', [SCRIPT, '--json', '--no-open'], { encoding: 'utf8', env: m.env, timeout: 60e3 });
    return Object.fromEntries(JSON.parse(r.stdout).results.map(x => [x.item, x]));
  } finally { fs.rmSync(m.d, { recursive: true, force: true }); }
}

// The Resolume setup, 16 Nov: system_profiler lists the controller as "LCXL3 1", and the old check (grep "Launch Control")
// gave a false WARN.
test('mac-check.sh: the controller listed as "LCXL3 1" is PASS; "Launch Control XL 3" too; no controller is a WARN', () => {
  const lcxl3 = macRows({ usb: 'USB:\n\n    USB 3.1 Bus:\n\n        LCXL3 1:\n\n          Product ID: 0x0001\n          Vendor ID: 0x1235\n' })['LCXL3 on USB'];
  assert.equal(lcxl3.status, 'PASS', JSON.stringify(lcxl3));
  assert.equal(lcxl3.detail, 'found: LCXL3 1');
  const old = macRows({})['LCXL3 on USB'];
  assert.equal(old.status, 'PASS'); assert.equal(old.detail, 'found: Launch Control XL 3');
  const none = macRows({ usb: 'USB:\n    USB Keyboard:\n      Product ID: 0x0002\n' })['LCXL3 on USB'];
  assert.equal(none.status, 'WARN'); assert.equal(none.fix, 'Connect the Launch Control XL 3 with a USB cable');
});

// The Resolume setup, 16 Nov: Chrome stops drawing a fully covered window, so a covered window stalled (seen in OBS then). The check reads
// the main Chrome process's arguments (ps); helper processes do not count.
test('mac-check.sh: Chrome occlusion is PASS with --disable-backgrounding-occluded-windows, WARN without it, INFO when Chrome is not running', () => {
  const MAIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const HELPER = '/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/157.0.8103.79/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer) --type=renderer';
  const ps = main => ['/sbin/launchd', '/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder', main, HELPER, ''].join('\n');
  const on = macRows({ chromePs: ps(`${MAIN} --disable-backgrounding-occluded-windows`) })['Chrome occlusion'];
  assert.equal(on.status, 'PASS', JSON.stringify(on));
  assert.equal(on.detail, 'Chrome runs with --disable-backgrounding-occluded-windows');
  const off = macRows({ chromePs: ps(MAIN) })['Chrome occlusion'];
  assert.equal(off.status, 'WARN', JSON.stringify(off));
  assert.equal(off.fix, 'Quit Chrome. Run: open -na "Google Chrome" --args --disable-backgrounding-occluded-windows');
  assert.match(off.detail, /a fully covered window stops drawing/);
  // the flag on a helper only is not enough
  assert.equal(macRows({ chromePs: ps(MAIN).replace('--type=renderer', '--type=renderer --disable-backgrounding-occluded-windows') })['Chrome occlusion'].status, 'WARN');
  const notRunning = macRows({ chromePs: ps('/usr/bin/true') })['Chrome occlusion'];
  assert.equal(notRunning.status, 'INFO'); assert.match(notRunning.detail, /^Chrome is not running/);
  assert.equal(macRows({})['Chrome occlusion'].status, 'INFO', 'no ps output: not running');
  // the text output: the WARN line with its fix step
  const m = fakeMac({ chromePs: ps(MAIN) });
  try {
    const r = spawnSync('sh', [SCRIPT, '--no-open'], { encoding: 'utf8', env: m.env, timeout: 60e3 });
    assert.match(r.stdout, /^WARN Chrome occlusion: Chrome runs without --disable-backgrounding-occluded-windows: .*\. Quit Chrome\. Run: open -na "Google Chrome" --args --disable-backgrounding-occluded-windows$/m);
  } finally { fs.rmSync(m.d, { recursive: true, force: true }); }
});

// 14 Dec: a headless Chrome a tool left open (--headless=new, a temp profile) is not the user's Chrome: it must not turn
// the occlusion row into a WARN (#487 did the same in start-chrome.sh). When its pages hold connections to 8790 (they
// joined the show's relay), mac-check names it.
test('mac-check.sh: a headless Chrome is left out of the occlusion row; one with pages on 8790 is a WARN naming its pid', () => {
  const MAIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', FLAG = '--disable-backgrounding-occluded-windows';
  const HEADLESS = `${MAIN} --headless=new --mute-audio --user-data-dir=/tmp/melt-stills-x about:blank`;
  const UTIL = '/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper --type=utility --utility-sub-type=network.mojom.NetworkService';
  const beside = macRows({ chromePs: [`${MAIN} ${FLAG}`, HEADLESS, ''].join('\n') })['Chrome occlusion'];
  assert.equal(beside.status, 'PASS', JSON.stringify(beside));
  const alone = macRows({ chromePs: [HEADLESS, ''].join('\n') })['Chrome occlusion'];
  assert.equal(alone.status, 'INFO', 'only a headless Chrome: the user\'s Chrome is not running');
  // the process tree: 500 the user's Chrome, 501 its network service; 700 the headless one, 701 its network service; 900 the server
  const tree = [`  500     1 ${MAIN} ${FLAG}`, `  501   500 ${UTIL}`, `  700     1 ${HEADLESS}`, `  701   700 ${UTIL}`, '  900   400 node qa/conduct-serve.mjs --port 8790', ''].join('\n');
  const headless = macRows({ chromeTree: tree, conn8790: 'p501\nf31\np701\nf40\nf41\np900\nf12\n' })['Headless Chrome on 8790'];   // real lsof -F p has f lines
  assert.equal(headless.status, 'WARN', JSON.stringify(headless));
  assert.match(headless.detail, /pid 700\b/);
  assert.equal(headless.fix, 'It is a tool\'s leftover, not your Chrome. Stop it: kill 700');
  assert.equal(macRows({ chromeTree: tree, conn8790: 'p501\np900\n' })['Headless Chrome on 8790'], undefined, 'the user\'s Chrome only: no row');
  assert.equal(macRows({})['Headless Chrome on 8790'], undefined);
  // Chromium (Linux, a tool's): its helpers run the same binary with --type=; the walk goes past them (review #535)
  const ctree = ['  600     1 /usr/lib/chromium/chromium --headless=new --user-data-dir=/tmp/x about:blank', '  601   600 /usr/lib/chromium/chromium --type=utility --utility-sub-type=network.mojom.NetworkService', ''].join('\n');
  const chromium = macRows({ chromeTree: ctree, conn8790: 'p601\nf23\nf24\n' })['Headless Chrome on 8790'];
  assert.equal(chromium && chromium.status, 'WARN', JSON.stringify(chromium)); assert.match(chromium.detail, /pid 600\b/);
  // Chrome for Testing and chrome-headless-shell, which a tool may start too (review #535)
  const CFT = '/Users/x/.cache/chrome/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const cft = macRows({ chromeTree: [`  610     1 ${CFT} --headless=new about:blank`, `  611   610 ${CFT} --type=renderer`, '  620     1 /tmp/chrome-headless-shell --headless about:blank', ''].join('\n'), conn8790: 'p611\np620\n' })['Headless Chrome on 8790'];
  assert.equal(cft && cft.status, 'WARN', JSON.stringify(cft)); assert.match(cft.detail, /pid (610 620|620 610)\b/);
  // chrome-headless-shell is headless without --headless (review #535, round 3)
  const shell = macRows({ chromeTree: '  630     1 /tmp/chrome-headless-shell --remote-debugging-port=0 about:blank\n  631   630 /tmp/chrome-headless-shell --type=utility\n', conn8790: 'p631\nf9\n' })['Headless Chrome on 8790'];
  assert.equal(shell && shell.status, 'WARN', JSON.stringify(shell)); assert.match(shell.detail, /pid 630\b/);
});

// Saturday brief task 4: a line input for the guest DJ (a USB audio interface). Every device with input channels,
// minus BlackHole and the Mac's own microphone, is named (PASS); only those two, or none: WARN with the fix.
test('mac-check.sh: "Line input" names the inputs other than BlackHole and the built-in microphone; only those, or none: WARN', () => {
  const both = macRows({ lineIn: 'Scarlett 2i2 USB', mic: true })['Line input'];
  assert.equal(both.status, 'PASS', JSON.stringify(both));
  assert.equal(both.detail, 'Scarlett 2i2 USB', 'BlackHole 2ch and MacBook Pro Microphone are not named');
  const only = macRows({ lineIn: null, mic: true })['Line input'];
  assert.equal(only.status, 'WARN', JSON.stringify(only));
  assert.equal(only.detail, 'only BlackHole 2ch, MacBook Pro Microphone');
  assert.equal(only.fix, 'Connect the USB audio interface. Then run this tool again. Fallback: the built-in microphone');
  assert.equal(macRows({ lineIn: null })['Line input'].detail, 'only BlackHole 2ch');
  const none = macRows({ lineIn: null, noBlackHole: true })['Line input'];
  assert.deepEqual([none.status, none.detail], ['WARN', 'no audio input found']);
  // output-only devices (the speakers, the Multi-Output Device) are never inputs
  assert.equal(macRows({})['Line input'].detail, 'USB Audio CODEC');
  const m = fakeMac({ lineIn: null, mic: true });
  try {
    const r = spawnSync('sh', [SCRIPT, '--no-open'], { encoding: 'utf8', env: m.env, timeout: 60e3 });
    assert.match(r.stdout, /^WARN Line input: only BlackHole 2ch, MacBook Pro Microphone\. Connect the USB audio interface\. Then run this tool again\. Fallback: the built-in microphone$/m);
  } finally { fs.rmSync(m.d, { recursive: true, force: true }); }
});
