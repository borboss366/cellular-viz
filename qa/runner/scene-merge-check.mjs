// The check for "When the head merges a scene itself" (the user, 27 Dec; docs/AGENT_MAC_BUILDERS.md): the head may
// merge a scene's pull request without asking only when this says yes on the PR's current head commit.
//
//   node qa/runner/scene-merge-check.mjs <PR> [--sets <dir>] [--json]
//        run from an up-to-date main checkout; gh signed in. Exit 0 yes, 1 no, 2 usage.
//        the named sets' folder: --sets <dir>, else the environment variable CONDUCTOR_SETS (conduct-serve's name);
//        neither is a no. There is no default folder, by the user's word (27 Dec).
//
// It checks five things and says yes, or no with every reason (it never stops at the first):
//   files  only the scene's own (mergeOwnFile below), and nothing on the wider list is named by a file that is not
//          the scene's own, in main's tree or the PR's head tree
//   show   set.json and test-set.json untouched; the scene in neither, and in no named set
//   box    test-pr PASS on the head commit, and qa-ready PASS on it with no flash notice (test-set.mjs qaVerdict)
//   sizes  6 MB a file, 12 MB a scene (test-set.mjs sizeCheck, the box's own check), from git ls-tree of the head
//   hold   no `hold` label; the PR open, not a draft, and merging cleanly
// Anything it cannot read is a no. It does not judge the reviews, the stills or a pack's licence: it lists those
// for the head to confirm in the PR.
//
// Main's copy, never the PR's: the PR is read only as data, through gh api and git objects (fetch, ls-tree, show,
// grep on a commit). Nothing of it is checked out, imported or run. And this file and test-set.mjs must be the same
// blobs as origin/main's, or the answer is no. It only reads GitHub: GET calls, no label, comment or merge.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sceneOwnFile, sceneKey, qaVerdict, sizeCheck, numberTaken, SIZE, HOST_NAME, HOST_PAGE } from './test-set.mjs';

export const SECTIONS = ['check', 'files', 'show', 'box', 'sizes', 'hold'];
export const CONFIRM = [
  'the three reviews are done, and the user has decided any findings of the third',
  'the user approved the look, and the PR shows stills of the scene beside it',
  'anything made with a bought or downloaded pack has a note in its .json naming the pack and what its licence allows',
];
const SHA = /^[0-9a-f]{40}$/;
const OK_STATUS = new Set(['added', 'modified']);
const mb = n => (n / 1e6).toFixed(2);
const re = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Is path one of the scene's own files, for the merge check? id: the scene (NN-name), pr: the PR's number.
 * -> 'box' (the box's own list, test-set.mjs sceneOwnFile, or the scene files below), 'wider' (the merge check's
 *    wider list only, the user's answer (a) of 27 Dec), or '' (not the scene's). Every pattern is tied to the scene's
 *    number NN, so a change to another scene, a shared test or a shared tool is never the scene's own:
 *      experiments/NN-*.html|mjs|js|json                   its modules, flat
 *      experiments/stills/NN-name.jpg                      its still
 *      qa/experiments/<PR>.json                            its QA file
 *      qa/runner/test/<tag>.test.mjs                       its tests; tag: letters and dashes ending in NN, then an
 *                                                          optional -part (liquid-face51, badger44-glb)
 *      + sceneOwnFile: experiments/assets/NN/<file>, docs/scenes/NN-name.md, tools/blender/NN-*.py,
 *        tools/blender/NN-name/<file>
 *    wider:
 *      tools/blender/NN-<part>.mjs                         a Blender helper in node, flat (51-pack.mjs)
 *      qa/runner/test/fixtures/<tag>-<part>.json           a test's data, flat (liquid-face51-metronome.json)
 */
