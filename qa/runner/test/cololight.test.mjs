// tools/lights/cololight.mjs and tools/lights/cololight-test.mjs: the Cololight PRO client's bytes (pycololight 3.0.0's
// protocol), its state parse, the flash cap, the drift-free schedule, and the latency page. No test reaches a real
// light: the network tests talk to a fake light, a UDP socket on 127.0.0.1 port 0 inside the test. Every reply here
// is made up (the MAC is a made-up locally administered one), not recorded from a device.
//   node --test qa/runner/test/cololight.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import http from 'node:http';
import {
  Cololight, frame, onBody, offBody, colourBody, STATE_QUERY, parseState, CololightTimeout, CololightReplyError,
  flashRisk, assertFlashRate, FlashCapError, relLum, schedule,
} from '../../../tools/lights/cololight.mjs';
import { parseArgs, planRate, planBeat, planLatency, RATE_PAIR, startLatencyServer, latencyColour, UsageError, checkLatencyPort, restore, run } from '../../../tools/lights/cololight-test.mjs';

const H = s => Buffer.from(s.replace(/\s+/g, ''), 'hex');
const HEAD = '535a3030 0000000000';
const PAD = (c) => `${'00'.repeat(16)} 0${c} ${'00'.repeat(9)}`;

test('frames: prefix, length byte = 26 + body, the counter between 16 and 9 zero bytes, each body', () => {
  assert.deepEqual(frame(onBody(100), 1), H(`${HEAD} 20 ${PAD(1)} 04010301 cf 64`));
  assert.deepEqual(frame(onBody(25), 2), H(`${HEAD} 20 ${PAD(2)} 04010301 cf 19`));
  assert.deepEqual(frame(offBody(100), 1), H(`${HEAD} 20 ${PAD(1)} 04010301 ce 64`));
  assert.deepEqual(frame(colourBody(255, 140, 0), 2), H(`${HEAD} 23 ${PAD(2)} 04010602ff 00 ff8c00`));
  assert.deepEqual(frame(STATE_QUERY, 1), H(`${HEAD} 1e ${PAD(1)} 03020100`));
  assert.equal(frame(colourBody(1, 2, 3), 1).length, 9 + 1 + 35);
});

test('ranges: brightness 1-100, channels 0-255, counter 1 or 2', () => {
  for (const b of [0, 101, 50.5, '50']) assert.throws(() => onBody(b), RangeError);
  assert.throws(() => offBody(0), RangeError);
  for (const c of [-1, 256, 1.5]) assert.throws(() => colourBody(c, 0, 0), RangeError);
  assert.throws(() => frame(onBody(1), 0), RangeError);
  assert.doesNotThrow(() => onBody(1)); assert.doesNotThrow(() => colourBody(0, 0, 0));
});

/** a made-up state reply shaped as _parse_state reads it */
function reply({ len = 64, type = 0x83, power = 0xcf, bright = 42, item = [0x02, 0xff], shown = [0, 10, 20, 30], mac = '02000000beef' } = {}) {
  const b = Buffer.alloc(len);
  PREFIX_INTO(b);
  b[36] = type; b[40] = power; b[41] = bright; b[42] = item[0]; b[43] = item[1];
  Buffer.from(shown).copy(b, 44);
  Buffer.concat([Buffer.from([0x0d, 0x01]), Buffer.from(mac, 'latin1')]).copy(b, len - 14);
  return b;
}
function PREFIX_INTO(b) { H(HEAD).copy(b, 0); }

test('parseState: on with a plain colour, off, an effect, no item', () => {
  const s = parseState(reply());
  assert.deepEqual({ ...s, raw: undefined }, { on: true, brightness: 42, mac: '02:00:00:00:be:ef', colour: [10, 20, 30], effect: null, raw: undefined });
  assert.equal(s.raw, reply().toString('hex'));
  const off = parseState(reply({ power: 0xce, bright: 80 }));
  assert.equal(off.on, false); assert.equal(off.brightness, null);
  const fx = parseState(reply({ shown: [0x05, 0xbd, 0x06, 0x90] }));
  assert.equal(fx.colour, null); assert.equal(fx.effect, '05bd0690');
  const none = parseState(reply({ item: [0, 0] }));
  assert.equal(none.colour, null); assert.equal(none.effect, null);
  assert.equal(parseState(reply({ len: 56 })).brightness, 42); // the shortest reply _parse_state takes
});

