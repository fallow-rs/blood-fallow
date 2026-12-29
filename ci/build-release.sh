#!/usr/bin/env bash
set -euo pipefail

version=0.0.26
case "$(uname -sm)" in
  'Linux x86_64') platform=linux-x86_64 ;;
  'Linux aarch64') platform=linux-arm64 ;;
  'Darwin arm64') platform=macos-arm64 ;;
  *) echo "Unsupported Blood platform" >&2; exit 2 ;;
esac
if [[ $platform != "$1" ]]; then echo "Expected $1, got $platform" >&2; exit 2; fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
archive=blood-$version-$platform.tar.gz
curl -fsSL --retry 3 "https://github.com/anomalyco/blood/releases/download/v$version/$archive" -o "$work/$archive"
awk -v file="$archive" '$2 == file' ci/blood-sha256.txt > "$work/checksum"
(
  cd "$work"
  shasum -a 256 -c checksum
  tar xzf "$archive"
)
export PATH="$work:$PATH"
blood --version
nice blood test
nice blood check
nice blood lint
mkdir -p dist
asset=blood-fallow-$platform
nice blood build --release -o "dist/$asset"
"dist/$asset" --version
if [[ ${GITHUB_REF_TYPE:-} == tag && $("dist/$asset" --version) != "blood-fallow ${GITHUB_REF_NAME#v}" ]]; then
  echo "The tag and the CLI version must match" >&2
  exit 2
fi
BLOOD_FALLOW="dist/$asset" nice node --test scripts/report.test.mjs
"dist/$asset" --report-only --json-file "$work/report.json" -fsarif -o "$work/direct"
"dist/$asset" report --from "$work/report.json" -fsarif -o "$work/replay"
cmp "$work/direct" "$work/replay"
(cd dist && shasum -a 256 "$asset" > "$asset.sha256")
