// tools/lights/cololight-test.mjs: try a Cololight PRO by hand, before the show's lights output uses it. The user
// runs it with the light's IP; it never stores one. Protocol, client and flash cap: tools/lights/cololight.mjs.
// How to run and what to write down: tools/lights/README.md, notes/mac-session-2026-12-22-cololight.md.
//
//   node tools/lights/cololight-test.mjs --host <ip> state | on [b] | off | bright <1-100> | colour r g b | white | warm
//   node tools/lights/cololight-test.mjs --host <ip> rate [--hz 2,5,10,20,30] [--step-seconds 5]
//   node tools/lights/cololight-test.mjs --host <ip> beat [--bpm 120] [--seconds 20]
//   node tools/lights/cololight-test.mjs --host <ip> latency [--port 8792]
//   options: --port-light 8900, --verbose (one line per packet)
//
// rate, beat and latency read the light's state first and put it back when they end or on Ctrl+C (a second Ctrl+C
// leaves at once). Every one of them passes the flash cap before its first packet.
//   node --test qa/runner/test/cololight.test.mjs
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { Cololight, PORT, assertFlashRate, schedule, FLASH_CAP_HZ } from './cololight.mjs';

export const WHITE = [255, 255, 255];
export const WARM = [255, 140, 0]; // warm amber
export const RED = [255, 0, 0];
// The user's ruling (22 Dec): the rate test alternates a luminance-matched pair, so the colour swap is not a full
// flash and the cap lets it run to 30 Hz. Matched by sRGB maths (both ≈ 0.40 relative luminance), not measured.
export const RATE_PAIR = [[170, 170, 170], WARM];
export const RATE_HZ = [2, 5, 10, 20, 30];
export const BEAT_HIGH = 100, BEAT_LOW = 25, BEAT_PULSE_MS = 150;
export const LATENCY_PORTS = [8792, 8793, 0]; // 8790 is the show's; only these, on 127.0.0.1
/** the latency page's port: 8792, 8793 or 0 only (8790 is the show's) */
export function checkLatencyPort(port) {
  if (!LATENCY_PORTS.includes(port)) throw new UsageError(`--port ${port}: the latency page takes 8792, 8793 or 0 (8790 is the show's)`);
  return port;
}
export const WARNING = 'WARNING: this flashes the light. Stop now if anyone in the room is sensitive to flashing light (Ctrl+C stops it).';

export class UsageError extends Error { constructor(m) { super(m); this.name = 'UsageError'; } }

const USAGE = `usage: node tools/lights/cololight-test.mjs --host <ip> <command>
  state | on [b] | off | bright <1-100> | colour r g b | white | warm
  rate [--hz 2,5,10,20,30] [--step-seconds 5]
  beat [--bpm 120] [--seconds 20]          (--bpm at most ${FLASH_CAP_HZ * 60})
  latency [--port 8792]                    (8792, 8793 or 0; 127.0.0.1 only)
  --port-light <n> (default ${PORT}), --verbose`;

const int = (v, name) => {
  if (v === undefined || !/^-?\d+$/.test(String(v))) throw new UsageError(`${name} must be an integer, got ${v ?? 'nothing'}`);
  return Number(v);
};
const num = (v, name) => {
  const n = Number(v);
  if (v === undefined || !Number.isFinite(n) || n <= 0) throw new UsageError(`${name} must be a number above 0, got ${v ?? 'nothing'}`);
  return n;
};

/** argv (without node and the script) → { host, lightPort, verbose, command, args: [], opts: {} } */
export function parseArgs(argv) {
  const out = { host: null, lightPort: PORT, verbose: false, command: null, args: [], opts: {} };
  const takes = new Set(['--host', '--port-light', '--hz', '--step-seconds', '--bpm', '--seconds', '--port']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--verbose') out.verbose = true;
    else if (a === '--help' || a === '-h') out.command = 'help';
    else if (takes.has(a)) {
      const v = argv[++i];
      if (v === undefined) throw new UsageError(`${a} needs a value`);
      if (a === '--host') out.host = v;
      else if (a === '--port-light') out.lightPort = int(v, a);
      else out.opts[a.slice(2)] = v;
    } else if (a.startsWith('--')) throw new UsageError(`unknown option ${a}`);
    else if (!out.command) out.command = a;
    else out.args.push(a);
  }
  if (!out.command) throw new UsageError('no command');
  if (out.command !== 'help' && !out.host) throw new UsageError('--host <ip> is needed (the light\'s address; nothing is stored)');
  return out;
}

