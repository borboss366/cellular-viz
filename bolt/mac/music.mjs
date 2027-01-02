// For dance.sh --music: says which audio input the scene hears, whether anything comes in, and the tempo it found.
// It only reads the page's own numbers, over the DevTools port of the Chrome that dance.sh started. It records nothing.
//   node music.mjs <chrome profile> <input's name> <status file>     (the status file is a line in the small camera window)
import fs from 'node:fs'; import path from 'node:path';
const [profile, input, statusFile] = process.argv.slice(2), QUIET_DB = -65, QUIET_S = 10;
const sleep = ms => new Promise(r => setTimeout(r, ms)), name = input.replace(/^MacBook.*Microphone$/, 'MAC MIC');
let shown = '', said = ''; const show = s => { if (s !== shown) { shown = s; try { fs.writeFileSync(statusFile, s); } catch {} } }, say = s => { if (s !== said) { said = s; console.log(s); } };
for (const s of ['SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(0)); process.on('SIGINT', () => {});
show(`♪ ${name}`);
let page = null;
for (let i = 0; i < 150 && !page; i++) { try { const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes('/scene.html')); } catch {} if (!page) await sleep(200); }
if (!page) { say('Music: the scene did not answer, so its tempo is not shown.'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl); let id = 0; const waiting = new Map();
ws.onclose = ws.onerror = () => process.exit(0); await new Promise(r => { ws.onopen = r; });
ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result?.result?.value); waiting.delete(m.id); };
const run = expression => new Promise(r => { waiting.set(++id, r); setTimeout(() => r(undefined), 3000); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); });
const ask = `(() => { const a = window.__qa && __qa.audioIn, t = window.__qa && __qa.tracker; if (!a) return null;
  return JSON.stringify({ status: a.status, error: a.error, label: a.device && a.device.label, warning: a.warning, db: a.log.slice(-90).reduce((m, x) => Math.max(m, Number.isFinite(x.rmsDb) ? x.rmsDb : -200), -200),
    state: t && t.state, bpm: t && t.bpm, confidence: t && t.confidence }); })()`;
const started = Date.now(); let heard = Date.now(), locked = false, told = 0, was = 0, same = 0;   // a tempo is told once it held for 3 s
for (;; await sleep(1000)) {
  const q = JSON.parse(await run(ask) || 'null'); if (!q) continue;
  if (q.error) { show('♪ MICROPHONE NOT ALLOWED'); say(`Music: the scene cannot open ${input} (${q.error}). It goes on without music.\n  If it is the permission: System Settings > Privacy & Security > Microphone > Google Chrome, then start again.`); continue; }
  if (q.status !== 'line') { if (Date.now() - started > QUIET_S * 1000) { show(`♪ ${name}: NOT OPEN`); say(`Music: ${input} has not opened. If macOS asks about the microphone, allow it for Google Chrome.`); } continue; }
  if (q.warning) { show('♪ INPUT NOT FOUND'); say(`Music: ${q.warning}`); continue; }
  if (q.db > QUIET_DB) heard = Date.now();
  if (Date.now() - heard > QUIET_S * 1000) { show(`♪ ${name}: NO SOUND`); say(`Music: nothing heard from ${input} for ${QUIET_S} seconds. The scene goes on.`); locked = false; continue; }
  if (q.state === 'locked') { show(`♪ ${name}  ${Math.round(q.bpm)} BPM`); if (!told || Math.abs(q.bpm / told - 1) > 0.03) same = Math.abs(q.bpm / was - 1) < 0.01 ? same + 1 : 0; was = q.bpm;
    if (same >= 3) { told = q.bpm; same = 0; say(`Music: on the beat, ${q.bpm.toFixed(1)} BPM, ${((Date.now() - started) / 1000).toFixed(0)} s after listening began (${q.label}).`); } locked = true; }
  else { show(`♪ ${name}  LISTENING`); locked = false; }
}
