// tools/lights/cololight.mjs: a tiny client for a Cololight PRO (the hexagon) on the local network, UDP port 8900,
// and the one place the flash cap lives. The future lights output imports this; tools/lights/cololight-test.mjs is
// the CLI that drives it by hand. Node built-ins only.
//
// The protocol is pycololight 3.0.0's (github BazaJayGee66/pycololight, pycololight/client.py), byte for byte:
//   packet  = PREFIX 53 5a 30 30 00 00 00 00 00, one byte len(payload), payload
//   payload = 16 zero bytes, a counter byte (1, 2, 1, 2 ... on every packet, state queries too), 9 zero bytes, body
//   bodies  : on 04 01 03 01 CF <b 1-100>, off 04 01 03 01 CE <b> (the light keeps b for the next on; there is no
//             separate brightness command), plain colour 04 01 06 02 ff 00 r g b, state query 03 02 01 00
//   reply   : >= 56 bytes, [36] = 0x83, [40] = CF on / CE off, [41] = brightness (only meaningful when on),
//             [42..43] = 02 ff then [44] = 00 and r g b for a plain colour (anything else is an effect),
//             last 14 bytes = 0d 01 and the MAC as 12 ASCII hex digits. Offsets count from the datagram's first byte.
// Unlike pycololight, one socket is kept open for the client's life (a socket per packet would cost a bind each send
// at 30 Hz). The socket is connect()ed, so datagrams from any other address are dropped by the OS.
//   node --test qa/runner/test/cololight.test.mjs
import dgram from 'node:dgram';
import { performance } from 'node:perf_hooks';

export const PORT = 8900;
export const PREFIX = Buffer.from('535a30300000000000', 'hex');
export const STATE_QUERY = Buffer.from('03020100', 'hex');
const SET_POWER = [0x04, 0x01, 0x03, 0x01];
const SET_EFFECT = [0x04, 0x01, 0x06, 0x02, 0xff]; // the HEXAGON (and MIX) value; a STRIP starts 07
const ON = 0xcf, OFF = 0xce, STATE_REPLY = 0x83, STATE_REPLY_MIN_LENGTH = 56, PLAIN_COLOUR = 0x00;

export class CololightError extends Error {
  constructor(message, context = {}) { super(message); this.name = 'CololightError'; this.context = context; }
}
export class CololightTimeout extends CololightError {
  constructor(host, port, ms) { super(`no state reply from ${host}:${port} in ${ms} ms`, { host, port, ms }); this.name = 'CololightTimeout'; }
}
export class CololightReplyError extends CololightError {
  constructor(why, hex) { super(`not a state reply (${why}): ${hex}`, { hex }); this.name = 'CololightReplyError'; }
}
export class FlashCapError extends Error {
  constructor(message, context) { super(message); this.name = 'FlashCapError'; this.context = context; }
}

function checkBrightness(b) {
  if (!Number.isInteger(b) || b < 1 || b > 100) throw new RangeError(`brightness must be an integer 1-100, got ${b}`);
  return b;
}
function checkChannel(c, name) {
  if (!Number.isInteger(c) || c < 0 || c > 255) throw new RangeError(`${name} must be an integer 0-255, got ${c}`);
  return c;
}

export const onBody = (b = 100) => Buffer.from([...SET_POWER, ON, checkBrightness(b)]);
export const offBody = (b = 100) => Buffer.from([...SET_POWER, OFF, checkBrightness(b)]);
export const colourBody = (r, g, b) => Buffer.from([...SET_EFFECT, PLAIN_COLOUR, checkChannel(r, 'r'), checkChannel(g, 'g'), checkChannel(b, 'b')]);

/** a body wrapped in the header, with the given counter byte (1 or 2) */
export function frame(body, counter) {
  if (counter !== 1 && counter !== 2) throw new RangeError(`counter must be 1 or 2, got ${counter}`);
  const payload = Buffer.concat([Buffer.alloc(16), Buffer.from([counter]), Buffer.alloc(9), body]);
  if (payload.length > 255) throw new RangeError(`payload of ${payload.length} bytes does not fit the length byte`);
  return Buffer.concat([PREFIX, Buffer.from([payload.length]), payload]);
}

