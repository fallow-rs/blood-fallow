---
paths:
  - "src/**/*_tests.blood"
  - "tests/**"
  - "scripts/**/*.test.mjs"
  - ".github/scripts/**/*.test.mjs"
---

# Testing conventions

- Put unit tests in `src/*_tests.blood` beside the module under test.
- Put release-binary CLI, JSON, SARIF, CodeClimate, and `report --from` replay
  tests in `tests/report.test.mjs`.
- Put GitHub Action and GitLab CI script tests in `tests/integrations.sh` and
  `tests/gitlab-script.sh`.
- Put Node.js script and hook tests beside their script as `*.test.mjs` so
  `npm run test:scripts` executes them automatically.
- Keep tests deterministic and isolated from host configuration, sibling
  checkouts, and ambient Git environment variables.
- Build merge-conflict markers at runtime in tests (for example
  `"<".repeat(7)`) so `scripts/check-conflict-markers.sh` stays clean.