test('parseState refuses what is not a state reply', () => {
  for (const r of [reply({ len: 55 }), reply({ type: 0x82 }), reply({ power: 0x00 }), reply({ bright: 101 }), reply({ mac: 'zz0000000000' }), (() => { const b = reply(); b[b.length - 14] = 0; return b; })()]) {
    assert.throws(() => parseState(r), CololightReplyError);
  }
});

test('the flash cap: luminance ratio under 0.8 is a full flash, refused above 3 Hz', () => {
  assert.equal(flashRisk({ on: true }, { on: false }), true);              // on/off
  assert.equal(flashRisk({ brightness: 100 }, { brightness: 25 }), true);  // the beat pulse
  assert.equal(flashRisk({ brightness: 100 }, { brightness: 80 }), false); // exactly 0.8: not under it
  assert.equal(flashRisk({ brightness: 100 }, { brightness: 79 }), true);
  assert.equal(flashRisk({ rgb: [255, 255, 255] }, { rgb: [255, 140, 0] }), true); // the user's first pair: ratio ≈ 0.40
  assert.equal(flashRisk({ rgb: [255, 255, 255] }, { rgb: [255, 0, 0] }), true);
  assert.equal(flashRisk({ on: false }, { on: false }), false);
  const [a, b] = RATE_PAIR.map(rgb => relLum(rgb));
  assert.ok(Math.abs(a - b) / Math.max(a, b) < 0.02, `rate pair matched: ${a} vs ${b}`);
  assert.equal(flashRisk({ rgb: RATE_PAIR[0] }, { rgb: RATE_PAIR[1] }), false);
  assert.ok(assertFlashRate({ on: true }, { on: false }, 3));
  assert.throws(() => assertFlashRate({ on: true }, { on: false }, 3.01), FlashCapError);
  assert.ok(assertFlashRate({ rgb: RATE_PAIR[0] }, { rgb: RATE_PAIR[1] }, 100));
  // a rate that is not a finite number is refused even for a pair that is no flash (a NaN passes every comparison)
  for (const hz of [NaN, Infinity, -Infinity, -1, '2', undefined]) {
    assert.throws(() => assertFlashRate({ on: true }, { on: false }, hz), RangeError, String(hz));
    assert.throws(() => assertFlashRate({ rgb: RATE_PAIR[0] }, { rgb: RATE_PAIR[1] }, hz), RangeError, String(hz));
  }
});

test('each command passes the cap at its defaults; beat stops at 180 BPM', () => {
  assert.deepEqual(planRate().map(s => [s.hz, s.sends]), [[2, 10], [5, 25], [10, 50], [20, 100], [30, 150]]);
  assert.equal(planBeat({ bpm: 180 }).periodMs, 60000 / 180);
  assert.throws(() => planBeat({ bpm: 181 }), FlashCapError);
  assert.deepEqual(planBeat({ bpm: 120, seconds: 20 }), { periodMs: 500, offsets: [0, 150], beats: 40 });
  assert.deepEqual(planBeat({ bpm: 180, seconds: 1 }).offsets, [0, 150]);
  assert.ok(planLatency({ periodMs: 1000 }));
  assert.throws(() => planLatency({ periodMs: 100 }), FlashCapError); // white ↔ red at 5 Hz would be a flash
  assert.deepEqual([0, 1, 2].map(latencyColour), [[255, 255, 255], [255, 0, 0], [255, 255, 255]]);
});

