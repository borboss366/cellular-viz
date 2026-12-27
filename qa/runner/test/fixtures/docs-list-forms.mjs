// Sample for docs-list.test.mjs: the ways a test here writes a page's path. Never run; read as text from a copy
// placed at <tmp>/qa/runner/test/forms.test.mjs.
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const here = path.dirname(fileURLToPath(import.meta.url));
const read = f => fs.readFileSync(path.join(REPO, f), 'utf8');
fs.readFileSync(path.join(REPO, 'docs', 'A.md'));
fs.readFileSync(path.join(here, '..', '..', 'experiments', 'B.md'));
fs.readFileSync(new URL('../../../C/D.md', import.meta.url));
for (const f of ['E.md', 'F.md']) fs.readFileSync(path.join(REPO, 'qa', f));
read('G.md');
fs.writeFileSync(path.join(tmp, 'check.md'), 'x');
