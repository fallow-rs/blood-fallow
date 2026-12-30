---
paths:
  - "src/**/*.blood"
  - "package.blood"
---

# Blood source rules

- Read `docs/development/repo-map.md` and `.agents/rules/blood-code-quality.md`
  before structural changes.
- Keep `blood check`, `blood lint`, and `blood test` green; guard against
  crashes, UTF-8 slice splits, and quadratic loops on hostile or truncated
  input (`src/cut_tests.blood`, `src/extreme_tests.blood`).
- Keep `package.blood` version identical to `VERSION` and `HEADER` in
  `src/report.blood`.
- For rule changes, follow `docs/ledger.md` and never tune on an unretired
  `held_out` corpus project.
- Add unit tests in `src/*_tests.blood` and user-visible changelog entries in
  `changelog.d/<slug>.md`.
