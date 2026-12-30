---
paths:
  - ".github/workflows/**"
  - ".github/zizmor.yml"
  - "action.yml"
  - "action/**"
  - "ci/**"
---

# Workflow and CI integration rules

- Keep top-level `permissions: {}` on every workflow and grant minimal
  per-job permissions. Pin third-party actions to full 40-character commit SHAs.
- Keep `ci-ok` in `ci.yml` and `integrations-ok` in `integrations.yml` listing
  every other job in an inline `needs: [...]` array
  (`.github/scripts/gate-needs.test.mjs`).
- Run `zizmor --config .github/zizmor.yml --min-confidence medium .github/ action.yml`,
  `actionlint`, and `shellcheck action/*.sh ci/*.sh tests/integrations.sh` after
  workflow or script changes.
- Verify checksums (and provenance in `action/`) before executing downloaded
  binaries.