/** the rate test's steps → [{ hz, periodMs, seconds, sends }], each passed through the cap (hz = colour changes a
 *  second, so hz/2 dark-bright cycles a second) */
export function planRate({ hz = RATE_HZ, seconds = 5 } = {}) {
  return hz.map(h => {
    assertFlashRate({ rgb: RATE_PAIR[0] }, { rgb: RATE_PAIR[1] }, h / 2);
    return { hz: h, periodMs: 1000 / h, seconds, sends: Math.round(h * seconds) };
  });
}

/** the beat pulse → { periodMs, offsets: [0, low at], beats }; 100 → 25 is a full flash, so the cap holds bpm ≤ 180 */
export function planBeat({ bpm = 120, seconds = 20 } = {}) {
  try { assertFlashRate({ brightness: BEAT_HIGH }, { brightness: BEAT_LOW }, bpm / 60); } catch (e) {
    e.message = `--bpm ${bpm}: ${e.message} (at most ${FLASH_CAP_HZ * 60} BPM)`; throw e;
  }
  const periodMs = 60000 / bpm;
  return { periodMs, offsets: [0, Math.min(BEAT_PULSE_MS, periodMs / 2)], beats: Math.floor(seconds * bpm / 60) };
}

/** the latency test's light colours for packet k; white ↔ deep red, one change a second, under the cap */
export const latencyColour = k => (k % 2 === 0 ? WHITE : RED);
export function planLatency({ periodMs = 1000 } = {}) {
  assertFlashRate({ rgb: WHITE }, { rgb: RED }, 1000 / periodMs / 2);
  return { periodMs };
}

export const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cololight latency</title>
<style>
  html, body { margin: 0; height: 100%; background: #444; color: #ccc; font: 16px system-ui, sans-serif; }
  #sq { position: absolute; inset: 5vmin; background: #000; }
  #k { position: absolute; right: 2vmin; bottom: 2vmin; font: bold 12vmin ui-monospace, monospace; color: #888; mix-blend-mode: difference; }
  #st { position: absolute; left: 1vmin; top: 0; font-size: 2vmin; }
</style></head>
<body><div id="sq"></div><div id="k"></div><div id="st">connecting</div>
<script>
  // the square is set straight from the server's message, no transition: the server writes the flip right after the
  // packet leaves, in the same tick
  const sq = document.getElementById('sq'), k = document.getElementById('k'), st = document.getElementById('st');
  const es = new EventSource('/events');
  es.addEventListener('flip', e => { const d = JSON.parse(e.data); sq.style.background = d.white ? '#fff' : '#000'; k.textContent = d.k; });
  es.onopen = () => { st.textContent = 'connected: square white = light white, square black = light red'; };
  es.onerror = () => { st.textContent = 'disconnected'; };
</script></body></html>
`;

/** serves the latency page on 127.0.0.1 and, every periodMs, sends packet k and pushes the flip in the same tick.
 *  { light (opened), port, periodMs, log } → Promise<{ port, url, stop(), done, clients(), packets() }> */
export async function startLatencyServer({ light, port = 8792, periodMs = 1000, log = () => {} }) {
  checkLatencyPort(port);
  planLatency({ periodMs });
  await light.open(); // so each light.colour below sends synchronously
  const clients = new Set();
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(PAGE);
    } else if (req.method === 'GET' && req.url === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': hello\n\n');
      clients.add(res); req.on('close', () => clients.delete(res));
    } else { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found\n'); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); }); });
  const bound = server.address().port, t0 = performance.now();
  let packets = 0;
  const sched = schedule({ period: periodMs, onEvent: ({ k }) => {
    const white = k % 2 === 0;
    const sent = light.colour(...latencyColour(k)); // the datagram is with the OS when this returns
    packets++;
    const msg = `event: flip\ndata: ${JSON.stringify({ k, white })}\n\n`;
    for (const c of clients) c.write(msg);
    log(`packet ${k}: light ${white ? 'white' : 'red'}, square ${white ? 'white' : 'black'}, t=${(performance.now() - t0).toFixed(1)} ms, ${clients.size} page(s)`);
    return sent;
  } });
  const stop = () => new Promise(resolve => {
    sched.stop();
    for (const c of clients) c.end();
    clients.clear();
    server.close(() => resolve());
    server.closeAllConnections?.();
  });
  return { port: bound, url: `http://127.0.0.1:${bound}/`, stop, done: sched.done, clients: () => clients.size, packets: () => packets };
}

