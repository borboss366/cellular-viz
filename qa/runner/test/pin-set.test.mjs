// tools/pin-set.sh (docs/CELLULAR_VIZ_BRIEF_SETS.md, "A pinned set", stage 2): a pin is the repo's files at one commit
// in a folder of its own, outside every clone, read-only, never updated. Every test runs on a temp repo with its own
// origin, with CV_SHOWS and HOME in a temp folder: no test ever reaches ~/cv-shows.
//   node --test qa/runner/test/pin-set.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
const unlock = d => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) unlock(p); } fs.chmodSync(d, 0o755); };

/** a temp repo (a copy of the pin tools and the sets module they import, a set, a page) with an origin, and a shows folder: { T, work, shows, env, run } */
function setup() {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pin-set-'))), origin = path.join(T, 'origin.git'), work = path.join(T, 'work');
  git(T, 'init', '-q', '--bare', '-b', 'main', origin);
  git(T, 'clone', '-q', origin, work);
  git(work, 'checkout', '-q', '-b', 'main');
  for (const f of ['tools/pin-set.mjs', 'tools/pin-set.sh', 'tools/catalogue-build.mjs', 'experiments/sets.mjs', 'experiments/host/map.js']) { fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(work, f)); }
  fs.mkdirSync(path.join(work, 'experiments'), { recursive: true });
  fs.writeFileSync(path.join(work, 'experiments/set.json'), '{"scenes":[{"name":"One","page":"01-one.html"}]}\n');
  fs.writeFileSync(path.join(work, 'experiments/01-one.html'), '<p>one, first</p>\n');
  git(work, 'add', '-A'); git(work, 'commit', '-q', '-m', 'one'); git(work, 'push', '-q', 'origin', 'main');
  // HOME is a temp folder, so git has no name or email from a config file; a container cannot guess one either (the
  // box's first run of these tests failed on git tag -a), so the tests give the identity the tag is made with
  const shows = path.join(T, 'shows'), env = { ...process.env, CV_SHOWS: shows, HOME: path.join(T, 'home'),
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const run = (...a) => spawnSync('sh', [path.join(work, 'tools/pin-set.sh'), ...a], { cwd: work, encoding: 'utf8', env });
  return { T, work, shows, env, run, done: () => { unlock(shows); fs.rmSync(T, { recursive: true, force: true }); } };
}
const commitMore = (work, text, push = true) => {
  fs.writeFileSync(path.join(work, 'experiments/01-one.html'), text);
  git(work, 'commit', '-q', '-am', 'more'); if (push) git(work, 'push', '-q', 'origin', 'main');
  return git(work, 'rev-parse', 'HEAD').trim();
};

test('pin-set: makes the folder (no .git), set.json and pin.json, read-only, and the tag pushed to origin', () => {
  const s = setup();
  try {
    const head = git(s.work, 'rev-parse', 'HEAD').trim();
    const r = s.run('show', 'party-dec', '--profile', 'projector 1');
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /pushing tag pin-party-dec to origin\n/, 'it says so before it pushes');
    const dir = path.join(s.shows, 'party-dec');
    assert.equal(fs.readFileSync(path.join(dir, 'experiments/01-one.html'), 'utf8'), '<p>one, first</p>\n');
    assert.equal(fs.readFileSync(path.join(dir, 'set.json'), 'utf8'), fs.readFileSync(path.join(s.work, 'experiments/set.json'), 'utf8'));
    assert.ok(!fs.existsSync(path.join(dir, '.git')), 'no .git: a pin can never be pulled');
    const pin = JSON.parse(fs.readFileSync(path.join(dir, 'pin.json'), 'utf8'));
    assert.deepEqual(Object.keys(pin), ['version', 'name', 'set', 'commit', 'date', 'offsetProfile', 'files']);
    assert.equal(pin.name, 'party-dec'); assert.equal(pin.set, 'show'); assert.equal(pin.commit, head); assert.equal(pin.offsetProfile, 'projector 1');
    assert.match(pin.date, /^\d{4}-\d{2}-\d{2}$/); assert.match(pin.files, /^[0-9a-f]{64}$/);
    assert.equal(fs.statSync(dir).mode & 0o222, 0, 'the folder is read-only');
    assert.equal(fs.statSync(path.join(dir, 'experiments/01-one.html')).mode & 0o222, 0, 'its files are read-only');
    assert.equal(git(s.T, 'ls-remote', '--tags', path.join(s.T, 'origin.git')).includes('refs/tags/pin-party-dec'), true, 'the tag is on origin');
    assert.equal(git(s.work, 'rev-parse', 'pin-party-dec^{commit}').trim(), head);
    assert.ok(!fs.readdirSync(s.shows).some(n => n.startsWith('.making-')), 'no half-made folder left');
    // the shows folder is the temp one, never the real ~/cv-shows
    assert.ok(!fs.existsSync(path.join(s.env.HOME, 'cv-shows')));
  } finally { s.done(); }
});

