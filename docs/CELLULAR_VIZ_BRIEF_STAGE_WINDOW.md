# cellular-viz — brief: the stage window (one Chrome window on the projector that mixes the two slots)

Owner, 2 Dec late, on the user's decision after the session of that
evening (`notes/mac-session-2026-12-02.md`). Owner of the work: the
Mac builders under herdr (`experiments/slot.*`, the conductor and the
controller code are theirs). **Wanted on 3 Dec for a test that
evening, for the party on 4 Dec.**

## Finding

The picture reaches the projector through Chrome windows, an OBS
window capture, NDI and Resolume. On 2 Dec that chain stuttered on
the projector while Chrome itself was smooth. The session narrowed it
to the window capture: the OBS preview stutters too, and OBS's own
rendering does not. The user: the stutter "clearly makes the picture
off the beats", and he could not set the offset properly because of
it. Resolume and OBS also took about 64 % and 60 % of a core.

All that chain does for the show is mix two windows by two faders.

## What is built

**One page, `stage.html`, shown fullscreen by Chrome on the
projector, that holds both slots and mixes them itself.** No capture,
no second program between the scene and the projector.

- **Two layers, each the slot page as it is**: an iframe on
  `slot.html?slot=A` and one on `slot.html?slot=B`, both the size of
  the window, B over A. So everything a slot does today stays and is
  not rebuilt: stepping with the controller's upper buttons 3/4 and
  7/8, the cover on a switch, the four knobs per slot, the panic
  states, `?set=test`, the input label.
- **The mix is two levels, one per layer.** Fader 1 is slot A's level
  and fader 5 is slot B's, the faders under each slot's knobs. A level
  is the layer's opacity, 0 to 1.
- **How the layers add:** light on light (`mix-blend-mode:
  plus-lighter` on B), which is how two layers of light mix on a
  projector. `?blend=over` puts B over A as plain opacity instead.
  One line of CSS each; the user picks by eye.
- **The conductor tells the stage.** When fader 1 or 5 moves, the
  conductor publishes `{ type: 'mix', v: 1, a, b }` (0 to 1) on the
  shared clock's channel, and answers `{ type: 'mix-ask', v: 1 }` with
  the present values, so a reloaded stage is right at once. The stage
  applies a level within one frame, eased over about 30 ms so a fader
  does not step.
- **Start values** with no message yet: A 1, B 0. `?a=` and `?b=`
  set them.
- **The stage shows nothing else**: black background, no text, no
  cursor after a second without movement. `F` goes fullscreen, and a
  click does too (Chrome needs a gesture).
- **A layer at level 0 keeps running**, so it is there the moment its
  fader comes up. That is what the two windows do today.

## The monitor: what the user looks at

The user, 2 Dec: "how would I see the window with the second scene?
I have to guess?" He must not. A layer with its fader down is on the
stage and invisible, so the stage shows it to him elsewhere.

**A second window, `stage-monitor.html`, on the laptop's screen,
opened by the stage** (`M`, or a button before fullscreen). It shows
the **same pixels** as the layers, not a second copy of the scenes:

- Two pictures side by side, slot A and slot B, each as it is
  **before** its fader: B is seen at full while its level is 0.
- Under each: the scene's name, its level as a bar, and "LIVE" when
  the level is above 0.
- A small third picture: the mix as the projector has it.

How the pixels get there: the stage and the monitor are windows of
one site in one browser, so the stage can hand a layer's canvas to
the monitor. Two ways, the worker tries them in this order in the
first half hour and says which holds:

1. `canvas.captureStream()` of each scene's canvas, set as the
   source of a `<video>` in the monitor.
2. Failing that, the stage draws each scene's canvas into the
   monitor's own canvases right after the scene has drawn, at 30
   frames a second.

The monitor is small (each picture about 480x270), and must not cost
the stage a frame: the frame-time table below is taken **with the
monitor open**. If it costs frames, it drops to 15 frames a second
before anything else is given up.

If neither way works by the afternoon of 3 Dec, the fallback is
plain: the conductor's line already names the scene in each slot,
and the user brings fader 5 up a little to look. Say so early; do
not hold the stage for the monitor.

## What stays as it is

- ~~The Resolume route is not removed or changed~~ (the user, 2 Dec).
  **Reversed 13 Dec** (the user: "lets remove resolume, i wont be
  using it"): **the stage window is the only route.** The conductor's
  IAC bridge, the OBS slot route (`?obs=1`) and the Resolume, OBS and
  NDI checks are gone; the Resolume runbook and brief are in
  `docs/done/`. `set.html` and "Open slots" stay.
- `slot.js` is not changed, unless a slot inside a frame needs one
  line to work; say so if it does.
- Scenes are not changed.

## Proof

- **Node tests** for the stage's logic (`stage.js`, in the pattern of
  `slot.js`): a mix message sets the levels; values outside 0 to 1
  are clamped; other messages are ignored; `?blend`, `?a`, `?b`; the
  ask is sent on load. For the conductor: fader 1 and 5 publish the
  mix; the bridge still gets every fader; the answer to the ask.
- **In a browser, on the Mac:** both slots step from the controller
  inside the stage; the panic blackout blacks the stage; a slot's
  knobs still reach its scene.
- **Frame time, the number that decides.** On the user's Mac, the
  stage fullscreen at 1920x1080, OBS and Resolume closed, both levels
  at 1, with `tools/frame-time.mjs` reading each layer: p99 at or
  under 17.5 ms and no run of dropped frames, for three pairs: the
  two lightest scenes, two typical ones, and the two heaviest (Flow
  Lab ink with Flow Lab kh). A table in the pull request. If the
  heavy pair does not hold, say which pairs do; nothing is tuned to
  hide it.
- `runner-test` on the box. The box has no projector: its part is the
  tests.

## The test on 3 Dec (the show helper, with the user)

1. **Before the stage exists, with no new code:** one slot window,
   `slot.html?slot=A`, fullscreen on the projector, OBS and Resolume
   closed. Is the stutter gone? This answers the main question in
   five minutes.
2. The stage fullscreen on the projector. Both faders, both slots
   stepping, a switch during a mix.
3. **The offset is set again** on this route (EQ Calibrate against
   the kick). The +78 ms of 2 Dec was found through the stuttering
   chain and does not carry over. Saved as a profile.
4. The frame-time table, with music playing and madmom steering.

**For 4 Dec:** the stage, if step 2 and 4 hold. If not, one slot
window fullscreen (step 1), with cuts and no mix. The user decides
on the evening of 3 Dec.

## Limits

- No change to how a scene looks or is timed.
- Two scenes at full level add their light. The comfort rows were
  measured per scene, not for a sum. The user mixes by eye; a cap on
  the summed level is a later question, not built here.
- One page, flat in `experiments/` (the show's server serves that
  folder and `host/` only).

## Later, not now

- Effects on the mix (a blur, a colour wash), a cap on the sum, a
  second output.
- ~~Whether Resolume stays in the rig at all~~: decided 13 Dec, it
  does not.
