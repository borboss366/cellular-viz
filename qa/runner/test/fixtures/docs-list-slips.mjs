// Sample for docs-list.test.mjs: ways of writing a page's path the check cannot follow. Every line below with a
// .md on it must fail as "unresolved .md", never pass in silence. Never run; read as text from a copy.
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
fs.readFileSync(`${path.join(REPO, 'docs')}/ROADMAP.md`);
fs.readFileSync(path.join(REPO, 'docs', `${name || 'BOX'}.md`));
fs.readFileSync(`${path.join(REPO, 'docs', 'ROADMAP.md')}`);
let DIR = '/tmp/fake';
DIR = path.join(REPO, 'docs');
fs.readFileSync(path.join(DIR, 'ROADMAP.md'));
test('c', () => { const read = f => fs.readFileSync(path.join(REPO, 'docs', f)); });
test('d', () => { const read = f => fs.readFileSync(path.join('/elsewhere', f)); read('ROADMAP.md'); });
fs.readFileSync(REPO + path.join('/docs', 'ROADMAP.md'));
for (const f of fs.readdirSync(path.join(REPO, 'docs')).filter(n => /\.md$/.test(n))) fs.readFileSync(f);
for (const f of fs.readdirSync(path.join(REPO, 'docs')).filter(n => n.endsWith(".md"))) fs.readFileSync(f);