export function mergeOwnFile(p, id, pr) {
  const m = HOST_NAME.exec(String(id || '')) && /^(\d{2})-/.exec(id);
  if (!m || typeof p !== 'string' || p.split('/').some(x => x === '' || x === '.' || x === '..')) return '';
  const nn = m[1], tag = `[a-z][a-z-]*${nn}`;
  if (new RegExp(`^experiments/${nn}-[A-Za-z0-9._-]+\\.(?:html|mjs|js|json)$`).test(p)) return 'box';
  if (p === `experiments/stills/${id}.jpg` || p === `qa/experiments/${pr}.json`) return 'box';
  if (new RegExp(`^qa/runner/test/${tag}(?:-[a-z0-9-]+)?\\.test\\.mjs$`).test(p)) return 'box';
  if (sceneOwnFile(p, id)) return 'box';
  if (new RegExp(`^tools/blender/${nn}-[a-z0-9][a-z0-9-]*\\.mjs$`).test(p)) return 'wider';
  if (new RegExp(`^qa/runner/test/fixtures/${tag}-[a-z0-9][a-z0-9-]*\\.json$`).test(p)) return 'wider';
  return '';
}

/** the scene a PR is, from its QA file at the head: its "id", or its testSet's query.s (#640's way); -> { id } or { why } */
export function sceneOf(qa, pr) {
  const f = `qa/experiments/${pr}.json`;
  if (!qa || qa.status === 'missing') return { why: `${f} is not in the PR's head, so the scene is not known` };
  if (qa.status !== 'ok' || !qa.json || typeof qa.json !== 'object') return { why: `${f} did not read as JSON` };
  const id = typeof qa.json.id === 'string' ? qa.json.id : undefined;
  const ts = qa.json.testSet && qa.json.testSet.query && typeof qa.json.testSet.query.s === 'string' ? qa.json.testSet.query.s : undefined;
  if (id && ts && id !== ts) return { why: `${f}: "id" ${id} and testSet.query.s ${ts} name two scenes` };
  const s = id || ts;
  if (!s) return { why: `${f} names no scene ("id" or testSet.query.s)` };
  if (!HOST_NAME.test(s)) return { why: `${f}: the scene ${JSON.stringify(s)} is not a scene name like 51-name` };
  return { id: s };
}

/** the newest box test-pr result on sha (qa/test-pr.sh: "**test-pr: <RESULT>** on `<sha>`" ... "<!-- pi -->"):
 *  PASS, or PASS (n flaky: ...) (qa/runner/flaky.mjs), is a yes -> { ok, why } */
export function testPrVerdict(comments, sha) {
  const runs = (Array.isArray(comments) ? comments : []).map(c => {
    const body = c && typeof c.body === 'string' ? c.body : '';
    const m = body.includes('<!-- pi -->') && /^\*\*test-pr: (.+?)\*\* on `([0-9a-f]{40})`/.exec(body);
    return m ? { result: m[1], sha: m[2] } : null;
  }).filter(Boolean);
  if (!SHA.test(String(sha || ''))) return { ok: false, why: 'no head commit to look for a test-pr result on' };
  const mine = runs.filter(r => r.sha === sha), last = mine[mine.length - 1];
  if (!last) {
    const other = runs[runs.length - 1];
    return { ok: false, why: `no test-pr result on the head ${sha.slice(0, 8)}${other ? ` (the newest is ${other.result} on ${other.sha.slice(0, 8)}, an older commit)` : ''}` };
  }
  if (!/^PASS(?: \(\d+ flaky: .+\))?$/.test(last.result)) return { ok: false, why: `test-pr ${last.result} on the head ${sha.slice(0, 8)}` };
  return { ok: true, why: `test-pr ${last.result} on ${sha.slice(0, 8)}` };
}

/** is the scene id in a set in set.json's form (the show set, the test set)? */
export const inShowForm = (set, id) => (set && Array.isArray(set.scenes) ? set.scenes : [])
  .some(s => s && (sceneKey(s) === `${HOST_PAGE}:s=${id}` || s.page === `${id}.html`));
/** is it in a named set (readNamedSets' { name, ids }; the file is { name, scenes: [{ s }] }, experiments/sets.mjs)? */
export const inNamedSet = (set, id) => !!(set && set.ids instanceof Set && set.ids.has(id));

/**
 * The decision, from what gather() read; pure, so the tests need no network. Each input is null when it did not
 * read, and every such null is a no.
 *   pr; mainCopy: { ok, why }; meta: { state, merged, draft, mergeable, labels: [names], head } (gh's pulls/<PR>);
 *   files: [{ status, path }]; qa: { status: 'ok'|'missing'|'bad', json }; headTree: Map path -> size (null: not a
 *   plain file: a symlink, a submodule) of the head commit; mainFiles: main's paths; set, testSet: main's set.json and test-set.json; named: readNamedSets' { ok, why, sets: [{ name, ids }] };
 *   comments: [{ body }]; hits: [{ path, by, where }] (a wider-list file named by a file not the scene's own)
 * -> { ok, pr, head, scene, sections: { <name>: { ok, lines: [] } }, reasons: [], confirm, assets }
 */