const hex = b => b.toString('hex').replace(/(..)/g, '$1 ').trim();
const fmtState = s => `on: ${s.on}, brightness: ${s.brightness ?? '(off)'}, colour: ${s.colour ? s.colour.join(',') : '(none)'}${s.effect ? `, effect: ${s.effect}` : ''}, mac: ${s.mac}`;
const lateLine = late => {
  if (!late.length) return 'no sends';
  const sorted = [...late].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
  return `sends late by median ${med.toFixed(1)} ms, max ${sorted[sorted.length - 1].toFixed(1)} ms`;
};

/** reads the state to put back later; null when the light does not answer in time */
async function capture(light, say) {
  try { const s = await light.state({ timeout: 1500 }); say(`state before: ${fmtState(s)}`); return s; } catch (e) {
    say(`no state reply (${e.message}); at the end the light is left steady warm at 100`); return null;
  }
}
/** puts the light back after a test; nothing at all when the test sent no packet (stopped before its first) */
export async function restore(light, before, say, touched = true) {
  if (!touched) { say('no test packet was sent: the light is left as it was'); return; }
  if (before?.colour) {
    await light.colour(...before.colour);
    // a light can report on at brightness 0, which the on command refuses: it goes back on at 1, the nearest it takes
    const b = before.on ? Math.max(1, before.brightness) : null;
    if (before.on) await light.on(b); else await light.off(100);
    say(`restored: colour ${before.colour.join(',')}, ${before.on ? `on at ${b}${b !== before.brightness ? ` (it reported ${before.brightness})` : ''}` : 'off'}`);
  } else {
    await light.colour(...WARM); await light.on(100);
    say('restored: steady warm at 100');
  }
}

