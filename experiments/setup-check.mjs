// The Mac setup check (the user, 16 Nov 15:57: "a tool that I can run on the Mac to check whether everything is set
// up properly"). Pure classification for the browser half (experiments/setup-check.html) and its node tests; the
// shell half (tools/mac-check.sh) runs without node and does its own parsing. Every check returns
//   { item, status: 'PASS' | 'WARN' | 'FAIL', detail, fix, hint? }   (fix: one short step, ASD-STE100 style; '' on PASS;
//   hint: shown whatever the status)
// Text is plain ASCII (#205).
// Every check has a timeout (the beat server brief, task 4: on 18 Nov the MIDI check hung a page in a browser that
// shows no permission prompt): the page runs each check through withTimeout(check, TIMEOUTS[name], fallback),
// and a check that does not answer becomes a WARN row (classifyTimeout) instead of stopping the page. The server line
// (classifyServer) asks conduct-serve's GET /api/relay and opens the relay socket /relay?v=1 (qa/beat-relay.mjs).

// the shared clock's BroadcastChannel (clock.js SHARED_CHANNEL; panic.js CHANNEL is the same channel)
export const CLOCK_CHANNEL = 'cellular-viz-clock';
export const LISTEN_MS = 3000;
// the controller's ports (midi-controller.js finds the DAW port by /DAW/; the device's names carry LCXL3). No IAC bus
// row: the bridge to Resolume was removed on 13 Dec (the stage window is the only route)
export const LCXL3_RE = /LCXL3/, DAW_RE = /DAW/;
export const BLACKHOLE_RE = /BlackHole/i;
// the longest each check may take (ms); the two permission checks wait for the user's answer to Chrome's prompt
export const TIMEOUTS = { webgl: 3000, midi: 15000, audio: 15000, clock: LISTEN_MS + 2000, server: 4000 };
export const RELAY_VERSION = 1, RELAY_STATS = '/api/relay', RELAY_PATH = '/relay';

/** run(): a value, or a promise of one; it answers within ms, else fallback() is the answer (run's late answer is
 *  dropped). A thrown error or a rejection is passed to onError(e) when given, else it rejects. */
export function withTimeout(run, ms, fallback, onError = null) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (f, v) => { if (!done) { done = true; clearTimeout(timer); f(v); } };
    const timer = setTimeout(() => finish(resolve, fallback()), ms);
    let p;
    try { p = Promise.resolve(typeof run === 'function' ? run() : run); } catch (e) { p = Promise.reject(e); }
    p.then(v => finish(resolve, v), e => (onError ? finish(resolve, onError(e)) : finish(reject, e)));
  });
}

const row = (item, status, detail, fix = '') => ({ item, status, detail, fix: status === 'PASS' ? '' : fix });

/** isSecureContext: Web MIDI and the microphone need it (localhost through the tunnel is secure) */
export function classifySecure(secure, href = '') {
  return secure ? row('Secure context', 'PASS', 'the page is a secure context')
    : row('Secure context', 'FAIL', `the page is not a secure context (${href || 'unknown address'})`,
      'Start the show from its pin (sh tools/start-show.sh <pin>) and use http://localhost:8790/experiments/setup-check.html');
}

/** WebGL2 and the GPU renderer string; a software renderer is a WARN */
export function classifyWebgl(hasGl2, renderer) {
  if (!hasGl2) return row('WebGL2', 'FAIL', 'WebGL2 is not available', 'Turn on hardware acceleration in Chrome settings, System. Then restart Chrome');
  const r = renderer || 'renderer unknown';
  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(r)) return row('WebGL2', 'WARN', `WebGL2 runs in software: ${r}`, 'Turn on hardware acceleration in Chrome settings, System. Then restart Chrome');
  return row('WebGL2', 'PASS', `WebGL2 on ${r}`);
}

/** Web MIDI port names -> one row: the LCXL3 DAW ports (in and out) */
export function classifyMidi({ inputs = [], outputs = [], error = null } = {}) {
  if (error) {
    return [row('MIDI access', 'FAIL', `Web MIDI is not available: ${error}`, 'Use Chrome. Allow MIDI with system exclusive messages when Chrome asks')];
  }
  const dawIn = inputs.find(n => LCXL3_RE.test(n) && DAW_RE.test(n)), dawOut = outputs.find(n => LCXL3_RE.test(n) && DAW_RE.test(n));
  const lc = dawIn && dawOut ? row('LCXL3 DAW ports', 'PASS', `in "${dawIn}", out "${dawOut}"`)
    : row('LCXL3 DAW ports', 'FAIL', `LCXL3 DAW ${!dawIn && !dawOut ? 'input and output' : !dawIn ? 'input' : 'output'} not found`,
      'Connect the Launch Control XL 3 with a USB cable. Then push Run checks again');
  return [lc];
}

/** audio input labels (after getUserMedia, enumerateDevices) -> the input the show listens to.
 *  want (the page's ?in=, the conductor's in= and beatd's --in): a line-in show; the line names the input that matches
 *  it the way the conductor matches (a case-insensitive part of the name). No want: the playlist's route, BlackHole,
 *  and the line says so (14 Dec: "why it is blackhole when i connected through codec?"). */
