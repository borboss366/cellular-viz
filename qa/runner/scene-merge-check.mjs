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
//   show   set.json and test-set.json untouched; no scene of the scene's number NN in either, nor in a named set
//   box    the box's newest test-pr comment on the full head sha says PASS, and its newest qa-ready comment on the head
//          says PASS with no flash notice. A box comment: by the repo's owner account, its first line in the box's exact
//          form, and its last line <!-- pi -->. The box and the sessions post under the same account, so the login alone
//          cannot tell them apart: it only shuts out other accounts; the marker and the exact form do the rest
//   sizes  6 MB a file, 12 MB a scene (test-set.mjs sizeCheck, the box's own check), on the scene after the merge:
//          the PR's files at the head's sizes, the scene's other files at origin/main's (git ls-tree -l of each)
//   hold   no `hold` label; the PR open, into main, not a draft, merging cleanly, and its head the same at the end of
//          the read as at the start, with GitHub's file count equal to the list read
// Anything it cannot read is a no. It does not judge the reviews, the stills or a pack's licence: it lists those
// for the head to confirm in the PR.
//
// Main's copy, never the PR's: the PR is read only as data, through gh api and git objects (fetch, ls-tree, show,
// grep on a commit). Nothing of it is checked out, imported or run. And this file and the runner modules it imports
// (MAIN_COPY: test-set.mjs, experiment.mjs and its imports) must be the same blobs as origin/main's, or the answer is no. It only reads GitHub: GET calls, no label, comment or merge.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validate as validateExperiment, expand as expandExperiment } from './experiment.mjs';
import { sceneOwnFile, sceneKey, sizeCheck, numberTaken, PLAIN, SIZE, HOST_NAME, HOST_PAGE, mb } from './test-set.mjs';

export const SECTIONS = ['check', 'files', 'show', 'box', 'sizes', 'hold'];
export const CONFIRM = [
  'the three reviews are done, and the user has decided any findings of the third',
  'the user approved the look, and the PR shows stills of the scene beside it',
  'anything made with a bought or downloaded pack has a note in its .json naming the pack and what its licence allows',
];
const SHA = /^[0-9a-f]{40}$/;
const OK_STATUS = new Set(['added', 'modified']);
// GitHub lists at most 3000 files of a pull request; a PR at the cap may have more than the list shows
export const MAX_FILES = 3000;
// the check and its tests hold scene-like names as examples and fixtures, read as text only: they never load a
// scene's file, and a PR that changes them is not a scene PR, so they are left out of the wider-list search
const SELF = ['qa/runner/scene-merge-check.mjs', 'qa/runner/test/scene-merge-check.test.mjs'];
// the code the check runs, each compared with origin/main's: itself, and what it imports from the repo
export const MAIN_COPY = ['qa/runner/scene-merge-check.mjs', 'qa/runner/test-set.mjs', 'qa/runner/experiment.mjs', 'qa/runner/probes.mjs', 'qa/runner/gpu.mjs', 'qa/runner/audio.mjs'];
const NAME_PART = '[a-z0-9][a-z0-9-]*';
const clean = p => typeof p === 'string' && !p.split('/').some(x => x === '' || x === '.' || x.includes('..'));

/**
 * Is path one of the scene's own files, for the merge check? id: the scene (NN-name), pr: the PR's number.
 * -> 'box' (the box's own list, test-set.mjs sceneOwnFile, or the scene files below), 'wider' (the merge check's
 *    wider list only, the user's answer (a) of 27 Dec), or '' (not the scene's). The experiments/ files are tied to
 *    the scene's name, the others to its number NN; a scene of the same number in a set is a no under "show":
 *      experiments/<id>.html|mjs|js|json, experiments/<id>-<part>.<same>   its modules, flat
 *      experiments/stills/<id>.jpg                         its still
 *      qa/experiments/<PR>.json                            its QA file
 *      qa/runner/test/<tag>[-<part>].test.mjs              its tests; tag: letters and dashes ending in NN
 *      + sceneOwnFile: experiments/assets/NN/<file>, docs/scenes/<id>.md, tools/blender/NN-*.py,
 *        tools/blender/NN-name/<file>
 *    wider:
 *      tools/blender/NN-<part>.mjs                         a Blender helper in node, flat
 *      qa/runner/test/fixtures/<tag>-<part>.json           a test's data, flat
 */
