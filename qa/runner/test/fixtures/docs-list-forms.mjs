// Sample for docs-list.test.mjs: the ways a test here writes a page's path, each to be followed. Never run; read
// as text from a copy placed at <tmp>/qa/runner/test/forms.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from "./relay-like.mjs";
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'); // a trailing comment
const here = path.dirname(fileURLToPath(import.meta.url));
const HERE = path.dirname(fileURLToPath(import.meta.url)), QA = path.resolve(HERE, '../..');
const read = f => fs.readFileSync(path.join(REPO, f), 'utf8');
const readDoc = (f) => fs.readFileSync(path.join(REPO, 'docs', f), 'utf8');
fs.readFileSync(path.join(REPO, 'docs', 'A.md'));
fs.readFileSync(path.join(here, '..', '..', 'experiments', 'B.md'));
fs.readFileSync(new URL('../../../C/D.md', import.meta.url));
for (const f of ['E.md', 'F.md']) { const text = fs.readFileSync(path.join(QA, f), 'utf8'); }
read('G.md');
fs.readFileSync(join(REPO, 'H', 'I.md'));
fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'docs', 'J.md'));
test('indented', () => {
  const DOCS = path.join(REPO, 'docs');
  fs.readFileSync(path.join(DOCS, 'K.md'));
});
for (const f of ['L.md'])
  fs.readFileSync(path.join(REPO, 'docs', f));
const PAGES = ['M.md'];
for (const f of PAGES) readDoc(f);
readDoc("N.md");
fs.readFileSync(path.join(REPO, "docs", "O.md"));
fs.readFileSync(fileURLToPath(new URL('../../P.md', import.meta.url)));
fs.readFileSync(new URL('../../Q.md', import.meta.url).pathname);
fs.readFileSync(path.join(R.ROOT, 'docs', 'S.md'));
fs.writeFileSync(path.join(tmp, 'check.md'), 'x');
