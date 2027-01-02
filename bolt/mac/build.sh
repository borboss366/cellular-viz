#!/bin/bash
# Builds both parts in this folder. Needs ~/femto-bolt/depth (made by setup-mac.sh) and Xcode. No sudo.
set -euo pipefail
cd "$(dirname "$0")"
d="$(cd ../depth && pwd)"
clang++ -O2 -std=c++14 -Wall -I"$d/OrbbecSDK_v2/include" -I"$d/build/src/generated" bolt_stream.cpp \
  "$d/build/macOS/lib/libOrbbecSDK.2.dylib" -Wl,-rpath,"$d/build/macOS/lib" -o bolt_stream &
c=$!
swiftc -O viewer.swift -o viewer
wait "$c"