export function mergeOwnFile(p, id, pr) {
  if (!HOST_NAME.test(String(id || '')) || !clean(p)) return '';
  const nn = id.slice(0, 2), tag = `[a-z][a-z-]*${nn}`;
  if (new RegExp(`^experiments/${id}(?:-${NAME_PART})?\\.(?:html|mjs|js|json)$`).test(p)) return 'box';
  if (p === `experiments/stills/${id}.jpg` || p === `qa/experiments/${pr}.json`) return 'box';
  if (new RegExp(`^qa/runner/test/${tag}(?:-${NAME_PART})?\\.test\\.mjs$`).test(p)) return 'box';
  if (sceneOwnFile(p, id)) return 'box';
  if (new RegExp(`^tools/blender/${nn}-${NAME_PART}\\.mjs$`).test(p)) return 'wider';
  if (new RegExp(`^qa/runner/test/fixtures/${tag}-${NAME_PART}\\.json$`).test(p)) return 'wider';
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
  // what qa-ready opens: experiment.mjs (main's copy) validates the file and expands its runs (variants x sweep x
  // resolutions; the shared passes reuse the default URL and named variants), and exp-run.mjs opens <page>.html with
  // each run's params. The box's PASS is this scene's only when every one of those opens it: page "scene" with s the
  // scene in the file's params and in every run, or the scene's own page (review 2 and 3 of #658)
  let exp = null, opens = null;
  try {
    const v = validateExperiment(qa.json);
    if (v.errors.length) opens = `${f} does not validate (${v.errors.slice(0, 2).join('; ')}${v.errors.length > 2 ? '; ...' : ''})`;
    else exp = v.exp;
  } catch { opens = `${f} does not validate`; }
  if (exp) {
    let runs = [];
    try { runs = expandExperiment(exp); } catch { opens = `${f}: its runs do not expand`; }
    if (!opens && exp.page === 'scene') {
      if (exp.params.s !== s) opens = `${f}: "page" is the scene host, but params.s is ${JSON.stringify(exp.params.s)}, not ${s}: qa-ready would test another scene`;
      else {
        // two ways a run's scene is set, both checked: the expanded runs (variants x sweep, what the measured runs
        // open), and each variant as it is, file params then its own (what the shared passes and the swipe open:
        // shared.mjs sharedPasses and exp-run.mjs merge { ...exp.params, ...v.params } without the sweep; a sweep of
        // s can hide a variant's own s from expand(); review 4 of #658)
        const r = runs.find(x => x.params.s !== s);
        const v = exp.variants.find(x => ({ ...exp.params, ...(x.params || {}) }).s !== s);
        if (r) opens = `${f}: the run ${r.label} opens s=${JSON.stringify(r.params.s)}, not ${s} (a variant or the sweep sets s)`;
        else if (v) opens = `${f}: the variant ${JSON.stringify(v.name)} sets s to ${JSON.stringify(({ ...exp.params, ...(v.params || {}) }).s)}, not ${s} (its shared pass and swipe open that, whatever the sweep does)`;
      }
    } else if (!opens && exp.page !== s) opens = `${f}: "page" is ${JSON.stringify(exp.page)}, neither "scene" (with params.s ${s}) nor the scene's own page ${s}`;
  }
  return opens ? { id: s, qaWhy: opens } : { id: s, page: exp.page };
}

/**
 * The box's own comments, oldest first: by the owner account, the last non-empty line exactly <!-- pi --> (qa/test-pr.sh
 * and qa/runner/pr-comment.mjs end every comment so). comments: [{ body, login, at }]; owner: the repo's owner login.
 * The sessions post under the same account, so the login cannot tell the box from a session; it shuts out every
 * other account, and the exact first lines below (and the qa-ready marker) are what a session's review or answer
 * never has.
 */
export function boxComments(comments, owner) {
  return (Array.isArray(comments) ? comments : [])
    .filter(c => c && typeof c.body === 'string' && typeof owner === 'string' && owner && c.login === owner)
    .filter(c => { const l = c.body.split('\n').map(x => x.trim()).filter(Boolean); return l[l.length - 1] === '<!-- pi -->'; })
    .map((c, i) => ({ ...c, i })).sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')) || a.i - b.i);
}
const firstLine = body => body.split('\n')[0];
const TEST_PR = /^\*\*test-pr: ([^*\n]+)\*\* on `([0-9a-f]{40})`$/;
const QA_READY = /^\*\*qa-ready: (PASS|FAIL)\*\* viz-(\d+)-(\d+) on `([0-9a-f]{7})`(?:: [^\n]*)?$/;

