// The Photo Factory's made test pictures (docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md, "Guests' photos are private data"),
// drawn by script in a page: tools/made-pictures/make.mjs runs this in its own headless Chrome and saves the results.
// Guests' photos are never used to build or test; these stand in for them everywhere (the box, stills, clips).
// Exposes window.MADE = { pictures: { name: canvas }, clipFrame(i, n, fps): canvas (frame i of n, at fps frames a second) }. No randomness: every run draws the same.
(() => {
  function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
  function circle(g, x, y, r, col) { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill(); }
  function label(g, t, x, y, px, col) { g.fillStyle = col; g.font = `bold ${px}px Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.fillText(t, x, y); }

  // colour bars, a grey ramp (banding shows here) and a black strip
  function colourCard() {
    const [c, g] = cv(800, 600);
    const bars = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
    bars.forEach((b, i) => { g.fillStyle = b; g.fillRect(Math.floor(i * 800 / 7), 0, Math.ceil(800 / 7) + 1, 400); });
    const gr = g.createLinearGradient(0, 0, 800, 0); gr.addColorStop(0, '#000'); gr.addColorStop(1, '#fff');
    g.fillStyle = gr; g.fillRect(0, 400, 800, 100);
    g.fillStyle = '#111'; g.fillRect(0, 500, 800, 100);
    label(g, 'TEST CARD', 400, 568, 48, '#ddd');
    return c;
  }
  // a face made of circles: a photo is somebody's face, so the scenes are tuned on one (any distortion shows at once)
  function face() {
    const [c, g] = cv(640, 800);
    const bg = g.createLinearGradient(0, 0, 0, 800); bg.addColorStop(0, '#2f6f73'); bg.addColorStop(1, '#183c48');
    g.fillStyle = bg; g.fillRect(0, 0, 640, 800);
    g.fillStyle = '#d89a78'; g.fillRect(272, 520, 96, 150);                         // neck
    circle(g, 320, 930, 330, '#8c2a2a');                                              // shoulders
    circle(g, 320, 610, 46, '#d89a78');                                               // the neckline
    for (let i = 0; i <= 14; i++) { const a = Math.PI * (1.05 + 0.9 * i / 14); circle(g, 320 + 200 * Math.cos(a), 350 + 200 * Math.sin(a), 62, '#4a2a18'); }
    circle(g, 128, 380, 38, '#d89a78'); circle(g, 512, 380, 38, '#d89a78');          // ears
    circle(g, 320, 370, 190, '#e0a582');                                              // head
    circle(g, 225, 440, 34, 'rgba(230,110,110,0.35)'); circle(g, 415, 440, 34, 'rgba(230,110,110,0.35)');
    for (const x of [250, 390]) { circle(g, x, 330, 32, '#f4f1ea'); circle(g, x + 4, 334, 15, '#22160f'); circle(g, x + 9, 328, 5, '#fff'); }
    circle(g, 320, 400, 16, '#c98563');                                               // nose
    for (let i = 0; i < 9; i++) { const a = Math.PI * (0.18 + 0.64 * i / 8); circle(g, 320 + 80 * Math.cos(a), 410 + 60 * Math.sin(a), 9, '#b8323a'); }
    return c;
  }
  // the light limit's case: almost all white
  function brightCard() {
    const [c, g] = cv(800, 600); g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, 800, 600);
    circle(g, 400, 280, 160, '#efefea'); label(g, 'BRIGHT', 400, 300, 64, '#e2e2dc'); return c;
  }
  // a photo taken in a dark room: almost all black
  function darkCard() {
    const [c, g] = cv(800, 600); g.fillStyle = '#050507'; g.fillRect(0, 0, 800, 600);
    circle(g, 400, 280, 160, '#111116'); label(g, 'DARK', 400, 300, 64, '#1c1c22'); return c;
  }
  // a phone held upright, taller than any frame
  function tall() {
    const [c, g] = cv(450, 1000);
    const s = g.createLinearGradient(0, 0, 0, 1000); s.addColorStop(0, '#1a2a6c'); s.addColorStop(0.7, '#b21f1f'); s.addColorStop(1, '#fdbb2d');
    g.fillStyle = s; g.fillRect(0, 0, 450, 1000);
    const cols = ['#ffd166', '#06d6a0', '#118ab2', '#ef476f', '#f4f1de'];
    for (let i = 0; i < 9; i++) circle(g, 225 + 40 * Math.sin(i * 1.3), 900 - i * 95, 50 - i * 2, cols[i % 5]);
    label(g, 'TALL', 225, 980, 40, '#222'); return c;
  }
  // a panorama, wider than any frame
  function wide() {
    const [c, g] = cv(1200, 400);
    const s = g.createLinearGradient(0, 0, 0, 400); s.addColorStop(0, '#87b5e0'); s.addColorStop(1, '#f2d9a6');
    g.fillStyle = s; g.fillRect(0, 0, 1200, 400); circle(g, 950, 120, 55, '#fff3c4');
    [['#5b8a5a', 250, 0.004], ['#3d6b4a', 300, 0.006], ['#244d38', 350, 0.009]].forEach(([col, y, f]) => {
      g.fillStyle = col; g.beginPath(); g.moveTo(0, 400);
      for (let x = 0; x <= 1200; x += 10) g.lineTo(x, y - 40 * Math.sin(x * f + y));
      g.lineTo(1200, 400); g.fill();
    });
    label(g, 'WIDE', 600, 385, 36, '#e8e8e8'); return c;
  }
  // frame i of n of the made test clip: a ball bouncing across a grid, a turning colour wheel and the time, so a
  // frozen, skipped or reversed frame shows in a still
  function clipFrame(i, n, fps) {
    const [c, g] = cv(640, 360); g.fillStyle = '#0f1a33'; g.fillRect(0, 0, 640, 360);
    g.strokeStyle = '#1f2f55'; g.lineWidth = 2;
    for (let x = 0; x <= 640; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 360); g.stroke(); }
    for (let y = 0; y <= 360; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(640, y); g.stroke(); }
    const t = i / n;
    for (let k = 0; k < 6; k++) {
      g.fillStyle = `hsl(${k * 60}, 70%, 55%)`; g.beginPath(); g.moveTo(560, 90);
      g.arc(560, 90, 44, t * 4 * Math.PI + k * Math.PI / 3, t * 4 * Math.PI + (k + 1) * Math.PI / 3); g.fill();
    }
    circle(g, 70 + 420 * t, 300 - 200 * Math.abs(Math.sin(t * Math.PI * 3)), 30, '#ff8c42');
    const s = i / fps;
    label(g, `TEST CLIP  ${s.toFixed(1).padStart(4, '0')} s`, 260, 44, 26, '#cfd8ea');
    return c;
  }
  window.MADE = {
    pictures: { 'colour-card': colourCard(), face: face(), bright: brightCard(), dark: darkCard(), tall: tall(), wide: wide() },
    clipFrame,
  };
})();
