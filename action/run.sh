#!/usr/bin/env bash
set -euo pipefail

case "$(uname -sm)" in
  'Linux x86_64') platform=linux-x86_64 ;;
  'Linux aarch64') platform=linux-arm64 ;;
  'Darwin arm64') platform=macos-arm64 ;;
  *) echo "Unsupported runner for blood-fallow" >&2; exit 2 ;;
esac

base=https://github.com/fallow-rs/blood-fallow/releases
if [[ $VERSION == latest ]]; then
  base=$base/latest/download
elif [[ $VERSION =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  base=$base/download/$VERSION
else
  echo "Use a tag such as v0.1.0 or latest" >&2
  exit 2
fi

dir=$(mktemp -d "$RUNNER_TEMP/blood-fallow.XXXXXX")
asset=blood-fallow-$platform
(
  cd "$dir"
  curl -fsSL --retry 3 "$base/$asset" -o "$asset"
  curl -fsSL --retry 3 "$base/SHA256SUMS.txt" -o SHA256SUMS.txt
  awk -v file="$asset" '$2 == file { print $1 "  " file }' SHA256SUMS.txt > checksum
  shasum -a 256 -c checksum
  chmod +x "$asset"
)

workspace=$(pwd -P)
project=$(CDPATH='' cd -- "$PROJECT_ROOT" && pwd -P)
case "$project" in
  "$workspace") prefix=. ;;
  "$workspace"/*) prefix=${project#"$workspace"/} ;;
  *) echo "Use a project inside the checkout" >&2; exit 2 ;;
esac
args=(--root "$project" "--report-path-prefix=$prefix" --format github-annotations --json-file "$dir/report.json" --sarif-file "$dir/report.sarif")
for value in "$REPORT_ONLY" "$FAIL_ON_FINDINGS"; do
  case $value in
    true|false) ;;
    *) echo "Use true or false for the gate options" >&2; exit 2 ;;
  esac
done
if [[ $REPORT_ONLY == true ]]; then args+=(--report-only); fi
if [[ $FAIL_ON_FINDINGS == true ]]; then args+=(--fail-on-findings); fi

status=0
"$dir/$asset" "${args[@]}" || status=$?
if (( status > 1 )); then exit "$status"; fi
printf 'json=%s/report.json\nsarif=%s/report.sarif\n' "$dir" "$dir" >> "$GITHUB_OUTPUT"
"$dir/$asset" report --from "$dir/report.json" -f github-summary >> "$GITHUB_STEP_SUMMARY"
exit "$status"
