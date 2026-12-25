// The box-only browser tests (#205): they drive the box's Linux chrome-headless-shell through Playwright from QA_HOME,
// and that shell aborts without the runner container's fontconfig. Off Linux they can never run, so they skip with
// this reason, before anything else: a Mac with runner settings and Playwright (a worker's RUNNER_ENV) used to reach
// the fontconfig check and fail all eight ("8 fail, box-only" on every Mac run, read past).
export function notTheBox(platform = process.platform) {
  return platform === 'linux' ? null : `box only: needs the box's Linux chrome-headless-shell and fontconfig (#205); this is ${platform}`;
}
