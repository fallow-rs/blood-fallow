---
paths:
  - "tests/**"
  - "src/**/*_tests.blood"
---

# Test rules

- Keep `src/*_tests.blood` unit tests and `tests/report.test.mjs` release
  binary tests deterministic and isolated from host config.
- Keep `tests/integrations.sh` and `tests/gitlab-script.sh` passing `shellcheck`.
- Never weaken assertions, skip tests, or commit literal merge-conflict markers
  (build them at runtime, for example `"<".repeat(7)`).
- See `.agents/rules/testing.md` and `docs/development/quality-gates.md`.
