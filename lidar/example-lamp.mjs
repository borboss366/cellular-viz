// The example of lidar/README.md (the same lines, checked by lidar-mqtt.test.mjs): prints, switches nothing.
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
