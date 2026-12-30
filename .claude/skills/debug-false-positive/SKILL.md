---
name: debug-false-positive
description: Diagnose and fix a blood-fallow false positive or false negative through lexing, facts, scope, receiver inference, graph reachability, analysis, and corpus verification. Use when investigating a wrong analysis finding.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Debug a false result

1. Reproduce on current `main` with a local build (`./blood-fallow --format json --quiet`).
   Save one minimal command that shows the wrong result before changing code.
2. Check whether the project is in `benchmarks/ledger.json`. If it is a
   `held_out` project and you inspect its findings to tune a rule, retire it
   first with `node scripts/ledger.mjs retire <project> --ref <PR URL>` (see
   `docs/ledger.md`). Never tune rules on an unretired held-out project.
3. Reduce to a minimal Blood fixture that preserves the failure.
4. State the suspected cause before each probe and trace through the pipeline:
   `project` -> `lex` -> `partial`/`unread` -> `facts` -> `scope` ->
   `receiver`/`types` -> `graph`/`type_aware` -> analyzer (`dead`, `deps`,
   `boundaries`, `dupes`, `health`, `security`, `flags`) -> `report`.
5. Fix the earliest incorrect stage. Fix the general language pattern, not a
   single symbol or fixture. After 3 failed attempts, stop and question the
   shared assumption.
6. Add a unit test in the matching `src/*_tests.blood` file (or
   `src/receiver_tests.blood`, `src/receiver_forms_tests.blood`,
   `src/scope_tests.blood`, `src/graph_tests.blood`, `src/cut_tests.blood`)
   that fails before the fix and passes after it.
7. Validate against the Blood compiler oracle (`blood lint --dead --json`) and
   run `node scripts/ledger.mjs measure` (or `compare` / `check`) to confirm
   precision, recall, zero `parse-error` regressions, and performance limits.
   Commit updated `benchmarks/ledger.json` and `benchmarks/ledger-summary.md`
   in the same pull request when rule output changes.
8. Run `review` with `.agents/agents/blood-reviewer.md` and any affected output
   reviewer.
