# History (13 Dec): the image of Puggie's worker container (`puggie-worker`), where the runner, the viewer, test-pr and
# the conductor ran until 13 Dec; they now run in cv-runner (cv-runner.Containerfile). A copy of the box's
# app/slopbot/kit/Containerfile as it stood on 7 Dec. Kept for the rollback (qa/runner/README.md, "The runner's
# container"); not rebuilt from here.
#   fontconfig fonts-dejavu-core: fonts for headless Chromium (the page checks and renders)
#   libatomic1: Node 26 (`$HOME/node-26`, test-pr.sh) needs libatomic.so.1, which the slim image lacks (7 Dec)
FROM docker.io/library/node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git gh curl python3 ripgrep openssh-client less procps fontconfig fonts-dejavu-core libatomic1 \
 && rm -rf /var/lib/apt/lists/*
ENV GIT_TERMINAL_PROMPT=0
