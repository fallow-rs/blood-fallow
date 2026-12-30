#!/usr/bin/env bash
# Tests action/install.sh and the script of ci/gitlab-ci.yml with a local release and a stub of gh.
set -euo pipefail

root=$(CDPATH='' cd -- "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

case "$(uname -sm)" in
  'Linux x86_64') asset=blood-fallow-linux-x86_64 ;;
  'Linux aarch64') asset=blood-fallow-linux-arm64 ;;
  'Darwin arm64') asset=blood-fallow-macos-arm64 ;;
  *) echo "Unsupported platform" >&2; exit 2 ;;
esac

# A release at $work/releases with a program that reports its version and arguments.
release() {
  local dir=$work/releases/$1
  mkdir -p "$dir"
  cat > "$dir/$asset" <<STUB
#!/bin/sh
if [ "\$1" = --version ]; then echo "blood-fallow $2"; else echo "\$@" >> "$work/calls"; fi
STUB
  (cd "$dir" && shasum -a 256 "$asset" > SHA256SUMS)
}
version=$(awk -F '"' '/^    version: / { print $2; exit }' "$root/package.blood")
release "download/v$version" "$version"
release download/v9.0.0 9.0.0
release download/v8.0.0 7.0.0
release latest/download 9.0.0
release download/v6.0.0 6.0.0
echo changed >> "$work/releases/download/v6.0.0/$asset"

mkdir "$work/bin"
cat > "$work/bin/gh" <<STUB
#!/bin/sh
echo "\$@" >> "$work/gh"
exit "\${GH_STATUS:-0}"
STUB
chmod +x "$work/bin/gh"

# expect <name> <exit code> <text in the output> <command...>
expect() {
  local name=$1 code=$2 text=$3 status=0
  shift 3
  "$@" > "$work/log" 2>&1 || status=$?
  if [[ $status == "$code" ]] && grep -qF -- "$text" "$work/log"; then
    echo "ok   $name"
  else
    echo "FAIL $name: exit $status, expected $code with '$text'"
    cat "$work/log"
    failures=$((failures + 1))
  fi
}

# shellcheck disable=SC2329 # expect calls it
install() {
  : > "$work/output"
  env PATH="$work/bin:$PATH" RUNNER_TEMP="$work" GITHUB_OUTPUT="$work/output" GITHUB_ACTION_PATH="$root" \
    BLOOD_FALLOW_RELEASES_URL="file://$work/releases" INSTALL=release VERSION= "$@" \
    bash "$root/action/install.sh"
}
expect "the action installs the version of its own ref" 0 "Installed blood-fallow $version" install
binary=$(sed -n 's/^binary=//p' "$work/output")
expect "the output is the binary" 0 "blood-fallow $version" "$binary" --version
expect "the provenance must come from the release workflow" 0 \
  "--signer-workflow fallow-rs/blood-fallow/.github/workflows/release.yml" cat "$work/gh"
expect "a tag selects a release" 0 "Installed blood-fallow 9.0.0" install VERSION=v9.0.0
expect "latest selects the newest release" 0 "Installed blood-fallow 9.0.0" install VERSION=latest
expect "a binary of another version stops" 2 "not version 8.0.0" install VERSION=v8.0.0
expect "a wrong checksum stops" 2 "does not match SHA256SUMS" install VERSION=v6.0.0
expect "a binary without provenance stops" 2 "no valid build provenance" install GH_STATUS=1
expect "a missing release stops" 2 "Cannot download" install VERSION=v5.0.0
expect "an invalid version stops" 2 "Use a tag" install VERSION=9.0
expect "an unknown install method stops" 2 "Use release or path" install INSTALL=source
expect "path needs a binary" 2 "on the PATH" install INSTALL=path
cp "$binary" "$work/bin/blood-fallow"
expect "path uses the binary on the PATH" 0 "Using $work/bin/blood-fallow" install INSTALL=path
expect "path gives the binary" 0 "binary=$work/bin/blood-fallow" cat "$work/output"

# shellcheck disable=SC2329 # expect calls it
check() {
  (cd "$work" && env RUNNER_TEMP="$work" GITHUB_OUTPUT="$work/output" GITHUB_STEP_SUMMARY="$work/summary" \
    BLOOD_FALLOW="$binary" REPORT_ONLY=false FAIL_ON_FINDINGS=false PROJECT_ROOT=. "$@" bash "$root/action/run.sh")
}
check PROJECT_ROOT=.
expect "the action checks a project" 0 "--report-path-prefix=. --format github-annotations" cat "$work/calls"
expect "a missing project folder is not a failed gate" 2 "::error::The folder" check PROJECT_ROOT=missing

bash "$root/tests/gitlab-script.sh" > "$work/gitlab.sh"
mkdir -p "$work/checkout/pkg" "$work/outside"
# The template uses sha256sum, which macOS can miss.
command -v sha256sum > /dev/null || printf '#!/bin/sh\nexec shasum -a 256 "$@"\n' > "$work/bin/sha256sum"
chmod +x "$work/bin/"*
# shellcheck disable=SC2329 # expect calls it
gitlab() {
  (cd "$work/checkout" && env PATH="$work/bin:$PATH" BLOOD_FALLOW_RELEASES_URL="file://$work/releases" \
    BLOOD_FALLOW_ROOT=. BLOOD_FALLOW_VERSION=latest "$@" sh "$work/gitlab.sh")
}
expect "the GitLab job installs the newest release" 0 "$asset: OK" gitlab BLOOD_FALLOW_ROOT=pkg
expect "the GitLab job gives the project folder" 0 "--report-path-prefix=pkg --format codeclimate" cat "$work/calls"
expect "the GitLab job stops on a wrong checksum" 1 "FAILED" gitlab BLOOD_FALLOW_VERSION=v6.0.0
expect "the GitLab job stops on an invalid version" 2 "Use a tag" gitlab BLOOD_FALLOW_VERSION=main
expect "the GitLab job stops outside the checkout" 2 "inside the checkout" gitlab BLOOD_FALLOW_ROOT=../outside

exit "$((failures > 0))"
