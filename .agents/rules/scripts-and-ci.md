---
paths:
  - "scripts/**"
  - ".github/**"
  - "action.yml"
  - "action/**"
  - "ci/**"
  - "hk.pkl"
  - "package.json"
  - "commitlint.config.mjs"
---

# Scripts, hooks, and CI rules

- Use Node.js built-ins in `scripts/` and `.github/scripts/` without adding
  runtime dependencies. Pass `npm run lint:js`, `npm run fmt:js:check`, and
  `npm run test:scripts`.
- Keep `lint:js`, `fmt:js`, and `fmt:js:check` scope lists identical in
  `package.json` (`scripts/js-lint-scopes.mjs` enforces parity).
- Keep `permissions: {}` at the top level of every GitHub Actions workflow,
  pin third-party actions to full 40-character commit SHAs, and pass `zizmor`
  and `actionlint`.
- Keep `ci-ok` in `ci.yml` and `integrations-ok` in `integrations.yml`
  depending on every other job (`.github/scripts/gate-needs.test.mjs`).
- Pass `shellcheck` on `action/*.sh`, `ci/*.sh`, `tests/integrations.sh`, and
  `tests/gitlab-script.sh`, and verify checksums before running downloaded
  binaries.
- Keep `hk.pkl`, `CONTRIBUTING.md`, and `docs/development/quality-gates.md`
  aligned when adding or changing a gate.