test('parseArgs: --host is needed, commands and options', () => {
  assert.throws(() => parseArgs(['state']), UsageError);
  assert.throws(() => parseArgs(['--host', '127.0.0.1']), UsageError);
  assert.throws(() => parseArgs(['--host', '127.0.0.1', 'rate', '--fast']), UsageError);
  const p = parseArgs(['--host', '127.0.0.1', 'beat', '--bpm', '150', '--seconds', '4', '--verbose']);
  assert.deepEqual([p.command, p.opts.bpm, p.opts.seconds, p.verbose, p.lightPort], ['beat', '150', '4', true, 8900]);
  assert.deepEqual(parseArgs(['--host', 'h', 'colour', '1', '2', '3']).args, ['1', '2', '3']);
});

/** a fake clock and timers: nothing waits for real time */
function fakeTime() {
  let t = 1000; const timers = [];
  return {
    now: () => t,
    setTimer: (fn, ms) => { const h = { at: t + ms, fn }; timers.push(h); return h; },
    clearTimer: h => { const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1); },
    /** runs the next timer, after jumping the clock to its time plus `extra` ms of lateness */
    step(extra = 0) { timers.sort((a, b) => a.at - b.at); const h = timers.shift(); if (!h) return false; t = Math.max(t, h.at) + extra; h.fn(); return true; },
  };
}

test('schedule: due times t0 + k·period + offset, no drift from late timers, late events dropped not bunched', async () => {
  const ft = fakeTime(), seen = [];
  const s = schedule({ period: 100, offsets: [0, 30], count: 3, onEvent: e => seen.push([e.k, e.i, e.due - 1000]), ...ft });
  ft.step(); ft.step(7); ft.step(7); ft.step(); // lateness on one event does not move the next one's due time
  ft.step(150);                                // so late that event (2,0) is past: it is dropped, (2,1) is sent
  ft.step();                                   // the end of the last period
  const st = await s.done;
  assert.deepEqual(seen, [[0, 0, 0], [0, 1, 30], [1, 0, 100], [1, 1, 130], [2, 1, 230]]);
  assert.equal(st.sent, 5); assert.equal(st.skipped, 1);
  assert.equal(ft.step(), false);
});

test('schedule: a finite one lasts its whole count of periods and waits for its last send', async () => {
  const ft = fakeTime(); let settled = false, release;
  const s = schedule({ period: 100, count: 2, onEvent: ({ k }) => (k === 1 ? new Promise(r => { release = r; }) : undefined), ...ft });
  s.done.then(() => { settled = true; });
  ft.step(); ft.step();                        // both events sent, at 0 and 100
  await new Promise(r => setImmediate(r));
  assert.equal(settled, false, 'not done at the last event');
  ft.step();                                   // the clock reaches t0 + 2·period
  assert.equal(ft.now(), 1200);
  await new Promise(r => setImmediate(r));
  assert.equal(settled, false, 'not done while the last send is pending');
  release();
  assert.equal((await s.done).sent, 2);
  const ft2 = fakeTime();
  const s2 = schedule({ period: 100, count: 1, onEvent: () => new Promise((_, rej) => setImmediate(() => rej(new Error('last send failed')))), ...ft2 });
  ft2.step(); ft2.step();
  await assert.rejects(s2.done, /last send failed/);
  assert.equal((await schedule({ period: 10, count: 0, onEvent: () => assert.fail('no event'), ...fakeTime() }).done).sent, 0);
});

test('schedule: stop() ends it; an onEvent that rejects ends it with the error', async () => {
  const ft = fakeTime(); let n = 0;
  const s = schedule({ period: 10, onEvent: () => { n++; }, ...ft });
  ft.step(); ft.step(); s.stop();
  assert.equal((await s.done).sent, 2); assert.equal(ft.step(), false); assert.equal(n, 2);
  const ft2 = fakeTime();
  const s2 = schedule({ period: 10, onEvent: () => Promise.reject(new Error('socket gone')), ...ft2 });
  ft2.step();
  await assert.rejects(s2.done, /socket gone/);
});