/** the light's answer to STATE_QUERY → { on, brightness (null when off), mac, colour [r,g,b] | null, effect hex | null, raw } */
export function parseState(buf) {
  const raw = Buffer.from(buf).toString('hex');
  if (buf.length < STATE_REPLY_MIN_LENGTH) throw new CololightReplyError(`${buf.length} bytes, fewer than ${STATE_REPLY_MIN_LENGTH}`, raw);
  if (buf[36] !== STATE_REPLY) throw new CololightReplyError(`byte 36 is ${buf[36].toString(16)}, not 83`, raw);
  if (buf[40] !== ON && buf[40] !== OFF) throw new CololightReplyError(`byte 40 is ${buf[40].toString(16)}, neither cf nor ce`, raw);
  if (buf[41] > 100) throw new CololightReplyError(`brightness ${buf[41]} above 100`, raw);
  const tail = buf.subarray(buf.length - 14);
  const digits = tail.subarray(2).toString('latin1');
  if (tail[0] !== 0x0d || tail[1] !== 0x01 || !/^[0-9A-Fa-f]{12}$/.test(digits)) throw new CololightReplyError('no MAC in the last 14 bytes', raw);
  const mac = digits.toLowerCase().match(/../g).join(':');
  const on = buf[40] === ON;
  let colour = null, effect = null;
  if (buf[42] === 0x02 && buf[43] === 0xff) {
    if (buf[44] === PLAIN_COLOUR) colour = [buf[45], buf[46], buf[47]];
    else effect = buf.subarray(44, 48).toString('hex'); // an effect code: shown raw, not decoded
  }
  return { on, brightness: on ? buf[41] : null, mac, colour, effect, raw };
}

export class Cololight {
  /** { host, port = 8900, timeout = 4000 ms for state(), as pycololight's 4 s } */
  constructor({ host, port = PORT, timeout = 4000 } = {}) {
    if (!host) throw new CololightError('a host is needed (the light\'s IP address)');
    this.host = host; this.port = port; this.timeout = timeout;
    this.counter = 1;
    this.socket = null; this.opening = null; this.ready = null; this.closed = false;
    this.pending = null; // the one state() waiting for a reply
  }

  open() {
    if (this.closed) return Promise.reject(new CololightError('the client is closed', { host: this.host }));
    if (this.opening) return this.opening;
    const socket = dgram.createSocket('udp4');
    this.socket = socket;
    socket.on('message', msg => {
      const p = this.pending;
      if (!p) return; // an unasked datagram (a late reply after a timeout): nothing waits for it
      this.pending = null; clearTimeout(p.timer);
      try { p.resolve(parseState(msg)); } catch (e) { p.reject(e); }
    });
    socket.on('error', err => {
      const e = new CololightError(`socket error talking to ${this.host}:${this.port}: ${err.message}`, { host: this.host, port: this.port, cause: err });
      if (this.pending) { const p = this.pending; this.pending = null; clearTimeout(p.timer); p.reject(e); }
    });
    this.opening = new Promise((resolve, reject) => {
      socket.once('error', reject);
      socket.connect(this.port, this.host, () => { socket.off('error', reject); this.ready = socket; resolve(socket); });
    }).catch(err => { throw new CololightError(`cannot reach ${this.host}:${this.port}: ${err.message}`, { host: this.host, port: this.port, cause: err }); });
    return this.opening;
  }

  /** frames and sends one body; resolves when the OS has the datagram: { bytes, counter, sentAt }.
   *  Once the socket is open (await open() first), socket.send runs synchronously inside this call, so a caller that
   *  does something on the next line (the latency page's flip) does it in the same tick as the packet leaves. */
  send(body) {
    if (this.ready) return this.sendOn(this.ready, body);
    return this.open().then(socket => this.sendOn(socket, body));
  }

  sendOn(socket, body) {
    if (this.closed) return Promise.reject(new CololightError('the client is closed', { host: this.host }));
    const counter = this.counter;
    this.counter = counter === 1 ? 2 : 1;
    const bytes = frame(body, counter);
    const sentAt = performance.now();
    return new Promise((resolve, reject) => socket.send(bytes, err => err
      ? reject(new CololightError(`send to ${this.host}:${this.port} failed: ${err.message}`, { host: this.host, port: this.port, cause: err }))
      : resolve({ bytes, counter, sentAt })));
  }

  on(b = 100) { return this.send(onBody(b)); }
  off(b = 100) { return this.send(offBody(b)); }
  colour(r, g, b) { return this.send(colourBody(r, g, b)); }

  /** the light's state (parseState's fields); { timeout } overrides the client's for this one query */
  async state({ timeout = this.timeout } = {}) {
    if (this.pending) throw new CololightError('a state query is already waiting');
    await this.open();
    const reply = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending = null; reject(new CololightTimeout(this.host, this.port, timeout)); }, timeout);
      this.pending = { resolve, reject, timer };
    });
    try { await this.send(STATE_QUERY); } catch (e) { clearTimeout(this.pending?.timer); this.pending = null; throw e; }
    return reply;
  }

  close() {
    if (this.closed) return;
    this.closed = true; this.ready = null;
    if (this.pending) { const p = this.pending; this.pending = null; clearTimeout(p.timer); p.reject(new CololightError('closed while waiting for a state reply')); }
    if (this.socket) { try { this.socket.close(); } catch { /* already closed */ } }
  }
}

