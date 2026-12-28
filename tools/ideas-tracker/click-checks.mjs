// tools/ideas-tracker/click-checks.mjs: the click test of "My visuals" (house rules: a page the user clicks needs a
// headless browser that pushes each button and checks the visible result). The same checks run on the Mac from here,
// in a muted headless Chrome of its own (tools/headless-lib.mjs), and on the box through Playwright
// (qa/runner/test/ideas-tracker-click.test.mjs).
//
//   node tools/ideas-tracker/click-checks.mjs        a temp data folder, the server on 127.0.0.1, every check; exit 1 on a FAIL
//
// clickChecks(open, links, other, poke) → [{ name, ok, line }]. A page also has clickReal(selector): a real mouse
// press and release there (focus and pointer events as a person's). poke(name, fn(visual, dir)): change a visual on disk, as
// the builder does (makePoke(dataDir)); here it answers a change and adds a clip or a line while the page is open. open({ width, height, dark, fresh }) gives a page { goto(url),
// evaluate(expr), clickNav(selector, origin): click a link and wait until the page navigates to that origin
// and loads, close() }; fresh: no cookies first.
// links: the friend's and the user's link of a server started on seed()'s data folder; other: startOtherSite()'s page.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import * as L from './lib.mjs';
// static, so qa/runner/test/headless-tools.test.mjs sees this file among the tools that start a Chrome (review #665)
import { launchChrome, DEFAULT_CHROME } from '../headless-lib.mjs';
import { startServer } from './server.mjs';

export const USER_NAME = 'Testname';   // a stand-in for the user's name, so the page's "With <name>" words are checked

// a plain PNG of one colour (the seeded stills and the picture the checks add)
export function makePng(w, h, [r, g, b]) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
// an MP4's first bytes and nothing playable: the page must offer it as a download (as an iPhone's HEVC in Chrome)
export const BROKEN_MP4 = Buffer.concat([Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex'), Buffer.alloc(64)]);

/** a data folder with two visuals: Garden test (your look: a clip, two stills, a reference) and Herd test (with the user) */
export function seed(dataDir, { playPort = 0 } = {}) {
  L.loadConfig(dataDir);
  const cfg = JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
  L.writeJson(path.join(dataDir, 'config.json'), { ...cfg, port: 0, userName: USER_NAME, playPort });
  const t0 = Date.now();
  const mk = (name, step, ageMs, extra) => {
    const v = { ...L.newVisual(L.newId(), new Date(t0 - ageMs)), name, step, ...extra };
    L.saveVisual(dataDir, v);
    const d = L.visualDir(dataDir, v.id);
    for (const s of v.media.stills) fs.writeFileSync(path.join(d, 'media', s), makePng(64, 36, [40, 160, 200]));
    if (v.media.video) fs.writeFileSync(path.join(d, 'media', v.media.video), BROKEN_MP4);
    for (const r of v.refs) fs.writeFileSync(path.join(d, 'refs', r.file), makePng(40, 30, [200, 120, 40]));
    return v;
  };
  const garden = mk('Garden test', 2, 0, {
    media: { video: L.newFileName('clip', 'mp4'), stills: [L.newFileName('still', 'png'), L.newFileName('still', 'png')] },
    log: [{ who: 'friend', text: 'Flowers that sing.', at: '' }, { who: 'builder', text: 'First version is up.', at: '' }],
    refs: [{ file: L.newFileName('ref', 'png'), kind: 'image', note: 'this glow', at: '' }],
    tools: ['field'], used: ['field'], facts: [['Version', '2'], ['Runs smoothly', 'Not measured yet']],
  });
  const herd = mk('Herd test', 3, 60e3, { media: { video: null, stills: [L.newFileName('still', 'png')] }, log: [{ who: 'friend', text: 'Finished.', at: '' }] });
  return { garden, herd };
}

// helpers in the page: wait for a condition, find a visible button by its words
const H = `(() => {
  window.__w = async (f, ms = 5000) => { const t0 = performance.now(); for (;;) { try { const r = await f(); if (r) return r; } catch {} if (performance.now() - t0 > ms) return null; await new Promise(r => setTimeout(r, 40)); } };
  window.__btn = t => [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(t) && b.offsetParent !== null);
  window.__toast = () => document.getElementById('toast').textContent;
  window.__type = (el, t) => { el.value = t; el.dispatchEvent(new Event('input', { bubbles: true })); };
  window.__state = async () => (await fetch('/api/state')).json();
  window.__file = (b64, name, type) => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, { type })); const p = document.getElementById('pick'); p.files = dt.files; p.dispatchEvent(new Event('change', { bubbles: true })); };
  return true; })()`;

/** a stand-in for the workspace's own server, where "Play it live" points: anything that answers on 127.0.0.1 */
export async function startPlaySite() {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/plain' }); r.end('a prototype'); });
  await new Promise((r, j) => { srv.once('error', j); srv.listen(0, '127.0.0.1', r); });
  return { port: srv.address().port, close: () => new Promise(r => { srv.closeAllConnections(); srv.close(() => r()); }) };
}

/**
 * A page on another site linking to the tracker: the key link and a plain link (the user, 28 Dec: links tapped in a chat
 * app must open the page). Served on 127.0.0.1 and opened as http://localhost:<port>/, which is another site than
 * 127.0.0.1 to a browser's cookies, ports aside.
 */
export async function startOtherSite(links) {
  const plain = new URL(links.friend).origin + '/';
  const page = `<!DOCTYPE html><meta charset="utf-8"><title>elsewhere</title><a id="key" href="${links.friend}">the link</a> <a id="plain" href="${plain}">a plain link</a>`;
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(page); });
  await new Promise((r, j) => { srv.once('error', j); srv.listen(0, '127.0.0.1', r); });
  return { url: `http://localhost:${srv.address().port}/`, close: () => new Promise(r => { srv.closeAllConnections(); srv.close(() => r()); }) };
}

