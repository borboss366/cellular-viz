// #473: scene.html hands the scene's module to the host through a parser-inserted module script (window.__sceneModule),
// so the scene is set up before the page's load event, as on the old pages (slot.js times a scene's lock from load).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preloaded } from '../../../experiments/scene-host.js';
const EXP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../experiments');
const classic = /<script>([\s\S]*?)<\/script>/.exec(fs.readFileSync(path.join(EXP, 'scene.html'), 'utf8'))[1];
const written = search => { const out = []; const win = { location: { search }, document: { write: s => out.push(s) } }; new Function('window', classic)(win); return out; };

test('scene.html writes one module script importing the named scene, and hands it over as window.__sceneModule', () => {
  const w = written('?s=26-lattice-gas&clock=shared');
  assert.equal(w.length, 1);
  assert.match(w[0], /^<script type="module">import \* as m from "\.\/26-lattice-gas\.mjs"; window\.__sceneModule = \{ name: "26-lattice-gas", mod: m \};<\/script>$/);
});

test('scene.html writes nothing for a name the host refuses (no path, no quote, no markup)', () => {
  for (const s of ['', '?s=', '?s=bad%20name', '?s=../x', '?s=26-a"b', '?s=26-a%3C/script%3E', '?s=26-Lattice', '?other=1']) assert.deepEqual(written(s), [], s);
});

test('the host takes the handed-over module only for its own name, as a resolved promise', async () => {
  const mod = { default: {} };
  const win = { __sceneModule: { name: '26-lattice-gas', mod } };
  assert.equal(await preloaded(win, '26-lattice-gas'), mod);
  assert.equal(preloaded(win, '28-aurora'), null);
  assert.equal(preloaded({}, '26-lattice-gas'), null);
  assert.equal(preloaded({ __sceneModule: { name: '26-lattice-gas' } }, '26-lattice-gas'), null);
});
