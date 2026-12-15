// Unit tests for the shared-gates step (qa/runner/shared.mjs). No browser: the check itself is faked.
//   node --test qa/runner/test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runShared, section, HEADING, sharedPasses } from '../shared.mjs';
import { validate, query as toQuery } from '../experiment.mjs';

// the gate parser qa/builds.mjs uses (same regex), so the test proves the appended rows are gates
const gates = md => md.split('\n').map(l => l.match(/^\| (.+?) \| (✅|❌)[^|]*\|(.*)\|$/)).filter(Boolean).map(m => ({ name: m[1].trim(), ok: m[2] === '✅' }));

function setup({ script = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-test-'));
  const tree = path.join(root, 'tree'), dest = path.join(root, 'dest');
  fs.mkdirSync(path.join(tree, 'qa'), { recursive: true });
  fs.mkdirSync(path.join(tree, 'experiments'), { recursive: true });
  fs.mkdirSync(dest, { recursive: true });
  if (script) fs.writeFileSync(path.join(tree, 'qa', 'check-shared.mjs'), '// fake\n');
  fs.writeFileSync(path.join(dest, 'check.md'), '# check-13\n\n| gate | result | detail |\n|---|---|---|\n| fps p05 ≥ 55 | ✅ | 60 |\n');
  return { tree, dest };
}

test('section drops the title and keeps the rows under the heading', () => {
  const s = section('# shared\n\n| gate | result | detail |\n|---|---|---|\n| flash general | ✅ | 0 |\n');
  assert.ok(s.includes(HEADING));
  assert.ok(!/^# shared/m.test(s));
  assert.deepEqual(gates(s), [{ name: 'flash general', ok: true }]);
});

test('rows of the shared check join the build check.md; ⚠️ and ℹ️ rows stay report only', async () => {
  const { tree, dest } = setup();
  let called = null;
  const run = async (cmd, args, opts) => {
    called = { cmd, args, opts };
    const out = args[args.indexOf('--out') + 1];
    fs.writeFileSync(path.join(out, 'check.md'), '# check-shared\n\n| gate | result | detail |\n|---|---|---|\n' +
      '| flash general ≤ 3 per s | ❌ | 4.0 Hz |\n| flash red | ✅ | 0 |\n| includes a drop | ⚠️ | no __qa.forceDrop |\n| GPU method | ℹ️ | timer query |\n');
    return { code: 1, out: '', err: '' };
  };
  const r = await runShared({ run, tree, page: '13-flow-lab', dest });
  assert.equal(r.ok, true);
  assert.equal(called.cmd, 'node');
  assert.equal(called.opts.cwd, tree);
  assert.equal(called.args[called.args.indexOf('--page') + 1], '13-flow-lab.html');
  assert.equal(called.args[called.args.indexOf('--experiments') + 1], path.join(tree, 'experiments'));
  assert.ok(!called.args.includes('--query'));
  const md = fs.readFileSync(path.join(dest, 'check.md'), 'utf8');
  assert.deepEqual(gates(md), [
    { name: 'fps p05 ≥ 55', ok: true },
    { name: 'flash general ≤ 3 per s', ok: false },
    { name: 'flash red', ok: true },
  ]);
});

test('a host page query is passed through', async () => {
  const { tree, dest } = setup();
  let args = null;
  const run = async (cmd, a) => { args = a; fs.writeFileSync(path.join(a[a.indexOf('--out') + 1], 'check.md'), '| x | ✅ | y |\n'); return { code: 0, out: '', err: '' }; };
  await runShared({ run, tree, page: '30-host', dest, query: 'w=2560&h=1440&dpr=1' });
  assert.equal(args[args.indexOf('--query') + 1], 'w=2560&h=1440&dpr=1');
});

test('no check.md from the shared check is a failed gate', async () => {
  const { tree, dest } = setup();
  const r = await runShared({ run: async () => ({ code: 2, out: '', err: 'Error: boom' }), tree, page: '13-flow-lab', dest });
  assert.equal(r.ok, false);
  const g = gates(fs.readFileSync(path.join(dest, 'check.md'), 'utf8'));
  assert.equal(g.at(-1).ok, false);
  assert.match(g.at(-1).name, /shared check ran/);
});

test('without the script on the checks ref: an ℹ️ row, no gate, nothing run', async () => {
  const { tree, dest } = setup({ script: false });
  let ran = false;
  const r = await runShared({ run: async () => { ran = true; return { code: 0 }; }, tree, page: '13-flow-lab', dest });
  assert.equal(ran, false);
  assert.equal(r.ran, false);
  const md = fs.readFileSync(path.join(dest, 'check.md'), 'utf8');
  assert.ok(md.includes('ℹ️'));
  assert.equal(gates(md).length, 1);   // only the page's own gate
});

test('a variant pass: own folder, heading names it, every gate prefixed [name], the query passed through', async () => {
  const { tree, dest } = setup();
  const seen = [];
  const run = async (cmd, a) => {
    const out = a[a.indexOf('--out') + 1]; seen.push({ out, q: a.includes('--query') ? a[a.indexOf('--query') + 1] : null });
    fs.writeFileSync(path.join(out, 'check.md'), '# check-shared\n\n| gate | result | detail |\n|---|---|---|\n| flash general ≤ 3 per s | ✅ | 1.0 Hz |\n| GPU method | ℹ️ | timer |\n');
    return { code: 0, out: '', err: '' };
  };
  await runShared({ run, tree, page: '26-lattice-gas', dest });
  await runShared({ run, tree, page: '26-lattice-gas', dest, query: 'bpm=174&macro2=0.9', label: 'fast' });
  assert.deepEqual(seen.map(s => path.basename(s.out)), ['shared', 'shared-fast']);
  assert.deepEqual(seen.map(s => s.q), [null, 'bpm=174&macro2=0.9']);
  const md = fs.readFileSync(path.join(dest, 'check.md'), 'utf8');
  assert.ok(md.includes(`${HEADING} · variant fast (?bpm=174&macro2=0.9)`));
  assert.deepEqual(gates(md), [
    { name: 'fps p05 ≥ 55', ok: true },
    { name: 'flash general ≤ 3 per s', ok: true },
    { name: '[fast] flash general ≤ 3 per s', ok: true },
  ]);
  assert.ok(md.includes('| [fast] GPU method | ℹ️ |'));
  assert.equal((md.match(/^\| gate \| result \| detail \|$/gm) || []).length, 3, 'table headers untouched');
});

test('experiment files: shared.variants names variants (≤ 2), default:false needs one; passes carry params + variant params', () => {
  const base = { version: 1, id: '26-lattice-gas', params: { muted: 1 }, variants: [{ name: 'default' }, { name: 'fast', params: { bpm: 174, macro2: 0.9 } }] };
  const ok = validate({ ...base, shared: { variants: ['fast'] } });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(sharedPasses(ok.exp, toQuery), [{ label: null, query: '' }, { label: 'fast', query: 'muted=1&bpm=174&macro2=0.9', knobEnd: 'macro2=0.9' }]);
  assert.deepEqual(sharedPasses(validate({ ...base, shared: { variants: ['fast'], default: false } }).exp, toQuery), [{ label: 'fast', query: 'muted=1&bpm=174&macro2=0.9', knobEnd: 'macro2=0.9' }]);
  assert.deepEqual(sharedPasses(validate(base).exp, toQuery), [{ label: null, query: '' }], 'no shared field: the default pass only');
  assert.match(validate({ ...base, shared: { variants: ['slow'] } }).errors.join(), /shared.variants/);
  assert.match(validate({ ...base, shared: { variants: ['fast', 'default', 'fast'] } }).errors.join(), /shared.variants/);
  assert.match(validate({ ...base, shared: { default: false } }).errors.join(), /needs shared.variants/);
  assert.match(validate({ ...base, shared: { variant: 'fast' } }).errors.join(), /unknown field "variant"/);
});

test('experimentPage: experiment builds get shared gates only for a real page with a check.md', async () => {
  const { experimentPage } = await import('../shared.mjs');
  const { tree, dest } = setup();
  fs.writeFileSync(path.join(tree, 'experiments', '16-neon-lines.html'), '<!doctype html>\n');
  assert.equal(experimentPage({ page: '16-neon-lines', tree, dest }), '16-neon-lines');
  assert.equal(experimentPage({ page: 'pr-124', tree, dest }), null);          // no id in the experiment file
  assert.equal(experimentPage({ page: '24-paint-pour', tree, dest }), null);   // page not in the PR's tree
  fs.rmSync(path.join(dest, 'check.md'));
  assert.equal(experimentPage({ page: '16-neon-lines', tree, dest }), null);   // the run wrote no check.md
});

// #537 review: the three functions take the same page, the file's own, the way runner.mjs calls them (page = the id)
test('the file\'s page decides in experimentPage and noSharedWhy too, as runner.mjs calls them', async () => {
  const { experimentPage, noSharedWhy, sharedPasses: passesOf } = await import('../shared.mjs');
  const { tree, dest } = setup();
  for (const f of ['slot.html', '13-flow-lab.html', 'clock-truth.html']) fs.writeFileSync(path.join(tree, 'experiments', f), '<!doctype html>\n');
  const run = raw => {   // runner.mjs: page = exp.id; sharedPage = experimentPage(...); passes; noSharedWhy(...)
    const exp = validate(raw).exp, page = exp.id, sharedPage = experimentPage({ page, tree, dest, exp });
    const passes = sharedPage ? passesOf(exp, toQuery) : [];
    return { sharedPage, why: noSharedWhy({ exp, page, sharedPage, passes }) };
  };
  // 1. a QA-only page that asks for shared passes: they run on its own page
  assert.deepEqual(run({ version: 1, id: '00-sets-by-name', page: 'slot', variants: [{ name: 'a', params: {} }], shared: { variants: ['a'] } }), { sharedPage: 'slot', why: null });
  // 2. a QA-only page under a scene's id: no shared pass, and no failing row
  assert.deepEqual(run({ version: 1, id: '13-flow-lab', page: 'clock-truth' }), { sharedPage: null, why: null });
  // 3. a numbered page under another id: the passes run on that page; missing, the reason names it
  assert.deepEqual(run({ version: 1, id: '00-custom-run', page: '13-flow-lab' }), { sharedPage: '13-flow-lab', why: null });
  assert.deepEqual(run({ version: 1, id: '00-custom-run', page: '24-paint-pour' }), { sharedPage: null, why: 'experiments/24-paint-pour.html is not in the PR\'s tree: no page to load' });
  // #536's file: slot under 00-sets-by-name, no shared field: nothing expected
  assert.deepEqual(run({ version: 1, id: '00-sets-by-name', page: 'slot' }), { sharedPage: null, why: null });
});

// knob ends (the user's rule, scene skill, 1 Dec): a pass at a knob end gets its light, flash and GPU rows report-only
test('a knob-end variant pass: light, flash and GPU rows become ℹ️ would fail / would pass; the other rows gate', async () => {
  const { tree, dest } = setup();
  const rows = ['| flash capture | ✅ | 60 fps |', '| general flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window | ❌ | 3109 failing frames |',
    '| red flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window | ✅ | 0 failing frames |', '| frame mean L ≤ 0.60 | ✅ | max 0.3 |',
    '| 10° window mean L ≤ 0.80 | ❌ | max 0.9 |', '| window mean rises ≤ 0.25 in 100 ms | ❌ | max 0.31 |',
    '| L ≥ 0.9 on ≤ 5 % of the frame, or ≤ 3 frames in a row | ✅ | max 1 % |', '| GPU p95 ≤ 7 ms and p99 ≤ 9 ms (standard at 1440p) | ❌ | p95 9.4 |',
    '| scaled solo: 0 rAF frames > 20 ms | ❌ | 3 of 3600 |', '| GPU time measured | ❌ | method: none |',
    '| beat match: every clock hit drawn in the first frame that reaches it (__qa.beatLog) | ❌ | 0 clock hits |', '| page errors | ✅ | none |',
    '| frame mean L ≤ 0.60 | ⚠️ | not measured |'];
  const run = async (cmd, a) => {
    fs.writeFileSync(path.join(a[a.indexOf('--out') + 1], 'check.md'), `# check-shared\n\n| gate | result | detail |\n|---|---|---|\n${rows.join('\n')}\n`);
    return { code: 0, out: '', err: '' };
  };
  await runShared({ run, tree, page: '29-neon-tunnel', dest, query: 'beatGain=3', label: 'g3', knobEnd: 'beatGain=3' });
  const md = fs.readFileSync(path.join(dest, 'check.md'), 'utf8');
  assert.ok(md.includes(`${HEADING} · variant g3 (?beatGain=3) · knob end, the user's call (beatGain=3): light, flash and GPU rows report-only`));
  assert.deepEqual(gates(md), [
    { name: 'fps p05 ≥ 55', ok: true },
    { name: '[g3] flash capture', ok: true },
    { name: '[g3] GPU time measured', ok: false },
    { name: '[g3] beat match: every clock hit drawn in the first frame that reaches it (__qa.beatLog)', ok: false },
    { name: '[g3] page errors', ok: true },
  ], 'only the plumbing, beat and error rows still gate');
  assert.ok(md.includes('| [g3] general flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window (knob end, the user\'s call) | ℹ️ | would fail · knob end, the user\'s call: beatGain=3 · 3109 failing frames |'));
  assert.ok(md.includes('| [g3] red flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window (knob end, the user\'s call) | ℹ️ | would pass · '));
  assert.ok(md.includes('| [g3] GPU p95 ≤ 7 ms and p99 ≤ 9 ms (standard at 1440p) (knob end, the user\'s call) | ℹ️ | would fail · '));
  assert.ok(md.includes('| [g3] frame mean L ≤ 0.60 | ⚠️ | not measured |'), '⚠️ (not measured) rows stay as they are');
  assert.equal((md.match(/\(knob end, the user's call\) \| ℹ️ \| would fail/g) || []).length, 5);
  const { wouldFailRows } = await import('../pr-comment.mjs');
  assert.equal(wouldFailRows(md).filter(r => /knob end/.test(r.name || JSON.stringify(r))).length, 5, 'the PR comment lists them as would fail');
});

test('a middle pass is untouched; sharedPasses marks the knob-end variants from beatGain and the set files', () => {
  const md = '# x\n\n| gate | result | detail |\n|---|---|---|\n| general flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window | ❌ | 12 failing frames |\n';
  assert.ok(section(md).includes('| general flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window | ❌ | 12 failing frames |'));
  const sets = [{ scenes: [{ page: '29-neon-tunnel.html', query: { speedKnob: '2' } }] }];
  const { errors, exp } = validate({ version: 1, id: '29-neon-tunnel', params: { labels: '0' },
    variants: [{ name: 'g1' }, { name: 'g3', params: { beatGain: 3 } }, { name: 's1', params: { speed: 1 } }], shared: { variants: ['g3', 's1'] } });
  assert.deepEqual(errors, []);
  assert.deepEqual(sharedPasses(exp, toQuery, { sets }), [{ label: null, query: '' },
    { label: 'g3', query: 'labels=0&beatGain=3', knobEnd: 'beatGain=3' }, { label: 's1', query: 'labels=0&speed=1', knobEnd: 'speed=1' }]);
  assert.deepEqual(sharedPasses(validate({ version: 1, id: '29-neon-tunnel', variants: [{ name: 'g1', params: { beatGain: 1 } }], shared: { variants: ['g1'] } }).exp, toQuery, { sets }),
    [{ label: null, query: '' }, { label: 'g1', query: 'beatGain=1' }], 'beat gain 1 is the middle');
});

// hosted scenes (the scene host, #374; the finding on #408, 1 Dec): the shared passes run on scene.html with s=<id>
test('a hosted scene (page "scene") yields its shared passes on scene.html, every query with s=<id>', async () => {
  const { experimentPage, sharedExpected, noSharedWhy } = await import('../shared.mjs');
  const { tree, dest } = setup();
  const file = { version: 1, id: '30-glyph-rain', page: 'scene',
    params: { s: '30-glyph-rain', speedKnob: '2', clock: 'metronome', audio: 'clock', seed: '1' },
    variants: [{ name: 'set', params: {} }, { name: 'g3', params: { beatGain: 3 } }], shared: { variants: ['set', 'g3'] } };
  const { errors, exp } = validate(file);
  assert.deepEqual(errors, []);
  assert.equal(experimentPage({ page: '30-glyph-rain', tree, dest, exp }), null, 'no scene.html in the tree');
  fs.writeFileSync(path.join(tree, 'experiments', 'scene.html'), '<!doctype html>\n');
  assert.equal(experimentPage({ page: '30-glyph-rain', tree, dest, exp }), 'scene', 'the page is the scene host, not experiments/<id>.html');
  assert.equal(experimentPage({ page: '30-glyph-rain', tree, dest }), null, 'without the file it is the old rule: no 30-glyph-rain.html');
  const passes = sharedPasses(exp, toQuery);
  assert.deepEqual(passes.map(p => p.label), [null, 'set', 'g3']);
  assert.equal(passes[0].query, 's=30-glyph-rain', 'the default URL of a hosted scene is ?s=<id>');
  assert.equal(passes[1].query, 's=30-glyph-rain&speedKnob=2&clock=metronome&audio=clock&seed=1');
  assert.ok(passes.every(p => new URLSearchParams(p.query).get('s') === '30-glyph-rain' && !p.error));
  assert.equal(passes[2].knobEnd, 'beatGain=3');
  assert.equal(sharedExpected(exp, '30-glyph-rain'), true);
  assert.equal(noSharedWhy({ exp, page: '30-glyph-rain', sharedPage: 'scene', passes }), null);
  // they reach check-shared as --page scene.html --query s=...
  const seen = [];
  const run = async (cmd, a) => {
    seen.push({ page: a[a.indexOf('--page') + 1], q: a[a.indexOf('--query') + 1] });
    fs.writeFileSync(path.join(a[a.indexOf('--out') + 1], 'check.md'), '# c\n\n| gate | result | detail |\n|---|---|---|\n| page errors | ✅ | none |\n');
    return { code: 0, out: '', err: '' };
  };
  for (const p of passes) await runShared({ run, tree, page: 'scene', dest, query: p.query, label: p.label });
  assert.deepEqual(seen.map(s => s.page), ['scene.html', 'scene.html', 'scene.html']);
  assert.ok(seen.every(s => s.q.startsWith('s=30-glyph-rain')));
  assert.ok(fs.readFileSync(path.join(dest, 'check.md'), 'utf8').includes('| [set] page errors | ✅ |'));
});

test('a hosted scene without s, or expected passes that cannot run: a failing row, never silence', async () => {
  const { sharedExpected, noSharedWhy, appendNoShared, NO_SHARED } = await import('../shared.mjs');
  const noS = validate({ version: 1, id: '30-glyph-rain', page: 'scene', variants: [{ name: 'set', params: {} }], shared: { variants: ['set'] } }).exp;
  const p = sharedPasses(noS, toQuery);
  assert.ok(p.length === 2 && p.every(x => /no s=<scene id>/.test(x.error)), 'both passes carry the reason');
  const numbered = validate({ version: 1, id: '16-neon-lines' }).exp;
  assert.equal(sharedExpected(numbered, '16-neon-lines'), true);
  assert.match(noSharedWhy({ exp: numbered, page: '16-neon-lines', sharedPage: null, passes: [] }), /16-neon-lines\.html is not in the PR's tree/);
  assert.match(noSharedWhy({ exp: noS, page: '30-glyph-rain', sharedPage: null, passes: [] }), /scene\.html is not in the PR's tree/);
  assert.match(noSharedWhy({ exp: numbered, page: '16-neon-lines', sharedPage: '16-neon-lines', passes: [], enabled: false }), /SHARED_CHECKS=0/);
  const qaOnly = validate({ version: 1, id: '18-little-bang', page: 'clock-truth' }).exp;
  assert.equal(noSharedWhy({ exp: qaOnly, page: 'pr-12', sharedPage: null, passes: [] }), null, 'a QA-only page with no shared field expects none');
  // #536: the runner passes the id as the page; a QA-only page under a numbered-looking id still expects none
  assert.equal(sharedExpected(qaOnly, '18-little-bang'), false, 'the file\'s page decides, not its id');
  assert.equal(noSharedWhy({ exp: qaOnly, page: '18-little-bang', sharedPage: null, passes: [] }), null);
  const slotExp = validate({ version: 1, id: '00-sets-by-name', page: 'slot' }).exp;
  assert.equal(noSharedWhy({ exp: slotExp, page: '00-sets-by-name', sharedPage: null, passes: [] }), null, 'slot.html is not a scene');
  const slotShared = validate({ version: 1, id: '00-sets-by-name', page: 'slot', variants: [{ name: 'a', params: {} }], shared: { variants: ['a'] } }).exp;
  assert.equal(sharedExpected(slotShared, '00-sets-by-name'), true, 'a file that names shared passes still expects them');
  assert.equal(sharedExpected(numbered, '16-neon-lines'), true, 'a numbered page (its id) still expects them');
  const { dest } = setup();
  appendNoShared(dest, 'experiments/scene.html is not in the PR\'s tree: no page to load');
  appendNoShared(dest, 'no s=<scene id> in the params: scene.html has no scene to load', 'set');
  const md = fs.readFileSync(path.join(dest, 'check.md'), 'utf8');
  assert.deepEqual(gates(md), [
    { name: 'fps p05 ≥ 55', ok: true },
    { name: NO_SHARED, ok: false },
    { name: `[set] ${NO_SHARED}`, ok: false },
  ], 'the build fails: a run without a shared section is not a PASS');
});