export function decide(x) {
  const S = Object.fromEntries(SECTIONS.map(k => [k, { ok: true, lines: [], nos: [] }]));
  const no = (k, line) => { S[k].ok = false; S[k].lines.push(line); S[k].nos.push(line); };
  const yes = (k, line) => S[k].lines.push(line);
  const pr = x.pr, meta = x.meta;
  const head = meta && SHA.test(String(meta.head || '')) ? meta.head : null;

  // check: this is main's copy of the check
  if (!x.mainCopy || !x.mainCopy.ok) no('check', x.mainCopy ? x.mainCopy.why : 'could not tell whether this is main\'s copy of the check');
  else yes('check', x.mainCopy.why);

  const scene = sceneOf(x.qa, pr);
  const id = scene.id;
  const tree = x.headTree instanceof Map ? x.headTree : null;
  if (!head) no('check', 'the PR did not read from GitHub (its head commit is not known)');
  if (head && !tree) no('check', `the head commit ${head.slice(0, 8)} did not read from git`);

  // files
  const files = Array.isArray(x.files) ? x.files : null;
  if (!files) no('files', 'the PR\'s list of files did not read');
  else if (!files.length) no('files', 'the PR changes no files');
  if (!id) no('files', scene.why);
  else if (tree && !tree.has(`experiments/${id}.mjs`)) no('files', `experiments/${id}.mjs, the scene's module, is not in the head commit`);
  const wider = [];
  if (files && id) {
    for (const f of files) {
      const kind = mergeOwnFile(f.path, id, pr);
      if (!kind) no('files', `${f.path}: not the scene's own`);
      else if (!OK_STATUS.has(f.status)) no('files', `${f.path}: ${f.status} (a scene PR adds or changes its own files; anything else goes to the user)`);
      else if (tree && !tree.has(f.path)) no('files', `${f.path}: not in the head commit`);
      else if (tree && tree.get(f.path) === null) no('files', `${f.path}: not a plain file (a symlink or a submodule)`);
      else if (kind === 'wider') wider.push(f.path);
    }
    // a new scene takes a number no other scene has on main (test-set.mjs numberTaken, the box's rule); a change to a
    // scene that is on main keeps its own number
    const mod = files.find(f => f.path === `experiments/${id}.mjs`);
    if (mod && mod.status === 'added') {
      const taken = numberTaken(id.slice(0, 2), x.mainFiles, files.filter(f => f.status === 'added').map(f => f.path));
      if (taken) no('files', `the number ${id.slice(0, 2)} is another scene's: ${taken}`);
    } else if (!mod && Array.isArray(x.mainFiles) && !x.mainFiles.includes(`experiments/${id}.mjs`)) no('files', `experiments/${id}.mjs is neither in the PR nor on main`);
    else if (!Array.isArray(x.mainFiles)) no('files', 'main\'s files did not read');
  }
  if (wider.length) {
    if (!Array.isArray(x.hits)) no('files', 'could not search the trees for files that name the wider list');
    else {
      for (const h of x.hits) no('files', `${h.path} is named by ${h.by} (${h.where}), which is not the scene's own: only the scene may use it`);
      if (!x.hits.length) yes('files', `the wider list (${wider.join(', ')}) is named by none but the scene's own files`);
    }
  }
  if (files && id && S.files.ok) yes('files', `${files.length} file${files.length === 1 ? '' : 's'}, all the scene's own`);

  // show
  for (const f of files || []) {
    if (f.path === 'experiments/set.json') no('show', 'the PR touches experiments/set.json (the show set)');
    if (f.path === 'experiments/test-set.json') no('show', 'the PR touches experiments/test-set.json (the test set)');
  }
  if (!x.set) no('show', 'main\'s experiments/set.json did not read');
  if (!x.testSet) no('show', 'main\'s experiments/test-set.json did not read');
  if (id) {
    if (x.set && inShowForm(x.set, id)) no('show', `${id} is in set.json (the show set)`);
    if (x.testSet && inShowForm(x.testSet, id)) no('show', `${id} is in test-set.json (the test set)`);
  }
  const named = x.named;
  // a named set's line holds yes or no and, on a no, the set's name: nothing of its content (the user, 27 Dec)
  if (!named || !named.ok) no('show', `named sets: no, ${named ? named.why : 'not read'}`);
  else if (id) {
    const inSets = named.sets.filter(set => inNamedSet(set, id));
    for (const set of inSets) no('show', `named sets: no, the scene is in the set ${set.name}`);
    if (!inSets.length) yes('show', 'named sets: yes, the scene is in none');
    if (S.show.ok) yes('show', `${id} is in neither set.json nor test-set.json, and neither file is touched`);
  }
  if (!id) no('show', 'the scene is not known, so its sets are not known');

  // box
  if (!Array.isArray(x.comments)) no('box', 'the PR\'s comments did not read');
  else if (head) {
    const t = testPrVerdict(x.comments, head);
    (t.ok ? yes : no)('box', t.why);
    const q = qaVerdict(x.comments, head);
    (q.ok ? yes : no)('box', q.why);
  }

  // sizes: every file of the scene under experiments/assets/ and tools/blender/ in the head commit (a change counts
  // the scene's whole total, not only what this PR touched), and any such file the PR touches
  const assets = [];
  if (tree && id) {
    const sized = new Set();
    for (const p of tree.keys()) if ((p.startsWith('experiments/assets/') || p.startsWith('tools/blender/')) && mergeOwnFile(p, id, pr)) sized.add(p);
    for (const f of files || []) if (OK_STATUS.has(f.status) && (f.path.startsWith('experiments/assets/') || f.path.startsWith('tools/blender/'))) sized.add(f.path);
    const r = sizeCheck([...sized].sort().map(p => ({ status: 'added', path: p })), new Map([...tree].filter(([, n]) => n !== null)));
    for (const why of r.reasons) no('sizes', why);
    if (r.ok && !r.rows.length) yes('sizes', 'the scene has no files in experiments/assets/ or tools/blender/');
    else if (r.ok) {
      const big = r.rows.reduce((a, b) => (b.size > (a ? a.size : -1) ? b : a), null);
      yes('sizes', `${mb(r.total)} MB of ${mb(SIZE.SCENE)} MB in ${r.rows.length} file${r.rows.length === 1 ? '' : 's'}${big ? `; largest ${big.path} ${mb(big.size)} MB of ${mb(SIZE.FILE)}` : ''}`);
    }
    for (const row of r.rows) if (/\.json$/.test(row.path) && row.path.startsWith(`experiments/assets/`)) assets.push(row.path);
  } else no('sizes', 'the sizes could not be read (the scene or its head commit is not known)');

  // hold
  if (!meta) no('hold', 'the PR did not read from GitHub');
  else {
    if (!Array.isArray(meta.labels)) no('hold', 'the PR\'s labels did not read');
    else if (meta.labels.includes('hold')) no('hold', 'the PR has the label hold');
    if (meta.merged) no('hold', 'the PR is merged already, not open');
    else if (meta.state !== 'open') no('hold', `the PR is ${meta.state || 'in no known state'}, not open`);
    else {
      if (meta.draft) no('hold', 'the PR is a draft');
      if (meta.mergeable === false) no('hold', 'GitHub says it does not merge cleanly (a conflict)');
      else if (meta.mergeable !== true) no('hold', 'GitHub has not worked out yet whether it merges; ask again in a minute');
    }
    if (S.hold.ok) yes('hold', 'no hold; open, not a draft, merges cleanly');
  }

  const reasons = SECTIONS.flatMap(k => S[k].nos.map(l => `${k}: ${l}`));
  return { ok: !reasons.length, pr, head, scene: id || null, sections: S, reasons, confirm: CONFIRM, assets };
}