// ---- The flash cap (the user, 22 Dec: "cap anything that fully flashes at 3 Hz"). Every scheduled command builds
// its two states and asks assertFlashRate before its first send; nothing skips it.

export const FLASH_CAP_HZ = 3;
/** the darker state below this share of the brighter one's luminance is a full flash (a swing of 20 % or more) */
export const FLASH_RATIO = 0.8;

const linear = c => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
/** sRGB relative luminance, Rec.709 weights, 0..1 */
export const relLum = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** a state { on = true, brightness = 100, rgb = [255,255,255] } → its luminance 0..1; off is 0 */
export function luminance({ on = true, brightness = 100, rgb = [255, 255, 255] } = {}) {
  return on ? (brightness / 100) * relLum(rgb) : 0;
}

/** true when going between the two states is a full flash */
export function flashRisk(a, b) {
  const la = luminance(a), lb = luminance(b), hi = Math.max(la, lb), lo = Math.min(la, lb);
  return hi > 0 && lo < FLASH_RATIO * hi;
}

/** throws FlashCapError when a and b are a full flash and it repeats more than 3 times a second.
 *  flashHz = changes into the darker state per second (one dark/bright cycle each). */
export function assertFlashRate(a, b, flashHz) {
  // a NaN would pass every comparison below, so a rate that is not a plain number is refused outright
  if (typeof flashHz !== 'number' || !Number.isFinite(flashHz) || flashHz < 0) throw new RangeError(`flash rate must be a finite number of Hz >= 0, got ${flashHz}`);
  if (flashRisk(a, b) && flashHz > FLASH_CAP_HZ) {
    const ratio = Math.min(luminance(a), luminance(b)) / Math.max(luminance(a), luminance(b));
    throw new FlashCapError(`refused: a full flash (luminance ratio ${ratio.toFixed(2)}, under ${FLASH_RATIO}) at ${+flashHz.toFixed(2)} Hz, above the ${FLASH_CAP_HZ} Hz cap`, { a, b, flashHz });
  }
  return true;
}

// ---- A drift-free schedule: event i of period k is due at t0 + k·period + offsets[i]. Each event arms one timer for
// (due - now); one that is late is sent once and counted, later ones never bunch up to catch up. A finite schedule
// lasts its whole count of periods: after the last event it waits to t0 + count·period and for that event's send to
// settle, so a step of 5 s really lasts 5 s, a last pulse is held, and a failing last send rejects done.

/** { period ms, offsets ms within a period (default [0]), count of periods (Infinity = until stop), onEvent({k, i, due, late}),
 *    now = performance.now, setTimer = setTimeout, clearTimer = clearTimeout }
 *  → { done: Promise<{ sent, skipped, late: [ms] }> (rejects when onEvent throws or rejects), stop() } */
export function schedule({ period, offsets = [0], count = Infinity, onEvent, now = () => performance.now(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  if (!(period > 0)) throw new RangeError(`period must be > 0 ms, got ${period}`);
  const per = offsets.length, total = count * per, t0 = now();
  const due = n => t0 + Math.floor(n / per) * period + offsets[n % per];
  const stats = { sent: 0, skipped: 0, late: [] };
  let n = 0, timer = null, stopped = false, last = null, finish, fail;
  const done = new Promise((res, rej) => { finish = res; fail = rej; });
  const end = () => { if (timer !== null) clearTimer(timer); timer = null; finish(stats); };
  const abort = e => { stopped = true; if (timer !== null) clearTimer(timer); timer = null; fail(e); };
  const arm = () => {
    if (stopped) return end();
    if (n >= total) {
      const sent = last;
      timer = setTimer(() => { timer = null; sent.then(() => { if (!stopped) end(); }, abort); }, Math.max(0, t0 + count * period - now()));
      return;
    }
    timer = setTimer(fire, Math.max(0, due(n) - now()));
  };
  const fire = () => {
    timer = null;
    if (stopped) return end();
    const t = now();
    while (n + 1 < total && due(n + 1) <= t) { n++; stats.skipped++; } // past events are dropped, the latest one is sent
    const late = t - due(n);
    stats.late.push(late); stats.sent++;
    // a send that throws or rejects (a socket error) ends the schedule with that error
    try { last = Promise.resolve(onEvent({ k: Math.floor(n / per), i: n % per, due: due(n), late })); } catch (e) { return abort(e); }
    last.catch(abort);
    n++;
    arm();
  };
  if (total === 0) { end(); return { done, stop: () => {} }; }
  arm();
  return { done, stop: () => { stopped = true; end(); } };
}
