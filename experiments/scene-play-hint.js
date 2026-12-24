// scene.html's "▶ Play starts the clock" line (#583). A hosted scene opened by hand sits still until Play is pressed,
// which looks like a frozen or stuttering scene; the line says why. The page's own: scene-host.js and host/controls.js
// are untouched, so the line follows the Play button's clicks, which are the only way the host starts or stops the
// clock (host/controls.js). Never under ?capture=1: there panic.js presses Play itself, the panel is hidden, and the
// stage must stay exactly what the box's checks and the show see.

/** whether the line shows: only on a page that runs a scene, outside capture, while the clock is stopped */
export function playHintShown({ capture = false, failed = false, playing = false } = {}) {
  return !capture && !failed && !playing;
}

/**
 * Wire the line to the host bootHost returned. hint: the line's element (starts hidden); play: the Play button.
 * → { sync() } (sync reads the clock again; the click listener calls it)
 */
export function wirePlayHint({ win, host, hint, play }) {
  const capture = !!(win && win.__capture && win.__capture.on);
  const sync = () => {
    if (!hint) return;
    const playing = !!(host && host.clock && host.clock.playing);
    hint.hidden = !playHintShown({ capture, failed: !host || !!host.failed, playing });
  };
  sync();
  // after host/controls.js's own click listener (wired during bootHost), so the clock has already started or stopped
  if (play && !capture && typeof play.addEventListener === 'function') play.addEventListener('click', sync);
  return { sync };
}