/** poke(name, fn): fn(visual, its folder) changes the visual named so, saved to disk as the builder would */
export const makePoke = dataDir => (name, fn) => {
  const v = L.listVisuals(dataDir).visuals.find(x => x.name === name);
  if (!v) throw new Error(`no visual ${name}`);
  fn(v, L.visualDir(dataDir, v.id));
  L.saveVisual(dataDir, v);
};

// a 1.5 s WebM made in the page from a canvas, as base64 (a clip that really plays, for the refresh check)
const RECORD = `(async () => {
  const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d');
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm' }), parts = [];
  rec.ondataavailable = e => parts.push(e.data); rec.start(100);
  const t0 = performance.now();
  await new Promise(done => { const f = () => { g.fillStyle = 'hsl(' + ((performance.now() - t0) / 4) + ',80%,50%)'; g.fillRect(0, 0, 160, 90); if (performance.now() - t0 < 1500) setTimeout(f, 30); else done(); }; f(); });
  const stopped = new Promise(done => { rec.onstop = done; }); rec.stop(); await stopped;
  const b = new Uint8Array(await new Blob(parts).arrayBuffer());
  let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
})()`;

export async function clickChecks(open, links, other, poke) {
  const out = [], base = new URL(links.friend).origin;
  const check = async (P, name, body) => {
    let r;
    try { await P.evaluate(H); r = await P.evaluate(`(async () => { ${body} })()`); } catch (e) { r = { ok: false, line: `threw: ${e.message}` }; }
    out.push({ name, ok: !!r?.ok, line: r?.line ?? '' });
  };
  const png = makePng(48, 32, [220, 60, 160]).toString('base64'), svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>').toString('base64');
  const O = USER_NAME;

  const P = await open({ width: 1280, height: 900, dark: false });
  await P.goto(links.friend);
  await check(P, 'the friend\'s link opens the page and the key leaves the address', `
    const ok = await __w(() => document.querySelectorAll('#list button').length === 2 && document.querySelector('h2'));
    return { ok: !!ok && location.search === '' && document.getElementById('new').offsetParent !== null, line: location.pathname + location.search + ' · ' + document.querySelectorAll('#list button').length + ' visuals' };`);
  await check(P, 'a visual from the list; its clip offered as a download when it cannot play; a still; the clip again', `
    __btn('Garden test').click();
    const dl = await __w(() => [...document.querySelectorAll('#stage a[download]')].find(a => /Download it/.test(a.textContent)));
    document.querySelector('[data-s="1"]').click();
    const img = await __w(() => { const i = document.querySelector('#stage img'); return i && i.complete && i.naturalWidth > 0 && i; });
    document.querySelector('[data-s="video"]').click();
    const back = await __w(() => document.querySelector('#stage video, #stage a[download]'));
    return { ok: !!dl && !!img && !!back && document.querySelector('h2').textContent === 'Garden test', line: 'download ' + !!dl + ', still ' + (img && img.naturalWidth) + ', clip again ' + !!back };`);
  await check(P, 'Send with no words asks for words', `
    __btn('Send').click();
    return { ok: __toast() === 'Write a few words first.', line: __toast() };`);
  await check(P, 'Send saves the words as a request', `
    __type(document.getElementById('msg'), 'Too tidy, <b>wilder</b>');
    __btn('Send').click();
    const li = await __w(() => { const l = document.querySelector('#log li'); return l && l.textContent.includes('Too tidy, <b>wilder</b>') && l; });
    const w = await __w(() => document.getElementById('wait'));
    const s = await __state(), g = s.visuals.find(v => v.name === 'Garden test'), r = g.requests.at(-1);
    return { ok: !!li && !li.querySelector('b + b') && !!w && r.kind === 'change' && r.text === 'Too tidy, <b>wilder</b>', line: (w && w.textContent) + ' · shown as text: ' + (li && !li.querySelector('b + b')) };`);
  await check(P, 'with a change open: the list and the steps say "Waiting for the builder", and Finished is off', `
    const sel = document.querySelector('#list [aria-current=true] small').textContent, now = document.querySelector('#steps .now').textContent;
    const fin = __btn('It’s finished');
    return { ok: sel === 'Waiting for the builder' && now === 'Waiting for the builder' && !!fin && fin.disabled, line: sel + ' · ' + now + ' · Finished ' + (fin ? (fin.disabled ? 'off' : 'on') : 'missing') };`);
  // the builder answers the change (update.mjs done): the page sees it by itself
  poke('Garden test', v => { for (const r of v.requests) if (r.kind === 'change') r.state = 'done'; v.log.push({ who: 'builder', text: 'Wilder now.', at: '' }); });
  await check(P, '… and once the builder has answered, the page sees it by itself and Finished is on', `
    const ok = await __w(() => { const f = __btn('It’s finished'); return f && !f.disabled && document.querySelector('#steps .now').textContent === 'Your look' && document.querySelector('#log li').textContent.includes('Wilder now.'); }, 12000);
    return { ok: !!ok, line: document.querySelector('#steps .now').textContent + ' · ' + document.querySelector('#log li').textContent };`);
  await check(P, 'typed text waits in the box until it is sent (kept over a reload)', `
    __type(document.getElementById('msg'), 'half a thought');
    return { ok: true, line: 'typed' };`);
  await P.goto(base + '/');
  await check(P, '… and is there after the reload', `
    await __w(() => document.querySelector('h2'));
    __btn('Garden test').click();
    const m = document.getElementById('msg'), ok = m.value === 'half a thought';
    __type(m, '');
    return { ok, line: JSON.stringify(m.value === '' ? 'half a thought (cleared after)' : m.value) };`);
  await check(P, 'It\'s finished gives it to the user', `
    __btn('It’s finished').click();
    const t = await __w(() => __toast() === '${O} gets it now.');
    const now = document.querySelector('#steps .now').textContent, sel = document.querySelector('#list [aria-current=true] small').textContent;
    return { ok: !!t && now === 'With ${O}' && sel === '${O} is looking' && !document.getElementById('msg'), line: now + ' · ' + sel };`);
  await check(P, 'New idea, then Build it: empty asks for words, words save it', `
    document.getElementById('new').click();
    const f = document.activeElement && document.activeElement.id === 'msg' && document.querySelector('h2').textContent === 'New idea';
    __btn('Build it').click();
    const ask = __toast() === 'Write a few words first.';
    __type(document.getElementById('msg'), 'Lanterns going up slowly into the night');
    __btn('Build it').click();
    const h = await __w(() => document.querySelector('h2').textContent === 'Lanterns going up slowly');
    const w = await __w(() => /request 1\\)/.test(document.getElementById('wait')?.textContent || ''));
    const s = await __state();
    return { ok: f && ask && !!h && !!w && s.visuals.length === 3 && document.querySelector('#list [aria-current=true] small').textContent === 'Waiting for the builder', line: 'focus ' + f + ', asks ' + ask + ', ' + s.visuals.length + ' visuals' };`);
  await check(P, 'ticking a tool saves it, unticking takes it off', `
    const tools = async () => (await __state()).visuals.find(v => v.name.startsWith('Lanterns')).tools.join();
    document.getElementById('t-3d').click();
    const on = await __w(async () => (await tools()) === '3d');
    document.getElementById('t-3d').click();
    const off = await __w(async () => (await tools()) === '');
    return { ok: !!on && !!off, line: 'on ' + !!on + ', off ' + !!off };`);
  await check(P, 'a picture added shows, and its note is saved', `
    __file('${png}', 'photo.png', 'image/png');
    const img = await __w(() => { const i = document.querySelector('#refs img'); return i && i.complete && i.naturalWidth === 48 && i; });
    const n = document.querySelector('[data-note]'); n.value = 'this pink'; n.dispatchEvent(new Event('change', { bubbles: true }));
    const saved = await __w(() => __toast() === 'Saved.');
    const s = await __state(), r = s.visuals.find(v => v.name.startsWith('Lanterns')).refs;
    return { ok: !!img && !!saved && r.length === 1 && r[0].note === 'this pink' && r[0].kind === 'image', line: r.length + ' reference(s), note ' + JSON.stringify(r[0] && r[0].note) };`);
  await check(P, 'the file picker names the exact kinds (an iPhone hands over a JPEG, not a HEIC)', `
    const a = document.getElementById('pick').accept;
    return { ok: a === 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm', line: a };`);
  await check(P, 'a reference note is kept in this browser from the first letter (before it is saved)', `
    const n = document.querySelector('[data-note]'); n.focus(); __type(n, 'half a note');
    return { ok: true, line: 'typed, not saved' };`);
  await P.goto(base + '/');
  await check(P, '… and is there after a reload; saved, it is no longer kept aside', `
    await __w(() => document.querySelector('h2'));
    __btn('Lanterns going up').click();
    const n = await __w(() => document.querySelector('[data-note]'));
    const kept = n && n.value;
    n.dispatchEvent(new Event('change', { bubbles: true }));
    const saved = await __w(async () => (await __state()).visuals.find(v => v.name.startsWith('Lanterns')).refs[0].note === 'half a note');
    const left = Object.keys(localStorage).filter(k => k.startsWith('ideas-note:'));
    return { ok: kept === 'half a note' && !!saved && left.length === 0, line: 'after reload ' + JSON.stringify(kept) + ', saved ' + !!saved + ', kept aside ' + left.length };`);
  await check(P, 'an SVG is refused and says so', `
    __file('${svg}', 'photo.png', 'image/png');
    const t = await __w(() => /did not go up/.test(__toast()) && __toast());
    return { ok: !!t && document.querySelectorAll('#refs .ref').length === 1, line: t || __toast() };`);
  await check(P, 'Remove asks first: No keeps it, Yes moves it away', `
    __btn('Remove').click();
    const asked = !!__btn('Yes, remove');
    __btn('No').click();
    const kept = document.querySelectorAll('#refs .ref').length === 1 && !__btn('Yes, remove');
    __btn('Remove').click(); __btn('Yes, remove').click();
    const gone = await __w(() => /None yet/.test(document.getElementById('refs').textContent));
    return { ok: asked && kept && !!gone && __toast() === 'Moved to the bin.', line: 'asked ' + asked + ', kept on No ' + kept + ', gone on Yes ' + !!gone };`);

  await check(P, 'a new idea ticked twice quickly and built is made once on the server', `
    const before = (await __state()).visuals.length;
    document.getElementById('new').click();
    document.getElementById('t-3d').click(); document.getElementById('t-field').click();
    __type(document.getElementById('msg'), 'Rain on glass');
    __btn('Build it').click();
    const made = await __w(async () => { const s = await __state(); const r = s.visuals.filter(v => v.name === 'Rain on glass'); return r.length && r[0].tools.length === 2 && s; });
    await __w(() => document.querySelector('h2').textContent === 'Rain on glass');
    const n = made ? made.visuals.length - before : -1;
    return { ok: n === 1, line: (n) + ' visual(s) made, tools ' + (made && made.visuals.find(v => v.name === 'Rain on glass').tools.join()) };`);

  await check(P, 'ticks on two visuals in quick succession are both saved (one queue per visual)', `
    __btn('Garden test').click(); document.getElementById('t-blender').click();
    __btn('Herd test').click(); document.getElementById('t-sketch').click();
    const ok = await __w(async () => { const s = await __state(), g = s.visuals.find(v => v.name === 'Garden test'), h = s.visuals.find(v => v.name === 'Herd test'); return g.tools.includes('blender') && h.tools.includes('sketch') && [g.tools, h.tools]; });
    return { ok: !!ok, line: ok ? 'Garden ' + ok[0].join() + ' · Herd ' + ok[1].join() : 'a save was dropped' };`);
  await check(P, 'opening another visual while a new idea is being made keeps that one open, with its own draft', `
    const before = (await __state()).visuals.length;
    document.getElementById('new').click();
    document.getElementById('t-music').click();
    __btn('Lanterns going up').click();
    __type(document.getElementById('msg'), 'garden draft');
    const made = await __w(async () => { const s = await __state(); return s.visuals.length === before + 1 && s.visuals.find(v => v.tools.includes('music')); });
    const still = document.querySelector('h2').textContent;
    __btn('Rain on glass').click(); __btn('Lanterns going up').click();
    const m = document.getElementById('msg'), kept = m.value;
    __type(m, '');
    const listed = !!__btn('New idea') && [...document.querySelectorAll('#list button')].filter(b => b.textContent.startsWith('New idea')).length === 1;
    return { ok: !!made && still === 'Lanterns going up slowly' && document.querySelector('h2').textContent === 'Lanterns going up slowly' && kept === 'garden draft' && listed, line: 'made ' + !!made + ', open ' + still + ', draft ' + JSON.stringify(kept) + ', listed once ' + listed };`);
  await P.goto(links.user);
  await check(P, 'the user\'s link: no New idea, no Remove, tools read-only, a note box', `
    await __w(() => document.querySelector('h2'));
    __btn('Garden test').click();
    const ok = document.getElementById('new').offsetParent === null && !__btn('Remove') && document.getElementById('t-3d').disabled && document.querySelector('label[for=msg]').textContent === 'Your note';
    return { ok, line: 'friend-only controls hidden: ' + ok };`);
  await check(P, 'the user: Save note with no words asks, with words it shows', `
    __btn('Save note').click();
    const ask = __toast() === 'Write a few words first.';
    __type(document.getElementById('msg'), 'Lovely, the projector next');
    __btn('Save note').click();
    const li = await __w(() => { const l = document.querySelector('#log li'); return l && l.textContent === 'YouLovely, the projector next' && l; });
    return { ok: ask && !!li, line: 'asks ' + ask + ', note shown ' + !!li };`);
  await check(P, 'the user: A real scene, then Back to your look', `
    __btn('Garden test').click();
    __btn('A real scene').click();
    const s4 = await __w(() => document.querySelector('#steps .now')?.textContent === 'A real scene' && document.querySelector('#list [aria-current=true] small').textContent === 'In the set');
    __btn('Back to').click();
    const s2 = await __w(() => document.querySelector('#steps .now')?.textContent === 'Your look');
    return { ok: !!s4 && !!s2 && !__btn('A real scene'), line: 'real scene ' + !!s4 + ', back ' + !!s2 };`);
  await P.goto(links.friend);
  await check(P, 'the friend sees the user\'s note under the user\'s name, and the visual back at "your look"', `
    await __w(() => document.querySelector('h2'));
    __btn('Garden test').click();
    const l = [...document.querySelectorAll('#log li')].find(x => x.textContent.includes('Lovely'));
    return { ok: !!l && l.querySelector('b').textContent === '${O}' && !!__btn('Send'), line: l ? l.textContent : 'no note' };`);

  // the page fetches its state every 5 s while it is seen, and when it comes back into view; text being typed and a
  // playing video are left alone (the user, 28 Dec)
  await P.evaluate(H);
  const clip = await P.evaluate(RECORD);
  poke('Garden test', (v, dir) => { const f = L.newFileName('clip', 'webm'); fs.writeFileSync(path.join(dir, 'media', f), Buffer.from(clip, 'base64')); v.media.video = f; });
  await P.goto(base + '/');
  await check(P, 'a clip plays, with words being typed', `
    await __w(() => document.querySelector('h2'));
    __btn('Garden test').click();
    const vid = await __w(() => document.querySelector('#stage video'));
    if (!vid) return { ok: false, line: 'no video' };
    vid.play().catch(() => {});
    const playing = await __w(() => !vid.paused && vid.currentTime > 0.2, 8000);
    vid.__mark = 1;
    const m = document.getElementById('msg'); m.focus(); __type(m, 'typing this now');
    return { ok: !!playing, line: 'playing ' + !!playing + ' at ' + vid.currentTime.toFixed(2) + ' s' };`);
  poke('Garden test', v => { v.log.push({ who: 'builder', text: 'A second version is coming.', at: '' }); v.facts.push(['Frame time', 'not measured yet']); });
  await check(P, '… the page shows the builder\'s new line by itself, and the words, the focus and the playing clip are kept', `
    const li = await __w(() => document.querySelector('#log li')?.textContent.includes('A second version'), 12000);
    const vid = document.querySelector('#stage video'), m = document.getElementById('msg');
    const t1 = vid && vid.currentTime, on = vid && await __w(() => vid.currentTime !== t1 && !vid.paused, 3000);
    const fact = [...document.querySelectorAll('#factsBox dt')].some(d => d.textContent === 'Frame time');
    const ok = !!li && fact && m.value === 'typing this now' && document.activeElement === m && !!vid && vid.__mark === 1 && !!on;
    return { ok, line: 'line ' + !!li + ', fact ' + fact + ', words ' + JSON.stringify(m.value) + ', focus ' + (document.activeElement === m) + ', same clip ' + (vid && vid.__mark === 1) + ', playing ' + !!on };`);
  await check(P, 'the builder\'s state in one line, on the friend\'s link (no terminal in the config: not set up)', `
    const b = document.getElementById('builder');
    return { ok: b.textContent === 'Builder: not set up yet' && b.offsetParent !== null, line: b.textContent };`);
  poke('Garden test', v => { v.live = '54-rain-glass'; });
  await check(P, '"Play it live" beside the clip, once the builder serves the prototype: the scene on the workspace\'s port, in a new tab', `
    const a = await __w(() => document.getElementById('play'), 12000);
    const u = a && new URL(a.href);
    const ok = !!a && u.hostname === '127.0.0.1' && u.port !== location.port && u.pathname === '/experiments/scene.html' && u.search === '?s=54-rain-glass&clock=metronome&audio=clock' && a.target === '_blank' && a.rel === 'noopener' && !!document.querySelector('#stage video');
    return { ok, line: a ? a.href.replace(/:\d+/, ':<port>') : 'no link' };`);
  await check(P, 'coming back into view, the page fetches its state at once', `
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    let asked = 0; const f0 = window.fetch; window.fetch = (...a) => { if (String(a[0]).includes('/api/state')) asked++; return f0(...a); };
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    const ok = await __w(() => asked > 0, 1000);
    window.fetch = f0;
    __type(document.getElementById('msg'), '');
    return { ok: !!ok, line: 'fetched on coming back ' + !!ok };`);

  // the whole story through the page's own words, on both links, the builder played by poke (the user, 28 Dec)
  const words = (name, want) => `
    const b = await __w(() => __btn('${name}'));
    if (!b) return { ok: false, line: 'no ${name}' };
    b.click();
    const w = ${JSON.stringify(want)};
    const got = () => { const f = __btn('It’s finished'); return { line: document.querySelector('#list [aria-current=true] small')?.textContent, step: document.querySelector('#steps .now')?.textContent, finished: f ? (f.disabled ? 'off' : 'on') : 'none', back: !!__btn('Back to'), scene: !!__btn('A real scene') }; };
    const ok = await __w(() => { const g = got(); return Object.keys(w).every(k => g[k] === w[k]); }, 12000);
    return { ok: !!ok, line: JSON.stringify(got()) };`;
  const as = async (link, name, what, want) => { await P.goto(link); await P.evaluate(H); await check(P, `the story, ${what}`, words(name, want)); };
  await P.goto(links.friend);
  await check(P, 'the story: a new idea, built', `
    await __w(() => document.querySelector('h2'));
    document.getElementById('new').click();
    __type(document.getElementById('msg'), 'Paper boats');
    __btn('Build it').click();
    const ok = await __w(() => document.querySelector('h2').textContent === 'Paper boats');
    return { ok: !!ok, line: document.querySelector('h2').textContent };`);
  const W = 'Waiting for the builder';
  await as(links.friend, 'Paper boats', 'built: the friend waits', { line: W, step: W });
  await as(links.user, 'Paper boats', 'built: the user sees it waiting', { line: W, step: W, back: false, scene: false });
  poke('Paper boats', v => { v.requests[0].state = 'taken'; v.step = 1; });
  await as(links.user, 'Paper boats', 'taken: being built', { line: 'Being built now', step: 'Being built' });
  poke('Paper boats', v => { v.requests[0].state = 'done'; v.step = 2; v.log.push({ who: 'builder', text: 'First version.', at: '' }); });
  await as(links.user, 'Paper boats', 'the first version: with the friend', { line: 'With your friend', step: 'Your look' });
  await as(links.friend, 'Paper boats', 'the first version: the friend\'s turn, Finished on', { line: 'Your turn: have a look', step: 'Your look', finished: 'on' });
  await check(P, 'the story: a change sent', `
    __type(document.getElementById('msg'), 'Bigger waves');
    __btn('Send').click();
    const ok = await __w(() => document.getElementById('wait'));
    return { ok: !!ok, line: ok ? ok.textContent : 'no waiting line' };`);
  await as(links.friend, 'Paper boats', 'a change open: waiting, Finished off', { line: W, step: W, finished: 'off' });
  await as(links.user, 'Paper boats', 'a change open: the user sees it waiting', { line: W, step: W });
  poke('Paper boats', v => { for (const r of v.requests) r.state = 'done'; });
  await as(links.friend, 'Paper boats', 'the new version: Finished on again', { line: 'Your turn: have a look', finished: 'on' });
  await check(P, 'the story: Finished', `
    __btn('It’s finished').click();
    const ok = await __w(() => __toast() === '${O} gets it now.');
    return { ok: !!ok, line: __toast() };`);
  await as(links.friend, 'Paper boats', 'finished: the user is looking', { line: `${O} is looking`, step: `With ${O}`, finished: 'none' });
  await as(links.user, 'Paper boats', 'finished: the user\'s turn, Back and A real scene', { line: 'Your turn: have a look', step: `With ${O}`, back: true, scene: true });
  await check(P, 'the story: sent back', `
    __btn('Back to').click();
    const ok = await __w(() => document.querySelector('#steps .now')?.textContent === 'Your look');
    const s = await __state(), r = s.visuals.find(v => v.name === 'Paper boats').requests.at(-1);
    return { ok: !!ok && r.kind === 'finished' && r.state === 'closed', line: r.kind + ' ' + r.state };`);
  await as(links.user, 'Paper boats', 'sent back: with the friend', { line: 'With your friend', step: 'Your look', back: false, scene: false });
  await as(links.friend, 'Paper boats', 'sent back: the friend\'s turn, Finished on (the closed one waits for nothing)', { line: 'Your turn: have a look', step: 'Your look', finished: 'on' });
  await check(P, 'the story: a change, answered, then Finished', `
    __type(document.getElementById('msg'), 'Slower');
    __btn('Send').click();
    const ok = await __w(() => __btn('It’s finished')?.disabled);
    return { ok: !!ok, line: 'Finished off while it waits: ' + !!ok };`);
  poke('Paper boats', v => { for (const r of v.requests) if (r.kind === 'change') r.state = 'done'; });
  await check(P, 'the story: Finished again', `
    const f = await __w(() => { const b = __btn('It’s finished'); return b && !b.disabled && b; }, 12000);
    if (!f) return { ok: false, line: 'Finished stayed off' };
    f.click();
    const ok = await __w(() => __toast() === '${O} gets it now.');
    return { ok: !!ok, line: __toast() };`);
  await P.goto(links.user); await P.evaluate(H);
  await check(P, 'the story: a real scene, the user\'s click', `
    const b = await __w(() => __btn('Paper boats')); b.click();
    await __w(() => __btn('A real scene'));
    __btn('A real scene').click();
    const ok = await __w(() => document.querySelector('#list [aria-current=true] small')?.textContent === 'In the set');
    return { ok: !!ok, line: document.querySelector('#steps .now')?.textContent };`);
  await as(links.friend, 'Paper boats', 'a real scene: in the set for the friend too', { line: 'In the set', step: 'A real scene', finished: 'none' });

  // review #675: the say box comes back where it was; a slow fetch never undoes a newer write; a note typed while its
  // save is under way stays kept
  await P.goto(links.friend); await P.evaluate(H);
  await check(P, 'Herd test with the user: the friend has no message box', `
    const b = await __w(() => __btn('Herd test')); b.click();
    const ok = await __w(() => document.querySelector('#steps .now')?.textContent === 'With ${O}');
    return { ok: !!ok && !document.querySelector('#view .say'), line: 'message box ' + !!document.querySelector('#view .say') };`);
  poke('Herd test', v => { v.step = 2; v.log.push({ who: 'user', text: 'Back to “your look”.', at: '' }); });
  await check(P, '… sent back while the page is open: the message box comes back below "Play it live", beside the video', `
    const box = await __w(() => document.querySelector('#view .say'), 12000);
    const prev = box && box.previousElementSibling;
    return { ok: !!box && !!prev && prev.id === 'live', line: 'after ' + (prev ? '#' + prev.id : 'nothing') };`);
  await check(P, 'a state fetched slowly, while a message is sent, does not undo the message', `
    const f0 = window.fetch; let slow = 0, done = 0;
    window.fetch = (u, o) => { const p = f0(u, o); if (String(u) === '/api/state' && !o) { slow++; return p.then(r => new Promise(res => setTimeout(() => { done++; res(r); }, 1500))); } return p; };
    document.dispatchEvent(new Event('visibilitychange'));
    await __w(() => slow > 0, 1000);
    __type(document.getElementById('msg'), 'A newer line');
    __btn('Send').click();
    const shown = await __w(() => document.querySelector('#log li')?.textContent.includes('A newer line'));
    const back = await __w(() => done > 0, 4000);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const still = document.querySelector('#log li')?.textContent.includes('A newer line'), sel = document.querySelector('#list [aria-current=true] small').textContent;
    window.fetch = f0;
    return { ok: !!shown && !!back && !!still && sel === 'Waiting for the builder', line: 'shown ' + !!shown + ', slow fetch back ' + !!back + ', still shown ' + !!still + ' · ' + sel };`);
  await check(P, 'a note typed further while it is being saved stays kept in this browser', `
    __btn('Garden test').click();
    const n = await __w(() => document.querySelector('[data-note]'));
    const f0 = window.fetch; let answered = 0;
    window.fetch = (u, o) => String(u).endsWith('/note') ? new Promise(go => setTimeout(go, 800)).then(() => f0(u, o)).then(r => { answered++; return r; })   /* a slow server, made so: not a wait */ : f0(u, o);
    n.focus(); __type(n, 'first'); n.dispatchEvent(new Event('change', { bubbles: true }));
    __type(n, 'first and more');
    const saved = await __w(() => answered === 1 && __toast() === 'Saved.', 5000);
    window.fetch = f0;
    const k = Object.keys(localStorage).find(x => x.startsWith('ideas-note:')), kept = k && localStorage.getItem(k);
    n.dispatchEvent(new Event('change', { bubbles: true }));
    const all = await __w(async () => (await __state()).visuals.find(v => v.name === 'Garden test').refs[0].note === 'first and more' && !Object.keys(localStorage).some(x => x.startsWith('ideas-note:')));
    return { ok: !!saved && kept === 'first and more' && !!all, line: 'kept after the first save ' + JSON.stringify(kept) + ', then saved and cleared ' + !!all };`);
  // real clicks (review #675 round 3): a press on a second tool's words, or on Remove, is never swallowed
  await check(P, 'Garden test, before the real clicks', `
    const b = await __w(() => __btn('Garden test')); b.click();
    await __w(() => document.querySelector('h2')?.textContent === 'Garden test');
    for (const k of ['3d', 'music', 'carbon']) if (document.getElementById('t-' + k).checked) document.getElementById('t-' + k).click();
    const off = await __w(async () => { const t = (await __state()).visuals.find(v => v.name === 'Garden test').tools; return !t.includes('3d') && !t.includes('music') && !t.includes('carbon'); });
    return { ok: !!off, line: 'unticked 3D, music, carbon: ' + !!off };`);
  await P.clickReal('#t-3d');
  await P.clickReal('#t-music + span');
  await check(P, 'a real click on a tool, then on a second tool\'s words: both are ticked and saved', `
    const ok = await __w(async () => { const t = (await __state()).visuals.find(v => v.name === 'Garden test').tools; return document.getElementById('t-3d').checked && document.getElementById('t-music').checked && t.includes('3d') && t.includes('music'); });
    return { ok: !!ok, line: '3D ' + document.getElementById('t-3d').checked + ', music ' + document.getElementById('t-music').checked };`);
  poke('Garden test', v => { v.used.push('sketch'); v.log.push({ who: 'builder', text: 'Sketches used.', at: '' }); });
  await check(P, '… a poll arrives while a tool has the focus (it is left alone)', `
    const polled = await __w(() => document.querySelector('#log li')?.textContent.includes('Sketches used.'), 12000);
    return { ok: !!polled, line: 'polled ' + !!polled };`);
  await P.clickReal('#t-carbon + span');
  await check(P, '… then a real click on another tool\'s words is still a tick; the builder\'s mark shows within a refresh once the focus leaves', `
    const ticked = await __w(async () => document.getElementById('t-carbon').checked && (await __state()).visuals.find(v => v.name === 'Garden test').tools.includes('carbon'));
    document.getElementById('msg').focus();
    const tag = await __w(() => document.getElementById('t-sketch').closest('label').querySelector('.tag'), 7000);
    const all = ['3d', 'music', 'carbon'].every(k => document.getElementById('t-' + k).checked);
    return { ok: !!ticked && !!tag && all, line: 'carbon ' + !!ticked + ', sketch marked ' + !!tag + ', the ticks kept ' + all };`);
  await P.clickReal('[data-note]');
  poke('Garden test', (v, dir) => { const f = L.newFileName('ref', 'png'); fs.writeFileSync(path.join(dir, 'refs', f), makePng(40, 30, [200, 200, 90])); v.refs.push({ file: f, kind: 'image', note: '', at: '' }); v.log.push({ who: 'builder', text: 'One more reference.', at: '' }); });
  await check(P, '… a poll arrives while a note has the focus', `
    const polled = await __w(() => document.querySelector('#log li')?.textContent.includes('One more reference.'), 12000);
    return { ok: !!polled && !!document.activeElement.dataset.note, line: 'polled ' + !!polled + ', focus on a note ' + !!document.activeElement.dataset.note };`);
  await P.clickReal('#refs .ref button[data-del]');
  await check(P, '… then a real click on Remove still asks first (the click is not swallowed); No keeps it', `
    const asked = await __w(() => __btn('Yes, remove'), 2000);
    if (asked) __btn('No').click();
    const want = (await __state()).visuals.find(v => v.name === 'Garden test').refs.length;
    const n = await __w(() => !__btn('Yes, remove') && document.querySelectorAll('#refs .ref').length === want, 2000);
    return { ok: !!asked && !!n, line: 'asked ' + !!asked + ', references ' + document.querySelectorAll('#refs .ref').length };`);

  // a section the user is in (the focus inside it) is skipped by the refresh, and drawn by the first refresh after the
  // focus has left it; the words being typed, their focus and the playing clip are kept (the user's ruling, #675 round 4)
  const leaves = `
    const vid = document.querySelector('#stage video'), m = document.getElementById('msg');
    m.focus(); __type(m, 'words after the box');
    const t0 = performance.now();`;
  const kept = `
    const t1 = vid && vid.currentTime, on = vid && await __w(() => vid.currentTime !== t1 && !vid.paused, 3000);
    const keep = m.value === 'words after the box' && document.activeElement === m && document.querySelector('#stage video') === vid && !!on;
    m.value = ''; m.dispatchEvent(new Event('input', { bubbles: true }));`;
  await check(P, 'Garden test\'s clip plays; the focus goes into the tool box, and a refresh leaves the box alone', `
    const vid = await __w(() => document.querySelector('#stage video'));
    if (!vid) return { ok: false, line: 'no video' };
    vid.loop = true; vid.play().catch(() => {});
    const playing = await __w(() => !vid.paused && vid.currentTime > 0.2, 8000);
    document.getElementById('t-blender').focus();
    return { ok: !!playing && document.activeElement.id === 't-blender', line: 'playing ' + !!playing + ', focus on a tool' };`);
  poke('Garden test', v => { v.used.push('blender'); v.log.push({ who: 'builder', text: 'Blender used.', at: '' }); });
  await check(P, '… the server marks a tool while the focus is in the box: the box is not drawn; the focus leaves, and the next refresh marks it, the words, focus and clip kept', `
    const polled = await __w(() => document.querySelector('#log li')?.textContent.includes('Blender used.'), 12000);
    const before = !!document.getElementById('t-blender').closest('label').querySelector('.tag');${leaves}
    const tag = await __w(() => document.getElementById('t-blender').closest('label').querySelector('.tag'), 7000);
    const s = ((performance.now() - t0) / 1000).toFixed(1);${kept}
    return { ok: !!polled && !before && !!tag && keep, line: 'polled ' + !!polled + ', marked while focused ' + before + ', marked after ' + s + ' s ' + !!tag + ', words, focus and clip kept ' + keep };`);
  await check(P, 'the focus goes into a reference\'s note', `
    const n = document.querySelector('[data-note]'); n.focus();
    return { ok: !!document.activeElement.dataset.note, line: 'focus on a note' };`);
  poke('Garden test', (v, dir) => { const f = L.newFileName('ref', 'png'); fs.writeFileSync(path.join(dir, 'refs', f), makePng(40, 30, [90, 200, 90])); v.refs.push({ file: f, kind: 'image', note: 'from the builder', at: '' }); v.log.push({ who: 'builder', text: 'A new reference.', at: '' }); });
  await check(P, '… the server adds a reference while the focus is in a note: not drawn; the focus leaves, and the next refresh shows it, the words, focus and clip kept', `
    const polled = await __w(() => document.querySelector('#log li')?.textContent.includes('A new reference.'), 12000);
    const want = (await __state()).visuals.find(v => v.name === 'Garden test').refs.length;
    const before = document.querySelectorAll('#refs .ref').length;${leaves}
    const two = await __w(() => document.querySelectorAll('#refs .ref').length === want, 7000);
    const s = ((performance.now() - t0) / 1000).toFixed(1);${kept}
    return { ok: !!polled && before === want - 1 && !!two && keep, line: 'polled ' + !!polled + ', while focused ' + before + ', after ' + s + ' s ' + document.querySelectorAll('#refs .ref').length + ', words, focus and clip kept ' + keep };`);
  await P.close();

  // from a page on another site, in a browser with no cookie yet: the key link, then a plain link; both open the page
  if (other) {
    const R = await open({ width: 1280, height: 900, dark: false, fresh: true });
    const opened = `
      const ok = await __w(() => document.querySelector('#list button'));
      const h1 = document.querySelector('h1')?.textContent;
      return { ok: !!ok && location.origin === '${base}' && location.search === '' && h1 === 'My visuals', line: location.origin + location.pathname + location.search.replace(/k=.*/, 'k=…') + ' · ' + h1 };`;
    await R.goto(other);
    await R.clickNav('#key', base);
    await check(R, 'from a page on another site, with no cookie yet: the key link opens the page', opened);
    await R.goto(other);
    await R.clickNav('#plain', base);
    await check(R, 'from a page on another site: a plain link opens the page too (the cookie is Lax)', opened);
    await R.close();
  }

  // phone and laptop, light and dark: no sideways scroll; the colours follow the system
  for (const [width, height, dark] of [[390, 844, false], [390, 844, true], [1280, 900, true]]) {
    const Q = await open({ width, height, dark });
    await Q.goto(base + '/');
    await check(Q, `${width} px ${dark ? 'dark' : 'light'}: no sideways scroll, on the list and on a visual; the background follows the system`, `
      await __w(() => document.querySelector('h2'));
      __btn('Garden test').click();
      await __w(() => document.querySelector('#stage img, #stage video, #stage a'));
      const wide = document.documentElement.scrollWidth, bg = getComputedStyle(document.body).backgroundColor;
      const lum = bg.match(/\\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0) / 3;
      const okBg = ${dark} ? lum < 60 : lum > 200;
      return { ok: wide <= innerWidth && okBg, line: 'scrollWidth ' + wide + ' / ' + innerWidth + ', background ' + bg };`);
    await Q.close();
  }
  return out;
}

