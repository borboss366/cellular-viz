# The lidar's people over MQTT: a page for listeners

The lidar's bridge (`lidar/bridge.mjs`) can send who is where in the room over MQTT, for anything at home
(`docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md`). The show does not need it: its scenes take people from the bridge's own
port as before, and a broker that is down changes nothing there.

## Running it

```
npm ci --prefix lidar          # once: the mqtt package, in lidar/node_modules (never committed)
node lidar/bridge.mjs --from c1 --python ~/cv-lidar-venv/bin/python3 --mqtt mqtt://<broker>:1883 [--mqtt-name room]
```

- The name and password come from `~/.cv-lidar-mqtt.json` (or `--mqtt-auth <file>`): `{ "username": "...",
  "password": "..." }`, `chmod 600`, outside the repo. Never put them in the URL; the bridge refuses one that has them.
- `--mqtt` switches the home side on (`--home`): open the viewer (`http://localhost:8794/`), empty the room, press
  "The room is empty now" and draw the zones. Both are saved in `~/.cv-lidar-room.json` and `~/.cv-lidar-zones.json`.
- The broker takes a name and password and is never reachable from the internet. Who is at home is private.

## The topics

All under `cv/lidar/<name>/` (`room` unless `--mqtt-name` says otherwise), JSON, `v: 1`, `t` in ms since 1970.
Metres and metres a second, the lidar at 0, 0, as the viewer shows the room after "Turn".

| Topic | Payload | Sent |
|---|---|---|
| `status` | `{ v, t, state }`: `ready`, `no-room` (no empty room saved yet), `no-scans` (none for 2 s), `offline` | on change, retained, QoS 1; `offline` is also the last will |
| `people` | `{ v, t, people: [{ k, x, y, vx, vy, r, age, moving }] }` | each scan, at most 10 a second, not retained, QoS 0; dropped, not queued, while the broker is away or slow |
| `count` | `{ v, t, n, moving }` | on change, retained, QoS 1 |
| `zones/<zone>` | `{ v, t, occupied, n, moving, since }` | on change, retained, QoS 1; `all` is always there, the whole view; an empty message clears a zone that was taken away |

- **Read `status` first.** In any state but `ready`, `occupied`, `n` and `moving` are `null`: no data is never
  "nobody". After a crash or a stop the old values are still retained, and only `status` says `offline` (the last will, whose
  `t` is the time the bridge connected).
- **Settled values.** A zone is occupied once someone has been in it for 0.5 s, and empty once nobody has been for
  10 s; `count` the same. `moving` counts people over 0.3 m/s for 1 s. After a restart, or after `no-scans`, a value
  is sent again only once it is settled, so the last one stays until then.
- `k` stays with a person while they are tracked. `since` is when `occupied` last changed.
- When the broker comes back, the bridge sends the last value of each retained topic again.

## What it cannot see

One flat slice of the room at the lidar's height. Someone lying down or sitting below it, or behind another person or
a cupboard, is not there. So it switches a light on well, and should switch one off only after a long wait. It does
not know who anyone is. A chair moved after the room was saved is a "person" who never moves: the viewer shows how
long each one has been still, and "The room is empty now" fixes it.

## An example: a lamp by a zone

It prints what it would do; it switches nothing (`npm ci --prefix lidar`, then `node lidar/example-lamp.mjs`, with
`MQTT_URL`, `MQTT_USER`, `MQTT_PASS` set):

```js
import mqtt from 'mqtt';
const c = mqtt.connect(process.env.MQTT_URL, { username: process.env.MQTT_USER, password: process.env.MQTT_PASS });
let ready = false, sofa = null;
const show = () => { if (!ready || !sofa || sofa.occupied === null) return;   // no data is not "nobody": leave the lamp be
  console.log(`sofa: ${sofa.occupied ? 'on' : 'off'}`);
  console.log('would send zigbee2mqtt/<lamp>/set', JSON.stringify({ state: sofa.occupied ? 'ON' : 'OFF' })); };
c.on('connect', () => c.subscribe(['cv/lidar/room/status', 'cv/lidar/room/zones/sofa']));
c.on('message', (topic, body) => {
  const m = body.length ? JSON.parse(body) : null;
  if (topic.endsWith('/status')) ready = m?.state === 'ready'; else sofa = m;
  show();
});
```
