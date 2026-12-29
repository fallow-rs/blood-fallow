#!/usr/bin/env bash
# Finds or installs a blood-fallow binary and writes its path to the `binary` output.
# A release binary must match SHA256SUMS, have build provenance from the release workflow
# and report the requested version.
set -euo pipefail

repo=fallow-rs/blood-fallow
releases=${BLOOD_FALLOW_RELEASES_URL:-https://github.com/$repo/releases}

fail() { echo "::error::$1"; exit 2; }

case $INSTALL in
  path)
    binary=$(command -v blood-fallow) || fail "install: path needs blood-fallow on the PATH"
    echo "Using $binary"
    echo "binary=$binary" >> "$GITHUB_OUTPUT"
    exit 0
    ;;
  release) ;;
  *) fail "Use release or path for the install option" ;;
esac

case "$(uname -sm)" in
  'Linux x86_64') asset=blood-fallow-linux-x86_64 ;;
  'Linux aarch64') asset=blood-fallow-linux-arm64 ;;
  'Darwin arm64') asset=blood-fallow-macos-arm64 ;;
  *) fail "blood-fallow has no binary for this runner" ;;
esac

if [[ -z $VERSION ]]; then
  VERSION=v$(awk -F '"' '/^    version: / { print $2; exit }' "$GITHUB_ACTION_PATH/package.blood")
fi
if [[ $VERSION == latest ]]; then
  base=$releases/latest/download
elif [[ $VERSION =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  base=$releases/download/$VERSION
else
  fail "Use a tag such as v0.1.0 or latest for the version option"
fi
command -v gh > /dev/null \
  || fail "The runner needs the GitHub CLI (gh) to verify the binary. Install gh, or use install: path"

dir=$(mktemp -d "$RUNNER_TEMP/blood-fallow.XXXXXX")
cd "$dir"
for file in "$asset" SHA256SUMS; do
  curl -fsSL --proto '=https,file' --proto-redir '=https' --tlsv1.2 --retry 3 "$base/$file" -o "$file" \
    || fail "Cannot download $base/$file"
done
awk -v file="$asset" '$2 == file { print $1 "  " file }' SHA256SUMS > checksum
shasum -a 256 -c checksum || fail "$asset does not match SHA256SUMS"
gh attestation verify "$asset" --repo "$repo" --signer-workflow "$repo/.github/workflows/release.yml" \
  || fail "$asset has no valid build provenance"
chmod +x "$asset"
# A verified binary of another release must not replace the requested version.
found=$("./$asset" --version)
if [[ $VERSION != latest && $found != "blood-fallow ${VERSION#v}" ]]; then
  fail "The binary reports '$found', not version ${VERSION#v}"
fi
echo "Installed $found"
echo "binary=$dir/$asset" >> "$GITHUB_OUTPUT"
