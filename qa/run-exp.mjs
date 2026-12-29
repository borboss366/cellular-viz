// qa/run.mjs's --exp, as a name: a page in experiments/ (26-lattice-gas.html -> 26-lattice-gas), or a scene on the
// scene host by its module (scene.html?s=06-lenia-effects -> 06-lenia-effects), not by scene.html. run.mjs files its
// runs under the qa/ folder of that name's number. Pure, so qa/runner/test/retired-tools.test.mjs loads it without
// Playwright (#703).
export function expName(exp) {
  return String(exp).match(/^scene\.html\?(?:.*&)?s=([\w-]+)/)?.[1] || String(exp).replace(/\.html$/, '');
}
