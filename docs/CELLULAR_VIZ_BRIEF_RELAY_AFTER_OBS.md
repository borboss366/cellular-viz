# Brief: the relay after OBS (what was built only for OBS Browser Sources)

Written 13 Dec, when the Resolume route was removed (the user: "lets remove
resolume, i wont be using it"; the pull request that removed the IAC bridge,
the OBS slot route `?obs=1` and the Resolume, OBS and NDI checks). That pull
request kept the relay and `?audio=shared` on purpose (the user, 13 Dec:
"keep it", then this brief). Not started; the user decides when.

## Finding

The beat relay (`docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md`) was built for two
reasons. The first was OBS Browser Sources: OBS's browser has no
BroadcastChannel, no audio input and no MIDI. That route is gone. The second
was beat sources. `beatd` (madmom, `docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md`)
reports to the relay, and the conductor picks a source with upper buttons
5/6. That reason still holds. **So the relay stays.** Only what served OBS
alone may go.

## What to find out first (inventory, shown to the user before any change)

For each item: "delete", "edit" or "keep", and why.

- **`?audio=shared` and the levels message.** Built so that a page with no audio
  input could still run its no-beat effects:
  - `experiments/levels.js`, `experiments/levels-host.html`;
  - audio-in.js's `'shared'` mode;
  - the conductor's 30 Hz levels publish;
  - `qa/runner/test/levels.test.mjs`.
  Every page on the stage window opens the line input itself
  (`audio=line&in=BlackHole`). Check that no page, set file or test set still
  asks for `audio=shared`.
- **The page side of the socket:**
  - `shared-link.js`;
  - clock.js loading `relay-lib.js` under conduct-serve's cookie;
  - the slot's socket;
  - panic by the socket.

  In one Chrome the channel already reaches every page. Does any page still
  need the socket? beatd talks to the relay, not to the pages, so the page
  side may be removable while the relay itself stays. Measure it, don't
  assume it.
- **The relay's late state and `resync`.** A page in OBS rejoined after being
  hidden. Does the stage window need the replay when a slot reloads? The
  faders' late state (#501) is one user of it.
- **Tests on the box:**
  - `relay-smoke`;
  - `clock-shared-smoke`;
  - `dive16-smoke`;
  - the relay parts of `slot.test`, `controls2.test` and `controls3.test`.

  Which test the socket only for OBS's sake, and which test what beatd still
  uses?
- **Docs:** `docs/BEAT_RELAY_PROTOCOL.md`, `docs/BEAT_RELAY_DELAY.md`,
  `experiments/relay-delay.html`, `qa/relay-delay.mjs`.

## Limits

- beatd, its messages and the source picker keep working, tested end to end
  as today.
- No scene changes. The stage window, the conductor and the controller behave
  as before.
- The box's run and the independent review as usual. If the answer is "the
  page side still earns its place", say so and change nothing.
