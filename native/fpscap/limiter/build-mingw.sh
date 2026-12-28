#!/bin/bash
# Cross-build the frame limiter DLL from Linux with llvm-mingw. This is how the binary that was measured on
# 2026-12-28 was produced (llvm-mingw 20261215, x86_64-w64-mingw32-clang++, UCRT). The Windows runners use
# ../build-hook.ps1 instead; the two produce the same DLL from the same source, and a release should say which
# compiler built the bytes it ships.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:-$here/../redline-fpscap-hook.dll}"
x86_64-w64-mingw32-clang++ -std=c++17 -O2 -shared -I"$here/.." \
  -o "$out" "$here/redline-fpscap-hook.cpp" \
  -lpsapi -ld3d11 -ldxgi -ldxguid -luuid -lwinmm -static-libgcc -static-libstdc++
ls -l "$out"
