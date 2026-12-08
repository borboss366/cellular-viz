// window.__qa and window.__modules, as the three new-style pages fill them: the shared rows here, the scene's own
// rows (aurora / tunnel, impulses, change, shape, comfort / bang, crossings) from its adapter, then audio-in's
// (beatLog, frame, beatLanes, clockLate, beatWeight, energy, forceConfidence, events, audioIn). panic.js adds
// capture and forceDrop. Live getters, so the box's rows read this frame's numbers.
export function expose(target, o) {
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(o))) Object.defineProperty(target, k, { ...d, configurable: true, enumerable: true });
}

export function fillQa({ win, name, mod, adapter, params, clock, audio, AudioIn, state, ctl, loop, errors, now }) {
  const { default: scene, MACROS, TRIGGERS } = mod;
  const qa = win.__qa || (win.__qa = {});
  const S = scene.qa;
  win.__modules = { [name]: { macros: Object.fromEntries(MACROS.map(m => [m.slot, m.name])), triggers: TRIGGERS.map(t => ({ slot: t.slot, name: t.name })), inputs: scene.inputs, perf: scene.perf } };
  expose(qa, {
    errors, setMacro: (i, v) => ctl.setMacro(i, v), pressTrigger: (i, holdMs = 0) => ctl.pressTrigger(i, holdMs),
    // the calls a scene has: no row that would throw (a scene without release or setRenderScale has neither row)
    ...(typeof scene.release === 'function' || adapter.controls ? { releaseTrigger: i => ctl.releaseTrigger(i) } : {}), triggers: TRIGGERS, clock,
    get beats() { return loop.beatsNow(now()); }, get bars() { return loop.beatsNow(now()) / params.bpb; }, get bpm() { return params.bpm; },
    // the beat gain: this frame's terms, and a stand-in g for tests (null: clock.beatGain(?beatKnob) again)
    get beat() { return { ...((S.metrics && S.metrics.beat) || {}), knob: params.beatKnob, fixed: params.beatGain, fake: state.qaBeatG }; },
    fakeBeatGain: g => { state.qaBeatG = g === null || g === undefined || !Number.isFinite(+g) ? null : Math.max(0, Math.min(3, +g)); return state.qaBeatG; },
  });
  expose(qa, adapter.qa({ S, params, state }));
  expose(qa, {
    get view() { return S.view; }, get metrics() { return S.metrics; },
    get macros() { return MACROS.map((m, i) => ({ slot: m.slot, name: m.name, label: m.label, value: params.macro[i], default: m.default })); },
    get triggerLog() { return S.triggerLog; }, get triggerEnv() { return S.triggerEnv; },
    ...(typeof scene.setRenderScale === 'function' ? { setRenderScale: s => scene.setRenderScale(s) } : {}),
  });
  if (adapter.qaTail) expose(qa, adapter.qaTail({ S, params, state }));
  AudioIn.qa(audio, qa);
  return qa;
}

// the error rows alone, for the panic path before a scene is running (a bad name, a module that does not load)
export function failQa(win, errors) {
  const qa = win.__qa || (win.__qa = {});
  expose(qa, { errors });
  return qa;
}