/** the result in words: the verdict, a line per section, the three for the head, and the commit to merge pinned to */
export function format(d) {
  const L = [`scene-merge-check #${d.pr} at ${d.head ? d.head.slice(0, 12) : '?'}  scene ${d.scene || '?'}`, d.ok ? 'YES' : 'NO'];
  for (const k of SECTIONS) {
    const s = d.sections[k];
    if (!s.lines.length) continue;
    L.push(`- ${k}: ${s.ok ? 'ok' : 'NO'}`);
    for (const l of s.lines) L.push(`    ${l}`);
  }
  L.push('For the head to confirm in the PR (not checked here):');
  for (const c of d.confirm) L.push(`  - ${c}`);
  if (d.assets.length) L.push(`  (the scene's asset notes: ${d.assets.join(', ')})`);
  L.push(d.ok ? `Merge pinned to: ${d.head}` : 'Not to be merged by the head: the user decides.');
  return L.join('\n');
}

/**
 * The named sets in dir, read only (the user, 27 Dec: on the show machine this is the one script that may read the
 * stage's sets folder, given only through CONDUCTOR_SETS or --sets). Every *.json there must read as JSON, or the
 * answer is no. Only each set's name (its file name, as the stage saves <name>.json) and the scene ids it lists are
 * kept; a set's content, the folder's path and its list of files are never printed (decide() prints a set's name on
 * a no, nothing else). -> { ok, why, sets: [{ name, ids: Set }] }
 */