export function classifyAudioInputs(labels = [], { permission = true, error = null, want = null } = {}) {
  if (error || !permission) return row('Audio input', 'FAIL', `no microphone permission${error ? ': ' + error : ''}`, 'Allow the microphone for localhost in Chrome. Then push Run checks again');
  const named = labels.filter(Boolean);
  if (!named.length) return row('Audio input', 'WARN', 'no input names (no permission yet?)', 'Allow the microphone for localhost in Chrome. Then push Run checks again');
  if (want) {
    const hit = named.find(l => l.toLowerCase().includes(String(want).toLowerCase()));
    return hit ? row('Audio input', 'PASS', `line input in=${want} is "${hit}" (the conductor's in= and beatd's --in must name the same)`)
      : row('Audio input', 'FAIL', `line input in=${want} not found in ${named.length} inputs: ${named.join(' | ')}`, 'Connect the audio interface. Or open this page with ?in= set to a part of its name. Then push Run checks again');
  }
  const bh = named.find(l => BLACKHOLE_RE.test(l));
  const line = 'For a line-in show, open this page with ?in=<input> (the conductor\'s in=) to check that input';
  return bh ? row('Audio input', 'PASS', `BlackHole is an input: "${bh}" (the playlist's route; this does not check a line input. ${line})`)
    : row('Audio input', 'FAIL', `BlackHole not found in ${named.length} inputs (the playlist's route)`, `Install BlackHole 2ch from existential.audio. Then restart Chrome. ${line}`);
}

/** the messages heard on the clock channel in LISTEN_MS -> PASS when the conductor publishes (clock.js publish():
 *  { type: 'clock', v: 1, beats, bpm, ... } at most every 50 ms) */
export function classifyClock(msgs = []) {
  const clocks = msgs.filter(m => m && m.type === 'clock' && m.v === 1 && Number.isFinite(m.beats));
  if (!clocks.length) return row('Shared clock', 'FAIL', `no clock message in ${LISTEN_MS / 1000} s (${msgs.length} other messages)`,
    'Open the conductor page in this Chrome. Push Start audio and Play. Then push Run checks again');
  const last = clocks[clocks.length - 1];
  return row('Shared clock', 'PASS', `${clocks.length} clock messages, ${Number.isFinite(last.bpm) ? last.bpm.toFixed(1) : '-'} bpm, state ${last.state || '-'}`);
}

/** the panic channel (the same BroadcastChannel) opens; nothing is posted */
export function classifyPanic(opened, error = null) {
  return opened ? row('Panic channel', 'PASS', `channel "${CLOCK_CHANNEL}" opens`)
    : row('Panic channel', 'FAIL', `the channel does not open${error ? ': ' + error : ''}`, 'Use a current version of Chrome');
}

/** a check that did not answer in ms: WARN with what to do (the permission prompt was not answered) */
export function classifyTimeout(item, ms) {
  return row(item, 'WARN', `no answer in ${Math.round(ms / 1000)} s`,
    'In Chrome, answer the permission prompt. Then push Run checks again');
}

/** the server line: { stats } from GET /api/relay (or statsError), { hello } from the relay socket (or helloError) */
export function classifyServer({ stats = null, statsError = null, hello = null, helloError = null } = {}) {
  const item = 'Beat server';
  if (!stats || statsError) {
    return row(item, 'FAIL', `conduct-serve does not answer ${RELAY_STATS}${statsError ? ': ' + statsError : ''}`,
      'Start the show from its pin (sh tools/start-show.sh <pin>). Open this page through it (http://localhost:8790/experiments/setup-check.html)');
  }
  if (stats.version !== RELAY_VERSION) {
    return row(item, 'FAIL', `the relay speaks version ${stats.version}, this page version ${RELAY_VERSION}`, 'Update the clone to main. Restart conduct-serve. Reload this page');
  }
  if (!hello || helloError) return row(item, 'WARN', `the relay answers, but its socket does not open${helloError ? ': ' + helloError : ''}`, 'Reload this page. If it stays, restart conduct-serve');
  if (!hello.ok) return row(item, 'FAIL', `the relay refused the socket: ${hello.error || 'unknown'}`, 'Update the clone to main. Restart conduct-serve. Reload this page');
  const st = stats.state || {};
  // where the server runs, from its --label (task 7 item 3: mac, box; never a host name)
  const where = typeof stats.label === 'string' && /^[a-z][a-z0-9-]{0,15}$/.test(stats.label) ? ` on the ${stats.label}` : '';
  return row(item, 'PASS', `relay v${stats.version}${where}, ${hello.clients} page(s) on the socket, clock ${st.clock ? 'heard' : 'not heard yet'}`);
}

/** set.json -> the pages the server must serve: the conductor, the set page, set.json and each scene (in order, once) */
export function setUrls(set, base = '/experiments/') {
  const pages = ['clock-conductor.html', 'set.html', 'set.json'];
  for (const s of (set && Array.isArray(set.scenes) ? set.scenes : [])) if (s && typeof s.page === 'string' && s.page) pages.push(s.page);
  return [...new Set(pages)].map(p => base + p);
}

/** the rows -> counts and the exit status the shell uses (1 when any FAIL) */
export function summary(rows) {
  const n = { PASS: 0, WARN: 0, FAIL: 0 };
  for (const r of rows) if (r.status in n) n[r.status]++;
  return { pass: n.PASS, warn: n.WARN, fail: n.FAIL, ok: n.FAIL === 0 };
}