/** the newest box test-pr result on the full head sha (qa/test-pr.sh:342): PASS or PASS (n flaky: ...) is a yes */
export function testPrVerdict(comments, sha, owner) {
  if (!SHA.test(String(sha || ''))) return { ok: false, why: 'no head commit to look for a test-pr result on' };
  const runs = boxComments(comments, owner).map(c => TEST_PR.exec(firstLine(c.body))).filter(Boolean).map(m => ({ result: m[1], sha: m[2] }));
  const mine = runs.filter(r => r.sha === sha), last = mine[mine.length - 1];
  if (!last) {
    const other = runs[runs.length - 1];
    return { ok: false, why: `no test-pr result of the box on the head ${sha.slice(0, 8)}${other ? ` (the newest is ${other.result} on ${other.sha.slice(0, 8)}, another commit)` : ''}` };
  }
  if (!/^PASS(?: \(\d+ flaky: [^)]+\))?$/.test(last.result)) return { ok: false, why: `test-pr ${last.result} on the head ${sha.slice(0, 8)}` };
  return { ok: true, why: `test-pr ${last.result} on ${sha.slice(0, 8)}` };
}

/**
 * The newest box qa-ready result on the head (qa/runner/pr-comment.mjs: "**qa-ready: PASS** viz-<PR>-<k> on `<7>`: ...",
 * and its marker <!-- qa-ready viz-<PR>-<k> -->). The box writes 7 characters of the commit; they must be the head's.
 * PASS with no flash notice in any form ("Flash notice", any case, bold or not) is a yes. Stricter than
 * test-set.mjs qaVerdict, which the box's own merge keeps as it is.
 */
export function qaReadyVerdict(comments, sha, pr, owner) {
  if (!SHA.test(String(sha || ''))) return { ok: false, why: 'no head commit to look for a qa-ready result on' };
  const short = sha.slice(0, 7);
  const runs = boxComments(comments, owner).map(c => {
    const m = QA_READY.exec(firstLine(c.body));
    return m && Number(m[2]) === Number(pr) && c.body.includes(`<!-- qa-ready viz-${m[2]}-${m[3]} -->`) ? { result: m[1], short: m[4], body: c.body } : null;
  }).filter(Boolean);
  const mine = runs.filter(r => r.short === short), last = mine[mine.length - 1];
  if (!last) return { ok: false, why: `no qa-ready result of the box on ${short} yet` };
  if (last.result !== 'PASS') return { ok: false, why: `the qa-ready run on ${short} failed` };
  if (/flash\s*notice/i.test(last.body)) {
    const m = last.body.match(/flash\s*notice\**:?\**\s*(.+?)\.(?: |$)/im);   // "60.1 % of a window [g1]. General ..."
    return { ok: false, why: `flash notice on ${short} (${m ? m[1].trim() : 'see the result'}): the user looks before it merges` };
  }
  return { ok: true, why: `qa-ready PASS on ${short}, no flash notice` };
}

/** the scenes of number nn in a set in set.json's form (the show set, the test set) -> { ids, bad } (bad: entries that
 *  name no scene: not an object, no page, or the scene host without a query.s; review 2 of #658), or null with no list */
export function numberInShowForm(set, nn) {
  if (!set || !Array.isArray(set.scenes)) return null;
  const ids = [];
  let bad = 0;
  for (const s of set.scenes) {
    const k = s && typeof s === 'object' ? sceneKey(s) : undefined;
    if (typeof k !== 'string' || !k || k === HOST_PAGE) { bad++; continue; }
    const id = k.startsWith(`${HOST_PAGE}:s=`) ? k.slice(HOST_PAGE.length + 3) : k.replace(/\.html$/, '');
    if (!id) { bad++; continue; }   // an empty query.s, or a page of ".html" (review 3 of #658)
    if (id.startsWith(`${nn}-`)) ids.push(id);
  }
  return { ids, bad };
}
/** is a scene of number nn in a named set (readNamedSets' { name, ids })? */
export const numberInNamedSet = (set, nn) => !!(set && set.ids instanceof Set && [...set.ids].some(s => s.startsWith(`${nn}-`)));

