// Sample for docs-list.test.mjs: ways of writing a page's path the check cannot follow. Each must fail as a
// loose .md string, never pass in silence. Never run; read as text from a copy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
fs.readFileSync(path.join(someTmp, 'docs', 'ROADMAP.md'));
fs.readFileSync(REPO + '/docs/ROADMAP.md');
const two = (d, f) => fs.readFileSync(path.join(REPO, d, f));
two('docs', 'ROADMAP.md');
test('a', () => { const X = path.join(REPO, 'docs'); fs.readFileSync(path.join(X, 'ROADMAP.md')); });
test('b', () => { const X = path.join(REPO, 'qa'); });
fs.readFileSync(`${REPO}/docs/ROADMAP.md`);