// ---- on the Mac: node tools/ideas-tracker/click-checks.mjs ----
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-click-'));
  process.on('exit', () => fs.rmSync(dataDir, { recursive: true, force: true }));
  const play = await startPlaySite();
  seed(dataDir, { playPort: play.port });
  const srv = await startServer({ dataDir, address: '127.0.0.1', port: 0 });
  const chrome = await launchChrome({ path: process.env.CHROME || DEFAULT_CHROME, prefix: 'ideas-click-', name: 'ideas-tracker click' });
  const errors = [];
  const other = await startOtherSite(srv.links);
  const open = async ({ width, height, dark, fresh }) => {
    if (fresh) await chrome.send('Storage.clearCookies', {});
    const p = await chrome.openPage({ url: 'about:blank', width, height, domains: ['Runtime'] });
    await chrome.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }, p.sessionId);
    chrome.on(m => { if (m.sessionId === p.sessionId && m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
    const goto = url => new Promise((r, j) => {
      const to = setTimeout(() => j(new Error(`no load: ${url}`)), 15e3);
      chrome.on(m => { if (m.sessionId === p.sessionId && m.method === 'Page.loadEventFired') { clearTimeout(to); r(); } });
      chrome.send('Page.navigate', { url }, p.sessionId);
    });
    // the navigation itself: the main frame commits a page on that origin, then that page's load event (review #665, round 4)
    const clickNav = (sel, origin) => new Promise((r, j) => {
      const to = setTimeout(() => j(new Error(`no page on ${origin} after clicking ${sel}`)), 15e3);
      let there = false;
      chrome.on(m => {
        if (m.sessionId !== p.sessionId) return;
        if (m.method === 'Page.frameNavigated' && !m.params.frame.parentId) there = new URL(m.params.frame.url).origin === origin;
        else if (m.method === 'Page.loadEventFired' && there) { clearTimeout(to); r(); }
      });
      p.evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`).catch(j);
    });
    // a real press and release of the mouse at the middle of what the selector names (pointer events, focus moves)
    const clickReal = async sel => {
      const at = await p.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 20), y: b.top + b.height / 2 }; })()`);
      if (!at) throw new Error(`nothing to click: ${sel}`);
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await chrome.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }, p.sessionId);
    };
    return { goto, evaluate: p.evaluate, clickNav, clickReal, close: p.close };
  };
  let res;
  try { res = await clickChecks(open, srv.links, other.url, makePoke(dataDir)); } finally { await chrome.close(); await srv.close(); await other.close(); await play.close(); }
  for (const r of res) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}: ${r.line}`);
  if (errors.length) console.log(`FAIL page errors: ${errors.join(' | ')}`);
  const bad = res.filter(r => !r.ok).length + (errors.length ? 1 : 0);
  console.log(`${res.length - res.filter(r => !r.ok).length}/${res.length} checks passed${errors.length ? ', page errors' : ''}`);
  process.exit(bad ? 1 : 0);
}
