#!/usr/bin/env bash
# Prints the shell script of the job in ci/gitlab-ci.yml.
set -euo pipefail
root=$(CDPATH='' cd -- "$(dirname "$0")/.." && pwd -P)
awk '/^    - \|$/ { on = 1; next } on && !/^      / && NF { exit } on { sub(/^      /, ""); print }' "$root/ci/gitlab-ci.yml"
