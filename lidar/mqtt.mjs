// The home's messages out over MQTT (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, stage 2): what lidar/home.mjs gives, under
// cv/lidar/<name>/, JSON. Loaded by the bridge only with --mqtt; this file imports no package itself: the `mqtt` package
// (lidar/package.json) is imported in connectMqtt() alone, so without --mqtt the bridge runs with no packages.
//   createMqttOut({ client, name }) -> { send(messages), close(), view }   any client with connected, publish(), on()
//   mqttOptions({ name, auth, now }) -> the client's options: the name and password, the last will, no offline queue
//   connectMqtt({ url, name, authFile }) -> a connected-or-connecting client of the `mqtt` package
// Nothing queues: while the client is not connected a retained message only replaces the last one kept for its topic,
// and when it connects (again) the last of each is sent, so a broker that went away gets everything again; `people` is
// sent only while connected and while the socket's own buffer is under MAX_BUFFER, else dropped and counted. The broker
// being missing, slow or stopped never reaches the caller: send() returns at once and never throws.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

export const MQTT = { MAX_BUFFER: 64 * 1024, RECONNECT_MS: 2000, CONNECT_MS: 5000, CLOSE_MS: 1000 };
export const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const prefixOf = name => { if (!NAME.test(name || '')) throw new Error(`--mqtt-name: a plain word, a-z 0-9 - _ (got ${name})`); return `cv/lidar/${name}/`; };

export function createMqttOut({ client, name = 'room', maxBuffer = MQTT.MAX_BUFFER }) {
  const prefix = prefixOf(name), kept = new Map(), view = { sent: 0, kept: 0, dropped: 0, again: 0, faults: 0 };
  let closing = false;   // once offline is said, nothing after it: it must stay the last status
  const pub = (topic, body, retain) => { try { client.publish(topic, body, { qos: retain ? 1 : 0, retain }); view.sent++; } catch { view.faults++; } };
  const busy = () => (client.stream?.writableLength || 0) > maxBuffer;
  client.on('connect', () => { if (closing) return; for (const [topic, body] of kept) { pub(topic, body, true); view.again++; } });
  client.on('error', () => { view.faults++; });   // a refused name or password, a broker gone: counted, never thrown
  return {
    view, prefix,
    send(messages) {
      if (closing) return;
      for (const m of messages || []) {
        const topic = prefix + m.topic, body = m.payload === null ? '' : JSON.stringify(m.payload);   // null: the retained value cleared
        if (m.retain) { kept.set(topic, body); view.kept = kept.size; if (client.connected) pub(topic, body, true); }
        else if (client.connected && !busy()) pub(topic, body, false);
        else view.dropped++;
      }
    },
    // a clean stop: offline said (retained), then the client ended; the last will says the same if the process dies
    close(now = Date.now()) {
      closing = true; const body = JSON.stringify({ v: 1, t: now, state: 'offline' });
      kept.set(prefix + 'status', body);
      // resolves once, in CLOSE_MS at most, whatever the broker does after the publish
      return new Promise(ok => {
        let over = false; const once = () => { if (over) return; over = true; clearTimeout(t); ok(); };
        const force = () => { try { client.end(true); } catch {} once(); }, t = setTimeout(force, MQTT.CLOSE_MS);
        if (!client.connected) return force();
        try { client.publish(prefix + 'status', body, { qos: 1, retain: true }, () => { try { client.end(false, {}, once); } catch { force(); } }); } catch { force(); }
      });
    },
  };
}

// the last will's t is the time of the connect: the broker sends it as it was given
export function mqttOptions({ name = 'room', auth = null, now = Date.now() } = {}) {
  return { clientId: `cv-lidar-${name}-${process.pid}`, clean: true, reconnectPeriod: MQTT.RECONNECT_MS, connectTimeout: MQTT.CONNECT_MS, queueQoSZero: false,
    ...(auth ? { username: auth.username, password: auth.password } : {}),
    will: { topic: prefixOf(name) + 'status', payload: JSON.stringify({ v: 1, t: now, state: 'offline' }), qos: 1, retain: true } };
}

// the name and password: a JSON file { "username": ..., "password": ... } outside the repo, readable by its owner only
export function readAuth(file) {
  const f = path.resolve(file.replace(/^~(?=$|\/)/, os.homedir()));
  if (f === REPO || f.startsWith(REPO + path.sep)) throw new Error(`--mqtt-auth: ${file} is inside the repo; keep it outside (e.g. ~/.cv-lidar-mqtt.json)`);
  const st = fs.statSync(f); if (st.mode & 0o077) throw new Error(`--mqtt-auth: ${file} can be read by others: chmod 600 it`);
  const a = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (typeof a?.username !== 'string' || typeof a?.password !== 'string' || !a.username || !a.password) throw new Error(`--mqtt-auth: ${file} needs { "username": "...", "password": "..." }`);
  return { username: a.username, password: a.password };
}

export async function connectMqtt({ url, name = 'room', authFile = null }) {
  if (!/^mqtts?:\/\/[^/@\s]+$/.test(url || '')) throw new Error(`--mqtt: mqtt://host[:port] or mqtts://host[:port], with no name or password in it (got ${url})`);
  let mqtt; try { mqtt = (await import('mqtt')).default; } catch { throw new Error('--mqtt: the mqtt package is missing: npm ci --prefix lidar'); }
  // the broker takes a name and password (the brief's rules): no file, no connection
  if (!authFile) throw new Error('--mqtt: the name and password are needed: ~/.cv-lidar-mqtt.json or --mqtt-auth <file>, { "username": "...", "password": "..." }, chmod 600');
  const auth = readAuth(authFile);
  return mqtt.connect(url, mqttOptions({ name, auth }));
}
