// The page of "My visuals" (tools/ideas-tracker/server.mjs; docs/ideas-workspace/TRACKER_BRIEF.md). A port of the
// draft's script: the same layout and words, with the data from the server in place of the samples. Everything typed
// is shown as text (esc), never as markup. What is typed in a box is kept in this browser until the server has it.
{
const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
let S = { role: 'friend', userName: '', visuals: [], textMax: 4000, builder: 'none', play: null }, cur = null, pending = null, show = 'video', askDel = null, timer, busy = false;
const owner = () => S.userName || 'the owner', Owner = () => cap(owner());
const steps = () => ['Idea', 'Being built', 'Your look', `With ${owner()}`, 'A real scene'];
// a build or a change not answered yet: the list and the steps say so, and Finished waits (the user, 28 Dec)
const unanswered = v => (v.requests || []).some(r => (r.kind === 'build' || r.kind === 'change') && (r.state === 'open' || r.state === 'taken'));
const waits = v => (v.step === 0 || v.step === 2) && unanswered(v);   // at "being built" the step itself says it
const live = r => r.state === 'open' || r.state === 'taken';   // a request not answered yet
const line = v => {
  if (waits(v)) return 'Waiting for the builder';
  return S.role === 'user'
    ? ['Your friend is telling it', 'Being built now', 'With your friend', 'Your turn: have a look', 'In the set'][v.step]
    : ['Tell it what you want', 'Being built now', 'Your turn: have a look', `${Owner()} is looking`, 'In the set'][v.step];
};
const turn = v => v.step === (S.role === 'user' ? 3 : 2);
const who = w => S.role === 'user' ? ({ friend: 'Friend', builder: 'Builder', user: 'You' }[w] || w) : ({ friend: 'You', builder: 'Builder', user: Owner() }[w] || w);
const TOOLS = () => [['3d', '3D objects', 'Things in a room, with a camera and lights'], ['field', 'Flowing patterns', 'Water, smoke, light, anything that fills the screen'], ['blender', 'Blender models', 'Shapes made for this visual; takes longer'], ['sketch', 'Drawn sketches first', 'A few pictures to choose from before building'], ['music', 'My own track', 'Try it with your music, not only the metronome'], ['carbon', 'Second builder, Gemini', `Another take on the same idea. ${Owner()} says yes first`]];
const blank = () => ({ id: null, name: 'New idea', step: 0, log: [], refs: [], media: { video: null, stills: [] }, tools: [], used: [], facts: [], requests: [] });
const it = () => cur === null ? pending : S.visuals.find(v => v.id === cur);
const file = (v, sub, f) => `/files/${encodeURIComponent(v.id)}/${sub}/${encodeURIComponent(f)}`;
// the builder's state, one line (TRACKER_BRIEF.md): what hc says of the friend's terminal
const BUILDER = () => ({ working: 'Builder: working', waiting: 'Builder: waiting for you', asleep: 'Builder: asleep (a request wakes it)', needs: `Builder: needs ${owner()}`, none: 'Builder: not set up yet', unknown: 'Builder: not known just now' });
const builder = () => { const b = $('builder'); b.textContent = BUILDER()[S.builder] || BUILDER().unknown; b.dataset.state = S.builder; };
const say = t => { $('toast').textContent = t; clearTimeout(timer); timer = setTimeout(() => $('toast').textContent = '', 4000); };

// the box's text survives a reload or a failed send: kept here until the server has it
// (by the visual's id, 'new' for one not saved yet: never "whichever is open now" once a reply comes back)
const draftKey = id => `ideas-draft:${S.role}:${id ?? 'new'}`;
const draft = {
  get: (id = cur) => { try { return localStorage.getItem(draftKey(id)) || ''; } catch { return ''; } },
  set: (t, id = cur) => { try { t ? localStorage.setItem(draftKey(id), t) : localStorage.removeItem(draftKey(id)); } catch {} },
};
// a reference's note, kept the same way from its first letter until the server has it (null: nothing kept)
const noteKey = (id, f) => `ideas-note:${S.role}:${id}:${f}`;
const noteDraft = {
  get: (id, f) => { try { return localStorage.getItem(noteKey(id, f)); } catch { return null; } },
  set: (id, f, t) => { try { t === null ? localStorage.removeItem(noteKey(id, f)) : localStorage.setItem(noteKey(id, f), t); } catch {} },
};

// every write counts: a state fetched while one was in flight is older than what the page has (review #675)
let writes = 0;
async function api(path, body) {
  writes++;
  try { return await post(path, body); } finally { writes++; }
}
async function post(path, body) {
  let r;
  try {
    r = await fetch(path, body instanceof Blob ? { method: 'POST', body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  } catch { throw new Error('The Mac did not answer. Check the Wi-Fi and try again.'); }
  if (r.status === 403 && !(r.headers.get('content-type') || '').includes('json')) throw new Error('Open your long link once more.');
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) throw new Error(j.error || `It did not work (${r.status}).`);
  return j.visual;
}
// Tool saves: one queue per visual ({ chain, want }), each save sending that visual's newest ticks; a redraw shows
// ticks not saved yet, so a reply that left before a tick never unticks a box (review #665 rounds 1 and 2: one
// global slot dropped a save when another visual was ticked meanwhile)
const queues = new Map();
const queueOf = v => {
  if (v.id == null) return (v.q ??= { chain: Promise.resolve(), want: null });
  if (!queues.has(v.id)) queues.set(v.id, v.q ?? { chain: Promise.resolve(), want: null });
  return queues.get(v.id);
};
const put = v => { const q = queues.get(v.id); if (q?.want) v.tools = q.want; const i = S.visuals.findIndex(x => x.id === v.id); if (i < 0) S.visuals.unshift(v); else S.visuals[i] = v; };
// The first write of a new idea makes it on the server, once (two quick ticks share one create). It answers to the
// idea it was made for: if another visual was opened meanwhile, that one stays open, with its own draft.
function idOf(v) {
  if (v.id != null) return Promise.resolve(v.id);
  v.creating ??= (async () => {
    const made = await api('/api/visuals');
    v.id = made.id;
    if (v.q) queues.set(made.id, v.q);
    const t = draft.get(null);
    if (pending === v) { pending = null; if (t) { draft.set(t, made.id); draft.set('', null); } }
    put(made);
    if (cur === null && !pending) cur = made.id;
    return made.id;
  })().finally(() => { v.creating = null; });
  return v.creating;
}

const list = () => {
  const vs = pending ? [pending, ...S.visuals] : S.visuals;
  $('list').innerHTML = vs.map(v => `<button type="button" data-id="${esc(v.id ?? '')}" aria-current="${v.id === cur}" class="${turn(v) ? 'turn' : ''}">${v.media?.stills?.[0] ? `<img src="${esc(file(v, 'media', v.media.stills[0]))}" alt="">` : '<span class="none"></span>'}<span>${esc(v.name)}<small>${esc(line(v))}</small></span></button>`).join('');
};
const stage = () => {
  const v = it(), m = v.media || { video: null, stills: [] };
  if (!m.video && !m.stills.length) { $('thumbs').innerHTML = ''; liveLink(); return $('stage').innerHTML = `<p>${v.step ? 'The first version is being built. Its video shows up here.' : 'Nothing to see yet. Add references and tick tools if you like, then press Build it.'}</p>`; }
  if (show === 'video' && !m.video) show = 0;
  if (show !== 'video' && !m.stills[show]) show = m.video ? 'video' : 0;
  $('stage').innerHTML = show === 'video' ? `<video src="${esc(file(v, 'media', m.video))}"${m.stills[0] ? ` poster="${esc(file(v, 'media', m.stills[0]))}"` : ''} controls loop muted playsinline></video>` : `<img src="${esc(file(v, 'media', m.stills[show]))}" alt="Still ${show + 1} of ${esc(v.name)}">`;
  // a video this browser cannot play (an iPhone's HEVC in Chrome, say): offer the file instead
  $('stage').querySelector('video')?.addEventListener('error', () => { $('stage').innerHTML = `<p>This video does not play here. <a href="${esc(file(v, 'media', m.video))}" download>Download it</a></p>`; });
  thumbs(); liveLink();
};
// "Play it live": the prototype the workspace serves now, in a new tab (only while its port answers)
const liveLink = () => {
  const v = it(), playUrl = S.play && v?.live ? `${S.play}/experiments/scene.html?s=${encodeURIComponent(v.live)}&clock=metronome&audio=clock` : null;
  $('live').innerHTML = playUrl ? `<a class="btn main" id="play" href="${esc(playUrl)}" target="_blank" rel="noopener">Play it live</a>` : '';
};
const thumbs = () => {
  const v = it(), m = v.media || { video: null, stills: [] };
  if (!m.video && !m.stills.length) { $('thumbs').innerHTML = ''; return; }
  $('thumbs').innerHTML = (m.video ? `<button type="button" data-s="video" aria-pressed="${show === 'video'}">${m.stills[0] ? `<img src="${esc(file(v, 'media', m.stills[0]))}" alt="">` : ''}<span>Video</span></button>` : '') + m.stills.map((s, n) => `<button type="button" data-s="${n}" aria-pressed="${show === n}" aria-label="Still ${n + 1}"><img src="${esc(file(v, 'media', s))}" alt=""></button>`).join('');
};
// what each section that keeps the focus was last drawn from: a poll that had to skip one (its focus) leaves it
// different, and it is drawn once the focus leaves it (review #675 round 2)
const drawn = { refs: null, tools: null };
const toolsKey = v => JSON.stringify([v.tools, v.used]);
const drawTools = () => { const v = it(); $('toolsBox').innerHTML = toolsHtml(v); drawn.tools = toolsKey(v); };
// what the page itself changed in a drawn section is drawn already: the ticks, a note saved (review #675 round 3)
const syncTools = () => { const v = it(); if (v && drawn.tools) drawn.tools = JSON.stringify([v.tools, JSON.parse(drawn.tools)[1]]); };
const syncNote = (file, note) => { if (!drawn.refs) return; const rs = JSON.parse(drawn.refs), r = rs.find(x => x.file === file); if (r) { r.note = note; drawn.refs = JSON.stringify(rs); } };
// A section is never drawn again in the middle of a press: a label or a button torn down between its press and its
// release swallows the click. Behind sections are drawn after the click that ends the press (review #675 round 3).
let pressing = false;
function catchUp() {
  const v = it(); if (!v || !$('refs') || pressing) return;
  const a = document.activeElement;
  if (!$('refs').contains(a) && drawn.refs !== JSON.stringify(v.refs)) refs();
  if (!$('toolsBox').contains(a) && drawn.tools !== toolsKey(v)) drawTools();
}
document.addEventListener('pointerdown', () => { pressing = true; }, true);
function released() {
  if (!pressing) return;
  let done = false;
  const go = () => { if (done) return; done = true; document.removeEventListener('click', go, true); pressing = false; setTimeout(catchUp, 0); };
  document.addEventListener('click', go, true);   // the click this press makes (on a phone it comes after the release)
  setTimeout(go, 600);                            // a press that makes no click
}
document.addEventListener('pointerup', released, true);
document.addEventListener('pointercancel', released, true);
const refs = () => {
  const v = it(), mine = S.role === 'friend';
  drawn.refs = JSON.stringify(v.refs);
  $('refs').innerHTML = v.refs.map((r, n) => {
    const src = esc(file(v, 'refs', r.file));
    const media = r.kind === 'video' ? `<video src="${src}" controls muted playsinline preload="metadata"></video>` : `<img src="${src}" alt="Reference ${n + 1}">`;
    const note = mine ? `<input type="text" data-note="${esc(r.file)}" maxlength="${S.textMax}" aria-label="What you like in reference ${n + 1}" placeholder="What do you like?" value="${esc(noteDraft.get(v.id, r.file) ?? r.note)}">` : (r.note ? `<p class="soft">${esc(r.note)}</p>` : '');
    const del = !mine ? '' : askDel === r.file
      ? `<span class="ask"><b>Remove it?</b><button type="button" data-yes="${esc(r.file)}">Yes, remove</button><button type="button" data-no="1">No</button></span>`
      : `<button type="button" data-del="${esc(r.file)}">Remove</button>`;
    return `<div class="ref">${media}${note}${del}</div>`;
  }).join('') || '<p class="soft">None yet.</p>';
  for (const el of $('refs').querySelectorAll('video')) el.addEventListener('error', () => { const a = document.createElement('a'); a.href = el.getAttribute('src'); a.download = ''; a.textContent = 'This video does not play here: download it'; el.replaceWith(a); });
};
const log = () => { $('log').innerHTML = [...it().log].reverse().map(e => `<li><b>${esc(who(e.who))}</b>${esc(e.text)}</li>`).join('') || '<li class="soft">Nothing yet.</li>'; };
const sayBox = v => {
  const s = v.step, open = [...(v.requests || [])].reverse().find(live);
  const wait = open && S.role === 'friend' ? `<p class="soft wait" id="wait">${open.state === 'taken' ? `The builder has it (request ${esc(open.n)}).` : `Saved. Waiting for the builder (request ${esc(open.n)}).`}</p>` : '';
  if (S.role === 'user') {
    return `<section class="say"><h3><label for="msg">Your note</label></h3><textarea id="msg" rows="2" maxlength="${S.textMax}" placeholder="Your friend sees it under What was said"></textarea><div class="row"><button type="button" class="main" data-user="note">Save note</button>${s === 3 || s === 4 ? '<button type="button" data-user="back">Back to “your look”</button>' : ''}${s === 3 ? '<button type="button" data-user="scene">A real scene</button>' : ''}</div></section>`;
  }
  if (s >= 3) return '';
  return `<section class="say"><h3><label for="msg">${s === 0 ? 'Anything to add?' : 'What should change?'}</label></h3><textarea id="msg" rows="2" maxlength="${S.textMax}" placeholder="${s === 0 ? 'How it feels, what it does on the beat' : 'Too busy, sadder, more birds'}"></textarea><div class="row">${s === 0 ? '<button type="button" class="main" data-do="build">Build it</button>' : '<button type="button" class="main" data-do="change">Send</button>'}${s === 2 ? `<button type="button" data-do="done"${unanswered(v) ? ' disabled title="Wait for the builder’s answer first"' : ''}>It’s finished, give it to ${esc(owner())}</button>` : ''}</div>${wait}</section>`;
};
const stepsHtml = v => steps().map((t, n) => `<li class="${n < v.step ? 'done' : n === v.step ? 'now' : ''}"${n === v.step ? ' aria-current="step"' : ''}><span>${esc(n === v.step && waits(v) ? 'Waiting for the builder' : t)}</span></li>`).join('');
const toolsHtml = v => { const mine = S.role === 'friend'; return `<h3>Build it with</h3><p class="soft" style="margin-bottom:10px">${mine ? 'Tick what you want. Leave it empty and the builder chooses.' : 'What your friend ticked.'}</p>${TOOLS().map(([k, t, d]) => `<label class="tool"><input type="checkbox" id="t-${k}" data-t="${k}"${v.tools.includes(k) ? ' checked' : ''}${mine ? '' : ' disabled'}><span>${esc(t)}<small>${esc(d)}</small></span>${v.used.includes(k) ? '<span class="tag">Used</span>' : ''}</label>`).join('')}`; };
const factsHtml = v => `<h3>Good to know</h3>${v.facts.length ? `<dl>${v.facts.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>` : '<p class="soft">Fills in once the first version is there.</p>'}`;
// the exact kinds the server takes, so an iPhone hands over a JPEG, not a HEIC (the user, 28 Dec)
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm';
const view = () => {
  $('new').hidden = S.role !== 'friend';
  const v = it();
  shown = v ? JSON.stringify(v) : null;
  if (!v) { $('view').innerHTML = `<p class="soft empty">${S.role === 'friend' ? 'Nothing here yet. Press New idea and say what you would like to see.' : 'Nothing here yet.'}</p>`; return; }
  const mine = S.role === 'friend';
  $('view').innerHTML = `<h2>${esc(v.name)}</h2>
<ol id="steps">${stepsHtml(v)}</ol>
<div class="stage" id="stage"></div><div class="thumbs" id="thumbs"></div><div class="live" id="live"></div>
${sayBox(v)}
<div class="two"><section><h3>What was said</h3><ul id="log"></ul></section>
<section><h3>References</h3><div id="refs"></div>${mine ? `<input id="pick" type="file" accept="${ACCEPT}" multiple><label id="drop" for="pick"><b id="dropText">Add pictures or videos</b><br><span class="soft">Drop them here, or tap to choose</span></label>` : ''}</section>
<section id="toolsBox">${toolsHtml(v)}</section>
<section id="factsBox">${factsHtml(v)}</section></div>`;
  const m = $('msg'); if (m) m.value = draft.get();
  drawn.tools = toolsKey(v);
  stage(); refs(); log();
};

// The open visual again, part by part, from what the server says now: the text box is never drawn again (what is
// being typed and the focus stay), the video only when the clip itself changed (one playing goes on playing), the
// references only when nothing in them has the focus (the user, 28 Dec)
let shown = null;
const html = h => { const t = document.createElement('template'); t.innerHTML = h; return t.content; };
function patch(old, v) {
  if (!old || old.id !== v.id || !$('steps')) return view();
  shown = JSON.stringify(v);
  if (old.name !== v.name) document.querySelector('#view h2').textContent = v.name;
  $('steps').innerHTML = stepsHtml(v);
  // the say box: the same box keeps its text area; only its heading, buttons and waiting line are new
  const box = document.querySelector('#view .say'), fresh = html(sayBox(v)).querySelector('.say');
  if (!box || !fresh || !!box.querySelector('[data-user]') !== !!fresh.querySelector('[data-user]')) {
    if (box && fresh) box.replaceWith(fresh); else if (box) box.remove(); else if (fresh) $('live').after(fresh);   // where view() puts it: after "Play it live", beside the video (review #675)
    const m = $('msg'); if (m && fresh) m.value = draft.get();
  } else {
    box.querySelector('h3').replaceWith(fresh.querySelector('h3'));
    const m = $('msg'); m.placeholder = fresh.querySelector('textarea').placeholder;
    box.querySelector('.row').replaceWith(fresh.querySelector('.row'));
    box.querySelector('#wait')?.remove();
    const w = fresh.querySelector('#wait'); if (w) box.append(w);
  }
  const shownMedia = show === 'video' ? old.media?.video : old.media?.stills?.[show], nowMedia = show === 'video' ? v.media?.video : v.media?.stills?.[show];
  if (shownMedia !== nowMedia || !shownMedia) stage();
  else if (JSON.stringify(old.media) !== JSON.stringify(v.media)) thumbs();
  if (!pressing && drawn.refs !== JSON.stringify(v.refs) && !$('refs').contains(document.activeElement)) refs();
  log();
  if (!pressing && drawn.tools !== toolsKey(v) && !$('toolsBox').contains(document.activeElement)) drawTools();
  $('factsBox').innerHTML = factsHtml(v);
  liveLink();
}

// when the page comes back into view, and every 5 s while it is seen (the user, 28 Dec)
let fetching = false;
async function refresh() {
  if (document.hidden || fetching || busy) return;
  fetching = true;
  try {
    const w0 = writes;
    const r = await fetch('/api/state'); if (!r.ok) return;
    const j = await r.json();
    if (writes !== w0 || busy) return;   // a write began or ended meanwhile: this state may be older; the next one is not
    const old = shown === null ? null : JSON.parse(shown), playWas = S.play;
    S.builder = j.builder; S.play = j.play; builder();
    for (const v of j.visuals) put(v);
    S.visuals = S.visuals.filter(v => j.visuals.some(x => x.id === v.id));
    list();
    const v = it();
    if (cur !== null && v && JSON.stringify(v) !== shown) patch(old, v);
    else if (cur !== null && v && playWas !== S.play && $('live')) liveLink();
  } catch {} finally { fetching = false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(refresh, 5e3);
const all = () => { builder(); list(); view(); };

async function addFiles(fs) {
  const files = [...fs]; if (!files.length) return;
  let id; try { id = await idOf(it()); } catch (e) { return say(e.message); }
  for (let n = 0; n < files.length; n++) {
    if ($('dropText')) $('dropText').textContent = `Adding ${n + 1} of ${files.length}…`;
    try { put(await api(`/api/visuals/${encodeURIComponent(id)}/refs`, files[n])); }
    catch (e) { say(`That one did not go up: ${e.message}`); }
  }
  all();
}
async function act(fn, ok) {
  if (busy) return; busy = true;
  try { const v = await fn(); if (v) put(v); if (ok) say(ok); all(); return true; }
  catch (e) { say(e.message); return false; }
  finally { busy = false; }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'new') { pending = blank(); cur = null; show = 'video'; askDel = null; all(); $('msg').focus(); }
  else if ('id' in d && b.closest('#list')) { cur = d.id || null; show = 'video'; askDel = null; all(); }
  else if (d.s) { show = d.s === 'video' ? 'video' : +d.s; stage(); }
  else if (d.del) { askDel = d.del; refs(); }
  else if (d.no) { askDel = null; refs(); }
  else if (d.yes) { const f = d.yes; askDel = null; await act(() => api(`/api/visuals/${encodeURIComponent(cur)}/refs/${encodeURIComponent(f)}/remove`), 'Moved to the bin.'); }
  else if (d.do) {
    const t = $('msg').value.trim();
    if ((d.do === 'build' || d.do === 'change') && !t) { say('Write a few words first.'); return $('msg').focus(); }
    const v = it();
    await act(async () => { const id = await idOf(v); const r = await api(`/api/visuals/${encodeURIComponent(id)}/say`, { do: d.do, text: t }); draft.set('', id); return r; },
      d.do === 'done' ? `${Owner()} gets it now.` : 'Saved.');
  } else if (d.user) {
    const t = $('msg').value.trim();
    if (d.user === 'note' && !t) { say('Write a few words first.'); return $('msg').focus(); }
    const id = cur;
    await act(async () => { const r = await api(`/api/visuals/${encodeURIComponent(id)}/user`, { do: d.user, text: d.user === 'note' ? t : '' }); if (d.user === 'note') draft.set('', id); return r; },
      { note: 'Saved.', back: 'Back with your friend.', scene: 'Marked as a real scene.' }[d.user]);
  }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'pick') { await addFiles(t.files); t.value = ''; }
  else if (t.dataset.t) {
    // this visual's queue: one save at a time, each sending its newest ticks, so the last has every tick
    const v = it(), tools = [...document.querySelectorAll('[data-t]')].filter(x => x.checked).map(x => x.dataset.t);
    const q = queueOf(v);
    v.tools = tools; q.want = tools; if (v === it()) syncTools();
    q.chain = q.chain.then(async () => {
      const w = q.want; if (!w) return;
      try {
        const id = await idOf(v);
        const r = await api(`/api/visuals/${encodeURIComponent(id)}/tools`, { tools: w });
        if (q.want === w) q.want = null;
        put(r); if (v.id === cur) syncTools(); list();
      } catch (err) {
        if (q.want === w) q.want = null;
        say(err.message);
        try { const r = await fetch('/api/state'); if (r.ok) S.visuals = (await r.json()).visuals; } catch {}   // show what is saved
        all();
      }
    });
  } else if (t.dataset.note) {
    const id = cur, f = t.dataset.note, sent = t.value;
    // kept aside until the server has exactly what is kept: letters typed while it was being saved stay kept
    try { put(await api(`/api/visuals/${encodeURIComponent(id)}/refs/${encodeURIComponent(f)}/note`, { note: sent })); if (id === cur) syncNote(f, sent); if ((noteDraft.get(id, f) ?? sent) === sent) noteDraft.set(id, f, null); say('Saved.'); }
    catch (err) { say(err.message); }   // the text stays in the box, and in this browser
  }
});
// the focus leaves a section a poll skipped: draw it now from what the page has
// (from the keyboard; a press waits for its click, above)
document.addEventListener('focusout', () => { if (!pressing) setTimeout(catchUp, 0); });
document.addEventListener('input', e => {
  if (e.target.id === 'msg') draft.set(e.target.value);
  else if (e.target.dataset.note && cur) noteDraft.set(cur, e.target.dataset.note, e.target.value);
});
for (const v of ['dragover', 'dragleave', 'drop']) document.addEventListener(v, e => { const z = e.target.closest?.('#drop'); if (v !== 'dragleave') e.preventDefault(); $('drop')?.classList.toggle('over', v === 'dragover' && !!z); if (v === 'drop' && z) addFiles(e.dataTransfer.files); });

(async () => {
  try {
    const r = await fetch('/api/state');
    if (!r.ok) throw new Error(r.status === 403 ? 'Open your long link once more.' : `The Mac answered ${r.status}.`);
    S = await r.json();
    cur = S.visuals[0]?.id ?? null;
    if (cur === null && S.role === 'friend') pending = null;
    all();
  } catch (e) { $('view').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
})();
}
