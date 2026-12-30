// The Photo Factory's list seam and its made test pictures (#515 step 1; docs/PHOTO_FACTORY_SEAMS.md, "The list";
// docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md, "Guests' photos are private data"):
//   1. experiments/assets/photo-factory/list.json is a list of the seam's shape, and passes the check whole
//   2. every file it names is there, is what its kind and name say by its first bytes (JPEG, MP4), has the size the
//      list gives, and is small; the clip is at most 10 s
//   3. the check: a list of another version or shape is refused whole; a bad item is skipped and counted, the rest kept
//   4. the line of text: control characters and bidi overrides out, at most 80 characters, markup kept as letters
//   5. loadList: each src made absolute against the list's address; a failed load is a ListError
//   node --test qa/runner/test/photo-factory-list.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../../../experiments/photo-factory-list.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DIR = path.join(REPO, 'experiments/assets/photo-factory');
const LIST = JSON.parse(fs.readFileSync(path.join(DIR, 'list.json'), 'utf8'));

/** a JPEG's width and height from its first frame header (SOF0..SOF15 but DHT, JPG, DAC) */
function jpegSize(b) {
  assert.ok(b[0] === 0xff && b[1] === 0xd8, 'starts with the JPEG marker');
  for (let i = 2; i < b.length - 9;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  throw new Error('no frame header');
}
/** an MP4's boxes, walked: the first track's width and height (tkhd) and the movie's length in seconds (mvhd) */
function mp4Info(b) {
  assert.equal(b.toString('latin1', 4, 8), 'ftyp', 'starts with an ftyp box');
  const out = {};
  (function walk(s, e) {
    for (let i = s; i + 8 <= e;) {
      let size = b.readUInt32BE(i); const type = b.toString('latin1', i + 4, i + 8);
      if (size === 1) size = Number(b.readBigUInt64BE(i + 8)); else if (size === 0) size = e - i;
      if (size < 8) break;
      if (['moov', 'trak'].includes(type)) walk(i + 8, i + size);
      if (type === 'mvhd') { const v = b[i + 8]; const ts = v ? b.readUInt32BE(i + 28) : b.readUInt32BE(i + 20); const d = v ? Number(b.readBigUInt64BE(i + 32)) : b.readUInt32BE(i + 24); out.seconds = d / ts; }
      if (type === 'tkhd' && out.w === undefined) { const end = i + size; out.w = b.readUInt32BE(end - 8) / 65536; out.h = b.readUInt32BE(end - 4) / 65536; }
      i += size;
    }
  })(0, b.length);
  return out;
}

test('photo factory list: the made list is the seam\'s shape and passes whole: six pictures and one clip', () => {
  const { items, skipped } = L.checkList(LIST);
  assert.deepEqual(skipped, []);
  assert.equal(items.length, LIST.items.length);
  assert.deepEqual(items.map(i => i.id), ['colour-card', 'face', 'bright', 'dark', 'tall', 'wide', 'clip']);
  assert.equal(items.filter(i => i.kind === 'video').length, 1);
  for (const it of LIST.items) assert.deepEqual(Object.keys(it).sort(), ['h', 'id', 'kind', 'src', 'text', 'w'], it.id);
  assert.ok(LIST.items.some(i => i.h > i.w * 2), 'a tall one'); assert.ok(LIST.items.some(i => i.w >= i.h * 3), 'a wide one');
  assert.ok(LIST.items.some(i => /<b>/.test(i.text)), 'a line with markup, to show it arrives as letters');
  assert.ok(LIST.items.some(i => i.text === ''), 'one with no line');
  assert.ok(LIST.items.some(i => Array.from(i.text).length === L.MAX_TEXT), 'one at the 80-character cap');
});

test('photo factory list: each file is there, is what it says by its first bytes, has the listed size, is small; the clip is at most 10 s', () => {
  const named = new Set(LIST.items.map(i => i.src));
  // nothing in the folder that the list does not name (only list.json beside)
  assert.deepEqual(fs.readdirSync(DIR).filter(f => f !== 'list.json' && !named.has(f)), []);
  for (const it of LIST.items) {
    const b = fs.readFileSync(path.join(DIR, it.src));
    assert.ok(b.length < 512 << 10, `${it.src}: ${b.length} bytes, under 512 KB`);
    if (it.kind === 'photo') {
      assert.match(it.src, /\.jpg$/);
      assert.deepEqual(jpegSize(b), { w: it.w, h: it.h }, it.src);
    } else {
      assert.match(it.src, /\.mp4$/);
      const m = mp4Info(b);
      assert.deepEqual({ w: m.w, h: m.h }, { w: it.w, h: it.h }, it.src);
      assert.ok(m.seconds > 1 && m.seconds <= 10, `${it.src}: ${m.seconds} s, at most 10 (the brief's video cap)`);
    }
  }
});

test('photo factory list: a list of another version or shape is refused whole (ListError)', () => {
  for (const bad of [null, [], 'x', {}, { v: 2, items: [] }, { v: '1', items: [] }, { v: 1 }, { v: 1, items: {} }])
    assert.throws(() => L.checkList(bad), L.ListError, JSON.stringify(bad));
  assert.deepEqual(L.checkList({ v: 1, items: [] }), { items: [], skipped: [] }, 'an empty list is a list');
});

test('photo factory list: a bad item is skipped and counted with its reason, the rest are kept in order', () => {
  const ok = { id: 'a', kind: 'photo', src: 'a.jpg', text: 'hi', w: 10, h: 20 };
  const bad = [
    null, 'x', { ...ok, id: '' }, { ...ok, id: '../a' }, { ...ok, id: 'x'.repeat(65) }, { ...ok, kind: 'gif' }, { ...ok, src: '' },
    { ...ok, src: '../secret.jpg' }, { ...ok, src: 'a/../../b.jpg' }, { ...ok, src: 'a/%2e%2e/b.jpg' }, { ...ok, src: 'javascript:alert(1)' },
    { ...ok, src: 'data:image/png;base64,AAAA' }, { ...ok, src: 'file:///etc/passwd' }, { ...ok, src: '//evil.example/a.jpg' },
    { ...ok, src: 'a\\b.jpg' }, { ...ok, src: 'a b.jpg' }, { ...ok, w: 0 }, { ...ok, h: 1.5 }, { ...ok, w: '10' }, { ...ok, h: L.MAX_SIDE + 1 },
    { ...ok, text: 5 },
    // review 1 of #722: a scheme without //host, encoded steps and separators, addresses URL parsing refuses
    { ...ok, src: 'http:../secret.jpg' }, { ...ok, src: 'http:..' }, { ...ok, src: 'https:a.jpg' }, { ...ok, src: 'a/%2e/b.jpg' }, { ...ok, src: 'a/%2E%2E/b.jpg' },
    { ...ok, src: '..%2fsecret.jpg' }, { ...ok, src: 'a%5cb.jpg' }, { ...ok, src: 'http://' }, { ...ok, src: 'http://[::1' }, { ...ok, src: 'http://127.0.0.1:99999/a.jpg' },
    { ...ok, src: 'http://h/a/../b.jpg' }, { ...ok, src: './a.jpg' }, { ...ok, src: 'HTTP://h/../x' },
  ];
  // each bad item has an id of its own (review 2 of #722: with ok's id they were all skipped as repeated, whatever the
  // address check said), so each is skipped for its own fault
  const own = bad.map((b, i) => (b && typeof b === 'object' && b.id === ok.id ? { ...b, id: `bad${i}` } : b));
  const good = [ok, { ...ok, id: 'b', kind: 'video', src: '/approved/b', text: undefined }, { ...ok, id: 'c', src: 'https://127.0.0.1:9/approved/c?x=1' }];
  const { items, skipped } = L.checkList({ v: 1, items: [good[0], ...own, good[1], { ...ok }, good[2]] });
  assert.deepEqual(items.map(i => i.id), ['a', 'b', 'c']);
  assert.equal(items[1].text, '', 'a missing line is an empty one');
  assert.equal(skipped.length, bad.length + 1);
  assert.ok(skipped.every(s => typeof s.why === 'string' && s.why), 'each with its reason');
  assert.deepEqual(skipped.slice(0, -1).filter(s => s.why === 'id: repeated'), [], 'no bad item skipped only as a repeated id');
  assert.deepEqual(skipped.map(s => s.index), [...bad.map((_, i) => i + 1), bad.length + 2], 'each at its own place in the list');
  assert.equal(skipped.at(-1).why, 'id: repeated');
  // and the address check itself, on every bad src
  for (const b of bad) if (b && typeof b === 'object' && typeof b.src === 'string' && b.src !== ok.src) assert.ok(L.srcProblem(b.src), `srcProblem refuses ${JSON.stringify(b.src)}`);
  // only the six fields come back
  const extra = L.checkList({ v: 1, items: [{ ...ok, secret: 'x', __proto__: { y: 1 } }] }).items[0];
  assert.deepEqual(Object.keys(extra).sort(), ['h', 'id', 'kind', 'src', 'text', 'w']);
  // past MAX_ITEMS
  const many = Array.from({ length: L.MAX_ITEMS + 3 }, (_, i) => ({ ...ok, id: `i${i}` }));
  const r = L.checkList({ v: 1, items: many });
  assert.equal(r.items.length, L.MAX_ITEMS); assert.equal(r.skipped.length, 3);
});

test('photo factory list: the line is cleaned: no control characters or bidi overrides, at most 80 characters, markup kept as letters', () => {
  assert.equal(L.cleanText('a\u0000b\nc\td\u007fe\u0085f'), 'a b c d e f');
  assert.equal(L.cleanText('  many   spaces  '), 'many spaces');
  assert.equal(L.cleanText('abc\u202edcba'), 'abc dcba');
  assert.equal(L.cleanText('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>');
  assert.equal(L.cleanText('x'.repeat(200)).length, 80);
  const emoji = '😀'.repeat(81), cut = L.cleanText(emoji);
  assert.equal(Array.from(cut).length, 80); assert.ok(!/[\ud800-\udbff]$/.test(cut), 'no half emoji at the end');
  for (const v of [undefined, null, 5, {}]) assert.equal(L.cleanText(v), '');
});

test('photo factory list: loadList makes each src absolute against the list\'s address; a failed load is a ListError', async () => {
  const json = { v: 1, items: [{ id: 'a', kind: 'photo', src: 'a.jpg', text: 'x', w: 1, h: 1 }, { id: 'b', kind: 'photo', src: '/approved/b', text: '', w: 1, h: 1 }] };
  const ok = async () => ({ ok: true, status: 200, json: async () => json });
  const r = await L.loadList('http://127.0.0.1:9/experiments/assets/photo-factory/list.json', ok);
  assert.deepEqual(r.items.map(i => i.src), ['http://127.0.0.1:9/experiments/assets/photo-factory/a.jpg', 'http://127.0.0.1:9/approved/b']);
  await assert.rejects(L.loadList('http://x/l.json', async () => { throw new Error('down'); }), L.ListError);
  await assert.rejects(L.loadList('http://x/l.json', async () => ({ ok: false, status: 404 })), L.ListError);
  await assert.rejects(L.loadList('http://x/l.json', async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } })), L.ListError);
  await assert.rejects(L.loadList('http://x/l.json', async () => ({ ok: true, status: 200, json: async () => ({ v: 9 }) })), L.ListError);

  // review 1 of #722: pictures are found where the list was found, after a redirect (res.url)
  const moved = await L.loadList('http://127.0.0.1:9/old/list.json', async () => ({ ok: true, status: 200, url: 'http://127.0.0.1:9/new/list.json', json: async () => json }));
  assert.equal(moved.items[0].src, 'http://127.0.0.1:9/new/a.jpg');
  // a relative list address is read against the page's; with no page (node) it is a ListError, never a TypeError
  await assert.rejects(L.loadList('./list.json', ok), L.ListError);
  const had = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { value: { href: 'http://127.0.0.1:9/experiments/scene.html?s=57' }, configurable: true });
  try {
    let asked = null;
    const rel = await L.loadList('./assets/photo-factory/list.json', async u => { asked = u; return { ok: true, status: 200, json: async () => json }; });
    assert.equal(asked, 'http://127.0.0.1:9/experiments/assets/photo-factory/list.json');
    assert.equal(rel.items[0].src, 'http://127.0.0.1:9/experiments/assets/photo-factory/a.jpg');
  } finally { if (had) Object.defineProperty(globalThis, 'location', had); else delete globalThis.location; }
});

