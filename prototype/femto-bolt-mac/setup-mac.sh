#!/bin/bash
# Builds the Femto Bolt test for macOS in ~/femto-bolt/depth. Installs nothing, needs no sudo.
# Needs: Xcode command line tools and cmake. Without cargo it uses the library in prebuilt/ (Apple Silicon).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="${1:-$HOME/femto-bolt/depth}"
SDK=10f83215dd06de1286a3bffd37307618ae3ab8cd
KINECT=fe18cd3eb64044d658c8243a418257ecc67d6387
for tool in git cmake; do command -v "$tool" >/dev/null || { echo "missing: $tool"; exit 1; }; done
mkdir -p "$work"

fetch() {   # url, commit, folder, patch
  [ -d "$work/$3/.git" ] && { echo "$3: already there"; return; }
  git init -q "$work/$3"
  git -C "$work/$3" fetch -q --depth 1 "$1" "$2"
  git -C "$work/$3" checkout -q FETCH_HEAD
  git -C "$work/$3" apply "$here/patches/$4"
}
fetch https://github.com/orbbec/OrbbecSDK_v2 "$SDK" OrbbecSDK_v2 orbbec-sdk-v2.patch
fetch https://github.com/ndepalma/kinect_dk "$KINECT" kinect_dk kinect_dk.patch
rm -rf "$work/plugin" "$work/OrbbecSDK_v2/bolt_capture"
cp -R "$here/plugin" "$work/plugin"
cp -R "$here/capture" "$work/OrbbecSDK_v2/bolt_capture"

if command -v cargo >/dev/null; then
  (cd "$work/plugin" && cargo build --release)
  engine="$work/plugin/target/release/libdepthengine.dylib"
else
  (cd "$here/prebuilt" && shasum -a 256 -c libdepthengine.dylib.sha256)
  engine="$here/prebuilt/libdepthengine.dylib"
fi
cmake -S "$work/OrbbecSDK_v2" -B "$work/build" -DCMAKE_BUILD_TYPE=Release \
  -DOB_BUILD_EXAMPLES=OFF -DOB_BUILD_TOOLS=OFF -DOB_BUILD_DOCS=OFF -DOB_BUILD_TESTS=OFF > "$work/cmake.log"
cmake --build "$work/build" -j"$(getconf _NPROCESSORS_ONLN)" > "$work/build.log" 2>&1 || { tail -40 "$work/build.log"; exit 1; }

bin="$(find "$work/build" -type f -name bolt_capture -perm -u+x | head -1)"
ext="$(find "$work/build" -type d -name extensions -path '*/extensions' | while read -r d; do if [ -d "$d/filters" ]; then echo "$d"; fi; done | head -1)"
[ -n "$bin" ] && [ -n "$ext" ] || { echo "the build left no bolt_capture or extensions folder"; exit 1; }
mkdir -p "$ext/depthengine"
cp "$engine" "$ext/depthengine/"
codesign --force --sign - "$ext/depthengine/libdepthengine.dylib"
python3 -c 'import ctypes, sys; ctypes.CDLL(sys.argv[1]).k4a_register_plugin' "$ext/depthengine/libdepthengine.dylib" && echo "depth library loads"
mkdir -p "$work/out"
cat > "$work/run.sh" <<R
#!/bin/bash
# sudo $work/run.sh [fps] [seconds]: streams from the Bolt and saves pictures and raw frames in $work/out
cd "$(dirname "$bin")"
export BOLT_DUMP_DIR="$work/out" BOLT_DUMP_FRAMES="\${BOLT_DUMP_FRAMES:-6}"
"$bin" "$work/out" "\${1:-5}" "\${2:-6}" 2>&1 | tee "$work/out/run.log"
chmod -R a+rX "$work/out"
[ -n "\${SUDO_USER:-}" ] && chown -R "\$SUDO_USER" "$work/out"
R
chmod +x "$work/run.sh"
echo "ready: sudo $work/run.sh"
