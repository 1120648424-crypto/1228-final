#!/bin/bash
# Usage from the project root: bash tools/welcome/build.sh /absolute/path/to/new-output [--preview]
# macOS, Xcode Command Line Tools. No network, source footage, fonts or packages to download.
set -euo pipefail
if [[ $# -lt 1 || $# -gt 2 || $1 != /* || ( $# == 2 && $2 != --preview ) ]]; then
  echo "bash tools/welcome/build.sh /绝对路径/新目录 [--preview]" >&2
  exit 64
fi
src=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
dest=$(cd "$1" && pwd)
for f in river.mp4 river.jpg preview.png quarter.png; do
  if [[ -e "$dest/$f" || -L "$dest/$f" ]]; then printf '已有 %s，请选择新目录。\n' "$dest/$f" >&2; exit 1; fi
done
scratch=$(mktemp -d "$dest/.river-build.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
export TMPDIR="$scratch"
export CLANG_MODULE_CACHE_PATH="$scratch/cache"
clang=(xcrun --sdk macosx clang++ -std=c++17 -O3 -fobjc-arc -Wno-missing-braces
       -framework Foundation -framework CoreGraphics -framework CoreText -framework ImageIO)
"${clang[@]}" "$src/Welcome.mm" -o "$scratch/welcome"
if [[ ${2:-} == --preview ]]; then
  "$scratch/welcome" preview "$dest"
  exit
fi
"${clang[@]}" "$src/Poster.mm" -Wno-deprecated-declarations -framework AVFoundation \
  -framework CoreMedia -framework CoreVideo -o "$scratch/poster"
xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library -O \
  "$src/../video/Movie.swift" "$src/Loop.swift" "$src/../video/Verify.swift" \
  -framework AVFoundation -framework ImageIO -framework CoreMedia -framework CoreVideo \
  -framework CoreGraphics -framework UniformTypeIdentifiers -o "$scratch/loop"
"$scratch/welcome" frames "$scratch"
"$scratch/loop" encode "$scratch/frames.txt" "$scratch/river.mp4" --size 1280x720
"$scratch/loop" verify "$scratch/river.mp4" --size 1280x720 --frames 300 --list "$scratch/frames.txt"
"$scratch/poster" "$scratch/river.mp4" "$scratch/river.jpg"
mv "$scratch/river.mp4" "$scratch/river.jpg" "$dest/"
printf '已验证并保存 %s/river.mp4 和 %s/river.jpg\n' "$dest" "$dest"
