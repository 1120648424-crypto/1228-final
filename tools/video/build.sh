#!/bin/bash
set -euo pipefail
if [[ $# != 1 || $1 != /* || -d "$1" ]]; then
  printf 'Usage: %s "/absolute/path/arena-movie"\n' "$0" >&2
  exit 64
fi
base=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$(dirname "$1")"
export CLANG_MODULE_CACHE_PATH="${TMPDIR:-/tmp}/GrandstandMovieSwiftCache"
mkdir -p "$CLANG_MODULE_CACHE_PATH"
/usr/bin/xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library -O \
  "$base/Movie.swift" "$base/Encode.swift" "$base/Verify.swift" \
  -framework AVFoundation -framework ImageIO -framework CoreMedia \
  -framework CoreVideo -framework CoreGraphics -framework UniformTypeIdentifiers -o "$1"
printf '%s\n' "$1"