/**
 * The decision, from what gather() read; pure, so the tests need no network. Each input is null when it did not
 * read, and every such null is a no.
 *   pr; owner: the repo's owner login; mainCopy: { ok, why };
 *   meta: { state, merged, draft, mergeable, labels: [names], head, base, changedFiles } (gh's pulls/<PR>);
 *   metaAfter: the same, read again at the end; pullHead: what pull/<PR>/head fetched to;
 *   files: [{ status, path, previous }]; qa: { status: 'ok'|'missing'|'bad', json }; headTree: Map path -> size (null:
 *   not a plain file: a symlink, a submodule) of the head commit; mainTree: Map path -> size of origin/main (as headTree); set, testSet: main's
 *   set.json and test-set.json; named: readNamedSets' { ok, why, sets: [{ name, ids }] };
 *   comments: [{ body, login, at }]; hits: [{ path, by, where }] (a wider-list file named by a file not the scene's own)
 * -> { ok, pr, head, scene, sections: { <name>: { ok, lines: [] } }, reasons: [], confirm, assets }
 */
export function decide(x) {
  const S = Object.fromEntries(SECTIONS.map(k => [k, { ok: true, lines: [], nos: [] }]));
  const no = (k, line) => { S[k].ok = false; S[k].lines.push(line); S[k].nos.push(line); };
  const yes = (k, line) => S[k].lines.push(line);
  const pr = x.pr, meta = x.meta;
  const head = meta && SHA.test(String(meta.head || '')) ? meta.head : null;

  // check: this is main's copy of the check, and the PR stood still while it was read
  if (!x.mainCopy || !x.mainCopy.ok) no('check', x.mainCopy ? x.mainCopy.why : 'could not tell whether this is main\'s copy of the check');
  else yes('check', x.mainCopy.why);

  const scene = sceneOf(x.qa, pr);
  const id = scene.id, nn = id ? id.slice(0, 2) : null;
  const tree = x.headTree instanceof Map ? x.headTree : null;
  if (!head) no('check', 'the PR did not read from GitHub (its head commit is not known)');
  else {
    // the PR read again at the end: any change while it was read (a push, a hold, a draft, the base, the files) is a no
    const after = x.metaAfter;
    if (!after) no('check', 'the PR did not read again at the end, so a change while it was read cannot be ruled out: ask again');
    else {
      if (after.head !== head) no('check', `the PR's head moved while it was read (${head.slice(0, 8)} at the start, ${SHA.test(String(after.head || '')) ? after.head.slice(0, 8) : 'unknown'} at the end): ask again`);
      const was = k => JSON.stringify(k === 'labels' && Array.isArray(meta.labels) ? [...meta.labels].sort() : meta[k]);
      const now = k => JSON.stringify(k === 'labels' && Array.isArray(after.labels) ? [...after.labels].sort() : after[k]);
      for (const k of ['state', 'merged', 'draft', 'base', 'labels', 'changedFiles']) if (was(k) !== now(k)) no('check', `the PR's ${k} changed while it was read (${was(k)} at the start, ${now(k)} at the end): ask again`);
    }
    if (x.pullHead !== head) no('check', `pull/${pr}/head fetched ${SHA.test(String(x.pullHead || '')) ? x.pullHead.slice(0, 8) : 'nothing'}, not the head ${head.slice(0, 8)}: ask again in a minute`);
    if (!tree) no('check', `the head commit ${head.slice(0, 8)} did not read from git`);
  }

  // files
  const files = Array.isArray(x.files) ? x.files : null;
  const mainFiles = x.mainTree instanceof Map ? [...x.mainTree.keys()] : null;
  if (!files) no('files', 'the PR\'s list of files did not read');
  else {
    if (!files.length) no('files', 'the PR changes no files');
    const want = meta && Number.isSafeInteger(meta.changedFiles) ? meta.changedFiles : null;
    if (want === null) no('files', 'GitHub\'s count of the PR\'s files did not read');
    else if (want >= MAX_FILES) no('files', `the PR changes ${want} files, at GitHub's list limit of ${MAX_FILES}: the list may be cut`);
    else if (want !== files.length) no('files', `GitHub counts ${want} files, the list read holds ${files.length}: ask again`);
  }
  if (!id) no('files', scene.why);
  else if (tree && !tree.has(`experiments/${id}.mjs`)) no('files', `experiments/${id}.mjs, the scene's module, is not in the head commit`);
  const wider = [];
  if (files && id) {
    for (const f of files) {
      const kind = mergeOwnFile(f.path, id, pr);
      if (!kind) no('files', `${f.path}: not the scene's own`);
      else if (!OK_STATUS.has(f.status)) no('files', `${f.path}: ${f.status}${f.previous ? ` from ${f.previous}` : ''} (a scene PR adds or changes its own files; anything else goes to the user)`);
      else if (tree && !tree.has(f.path)) no('files', `${f.path}: not in the head commit`);
      else if (tree && tree.get(f.path) === null) no('files', `${f.path}: not a plain file (a symlink or a submodule)`);
      else if (kind === 'wider') wider.push(f.path);
      if (f.previous && !mergeOwnFile(f.previous, id, pr)) no('files', `${f.previous} (renamed to ${f.path}): not the scene's own`);
    }
    // a new scene takes a number no other scene has on main (test-set.mjs numberTaken, the box's rule); a change to a
    // scene that is on main keeps its own number
    const mod = files.find(f => f.path === `experiments/${id}.mjs`);
    if (!mainFiles) no('files', 'main\'s files did not read');
    else if (mod && mod.status === 'added') {
      const taken = numberTaken(nn, mainFiles);   // every file of main's counts, as for the box
      if (taken) no('files', `the number ${nn} is another scene's: ${taken}`);
    } else if (!mod && !mainFiles.includes(`experiments/${id}.mjs`)) no('files', `experiments/${id}.mjs is neither in the PR nor on main`);
  }
  if (wider.length) {
    if (!Array.isArray(x.hits)) no('files', 'could not search the trees for files that name the wider list');
    else {
      for (const h of x.hits) no('files', `${h.path} is named by ${h.by} (${h.where}), which is not the scene's own: only the scene may use it`);
      if (!x.hits.length) yes('files', `the wider list (${wider.join(', ')}) is named by none but the scene's own files`);
    }
  }
  if (files && id && S.files.ok) yes('files', `${files.length} file${files.length === 1 ? '' : 's'}, all the scene's own`);

  // show: no scene of this number in a set (a scene's other modules share its number, so a set holding any NN-*
  // stops a change to them all)
  for (const f of files || []) {
    for (const p of [f.path, f.previous].filter(Boolean)) {
      if (p === 'experiments/set.json') no('show', 'the PR touches experiments/set.json (the show set)');
      if (p === 'experiments/test-set.json') no('show', 'the PR touches experiments/test-set.json (the test set)');
    }
  }
  const showIn = nn && x.set ? numberInShowForm(x.set, nn) : null, testIn = nn && x.testSet ? numberInShowForm(x.testSet, nn) : null;
  if (!x.set) no('show', 'main\'s experiments/set.json did not read');
  else if (!Array.isArray(x.set.scenes)) no('show', 'main\'s experiments/set.json has no list of scenes');
  if (!x.testSet) no('show', 'main\'s experiments/test-set.json did not read');
  else if (!Array.isArray(x.testSet.scenes)) no('show', 'main\'s experiments/test-set.json has no list of scenes');
  for (const [r, f] of [[showIn, 'set.json'], [testIn, 'test-set.json']]) if (r && r.bad) no('show', `main's experiments/${f} has ${r.bad === 1 ? '1 entry that names' : `${r.bad} entries that name`} no scene`);
  if (showIn && showIn.ids.length) no('show', `the number ${nn} is in set.json (the show set): ${showIn.ids.join(', ')}`);
  if (testIn && testIn.ids.length) no('show', `the number ${nn} is in test-set.json (the test set): ${testIn.ids.join(', ')}`);
  const named = x.named;
  // a named set's line holds yes or no and, on a no, the set's name: nothing of its content (the user, 27 Dec)
  if (!named || !named.ok) no('show', `named sets: no, ${named ? named.why : 'not read'}`);
  else if (nn) {
    const inSets = named.sets.filter(set => numberInNamedSet(set, nn));
    for (const set of inSets) no('show', `named sets: no, the scene's number is in the set ${set.name}`);
    if (!inSets.length) yes('show', 'named sets: yes, the scene\'s number is in none');
  }
  if (!id) no('show', 'the scene is not known, so its sets are not known');
  else if (S.show.ok) yes('show', `no scene of number ${nn} is in set.json or test-set.json, and neither file is touched`);

  // box: the QA file must make qa-ready test this scene, or its PASS is another scene's
  if (scene.qaWhy) no('box', scene.qaWhy);
  else if (scene.page && scene.page !== 'scene' && tree && !tree.has(`experiments/${scene.page}.html`)) no('box', `the QA file opens experiments/${scene.page}.html, which is not in the head commit`);
  if (!Array.isArray(x.comments)) no('box', 'the PR\'s comments did not read');
  else if (head) {
    const t = testPrVerdict(x.comments, head, x.owner);
    (t.ok ? yes : no)('box', t.why);
    const q = qaReadyVerdict(x.comments, head, pr, x.owner);
    (q.ok ? yes : no)('box', q.why);
  }

  // sizes: test-set.mjs sizeCheck on the scene after the merge: the PR's files (all but removed) at the head's sizes,
  // and every other file of the scene's number under experiments/assets/NN/ and tools/blender/NN-* at origin/main's,
  // at any depth and of any type (a change counts the scene's whole total, not only what this PR touched)
  const assets = [];
  const mainTree = x.mainTree instanceof Map ? x.mainTree : null;
  if (tree && id && files && mainTree) {
    // the scene after the merge: the PR's own files at the head's sizes, and every other file of its number at
    // origin/main's (a file the PR does not touch is main's after the merge, whatever the head's copy says; review 3 of
    // #658), a symlink or submodule there unread
    const mine = new Set(files.map(f => f.path));
    const of = p => p.startsWith(`experiments/assets/${nn}/`) || p.startsWith(`tools/blender/${nn}-`);
    const others = [...mainTree.keys()].filter(p => of(p) && !mine.has(p)).sort();
    const sizes = new Map();
    for (const f of files) if (tree.get(f.path) !== null && tree.has(f.path)) sizes.set(f.path, tree.get(f.path));
    for (const p of others) if (mainTree.get(p) !== null) sizes.set(p, mainTree.get(p));
    const r = sizeCheck(files, sizes, others);
    for (const why of r.reasons) no('sizes', why);
    // sizeCheck holds only the PR's own files to SIZE.FILE (the box's rule); the head's rule is every baked file of the
    // scene, so a kept file over it is a no here too
    for (const row of r.rows) if (row.kept && Number.isSafeInteger(row.size) && row.size > SIZE.FILE) no('sizes', `${row.path}: ${mb(row.size)} MB (${row.size} bytes), over the ${mb(SIZE.FILE)} MB a file (a file of the scene this PR does not touch): the user decides`);
    if (S.sizes.ok && !r.rows.length) yes('sizes', 'the scene has no files in experiments/assets/ or tools/blender/');
    else if (S.sizes.ok) {
      const big = r.rows.reduce((a, b) => (b.size > (a ? a.size : -1) ? b : a), null);
      // a PR with files of more than one number (files already says no): each number against its own 12 MB (#651)
      const per = r.scenes.length > 1 ? r.scenes.map(g => `${g.nn === null ? 'no number' : `scene ${g.nn}`} ${mb(g.total)} MB`).join(', ') + ` (each of ${mb(SIZE.SCENE)} MB)` : `${mb(r.total)} MB of ${mb(SIZE.SCENE)} MB`;
      yes('sizes', `${per} in ${r.rows.length} file${r.rows.length === 1 ? '' : 's'}${big ? `; largest ${big.path} ${mb(big.size)} MB of ${mb(SIZE.FILE)}` : ''}`);
    }
    for (const row of r.rows) if (/\.json$/.test(row.path) && row.path.startsWith(`experiments/assets/`)) assets.push(row.path);
  } else no('sizes', 'the sizes could not be read (the scene, its files, its head commit or main\'s files are not known)');

  // hold
  if (!meta) no('hold', 'the PR did not read from GitHub');
  else {
    if (!Array.isArray(meta.labels)) no('hold', 'the PR\'s labels did not read');
    else if (meta.labels.includes('hold')) no('hold', 'the PR has the label hold');
    if (meta.base !== 'main') no('hold', `the PR goes into ${meta.base ? JSON.stringify(meta.base) : 'an unknown branch'}, not main`);
    if (meta.merged) no('hold', 'the PR is merged already, not open');
    else if (meta.state !== 'open') no('hold', `the PR is ${meta.state || 'in no known state'}, not open`);
    else {
      if (meta.draft) no('hold', 'the PR is a draft');
      if (meta.mergeable === false) no('hold', 'GitHub says it does not merge cleanly (a conflict)');
      else if (meta.mergeable !== true) no('hold', 'GitHub has not worked out yet whether it merges; ask again in a minute');
    }
    if (S.hold.ok) yes('hold', 'no hold; open into main, not a draft, merges cleanly');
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
 * stage's sets folder, given only through CONDUCTOR_SETS or --sets). Every *.json there (any case) must read as JSON,
 * with a list of scenes each naming its scene, or the answer is no. Only each set's name (its file name, as the stage saves <name>.json) and the scene ids it lists are
 * kept; a set's content, the folder's path and its list of files are never printed (decide() prints a set's name on
 * a no, nothing else). -> { ok, why, sets: [{ name, ids: Set }] }
 */
export function readNamedSets(dir) {
  if (!dir) return { ok: false, why: 'no folder set (--sets <dir> or CONDUCTOR_SETS)' };
  let names;
  try { names = fs.readdirSync(dir).filter(n => /\.json$/i.test(n)).sort(); } catch { return { ok: false, why: 'the folder did not read' }; }
  const sets = [];
  for (const n of names) {
    const name = n.replace(/\.json$/i, '');
    let set;
    try { set = JSON.parse(fs.readFileSync(path.join(dir, n), { encoding: 'utf8', flag: 'r' })); } catch { return { ok: false, why: `the set ${name} did not read` }; }
    if (!set || typeof set !== 'object' || !Array.isArray(set.scenes)) return { ok: false, why: `the set ${name} did not read (no list of scenes)` };
    // every entry names its scene ({ "s": "NN-name", ... }, experiments/sets.mjs); one that does not is unreadable
    if (!set.scenes.every(e => e && typeof e === 'object' && typeof e.s === 'string' && e.s)) return { ok: false, why: `the set ${name} did not read (an entry without its scene)` };
    sets.push({ name, ids: new Set(set.scenes.map(e => e.s)) });
  }
  return { ok: true, why: 'read', sets };
}

/** git ls-tree -r -l -z output -> Map path -> size; null for anything not a plain file (a symlink, 120000, or a
 *  submodule), as test-set.mjs gitSizes leaves those out, so a size of one does not read */
export function parseTree(out) {
  const m = new Map();
  for (const rec of String(out).split('\0')) {
    const r = /^\d+ (\w+) [0-9a-f]+ +(\d+|-)\t(.+)$/s.exec(rec);
    if (r) m.set(r[3], r[1] === 'blob' && PLAIN.has(rec.slice(0, 6)) && r[2] !== '-' ? Number(r[2]) : null);
  }
  return m;
}

const lines = s => String(s).split('\n').filter(l => l.trim());

/** gh's pull files as TSV "status<TAB>path<TAB>previous" (previous empty unless renamed) -> [{ status, path, previous }] */
export const parsePullFiles = text => lines(text).map(l => { const [status, p = '', previous = ''] = l.split('\t'); return previous ? { status, path: p, previous } : { status, path: p }; });

/**
 * Read what decide() needs. run(cmd, args) -> { status, stdout }: spawnSync in the CLI, a fake in the tests.
 * Only gh api GETs and git reads (fetch, hash-object, rev-parse, cat-file, ls-tree, show, grep), so it never writes.
 */
export function gather(pr, { run, repo, root, setsDir, readSets = readNamedSets }) {
  const git = (...a) => run('git', ['-C', root, ...a]);
  const gh = (...a) => run('gh', ['api', ...a]);
  const x = { pr, owner: String(repo).split('/')[0] };
  const readMeta = () => {
    const p = gh(`repos/${repo}/pulls/${pr}`);
    try {
      const j = JSON.parse(p.status === 0 ? p.stdout : '');
      return { state: j.state, merged: !!j.merged, draft: !!j.draft, mergeable: j.mergeable, labels: Array.isArray(j.labels) ? j.labels.map(l => l && l.name) : null,
        head: j.head && j.head.sha, base: j.base && j.base.ref, changedFiles: j.changed_files };
    } catch { return null; }
  };

  // main's copy: every file of MAIN_COPY as origin/main has it; the refspec names origin/main, so a clone of
  // another branch only still updates it
  const fetched = git('fetch', '-q', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  if (fetched.status !== 0) x.mainCopy = { ok: false, why: 'origin/main did not fetch, so this copy cannot be compared with it' };
  else {
    const diff = [];
    for (const p of MAIN_COPY) {
      const here = git('hash-object', '--', p), main = git('rev-parse', '-q', '--verify', `origin/main:${p}`);
      if (here.status !== 0 || main.status !== 0 || here.stdout.trim() !== main.stdout.trim()) diff.push(p);
    }
    x.mainCopy = diff.length ? { ok: false, why: `not main's copy of the check: ${diff.join(', ')} differ from origin/main's (run it from main, up to date)` } : { ok: true, why: 'main\'s copy of the check (the same blobs as origin/main)' };
  }

  x.meta = readMeta();
  const f = gh('--paginate', `repos/${repo}/pulls/${pr}/files?per_page=100`, '--jq', '.[] | [.status, .filename, (.previous_filename // "")] | @tsv');
  x.files = f.status === 0 ? parsePullFiles(f.stdout) : null;
  const c = gh('--paginate', `repos/${repo}/issues/${pr}/comments?per_page=100`, '--jq', '.[] | {body, login: .user.login, at: .created_at} | tojson');
  try { x.comments = c.status === 0 ? lines(c.stdout).map(l => JSON.parse(l)) : null; } catch { x.comments = null; }

  const head = x.meta && SHA.test(String(x.meta.head || '')) ? x.meta.head : null;
  x.headTree = null;
  x.qa = null;
  x.pullHead = null;
  if (head) {
    // always fetch GitHub's pull ref, and check it is the head read above (a lagging ref, or a push since)
    const ref = `refs/remotes/origin/pr/${pr}`;
    if (git('fetch', '-q', 'origin', `+pull/${pr}/head:${ref}`).status === 0) {
      const r = git('rev-parse', '-q', '--verify', `${ref}^{commit}`);
      if (r.status === 0) x.pullHead = r.stdout.trim();
    }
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

  const mt = git('ls-tree', '-r', '-l', '-z', 'origin/main');
  x.mainTree = mt.status === 0 ? parseTree(mt.stdout) : null;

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
        const g = git('grep', '-l', '-z', '-F', '-e', needle, rev, '--', 'experiments', 'qa', 'tools', ...SELF.map(s2 => `:(exclude)${s2}`));
        if (g.status === 1) continue;   // no file names it
        if (g.status !== 0) { x.hits = null; break; }
        for (const l of g.stdout.split('\0').filter(Boolean)) {
          if (!l.startsWith(`${rev}:`)) { x.hits = null; break; }
          const by = l.slice(rev.length + 1);
          if (by !== fp && !mergeOwnFile(by, scene.id, pr)) x.hits.push({ path: fp, by, where });
        }
        if (x.hits === null) break;
      }
      if (x.hits === null) break;
    }
  }

  // the head once more, last: a push while the above was read is a no
  x.metaAfter = readMeta();
  return x;
}

/** the command line -> { pr, sets, json } or { usage: why }. One PR number; --sets <dir> takes the next word, which
 *  must not be a flag; --json; anything else is a usage error. */
export function parseArgs(argv, env = {}) {
  let pr = null, sets = null, json = false;
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--json') json = true;
    else if (v === '--sets') {
      const d = argv[++i];
      if (d === undefined || d === '' || d.startsWith('-')) return { usage: '--sets needs a folder' };
      if (sets !== null) return { usage: '--sets given twice' };
      sets = d;
    } else if (/^\d+$/.test(v)) {
      if (pr !== null) return { usage: 'one PR number only' };
      pr = Number(v);
    } else return { usage: `unknown argument ${JSON.stringify(v)}` };
  }
  if (pr === null || !Number.isSafeInteger(pr) || pr < 1) return { usage: 'a PR number is needed' };
  return { pr, json, sets: sets !== null ? sets : (env.CONDUCTOR_SETS || '') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = parseArgs(process.argv.slice(2), process.env);
  if (a.usage) {
    console.error(`scene-merge-check: ${a.usage}\nusage: node qa/runner/scene-merge-check.mjs <PR> [--sets <dir>] [--json]   (named sets: --sets or CONDUCTOR_SETS)`);
    process.exit(2);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 << 20 }); return { status: r.status, stdout: r.stdout || '' }; };
  const x = gather(a.pr, { run, repo: process.env.TEST_SET_REPO || 'borboss366/cellular-viz', root, setsDir: a.sets });
  const d = decide(x);
  console.log(a.json ? JSON.stringify(d, null, 2) : format(d));
  process.exit(d.ok ? 0 : 1);
}
