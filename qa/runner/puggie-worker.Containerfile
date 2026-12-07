# The image of Puggie's worker container (`puggie-worker`), where the runner, the viewer, test-pr and the conductor
# run. A copy of the box's app/slopbot/kit/Containerfile as it stands on 7 Dec, kept here because that file is
# Puggie's and not in this repo. Rebuild steps: qa/runner/README.md, "The worker container".
#   fontconfig fonts-dejavu-core: fonts for headless Chromium (the page checks and renders)
#   libatomic1: Node 26 (`$HOME/node-26`, test-pr.sh) needs libatomic.so.1, which the slim image lacks (7 Dec)
FROM docker.io/library/node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git gh curl python3 ripgrep openssh-client less procps fontconfig fonts-dejavu-core libatomic1 \
 && rm -rf /var/lib/apt/lists/*
ENV GIT_TERMINAL_PROMPT=0
