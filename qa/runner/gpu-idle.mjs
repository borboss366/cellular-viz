#!/usr/bin/env node
// The GPU busy check for qa/test-pr.sh (#144: a busy GPU is "busy, will retry", never a FAIL), with the runner's own
// settings and reading (gpu.mjs: GPU_BUSY_FILE, GPU_IDLE_MAX, GPU_IDLE_SECS, GPU_SAMPLE_HZ). Run with the GPU lock held.
//   node gpu-idle.mjs wait <minutes>   wait until the GPU stays idle for GPU_IDLE_SECS; exit 0, or 3 after <minutes>
//   node gpu-idle.mjs now              sample GPU_IDLE_SECS now: exit 0 when idle, 3 when busy (the readings printed)
// No busy file (the Mac): idle at once. The test run's own browsers are gone when "now" is asked, so busy then is
// another client's (ollama's model on the host; the runner's container cannot see its processes).
import { GPU, readGpuBusy, busyAfter } from './gpu.mjs';

const [mode, arg] = process.argv.slice(2);
if (mode === 'now') {
  const r = await busyAfter();
  console.log(r.readings.length ? `GPU ${r.busy ? 'busy' : 'idle'}: ${r.readings.join(', ')} % (idle ≤ ${GPU.idleMax} %)` : `no reading from ${GPU.file}: taken as idle`);
  process.exit(r.busy ? 3 : 0);
} else if (mode === 'wait') {
  const end = Date.now() + Math.max(0, +arg || 0) * 60e3, need = Math.ceil(GPU.idleSecs * GPU.hz);
  let calm = 0, last = [], said = 0;
  for (;;) {
    const b = readGpuBusy();
    if (b === null) { console.log(`no reading from ${GPU.file}: taken as idle`); process.exit(0); }
    last = [...last, b].slice(-4);
    calm = b <= GPU.idleMax ? calm + 1 : 0;
    if (calm >= need) { console.log(`GPU idle: ${last.join(', ')} %`); process.exit(0); }
    if (Date.now() >= end) { console.log(`GPU busy: ${last.join(', ')} % (idle ≤ ${GPU.idleMax} %)`); process.exit(3); }
    if (Date.now() - said > 60e3) { console.log(`waiting for an idle GPU: ${b} %`); said = Date.now(); }
    await new Promise(r => setTimeout(r, 1000 / GPU.hz));
  }
} else { console.error('usage: node gpu-idle.mjs wait <minutes> | now'); process.exit(2); }