export function readNamedSets(dir) {
  if (!dir) return { ok: false, why: 'no folder set (--sets <dir> or CONDUCTOR_SETS)' };
  let names;
  try { names = fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort(); } catch { return { ok: false, why: 'the folder did not read' }; }
  const sets = [];
  for (const n of names) {
    const name = n.slice(0, -'.json'.length);
    let set;
    try { set = JSON.parse(fs.readFileSync(path.join(dir, n), { encoding: 'utf8', flag: 'r' })); } catch { return { ok: false, why: `the set ${name} did not read` }; }
    if (!set || typeof set !== 'object' || !Array.isArray(set.scenes)) return { ok: false, why: `the set ${name} did not read (no list of scenes)` };
    sets.push({ name, ids: new Set(set.scenes.map(e => e && e.s).filter(v => typeof v === 'string')) });
  }
  return { ok: true, why: 'read', sets };
}

/** git ls-tree -r -l -z output -> Map path -> size; null for anything not a plain file (a symlink, 120000, or a
 *  submodule), as test-set.mjs gitSizes leaves those out, so a size of one does not read */
export function parseTree(out) {
  const m = new Map();
  for (const rec of String(out).split('\0')) {
    const r = /^\d+ (\w+) [0-9a-f]+ +(\d+|-)\t(.+)$/s.exec(rec);
    if (r) m.set(r[3], r[1] === 'blob' && /^100(?:644|755)$/.test(rec.slice(0, 6)) && r[2] !== '-' ? Number(r[2]) : null);
  }
  return m;
}

const lines = s => String(s).split('\n').filter(l => l.trim());

/**
 * Read what decide() needs. run(cmd, args) -> { status, stdout }: spawnSync in the CLI, a fake in the tests.
 * Only gh api GETs and git reads (fetch, hash-object, rev-parse, cat-file, ls-tree, show, grep), so it never writes.
 */
