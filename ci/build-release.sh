#!/usr/bin/env bash
# Tests the project, then builds and checks the release binary of this machine in dist/.
# Usage: bash ci/build-release.sh <platform>, with blood on the PATH
set -euo pipefail

case "$(uname -sm)" in
  'Linux x86_64') platform=linux-x86_64 ;;
  'Linux aarch64') platform=linux-arm64 ;;
  'Darwin arm64') platform=macos-arm64 ;;
  *) echo "Unsupported Blood platform" >&2; exit 2 ;;
esac
if [[ $platform != "$1" ]]; then echo "Expected $1, got $platform" >&2; exit 2; fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
nice blood test
nice blood check
nice blood lint
mkdir -p dist
asset=blood-fallow-$platform
nice blood build --release -o "dist/$asset"

# The manifest, the CLI and the reports each hold the version.
version=$(awk -F '"' '/^    version: / { print $2; exit }' package.blood)
if [[ $("dist/$asset" --version) != "blood-fallow $version" ]]; then
  echo "The CLI version is not the package.blood version $version" >&2
  exit 1
fi
# This run also gates the repository on its own rules.
"dist/$asset" --json-file "$work/report.json" -fsarif -o "$work/direct"
if ! grep -q "\"version\":\"$version\"" "$work/report.json"; then
  echo "The version in the reports is not the package.blood version $version" >&2
  exit 1
fi
"dist/$asset" report --from "$work/report.json" -fsarif -o "$work/replay"
cmp "$work/direct" "$work/replay"
BLOOD_FALLOW="dist/$asset" nice node --test tests/report.test.mjs
(cd dist && shasum -a 256 "$asset" > "$asset.sha256")
