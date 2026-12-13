# The QA runner's own container, cv-runner (13 Dec: out of Puggie's container). The runner, the viewer, test-pr and the
# conductor's page server run in it with `podman exec`; its main process only keeps it alive (sleep infinity).
# What the QA needs and nothing of Puggie's. Build, create and the unit: qa/runner/README.md, "The runner's container".
#   node 26: the runner, the viewer and the checks (test-pr still runs on $HOME/node-26, its default)
#   git, gh, ca-certificates: the clones, the PR comments, labels and the board (the login lives in $HOME, not here)
#   fontconfig, fonts-dejavu-core: fonts for headless Chromium (the page checks and renders)
#   libatomic1: Node 26 builds that need libatomic.so.1 (7 Dec)
#   python3: beatd's tests and the reference-beat tools' self-tests (the node suite runs them; 8 skip without it)
#   Chromium's libraries and Mesa (EGL, GLES, the DRI drivers): headless Chromium on the GPU (/dev/dri/renderD128
#   comes from the user's containers.conf); until now unpacked by hand into $HOME/qa-libs, which the checks still put
#   first on LD_LIBRARY_PATH
FROM docker.io/library/node:26-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git gh curl procps python3 fontconfig fonts-dejavu-core libatomic1 \
      libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libatspi2.0-0 libcups2 libdbus-1-3 libdrm2 libexpat1 libglib2.0-0 \
      libxkbcommon0 libx11-6 libx11-xcb1 libxcb1 libxext6 libxi6 libxtst6 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
      libgbm1 libpango-1.0-0 libcairo2 libasound2 libegl1 libgles2 libegl-mesa0 libgl1-mesa-dri \
 && rm -rf /var/lib/apt/lists/*
ENV GIT_TERMINAL_PROMPT=0