test('pin-set: refuses an existing name, a bad name, an unknown set, a dirty checkout, a commit not on origin/main', () => {
  const s = setup();
  try {
    assert.equal(s.run('show', 'a', '--no-push').status, 0);
    let r = s.run('show', 'a', '--no-push');
    assert.equal(r.status, 2); assert.match(r.stderr, /exists: a pin never updates; pin again under a new name/);
    for (const bad of ['../x', 'a b', '-x', 'a/b', 'é', '']) {
      r = s.run('show', bad, '--no-push');
      assert.equal(r.status, 2, `name ${JSON.stringify(bad)}`); assert.match(r.stderr, /pin-set: /);
    }
    // sets by name (stage 3): a set's name that is not saved, and a name no set can have
    r = s.run('party', 'b', '--no-push'); assert.equal(r.status, 2); assert.match(r.stderr, /set party: no .*\/sets\/party\.json \(save it first/);
    r = s.run('Party', 'b', '--no-push'); assert.equal(r.status, 2); assert.match(r.stderr, /set Party: "show", or one of your sets by its name/);
    fs.appendFileSync(path.join(s.work, 'experiments/01-one.html'), 'local\n');
    r = s.run('show', 'c', '--no-push'); assert.equal(r.status, 2); assert.match(r.stderr, /local changes/);
    git(s.work, 'checkout', '-q', '--', '.');
    const local = commitMore(s.work, '<p>not pushed</p>\n', false);
    r = s.run('show', 'd', '--no-push'); assert.equal(r.status, 2); assert.match(r.stderr, /not on origin\/main's history/);
    r = s.run('show', 'e', local, '--no-push'); assert.equal(r.status, 2); assert.match(r.stderr, /not on origin\/main's history/);
    r = s.run('show', 'f', 'nope', '--no-push'); assert.equal(r.status, 2); assert.match(r.stderr, /commit nope: not found/);
    r = s.run('show', 'g', '--bogus'); assert.equal(r.status, 2); assert.match(r.stderr, /unknown option --bogus/);
    r = s.run('show', 'h', '--profile', '<x>'); assert.equal(r.status, 2); assert.match(r.stderr, /--profile <x>: a profile name/);
    assert.deepEqual(fs.readdirSync(s.shows).sort(), ['a'], 'nothing made by a refusal');
  } finally { s.done(); }
});

test('pin-set: a shows folder inside a git work tree is refused; --dry-run writes nothing and tags nothing', () => {
  const s = setup();
  try {
    const inside = spawnSync('sh', [path.join(s.work, 'tools/pin-set.sh'), 'show', 'x', '--no-push'], { cwd: s.work, encoding: 'utf8', env: { ...s.env, CV_SHOWS: path.join(s.work, 'shows') } });
    assert.equal(inside.status, 2); assert.match(inside.stderr, /inside a git work tree: a pin lives outside every clone/);
    assert.ok(!fs.existsSync(path.join(s.work, 'shows')));
    const r = s.run('show', 'dry', '--dry-run');
    assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /dry run: would unpack/); assert.match(r.stdout, /would tag pin-dry and push it to origin/);
    assert.ok(!fs.existsSync(path.join(s.shows, 'dry')));
    assert.equal(git(s.work, 'tag', '-l', 'pin-dry').trim(), '');
  } finally { s.done(); }
});

test('pin-set: a pin is unchanged byte for byte after main moves on and the clone pulls; a second pin of the same commit equals it; --verify catches one changed byte', () => {
  const s = setup();
  try {
    const first = git(s.work, 'rev-parse', 'HEAD').trim();
    assert.equal(s.run('show', 'one', '--no-push').status, 0);
    const dir = path.join(s.shows, 'one'), before = fs.readFileSync(path.join(dir, 'experiments/01-one.html'));
    commitMore(s.work, '<p>one, changed on main</p>\n');
    const other = path.join(s.T, 'other'); git(s.T, 'clone', '-q', path.join(s.T, 'origin.git'), other); git(other, 'pull', '-q');
    git(s.work, 'pull', '-q');
    assert.deepEqual(fs.readFileSync(path.join(dir, 'experiments/01-one.html')), before, 'the pin still holds the old page');
    let v = s.run('--verify', 'one');
    assert.equal(v.status, 0, v.stdout + v.stderr); assert.match(v.stdout, /^OK: pin one equals [0-9a-f]{7} byte for byte/);
    assert.equal(s.run('show', 'two', first, '--no-push').status, 0, 'a second pin of the same commit');
    const p1 = JSON.parse(fs.readFileSync(path.join(dir, 'pin.json'), 'utf8')), p2 = JSON.parse(fs.readFileSync(path.join(s.shows, 'two', 'pin.json'), 'utf8'));
    assert.equal(p2.files, p1.files, 'the same files, byte for byte');
    // one byte changed in the pin: --verify fails and names the file
    fs.chmodSync(dir, 0o755); fs.chmodSync(path.join(dir, 'experiments'), 0o755); fs.chmodSync(path.join(dir, 'experiments/01-one.html'), 0o644);
    fs.writeFileSync(path.join(dir, 'experiments/01-one.html'), '<p>one, firsT</p>\n');
    v = s.run('--verify', 'one');
    assert.equal(v.status, 1); assert.match(v.stdout, /^FAIL: pin one differs/); assert.match(v.stdout, /experiments\/01-one\.html: changed/);
  } finally { s.done(); }
});

test('pin-set: a named set (sets by name, stage 3) from the sets folder, checked against the commit\'s catalogue, copied into the pin; --verify checks it by setSha256', () => {
  const s = setup();
  try {
    // a catalogue at the commit, with the temp repo's one page as a fixed scene
    fs.writeFileSync(path.join(s.work, 'experiments/scenes.json'), JSON.stringify({ version: 1, scenes: [{ id: '01-one', layout: 'fixed', page: '01-one.html', query: {}, options: [{ name: 'mode', values: ['a', 'b'], default: null }] }] }));
    git(s.work, 'add', '-A'); git(s.work, 'commit', '-q', '-m', 'catalogue'); git(s.work, 'push', '-q', 'origin', 'main');
    const sets = path.join(s.shows, 'sets'), home = JSON.stringify({ name: 'home', scenes: [{ s: '01-one', options: { mode: 'b' } }, { s: '01-one' }] }) + '\n';
    fs.mkdirSync(sets, { recursive: true }); fs.writeFileSync(path.join(sets, 'home.json'), home);
    let r = s.run('home', 'h1', '--no-push');
    assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /pin h1: set home \(.*\/sets\/home\.json\)/);
    const dir = path.join(s.shows, 'h1'), pin = JSON.parse(fs.readFileSync(path.join(dir, 'pin.json'), 'utf8'));
    assert.equal(fs.readFileSync(path.join(dir, 'set.json'), 'utf8'), home, 'the set as it was in the sets folder');
    assert.equal(pin.set, 'home'); assert.match(pin.setSha256, /^[0-9a-f]{64}$/);
    // the sets folder changes later: the pin does not
    fs.writeFileSync(path.join(sets, 'home.json'), JSON.stringify({ name: 'home', scenes: [{ s: '01-one' }] }));
    assert.equal(fs.readFileSync(path.join(dir, 'set.json'), 'utf8'), home);
    let v = s.run('--verify', 'h1');
    assert.equal(v.status, 0, v.stdout + v.stderr); assert.match(v.stdout, /^OK: pin h1/);
    // a second pin of the same commit and set equals the first
    fs.writeFileSync(path.join(sets, 'home.json'), home);
    assert.equal(s.run('home', 'h2', '--no-push').status, 0);
    const p2 = JSON.parse(fs.readFileSync(path.join(s.shows, 'h2', 'pin.json'), 'utf8'));
    assert.equal(p2.files, pin.files); assert.equal(p2.setSha256, pin.setSha256);
    // its set.json changed in the pin: --verify fails and says so
    fs.chmodSync(dir, 0o755); fs.chmodSync(path.join(dir, 'set.json'), 0o644);
    fs.writeFileSync(path.join(dir, 'set.json'), home.replace('"b"', '"a"'));
    v = s.run('--verify', 'h1');
    assert.equal(v.status, 1); assert.match(v.stdout, /set\.json: sha256 differs from pin\.json's setSha256/);
    // refused: a bad set (every problem), a link, a pin named like the folders beside the pins, CONDUCTOR_SETS honoured
    fs.writeFileSync(path.join(sets, 'kids.json'), JSON.stringify({ name: 'kids', scenes: [{ s: 'nope' }, { s: '01-one', map: { knob1: 'x' } }] }));
    r = s.run('kids', 'k1', '--no-push');
    assert.equal(r.status, 2); assert.match(r.stderr, /set kids cannot be pinned at [0-9a-f]{7}:\n  scenes\[0\]\.s: "nope"[\s\S]*a fixed scene takes no map/);
    assert.ok(!fs.existsSync(path.join(s.shows, 'k1')));
    fs.symlinkSync(path.join(sets, 'home.json'), path.join(sets, 'friday.json'));
    r = s.run('friday', 'f1', '--no-push'); assert.equal(r.status, 2); assert.match(r.stderr, /not a plain file/);
    for (const n of ['sets', 'sessions', 'Sets', 'SESSIONS']) { r = s.run('show', n, '--no-push'); assert.equal(r.status, 2); assert.match(r.stderr, /beside the pins is not a pin/); }
    const elsewhere = path.join(s.T, 'my-sets'); fs.mkdirSync(elsewhere); fs.writeFileSync(path.join(elsewhere, 'kids.json'), JSON.stringify({ name: 'kids', scenes: [{ s: '01-one' }] }));
    r = spawnSync('sh', [path.join(s.work, 'tools/pin-set.sh'), 'kids', 'k2', '--no-push'], { cwd: s.work, encoding: 'utf8', env: { ...s.env, CONDUCTOR_SETS: elsewhere } });
    assert.equal(r.status, 0, r.stderr);
  } finally { s.done(); }
});

test('pin-set: a commit with no committed catalogue (#555): the commit\'s own tools/scene-catalogue.mjs makes it into the pin, in the hash; a named set is checked against it; --verify makes it again', () => {
  const s = setup();
  try {
    // a stand-in for the commit's catalogue script: it prints the temp repo's one page as a fixed scene, made from the
    // tree it sits in (so a pin of another commit would print another list)
    const script = "import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';\n" +
      "const EXP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'experiments');\n" +
      "const scenes = fs.readdirSync(EXP).filter(f => /^\\d\\d-.*\\.html$/.test(f)).sort().map(f => ({ id: f.slice(0, -5), layout: 'fixed', page: f, query: {}, options: [{ name: 'mode', values: ['a', 'b'], default: null }] }));\n" +
      "if (process.argv[2] === '--print') process.stdout.write(JSON.stringify({ version: 1, scenes }, null, 2) + '\\n'); else process.exit(3);\n";
    fs.writeFileSync(path.join(s.work, 'tools/scene-catalogue.mjs'), script);
    git(s.work, 'add', '-A'); git(s.work, 'commit', '-q', '-m', 'catalogue script'); git(s.work, 'push', '-q', 'origin', 'main');
    assert.throws(() => git(s.work, 'cat-file', '-e', 'HEAD:experiments/scenes.json'), 'the commit holds no catalogue');
    let r = s.run('show', 'built', '--no-push');
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const dir = path.join(s.shows, 'built'), cat = JSON.parse(fs.readFileSync(path.join(dir, 'experiments/scenes.json'), 'utf8'));
    assert.deepEqual(cat.scenes.map(x => x.id), ['01-one'], 'the catalogue made from the pinned tree, a plain file in the pin');
    let v = s.run('--verify', 'built');
    assert.equal(v.status, 0, v.stdout + v.stderr);
    // the catalogue is in the pin's hash like any file: changed, --verify names it
    fs.chmodSync(dir, 0o755); fs.chmodSync(path.join(dir, 'experiments'), 0o755); fs.chmodSync(path.join(dir, 'experiments/scenes.json'), 0o644);
    fs.writeFileSync(path.join(dir, 'experiments/scenes.json'), '{"version":1,"scenes":[]}\n');
    v = s.run('--verify', 'built');
    assert.equal(v.status, 1); assert.match(v.stdout, /experiments\/scenes\.json: changed/);
    // a named set is checked against the catalogue made at that commit
    const sets = path.join(s.shows, 'sets'); fs.mkdirSync(sets, { recursive: true });
    fs.writeFileSync(path.join(sets, 'home.json'), JSON.stringify({ name: 'home', scenes: [{ s: '01-one', options: { mode: 'b' } }] }) + '\n');
    r = s.run('home', 'h1', '--no-push');
    assert.equal(r.status, 0, r.stderr);
    fs.writeFileSync(path.join(sets, 'kids.json'), JSON.stringify({ name: 'kids', scenes: [{ s: 'nope' }] }));
    r = s.run('kids', 'k1', '--no-push');
    assert.equal(r.status, 2); assert.match(r.stderr, /scenes\[0\]\.s: "nope"/);
    // a script that prints no JSON: no pin (checked as the page server checks it)
    fs.writeFileSync(path.join(s.work, 'tools/scene-catalogue.mjs'), "process.stdout.write('not json');\n");
    git(s.work, 'commit', '-q', '-am', 'not json'); git(s.work, 'push', '-q', 'origin', 'main');
    r = s.run('show', 'notjson', '--no-push');
    assert.equal(r.status, 2); assert.match(r.stderr, /catalogue of scenes could not be made at this commit: tools\/scene-catalogue\.mjs printed no JSON/);
    assert.ok(!fs.existsSync(path.join(s.shows, 'notjson')));
    // a script that fails: no pin, and the error says why
    fs.writeFileSync(path.join(s.work, 'tools/scene-catalogue.mjs'), "console.error('a scene threw'); process.exit(1);\n");
    git(s.work, 'commit', '-q', '-am', 'broken'); git(s.work, 'push', '-q', 'origin', 'main');
    r = s.run('show', 'broken', '--no-push');
    assert.equal(r.status, 2); assert.match(r.stderr, /catalogue of scenes could not be made[\s\S]*a scene threw/);
    assert.ok(!fs.existsSync(path.join(s.shows, 'broken')));
  } finally { s.done(); }
});

test('pin-set: a commit just merged on origin is found (fetch first); --profile never takes an option; --verify checks pin.json first', () => {
  const s = setup();
  try {
    // another clone merges a commit; this clone has not pulled: pin it by its sha
    const other = path.join(s.T, 'other'); git(s.T, 'clone', '-q', path.join(s.T, 'origin.git'), other);
    const merged = commitMore(other, '<p>merged elsewhere</p>\n');
    let r = s.run('show', 'fresh', merged, '--no-push');
    assert.equal(r.status, 0, r.stderr); assert.equal(fs.readFileSync(path.join(s.shows, 'fresh', 'experiments/01-one.html'), 'utf8'), '<p>merged elsewhere</p>\n');
    r = s.run('show', 'latest', 'origin/main', '--no-push');
    assert.equal(r.status, 0, r.stderr); assert.equal(JSON.parse(fs.readFileSync(path.join(s.shows, 'latest', 'pin.json'), 'utf8')).commit, merged);
    // the review's case: --profile followed by an option is refused, and nothing is pinned or pushed
    for (const args of [['show', 'p1', '--profile', '--dry-run'], ['show', 'p2', '--profile'], ['show', 'p3', '--profile', '-x', '--no-push'], ['show', 'p4', '--output=/tmp/x', '--no-push'],
      ['show', 'p5', '--profile', '--no-push', merged]]) {   // the second review's case: the sha must not become the profile
      r = s.run(...args);
      assert.equal(r.status, 2, args.join(' ')); assert.match(r.stderr, /pin-set: /);
    }
    assert.ok(!['p1', 'p2', 'p3', 'p4', 'p5'].some(n => fs.existsSync(path.join(s.shows, n))));
    const help = s.run('--help');
    assert.equal(help.status, 0); assert.match(help.stdout, /^tools\/pin-set\.mjs/); assert.doesNotMatch(help.stdout, /^import /m, 'help is the header only');
    assert.equal(git(s.T, 'ls-remote', '--tags', path.join(s.T, 'origin.git')).trim(), '', 'no tag pushed');
    // --verify with a pin.json that is not one pin-set writes: refused before git sees it
    const bad = path.join(s.shows, 'bad'); fs.mkdirSync(bad, { recursive: true });
    for (const commit of ['nope', '--output=/tmp/x', 'a1b2c3d']) {
      fs.writeFileSync(path.join(bad, 'pin.json'), JSON.stringify({ version: 1, name: 'bad', set: 'show', commit, files: '0'.repeat(64) }));
      r = s.run('--verify', 'bad');
      assert.equal(r.status, 2, commit); assert.match(r.stderr, /pin\.json: commit .* is not a full sha/);
    }
    r = s.run('--verify'); assert.equal(r.status, 2); assert.match(r.stderr, /--verify needs a value/);
    // no git identity (the box's container): the pin is made, and the words say how to tag it; no stack trace
    const noId = { ...s.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.useConfigOnly', GIT_CONFIG_VALUE_0: 'true' };
    for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL']) delete noId[k];
    r = spawnSync('sh', [path.join(s.work, 'tools/pin-set.sh'), 'show', 'noid', '--no-push'], { cwd: s.work, encoding: 'utf8', env: noId });
    assert.equal(r.status, 2, r.stderr); assert.match(r.stderr, /^pin-set: the pin is made, but the tag was not \(.+\): tag it with git tag -a pin-noid [0-9a-f]{7}, then git push origin pin-noid$/m);
    assert.doesNotMatch(r.stderr, /at makePin/); assert.ok(fs.existsSync(path.join(s.shows, 'noid', 'pin.json')));
  } finally { s.done(); }
});

test('pin-set: tests and the docs keep away from the real ~/cv-shows (every test sets CV_SHOWS and HOME)', () => {
  const dir = path.join(ROOT, 'qa/runner/test');
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.mjs'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    // any test that names the tools as a file (a path, an import, a script to run) must point them at temp folders
    if (!/(pin-set|start-show)\.(sh|mjs)['"`]/.test(src) || f === 'pin-set.test.mjs') continue;
    assert.match(src, /CV_SHOWS: /, `${f} runs the pin tools: it must set CV_SHOWS to a temp folder`);
    assert.match(src, /HOME: path\.join\(/, `${f} runs the pin tools: it must set HOME to a temp folder`);
  }
  assert.ok(fs.readdirSync(dir).includes('start-show.test.mjs'), 'the guard sees the start-show tests');
  const src = fs.readFileSync(path.join(ROOT, 'tools/pin-set.mjs'), 'utf8');
  assert.match(src, /inWorkTree\(shows\)/, 'the work-tree guard is in the path that writes');
});
