// tools/blender/47-tiger/gpu_timer.mjs: the GPU time of each frame a tool page draws (turntable.html,
// leaf_turntable.html, frame.html), by EXT_disjoint_timer_query_webgl2 round each draw, as
// 47-tiger-leaves-check.mjs --gpu. window.__gpu = { ms: each frame's GPU ms, ext: whether the timer is there };
// turntable.mjs's gpuRounds reads it. One copy for the three pages (2c's review 1).
export function timeFrames(renderer, draw) {
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), pend = [], ms = [];
  window.__gpu = { ms, ext: !!ext };
  const tick = () => {
    for (const p of pend.slice()) if (gl.getQueryParameter(p, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) ms.push(gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(p); pend.splice(pend.indexOf(p), 1);
    }
    const qy = ext && gl.createQuery(); if (ext) gl.beginQuery(ext.TIME_ELAPSED_EXT, qy);
    draw();
    if (ext) { gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push(qy); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
