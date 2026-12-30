#!/usr/bin/env bash
# Checks one project, prints annotations and writes the job summary and the report paths.
set -euo pipefail

dir=$(mktemp -d "$RUNNER_TEMP/blood-fallow-report.XXXXXX")
workspace=$(pwd -P)
# Exit code 1 means that a gate failed, so another code tells that the check did not run.
project=$(CDPATH='' cd -- "$PROJECT_ROOT" && pwd -P) || { echo "::error::The folder in the root option does not exist"; exit 2; }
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
"$BLOOD_FALLOW" "${args[@]}" || status=$?
if (( status > 1 )); then exit "$status"; fi
printf 'json=%s/report.json\nsarif=%s/report.sarif\n' "$dir" "$dir" >> "$GITHUB_OUTPUT"
"$BLOOD_FALLOW" report --from "$dir/report.json" -f github-summary >> "$GITHUB_STEP_SUMMARY"
exit "$status"
