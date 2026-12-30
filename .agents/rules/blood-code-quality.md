---
paths:
  - "src/**/*.blood"
  - "package.blood"
---

# Blood code quality

Treat `package.blood`, `_typos.toml`, `hk.pkl`, and
[`docs/development/quality-gates.md`](../../docs/development/quality-gates.md)
as the source of truth for compile, lint, sanitizer, and quality checks.

- Keep `blood check`, `blood lint`, and `blood test` green without loosening
  checks or deleting tests.
- Guard all lexing, scanning, UTF-8 slicing, and nesting paths against hostile,
  truncated, deeply nested, or repetitive input (`src/lex.blood`,
  `src/partial.blood`, `src/cut_tests.blood`, `src/extreme_tests.blood`).
- Keep file scanning safe under `.Scheduler` concurrency so Linux ASan, TSan,
  and UBSan jobs pass.
- Sort externally visible findings and collections so output is deterministic.
- Keep `package.blood` version identical to `VERSION` and `HEADER` in
  `src/report.blood`.
- Write comments that describe the current code and non-obvious invariants,
  never edit history or routine narration (`scripts/check-comment-quality.mjs`).
