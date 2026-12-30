---
name: fix-gh-actions
description: Investigate and fix failing GitHub Actions checks for blood-fallow or its pull requests. Use when debugging CI failures, broken workflows, sanitizer failures, or failing release checks.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Fix GitHub Actions

Use GitHub run logs, local repo inspection, and local reproduction.

1. Identify the failing workflow (`ci.yml`, `commitlint.yml`,
   `integrations.yml`, `ledger.yml`, `release.yml`, `codeql.yml`,
   `scorecard.yml`), job, and step.
2. Classify the failure as infra, flake, or real defect before acting.
3. Before retrying, check `git merge-base --is-ancestor origin/main HEAD`. On a
   stale base, rebase instead of retrying.
4. Retry a suspected flake once. Treat a second identical failure as a defect.
5. Inspect the relevant workflow, script, Blood source, or sanitizer log.
6. Reproduce locally when feasible (`bash ci/build-release.sh <platform>`,
   `npm run verify:full`, `bash tests/integrations.sh`, `zizmor`, `actionlint`,
   `node .github/scripts/check-dco.mjs`,
   `node .github/scripts/check-commit-attribution.mjs`).
7. Fix the smallest root cause rather than loosening a gate or skipping a test.
   Keep `.github/scripts/gate-needs.test.mjs` green whenever adding or renaming
   a job in `ci.yml` or `integrations.yml`.
8. Re-run targeted validation and report any residual risk.

If the failure touches `action/`, `action.yml`, or `ci/`, also apply
`.agents/agents/ci-integration-reviewer.md`.
