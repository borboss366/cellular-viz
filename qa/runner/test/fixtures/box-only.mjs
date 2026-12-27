// The box-only browser tests (#205): they drive the box's Linux chrome-headless-shell through Playwright from QA_HOME,
// and that shell aborts without the runner container's fontconfig. Off Linux they can never run, so each one calls
// this as its first statement, before it reads the runner settings, and skips with the reason: a Mac with runner
// settings and Playwright (a worker's RUNNER_ENV) used to reach the fontconfig check and fail eight of them ("8 fail,
// box-only" on every Mac run, read past). All of them are BOX_ONLY in mac-skip.test.mjs.
export function notTheBox(platform = process.platform) {
  return platform === 'linux' ? null : `box only: needs the box's Linux chrome-headless-shell and fontconfig (#205); this is ${platform}`;
}
