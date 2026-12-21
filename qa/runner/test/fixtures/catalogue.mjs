// The catalogue of scenes for the tests (#555): experiments/scenes.json is not in git, so no test reads it from disk
// (a fresh clone, as the box's test-pr runs the suite in, has none). This makes it the way the page server does: the
// tree's own tools/scene-catalogue.mjs in a node of its own (it imports every scene module), once per test file.
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
/** the catalogue's text, exactly as the page server serves it */
export const CATALOGUE_TEXT = execFileSync(process.execPath, [path.join(ROOT, 'tools/scene-catalogue.mjs'), '--print'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
/** the catalogue, parsed */
export const CAT = JSON.parse(CATALOGUE_TEXT);
