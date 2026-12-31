// Live people for a scene: the `bodies` messages of the lidar's bridge (lidar/bridge.mjs), heard over server-sent
// events and kept until the next frame, where they go through the bodies adapter (host/bodies.js) as the fake walkers do.
// A bridge that is not there or stops gives nobody: the browser asks again by itself and the scene goes on.
//   liveBodies({ port, Source }) -> { frame(adapter, now), close(), view }      port: this machine's, never an address
export const BRIDGE_PORT = 8794, KEEP = 8;
export function portOf(v) { if (v === '1') return BRIDGE_PORT; const n = Number(v); return Number.isInteger(n) && n > 1023 && n < 65536 ? n : null; }
export function liveBodies({ port = BRIDGE_PORT, Source = globalThis.EventSource } = {}) {
  let got = []; const view = { heard: 0, bad: 0, open: false }, s = new Source(`http://localhost:${port}/events`);
  s.onopen = () => { view.open = true; }; s.onerror = () => { view.open = false; };
  s.onmessage = e => { try { got.push(JSON.parse(e.data)); view.heard++; if (got.length > KEEP) got.shift(); } catch { view.bad++; } };
  return { view, close: () => s.close(), frame(adapter, now) { const m = got; got = []; for (const x of m) adapter.message(x, now); adapter.frame(now); } };
}
