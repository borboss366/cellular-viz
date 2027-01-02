# cellular-viz — brief: the lidar's people over MQTT

The user, 2 Jan: "can we make it some general purpose - so the data
from lidar can come not only to the visualisations but for other smart
house features?" and "mqtt idea i like". He builds the home side
himself (lights on and off, Zigbee). This brief ends at the messages.

**In one line:** the lidar's process also publishes who is where, in
metres, over MQTT; the show hears people exactly as it does today.

Built by the Mac builders, tested on the box. It needs neither the
user nor a person in front of the lidar. This page wins over
`docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md` on anything about MQTT; the
`bodies` message and its adapter stay as they are.

## What is there today (read and run on main at 789cc27)

- `lidar/c1.py` reads the device and prints one scan a line.
  `lidar/bridge.mjs` runs it, finds and tracks people
  (`experiments/bodies-scan.mjs`), and sends `bodies` as server-sent
  events on port 8794, to this machine only. 52, 53 and 58 listen
  (`experiments/host/bodies-live.js`).
- So device and scenes are already apart. Three things stop a second,
  non-show listener:

| Found | Why it matters for a home |
|---|---|
| `bodies` is in picture units, and `toBodies` drops everyone outside the picture's rectangle | A home needs metres and the whole room |
| **Someone who keeps still disappears after about 3 minutes.** The empty room is learnt all the time (`ROOM.BG_N` 1500). Run on fake scans at 7 a second: a person standing still for 20 minutes was last seen at 171 s | The light goes off on someone sitting |
| Someone in the room, still, when the process starts is learnt as part of it: seen in 0 of 420 scans in the first minute | The same after every restart |

- The number of people flickers: on a 44 s recording of one person
  walking, the count changed 44 times. Raw counts cannot switch a lamp.
- `t` is the reader's own running clock (`time.monotonic()` in
  `c1.py`), not the time of day. Two machines cannot compare it.
- When the reader stops, `c1.py` asks for the scan to end but sends
  nothing that stops the motor. Whether an A1 keeps turning then was
  not tried.
- The speed of an S2 or S3 (1,000,000 baud) is already in `BAUDS`, and
  a made-up S2 passes the test. No real one has been tried.

Everything below is proposed, not built.

## The shape

```
c1.py -> scans -> bridge.mjs -+-> people in the picture -> port 8794 -> scenes (as today)
                              +-> people in the room, zones -> MQTT -> anything at home
```

- **The show never needs a broker** (the MQTT server that passes the
  messages on). At a gig there is none, and a broker that is down must
  not take the people off the wall. So port 8794 stays, and MQTT is a
  second way out, off unless `--mqtt` is given.
- **Two trackers on the same scans.** The show's keeps today's
  settings, so its output stays the same. The home's has a saved empty
  room that it never relearns by itself.
- Later, if the reader moves to another machine, the bridge on the Mac
  takes the people from MQTT instead (stage 3). Then the show is one
  listener among others in the full sense.

## The messages

All under `cv/lidar/<name>/`, JSON, `v: 1`, `t` in ms since 1970.
`<name>` is a plain word set at the start (`room`).

| Topic | Payload | Sent |
|---|---|---|
| `status` | `{ v, t, state }`: `ready`, `no-room` (no empty room saved yet), `no-scans`, `offline` | on change, retained; `offline` is also the last will |
| `people` | `{ v, t, people: [{ k, x, y, vx, vy, r, age, moving }] }` | each scan, at most 10 a second, not retained |
| `count` | `{ v, t, n, moving }` | on change, retained |
| `zones/<zone>` | `{ v, t, occupied, n, moving, since }` | on change, retained |

- Metres and metres a second, in the room as the viewer shows it, the
  lidar at 0, 0, after "Turn". `k` stays with a person while tracked.
- Retained means a listener that starts later gets the last value at
  once. The last will is what the broker sends by itself when the
  process dies.
- **No data is never "nobody".** In any state but `ready`, `occupied`,
  `n` and `moving` are `null`. After a crash the old values are still
  retained, so a listener reads `status` first. Say so in the page for
  listeners.
- **Zones** are named rectangles in metres (`sofa`, `door`), drawn in
  the viewer beside today's picture rectangle and saved with it. `all`
  always exists and is the whole view.
- **Settled values.** A zone is occupied after someone is in it for
  0.5 s, and empty after nobody is for 10 s (a number per zone).
  `count` settles in the same way. `moving` is over 0.3 m/s for 1 s.
  These numbers are guesses; stage 1 measures them on the recordings.