export function gather(pr, { run, repo, root, setsDir, readSets = readNamedSets }) {
  const git = (...a) => run('git', ['-C', root, ...a]);
  const gh = (...a) => run('gh', ['api', ...a]);
  const x = { pr };

  // main's copy: this file and test-set.mjs as origin/main has them
  const fetched = git('fetch', '-q', 'origin', 'main');
  if (fetched.status !== 0) x.mainCopy = { ok: false, why: 'origin/main did not fetch, so this copy cannot be compared with it' };
  else {
    const diff = [];
    for (const p of ['qa/runner/scene-merge-check.mjs', 'qa/runner/test-set.mjs']) {
      const here = git('hash-object', '--', p), main = git('rev-parse', '-q', '--verify', `origin/main:${p}`);
      if (here.status !== 0 || main.status !== 0 || here.stdout.trim() !== main.stdout.trim()) diff.push(p);
    }
    x.mainCopy = diff.length ? { ok: false, why: `not main's copy of the check: ${diff.join(', ')} differ from origin/main's (run it from main, up to date)` } : { ok: true, why: 'main\'s copy of the check (the same blobs as origin/main)' };
  }

  const p = gh(`repos/${repo}/pulls/${pr}`);
  try {
    const j = JSON.parse(p.status === 0 ? p.stdout : '');
    x.meta = { state: j.state, merged: !!j.merged, draft: !!j.draft, mergeable: j.mergeable, labels: Array.isArray(j.labels) ? j.labels.map(l => l && l.name) : null, head: j.head && j.head.sha };
  } catch { x.meta = null; }

  const f = gh('--paginate', `repos/${repo}/pulls/${pr}/files?per_page=100`, '--jq', '.[] | [.status, .filename] | @tsv');
  x.files = f.status === 0 ? lines(f.stdout).map(l => { const [status, ...q] = l.split('\t'); return { status, path: q.join('\t') }; }) : null;

  const c = gh('--paginate', `repos/${repo}/issues/${pr}/comments?per_page=100`, '--jq', '.[] | {body} | tojson');
  try { x.comments = c.status === 0 ? lines(c.stdout).map(l => JSON.parse(l)) : null; } catch { x.comments = null; }

  const head = x.meta && SHA.test(String(x.meta.head || '')) ? x.meta.head : null;
  x.headTree = null;
  x.qa = null;
  if (head) {
    if (git('cat-file', '-e', `${head}^{commit}`).status !== 0) git('fetch', '-q', 'origin', `+pull/${pr}/head:refs/remotes/origin/pr/${pr}`);
    if (git('cat-file', '-e', `${head}^{commit}`).status === 0) {
      const t = git('ls-tree', '-r', '-l', '-z', head);
      if (t.status === 0) x.headTree = parseTree(t.stdout);
      const qaPath = `qa/experiments/${pr}.json`;
      if (x.headTree && !x.headTree.has(qaPath)) x.qa = { status: 'missing' };
      else if (x.headTree) {
        const s = git('show', `${head}:${qaPath}`);
        try { x.qa = s.status === 0 ? { status: 'ok', json: JSON.parse(s.stdout) } : { status: 'bad' }; } catch { x.qa = { status: 'bad' }; }
      }
    }
  }

  const mt = git('ls-tree', '-r', '--name-only', '-z', 'origin/main');
  x.mainFiles = mt.status === 0 ? mt.stdout.split('\0').filter(Boolean) : null;

  const show = p2 => { const s = git('show', `origin/main:${p2}`); try { return s.status === 0 ? JSON.parse(s.stdout) : null; } catch { return null; } };
  x.set = show('experiments/set.json');
  x.testSet = show('experiments/test-set.json');
  x.named = readSets(setsDir);

  // the wider list: who names those files, in main's tree and the head's (any file outside the scene's own is a no)
  const scene = sceneOf(x.qa, pr);
  x.hits = [];
  if (scene.id && x.files) {
    for (const fp of x.files.map(f2 => f2.path).filter(q => mergeOwnFile(q, scene.id, pr) === 'wider')) {
      const needle = path.posix.basename(fp);
      for (const [rev, where] of [['origin/main', 'main'], [head, 'the PR\'s head']]) {
        if (!rev) { x.hits = null; break; }
        const g = git('grep', '-l', '-F', '-e', needle, rev, '--', 'experiments', 'qa', 'tools');
        if (g.status === 1) continue;   // no file names it
        if (g.status !== 0) { x.hits = null; break; }
        for (const l of lines(g.stdout)) {
          const by = l.slice(rev.length + 1);
          if (by !== fp && !mergeOwnFile(by, scene.id, pr)) x.hits.push({ path: fp, by, where });
        }
      }
      if (x.hits === null) break;
    }
  }
  return x;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const pr = a.find(v => /^\d+$/.test(v) && a[a.indexOf(v) - 1] !== '--sets');
  if (!pr || (a.includes('--sets') && !opt('--sets'))) {
    console.error('usage: node qa/runner/scene-merge-check.mjs <PR> [--sets <dir>] [--json]   (named sets: --sets or CONDUCTOR_SETS)');
    process.exit(2);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 << 20 }); return { status: r.status, stdout: r.stdout || '' }; };
  const x = gather(Number(pr), { run, repo: process.env.TEST_SET_REPO || 'borboss366/cellular-viz', root, setsDir: opt('--sets') || process.env.CONDUCTOR_SETS || '' });
  const d = decide(x);
  console.log(a.includes('--json') ? JSON.stringify(d, null, 2) : format(d));
  process.exit(d.ok ? 0 : 1);
}