test('photo factory list: an item whose src does not resolve against the list is skipped at its own index, the rest kept (review 2 of #722)', async () => {
  const json = { v: 1, items: [{ id: 'x', kind: 'photo', src: 'https://127.0.0.1:9/x.jpg', text: '', w: 1, h: 1 }, { id: 'y', kind: 'photo', src: 'y.jpg', text: '', w: 1, h: 1 }] };
  // a list from a non-hierarchical address: a relative src has nothing to resolve against, an absolute one still does
  const r = await L.loadList('data:application/json,{}', async () => ({ ok: true, status: 200, json: async () => json }));
  assert.deepEqual(r.items.map(i => i.id), ['x']);
  assert.deepEqual(r.skipped, [{ index: 1, id: 'y', why: 'src: does not resolve against the list' }]);
});

test('photo factory list: the resolve skip carries the item\'s own index, even when an earlier skipped entry shares its id (review 3 of #722)', async () => {
  const bad = { id: 'y', kind: 'photo', src: 'javascript:x', text: '', w: 1, h: 1 };     // skipped by the check, id y
  const y = { id: 'y', kind: 'photo', src: 'y.jpg', text: '', w: 1, h: 1 };             // kept, then no base to resolve
  const json = { v: 1, items: [{ id: 'x', kind: 'photo', src: 'https://127.0.0.1:9/x.jpg', text: '', w: 1, h: 1 }, bad, y] };
  const r = await L.loadList('data:application/json,{}', async () => ({ ok: true, status: 200, json: async () => json }));
  assert.deepEqual(r.items.map(i => i.id), ['x']);
  assert.deepEqual(r.skipped.map(s => [s.index, s.id]), [[1, 'y'], [2, 'y']]);
  assert.equal(r.skipped[1].why, 'src: does not resolve against the list');
});

test('photo factory list: srcProblem allows the three kinds of address and nothing else (review 1 of #722)', () => {
  for (const s of ['face.jpg', 'sub/face.jpg', '/approved/k3x9', 'http://127.0.0.1:8100/approved/k3x9', 'https://h.example/a.jpg?x=1#y', 'a.jpg?v=%20x'])
    assert.equal(L.srcProblem(s), null, s);
});