## The empty room

- A button in the viewer, "The room is empty now", takes about 30 s of
  scans and saves the result as a file. It is loaded at every start.
- A chair moved later is a "person" who never moves. The viewer shows
  how long each one has been still; the button fixes it. No automatic
  relearning, because that is today's fault.
- The file, the zones and any recording stay on the machine, never in
  the repo (`~/.cv-lidar-*`, as the picture's rectangle today).

## Stages, one pull request each

**1. People in the room, no MQTT yet.** A pure module
(`lidar/home.mjs`): tracks in, the messages above out. The saved empty
room, the zones, the viewer's two additions, wall time. Done when:
- **the show's bytes are the same**: the same scans through the bridge
  before and after give identical `bodies` messages, for every set of
  fake walkers and with the home side on and off;
- a person still for 20 minutes stays `occupied`, also across a
  restart;
- on each recording the builder gives the settled count beside the raw
  one: how often it changes, and how often it is wrong for over 2 s;
- no scans for 2 s gives `no-scans` and `null`, never `occupied: false`.

**2. MQTT out.** `--mqtt mqtt://host`, name and password from a file
outside the repo. The `mqtt` package, in a `package.json` of its own in
`lidar/`, loaded only with `--mqtt`: without the flag the bridge runs
with no packages, as today. Done when:
- the box's tests run with a made-up client, because its test run
  installs no packages: topics, retained or not, the last will;
- one more script runs it against a real broker started in the test
  (`aedes`, a test-only package in the same `package.json`), on the
  Mac: a late listener gets the last values, a killed process gives
  `offline`, a broker that goes away and comes back gets everything
  again. Where the packages are missing it says "not run", never PASS;
- **the broker missing, slow or stopped changes nothing on port 8794.**
  Nothing queues: old `people` are dropped;
- a page for listeners (`lidar/README.md`) with the topics, and an
  example of ten lines or so that prints "sofa: on / off" and the
  message a Zigbee2MQTT lamp would get
  (`zigbee2mqtt/<lamp>/set`, `{"state": "ON"}`). It prints; it switches
  nothing.

**3. People in from MQTT.** `--from mqtt`: the bridge on the Mac takes
`people` from the broker, puts them in the picture and serves port 8794.
Only if the reader moves (question 1). The scenes do not change. Done
when the same scans give the same `bodies` both ways, `t` and `k`
apart, and the added delay is measured.

## Testing without anyone in front of it

1. **Fake walkers and fake scans** (`experiments/bodies-fake-scan.mjs`):
   the tests in the repo use only these.
2. **The recorded walks**, private and not in the repo: by hand, with
   `tools/scan-check.mjs` or its like. Only numbers go in the pull
   request.
3. **The real lidar on an empty room.** It can show what the fakes
   cannot: save the empty room, then run for one hour. Report how often
   `all` became occupied with nobody there; the target is 0. Then
   kill the reader (the cable stays in) and check `no-scans`, `offline` and
   the return. One hour, not days: the A1 is a small motor.
   The head asks the user once before the first run with the device.

Not testable this way, and to be said in the report: real people
sitting, and the zones in the real room.

## What a lidar at one height cannot do

It sees one flat slice. Someone lying down, or sitting below that
height, is not there; neither is someone behind another person or a
cupboard. So it can switch a light on well, and should switch one off
only with a long wait. It does not know who anyone is.

## Rules

- **Who is at home is private.** The broker takes a name and password
  and is never reachable from the internet. No test, page or pull
  request holds a real room, a real recording or the home's times.
- Nothing is installed outside the repo folder (no broker, no Homebrew)
  without the user's word. All three stages can be built without it.
- No scene, set, adapter or `SENSOR` number changes. Port 8790 and the
  show are left alone.

## Open questions for the user

1. **Does the reader move to the box, to be always on?** Pick: yes,
   with the Mac as the way for gigs. The lidar then needs to sit within
   a cable of the box. Stages 1 and 2 are the same either way; stage 3
   waits for the answer.
2. **Where does the broker run, and may it be installed?** Pick:
   Mosquitto, on the same machine as the reader. Not needed until he
   connects something real.

## Out of scope

Lamps, Zigbee, any home system and its rules; the depth camera; more
than one lidar; gestures; sending raw scans over MQTT; buying anything.
