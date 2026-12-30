---
paths:
  - "src/lex.blood"
  - "src/sign.blood"
  - "src/syntax.blood"
  - "src/partial.blood"
  - "src/unread.blood"
  - "src/facts.blood"
  - "src/scope.blood"
  - "src/receiver.blood"
  - "src/types.blood"
  - "src/graph.blood"
  - "src/type_aware.blood"
  - "src/analysis.blood"
  - "src/dead.blood"
  - "src/deps.blood"
  - "src/boundaries.blood"
  - "src/dupes.blood"
  - "src/health*.blood"
  - "src/security.blood"
  - "src/flags.blood"
  - "src/audit.blood"
---

# Detection and analysis changes

Fix the earliest incorrect stage in the pipeline:
`project -> lex -> partial/unread -> facts -> scope -> receiver/types -> graph -> analyze -> report`.

- Never tune a rule against a `held_out` project in `benchmarks/ledger.json`
  without retiring it first (`node scripts/ledger.mjs retire <project> --ref <PR>`).
  See [`docs/ledger.md`](../../docs/ledger.md).
- Keep `parse-error` count at zero across valid oracle Blood projects.
- Suppress affected dead-code and dependency claims when `src/unread.blood` or
  `src/partial.blood` records an unreadable or damaged region.
- Validate dead-code rule changes against `blood lint --dead --json` and update
  `benchmarks/ledger.json` and `benchmarks/ledger-summary.md` via
  `node scripts/ledger.mjs measure` when findings change.
- Keep `security` opt-in (`blood-fallow security` only) and never emit raw
  secret values in reports (`docs/security.md`).