/** runs one parsed command; { light, say, onStop(fn) registers what Ctrl+C calls } */
export async function run(p, { light, say = console.log, onStop = () => {} }) {
  const send = async (what, promise) => { const r = await promise; if (p.verbose) say(`${what}: ${hex(r.bytes)}`); return r; };
  const [a0, a1, a2] = p.args;
  switch (p.command) {
    case 'state': { const s = await light.state(); say(fmtState(s)); say(`raw: ${s.raw}`); return; }
    case 'on': { const b = a0 === undefined ? 100 : int(a0, 'brightness'); await send('on', light.on(b)); say(`on at ${b}`); return; }
    case 'off': await send('off', light.off(100)); say('off'); return;
    case 'bright': { const b = int(a0, 'brightness'); await send('bright', light.on(b)); say(`on at ${b} (brightness is the on command's byte)`); return; }
    case 'colour': case 'color': {
      const rgb = [int(a0, 'r'), int(a1, 'g'), int(a2, 'b')];
      await send('colour', light.colour(...rgb)); say(`colour ${rgb.join(',')}`); return;
    }
    case 'white': await send('white', light.colour(...WHITE)); say(`colour ${WHITE.join(',')}`); return;
    case 'warm': await send('warm', light.colour(...WARM)); say(`colour ${WARM.join(',')}`); return;
    case 'rate': {
      const hz = p.opts.hz ? p.opts.hz.split(',').map(h => num(h, '--hz')) : RATE_HZ;
      const steps = planRate({ hz, seconds: p.opts['step-seconds'] ? num(p.opts['step-seconds'], '--step-seconds') : 5 });
      say(WARNING);
      say(`The two colours (${RATE_PAIR[0].join(',')} dim white ↔ ${RATE_PAIR[1].join(',')} warm amber) are matched in brightness by maths, not measured on this light: if the ${steps[0].hz} Hz step reads as a flash, press Ctrl+C.`);
      let current = null, stopped = false, touched = false;
      onStop(() => { stopped = true; current?.stop(); });
      const before = await capture(light, say);
      try {
        for (const [i, s] of steps.entries()) {
          if (stopped) break;
          say(`step ${i + 1}/${steps.length}: ${s.hz} Hz (${s.hz} colour changes a second) for ${s.seconds} s, ${s.sends} sends`);
          current = schedule({ period: s.periodMs, count: s.sends, onEvent: ({ k }) => { touched = true; return send(`${s.hz} Hz #${k}`, light.colour(...RATE_PAIR[k % 2])); } });
          const st = await current.done;
          say(`  ${s.hz} Hz done: ${st.sent} sent, ${st.skipped} skipped, ${lateLine(st.late)}`);
        }
      } finally { await restore(light, before, say, touched); }
      return;
    }
    case 'beat': {
      const bpm = p.opts.bpm ? num(p.opts.bpm, '--bpm') : 120, seconds = p.opts.seconds ? num(p.opts.seconds, '--seconds') : 20;
      const plan = planBeat({ bpm, seconds });
      say(WARNING);
      let sched = null, stopped = false, touched = false;
      onStop(() => { stopped = true; sched?.stop(); });
      const before = await capture(light, say);
      if (stopped) { await restore(light, before, say, false); return; }
      say(`beat: ${bpm} BPM for ${seconds} s (${plan.beats} beats), brightness ${BEAT_HIGH} on the beat, ${BEAT_LOW} after ${plan.offsets[1].toFixed(0)} ms`);
      sched = schedule({ period: plan.periodMs, offsets: plan.offsets, count: plan.beats, onEvent: ({ k, i }) => {
        touched = true;
        if (i === 0 && k % 4 === 0) say(`  beat ${k + 1}/${plan.beats}`);
        return send(`beat ${k} ${i ? 'low' : 'high'}`, light.on(i ? BEAT_LOW : BEAT_HIGH));
      } });
      try { const st = await sched.done; say(`beat done: ${st.sent} sent, ${st.skipped} skipped, ${lateLine(st.late)}`); } finally { await restore(light, before, say, touched); }
      return;
    }
    case 'latency': {
      const port = p.opts.port === undefined ? 8792 : int(p.opts.port, '--port');
      checkLatencyPort(port);
      say(WARNING);
      let srv = null, stopped = false;
      onStop(() => { stopped = true; srv?.stop(); });
      const before = await capture(light, say);
      if (stopped) { await restore(light, before, say, false); return; }
      srv = await startLatencyServer({ light, port, log: say });
      // a Ctrl+C while the start was awaiting light.open() or server.listen() found srv still null: stop here, before
      // the schedule's first packet (it fires on a timer, so none has gone out yet), and close the server and socket
      if (stopped) { await srv.stop(); try { await restore(light, before, say, srv.packets() > 0); } finally { light.close(); } return; }
      say(`latency page: ${srv.url} (open it full screen beside the light; Ctrl+C ends)`);
      say('one packet a second: light white ↔ deep red, square white ↔ black; film both in slow motion and count frames from the square changing to the light changing');
      try { await srv.done; } finally { await srv.stop(); await restore(light, before, say, srv.packets() > 0); }
      return;
    }
    default: throw new UsageError(`unknown command ${p.command}`);
  }
}

async function main() {
  let p;
  try { p = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`${e.message}\n${USAGE}`); process.exit(2); }
  if (p.command === 'help') { console.log(USAGE); return; }
  const light = new Cololight({ host: p.host, port: p.lightPort });
  const stops = [];
  let interrupted = 0;
  const onSignal = () => {
    if (++interrupted > 1) { light.close(); process.exit(130); }
    console.log('\nstopping: putting the light back (Ctrl+C again to leave at once)');
    for (const f of stops) f();
  };
  process.on('SIGINT', onSignal); process.on('SIGTERM', onSignal);
  try { await run(p, { light, onStop: f => stops.push(f) }); } catch (e) {
    console.error(e.name === 'UsageError' ? `${e.message}\n${USAGE}` : `${e.name}: ${e.message}`);
    process.exitCode = e.name === 'UsageError' ? 2 : 1;
  } finally { light.close(); }
  if (interrupted) process.exitCode = 130;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
