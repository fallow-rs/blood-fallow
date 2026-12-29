#!/usr/bin/env bash
# Installs the pinned Blood toolchain in a new folder and adds it to the PATH of the job.
# Usage: bash ci/install-blood.sh <folder>
set -euo pipefail

version=0.0.26
case "$(uname -sm)" in
  'Linux x86_64') platform=linux-x86_64 ;;
  'Linux aarch64') platform=linux-arm64 ;;
  'Darwin arm64') platform=macos-arm64 ;;
  *) echo "Unsupported Blood platform" >&2; exit 2 ;;
esac

root=$(CDPATH='' cd -- "$(dirname "$0")" && pwd -P)
mkdir -p "$1"
cd "$1"
archive=blood-$version-$platform.tar.gz
curl -fsSL --proto '=https' --tlsv1.2 --retry 3 \
  "https://github.com/anomalyco/blood/releases/download/v$version/$archive" -o "$archive"
awk -v file="$archive" '$2 == file' "$root/blood-sha256.txt" > checksum
shasum -a 256 -c checksum
tar xzf "$archive"
"$PWD/blood" --version
echo "$PWD" >> "${GITHUB_PATH:-/dev/null}"