/** a fake light on 127.0.0.1: records every datagram, answers a state query with `answer` (or stays silent) */
async function fakeLight(answer = reply()) {
  const sock = dgram.createSocket('udp4'), got = [];
  sock.on('message', (msg, rinfo) => {
    got.push(msg);
    if (answer && msg.subarray(36).equals(STATE_QUERY)) sock.send(answer, rinfo.port, rinfo.address);
  });
  await new Promise(r => sock.bind(0, '127.0.0.1', r));
  return { port: sock.address().port, got, close: () => sock.close(), until: async n => { for (let i = 0; i < 200 && got.length < n; i++) await new Promise(r => setTimeout(r, 5)); } };
}

test('client: one socket, the counter flips 1,2,1,2 across every command, state() parses the reply', async () => {
  const fl = await fakeLight();
  const light = new Cololight({ host: '127.0.0.1', port: fl.port, timeout: 1000 });
  try {
    const sent = [await light.on(80), await light.colour(1, 2, 3)];
    const s = await light.state();
    await light.off(50);
    sent.push(await light.on(1));
    await fl.until(5);
    assert.deepEqual(fl.got.map(m => m[26]), [1, 2, 1, 2, 1]);
    assert.deepEqual(fl.got[0], sent[0].bytes); assert.deepEqual(fl.got[1], frame(colourBody(1, 2, 3), 2));
    assert.deepEqual(fl.got[3], frame(offBody(50), 2));
    assert.deepEqual(sent.map(x => x.counter), [1, 2, 1]);
    assert.equal(s.brightness, 42); assert.deepEqual(s.colour, [10, 20, 30]);
    assert.equal(light.socket, light.ready); // the same socket throughout
  } finally { light.close(); fl.close(); }
  light.close(); // idempotent
  await assert.rejects(light.on(1), /closed/);
});

test('client: state() times out on a silent light, and refuses a reply that is not a state reply', async () => {
  const silent = await fakeLight(null), bad = await fakeLight(reply({ type: 0x01 }));
  const a = new Cololight({ host: '127.0.0.1', port: silent.port, timeout: 100 });
  const b = new Cololight({ host: '127.0.0.1', port: bad.port });
  try {
    await assert.rejects(a.state(), CololightTimeout);
    await assert.rejects(b.state(), CololightReplyError);
  } finally { a.close(); b.close(); silent.close(); bad.close(); }
});

const get = (url, onData) => new Promise((resolve, reject) => {
  const req = http.get(url, res => { let body = ''; res.setEncoding('utf8'); res.on('data', d => { body += d; onData?.(body, req); }); res.on('end', () => resolve({ status: res.statusCode, body, type: res.headers['content-type'] })); });
  req.on('error', e => (e.code === 'ECONNRESET' ? resolve({ status: 0, body: '' }) : reject(e)));
});

