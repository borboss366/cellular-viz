// tools/catalogue-build.mjs: run a catalogue script (tools/scene-catalogue.mjs --print) in a node of its own and return
// its text, checked as JSON (#555). One helper for every place that makes the catalogue: the page server at start
// (qa/conduct-serve.mjs), a pin (tools/pin-set.mjs), the box's runner (qa/runner/runner.mjs) and the QA viewer
// (qa/serve.mjs). A node of its own because the script imports every scene module (and sets a global for Hodge's);
// kept apart from scene-catalogue.mjs so that importing this helper imports no scene.
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** a failed node's reason: its error's own line (a stack's tail says only where), else its last line, else why the
 *  node did not run (a spawn error, a timeout, a signal) */
export function whyFailed(r) {
  const lines = String((r && r.stderr) || '').split('\n').map(l => l.trim()).filter(Boolean);
  const err = r && r.error;
  return lines.find(l => /^[A-Za-z]*Error\b.*?: /.test(l)) || lines.pop()
    || (err ? (err.code === 'ETIMEDOUT' ? 'timed out' : err.message || String(err)) : null)
    || (r && r.signal ? `killed by ${r.signal}` : `exit ${r && r.status}`);
}

/** a finished catalogue node ({ status, stdout, stderr, error, signal }, as spawnSync gives it) → { text } or { error }:
 *  its text only when it exited 0 and printed JSON */
export function resultOf(r) {
  if (r.error || r.status !== 0) return { error: `tools/scene-catalogue.mjs failed (${whyFailed(r)})` };
  try { JSON.parse(r.stdout); } catch { return { error: 'tools/scene-catalogue.mjs printed no JSON' }; }
  return { text: r.stdout };
}

/** the catalogue made by `script` (default <root>/tools/scene-catalogue.mjs; the script reads the experiments/ beside
 *  its own folder) → { text } or { error }; never throws */
export function buildCatalogue({ root, script = path.join(root, 'tools', 'scene-catalogue.mjs'), timeoutMs = 120e3 }) {
  return resultOf(spawnSync(process.execPath, [script, '--print'], { cwd: root || path.dirname(script), encoding: 'utf8', maxBuffer: 64 << 20, timeout: timeoutMs }));
}
