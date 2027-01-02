# cellular-viz — brief: the `bodies` input (people and pointers, with or without the lidar)

**27 Dec: `docs/scenes/52-falling-leaves.md` changes how a scene receives bodies ("One input": a scene declares one gesture, `wind`, and an adapter turns bodies into it). The message, the fake walkers with their faults and the lidar bridge stay as written here.**

**2 Jan: `docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md` adds a second way out
of the lidar's bridge, for the home. The `bodies` message stays as
written here.**

Owner, 29 Nov, on the user's request. He wants to start the lidar
scenes before the lidar is on the wall, and to use the same input in
the leaves, the flow scenes and the tunnel, "like a knob".

Owner of the work: the Mac builders. Tests on the box. Stage 1 only
adds files and is safe before the party on 4 Dec.

## The principle

A scene never talks to a device. It reads an input from the scene
host, as it reads a knob. Devices are adapters that publish one
message to the relay. Anything that publishes that message can stand
in for the lidar: a test, a mouse, a tablet, a recording.

This is the shape that worked for the beat sources (one `source`
message, a fake metronome first, the real trackers after).

## The message

One new kind on the relay and the channel, lossy like the levels:

`{ type: 'bodies', v: 1, id, t, bodies: [ { k, x, y, vx, vy, r, age } ] }`

- `id`: the producer's short name (`fake`, `pad`, `replay`, `lidar`).
- `t`: wall time of the measurement, as everywhere else.
- Per body: `k` a number that stays with that body while it is
  tracked; `x` across the picture, -1 to 1; `y` the distance from the
  wall, 0 (at the wall) to 1 (the far end of the room); `vx`, `vy` in
  those units per second; `r` its size in the same units; `age` in
  seconds since it appeared.
- At most 30 messages a second, at most 32 bodies.
- **Positions are in picture terms.** The mapping from the room is the
  producer's job (the bridge's calibration), so no scene knows the
  room.
- An empty list is a valid message: "I am here and see nobody".

The "pointer" message of the Neon Tunnel brief is not built and is
dropped: a pointer is one body. The fuller `pointers` idea of the
owner's brief (the tablet) is this message with `id: 'pad'`.

## Producers

1. **Fake walkers** (`experiments/bodies-fake.mjs`, also runnable in
   node): seeded paths. One person crossing; two crossing; a crowd of
   eight milling; an empty room; one person standing still and waving
   (a small fast oscillation). **With faults on by default**, because
   real data is not clean: position jitter, a 10-a-second update
   rate, short dropouts, two bodies merging into one and splitting
   again with a new `k`.
2. **The pad** (`experiments/pad.html`): drag one or more dots with
   the mouse or fingers. Velocity comes from the motion. For the user
   to play a scene today, and the tablet later.
3. **Replay**: plays a recorded `bodies` file at real speed.
4. **The lidar bridge** (stage 3, when the device is here).

## What the host gives a scene

`experiments/host/bodies.js`, the part of the scene host that does
for bodies what knob pick-up does for knobs:

- `bodies(now)`: the current list, each body moved forward by its
  velocity to this frame (the lidar reports about 10 times a second,
  the screen draws 60), with a cap on how far it predicts.
- A body with no update fades out over a stated time and is then
  dropped. No producer for 2 s: an empty list. Nothing jumps.
- When two producers publish, the scene gets the one the conductor
  has chosen; the default is the newest that is not `fake`.
- A scene **declares** that it takes bodies. The controller turns the
  input on and off per slot (one button, lit), and that state travels
  as the knobs do. Nothing is read back from Resolume.
- Old-style pages that are not on the host yet can import the same
  file directly.

## Shared helpers (so each scene does not invent its own)

In the host's kit, each a few lines over `bodies(now)`:
- **push**: for a fluid: per body, a velocity and dye splat at its
  place, in the fluid's own splat form (13 Flow Lab has one for the
  hits).
- **target**: one point to steer by: the body nearest the wall, or
  the oldest, by a stated rule.
- **wind**: the bodies as moving sources of momentum, for the leaves.

## Stage 1 (now; adds files only)

The message in the relay and `shared-link`, `host/bodies.js`, the
fake walkers, the pad and replay. No scene changes.

Tests:
- node: the fake walkers are deterministic per seed; faults appear at
  their stated rates; prediction never moves a body further than its
  cap; a dropout fades and a return does not jump; two producers
  resolve by the rule.
- relay: `bodies` is lossy and never delays a must-arrive message; a
  late joiner gets no stale bodies.
- A scene with no bodies input draws exactly as before (trivially
  true in stage 1; it becomes a per-scene proof in stage 2).

## Stage 2 (after the party): the consumers, one pull request each

Each changes a scene, so each is kept by the user on the projector.
For every one: **with no bodies the frames are identical to today's**
(the host's proof style), a walker gives a measurable answer along
its path, and the frame time holds with 20 bodies.

1. 29 Neon Tunnel: the outside target is `target` over bodies (this
   replaces part 2 of its brief).
2. 13 Flow Lab (kh, ink, vortex): `push`.
3. The leaves scene (`CELLULAR_VIZ_BRIEF_LIDAR_LEAVES.md`).

## Stage 3 (when the lidar is here): the bridge

A small process on the Mac, in its own folder (`lidar/`), not inside
`beatd`: beat and space are different concerns. It may share the
relay client.

- Reads the scans (Slamtec RPLIDAR C1, about 10 a second); learns the
  empty room; groups what is not background into blobs; tracks them
  with a stable `k`, position, velocity and size; smooths; publishes
  `bodies` at up to 30 a second.
- Calibration: the room to the picture (two corners walked or
  clicked), saved as a venue profile like the visual offset.
- A viewer page: the scan as dots, the background, the blobs with
  their velocity arrows.
- It records the raw scans and the `bodies` it published.
- **Day one with the device:** record ten minutes of people walking,
  crossing and standing together. That recording is the real test
  input from then on. It lives in the private folder on the box,
  never in the repo; the repo keeps only the synthetic walkers.
- Then compare: the fake's faults against what the recording shows,
  and correct the fake's rates once from it.

## The risk, stated

The fake will be kinder than the lidar. The beat sources showed it:
the metronome proved the plumbing and nothing about real music. The
faults in the fake and the day-one recording are the guard. A scene
tuned only on clean walkers is not done.

## Out of scope

The Bolt, skeletons and gestures; more than one lidar; reading
anything from Resolume; any change to the clock.