test('latency: page on 127.0.0.1, each packet the light gets comes with a flip pushed to the page; 8790 refused', async () => {
  const fl = await fakeLight();
  const light = new Cololight({ host: '127.0.0.1', port: fl.port });
  await assert.rejects(startLatencyServer({ light, port: 8790 }), UsageError);
  const srv = await startLatencyServer({ light, port: 0, periodMs: 400 });
  try {
    assert.match(srv.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const page = await get(srv.url);
    assert.equal(page.status, 200); assert.match(page.type, /text\/html/); assert.match(page.body, /EventSource\('\/events'\)/);
    assert.equal((await get(srv.url + 'nope')).status, 404);
    let flips = [];
    await new Promise((resolve, reject) => {
      get(srv.url + 'events', (body, req) => {
        flips = [...body.matchAll(/event: flip\ndata: (.*)\n\n/g)].map(m => JSON.parse(m[1]));
        if (flips.length >= 2) { req.destroy(); resolve(); }
      }).catch(reject);
    });
    await fl.until(flips.at(-1).k + 1);
    for (const f of flips) {
      const pkt = fl.got[f.k];
      assert.deepEqual(pkt.subarray(36), colourBody(...latencyColour(f.k)), `packet ${f.k}`);
      assert.equal(f.white, f.k % 2 === 0);
    }
  } finally { await srv.stop(); light.close(); fl.close(); }
});

/** a light that records what it was told, for restore and run */
function recorder({ state = null } = {}) {
  const got = [];
  const ok = what => (...a) => { got.push([what, ...a]); return Promise.resolve({ bytes: Buffer.alloc(0) }); };
  return { got, on: ok('on'), off: ok('off'), colour: ok('colour'), open: async () => {},
    state: () => (state ? Promise.resolve(state) : Promise.reject(new CololightTimeout('h', 1, 1))) };
}

test('restore: a reported brightness 0 when on goes back on at 1; off stays off; no state means steady warm', async () => {
  const say = () => {};
  let l = recorder(); await restore(l, { on: true, brightness: 0, colour: [1, 2, 3] }, say);
  assert.deepEqual(l.got, [['colour', 1, 2, 3], ['on', 1]]);
  l = recorder(); await restore(l, { on: true, brightness: 60, colour: [1, 2, 3] }, say);
  assert.deepEqual(l.got, [['colour', 1, 2, 3], ['on', 60]]);
  l = recorder(); await restore(l, { on: false, brightness: null, colour: [4, 5, 6] }, say);
  assert.deepEqual(l.got, [['colour', 4, 5, 6], ['off', 100]]);
  l = recorder(); await restore(l, null, say);
  assert.deepEqual(l.got, [['colour', 255, 140, 0], ['on', 100]]);
  l = recorder(); await restore(l, { on: true, brightness: 60, colour: [1, 2, 3] }, say, false);
  assert.deepEqual(l.got, []);
});

test('Ctrl+C before the first test packet sends nothing at all, in rate, beat and latency', async () => {
  for (const command of ['rate', 'beat', 'latency']) {
    const l = recorder({ state: { on: true, brightness: 50, colour: [9, 9, 9] } }), lines = [];
    const p = parseArgs(['--host', '127.0.0.1', command, ...(command === 'latency' ? ['--port', '0'] : [])]);
    // the stop arrives while the first state read is in flight
    await run(p, { light: l, say: m => lines.push(m), onStop: f => queueMicrotask(f) });
    assert.deepEqual(l.got, [], `${command}: ${JSON.stringify(l.got)}`);
    assert.ok(lines.some(m => /no test packet was sent/.test(m)), command);
  }
});

test('latency: a Ctrl+C while the server is still starting stops it, closes the socket, and no packet goes out', async () => {
  const l = recorder({ state: { on: true, brightness: 50, colour: [9, 9, 9] } }), lines = [];
  let release, opening, stop;
  const opened = new Promise(r => { opening = r; });
  l.open = () => { opening(); return new Promise(r => { release = r; }); }; // the start waits here until released
  l.close = () => l.got.push(['close']);
  const p = parseArgs(['--host', '127.0.0.1', 'latency', '--port', '0']);
  const ran = run(p, { light: l, say: m => lines.push(m), onStop: f => { stop = f; } });
  await opened;
  stop(); // srv is still null here
  release();
  let timer;
  const out = await Promise.race([ran.then(() => 'returned'), new Promise(r => { timer = setTimeout(() => r('still running'), 2000); })]);
  clearTimeout(timer);
  await new Promise(r => setTimeout(r, 50)); // past the schedule's first timer, had it been left running
  assert.deepEqual(l.got, [['close']], JSON.stringify(l.got)); // no colour, no restore: only the socket closed
  assert.equal(out, 'returned');
  assert.ok(lines.some(m => /no test packet was sent/.test(m)));
  assert.ok(!lines.some(m => /latency page:|packet \d/.test(m)), lines.join('\n'));
});

test('the latency port check is one helper: 8792, 8793 and 0 only', () => {
  for (const p of [8792, 8793, 0]) assert.equal(checkLatencyPort(p), p);
  for (const p of [8790, 8791, 80, 8794]) assert.throws(() => checkLatencyPort(p), UsageError);
});
