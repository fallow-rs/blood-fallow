---
name: review
description: Perform blood-fallow pre-merge review with quality gates, specialist lenses, and cross-family verification. Use after implementation or when asked to review a branch, pull request, or diff.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Review

This skill owns the full gate run and the pre-merge review pass. A small change
skips the separate reviewer pass (see "Size of a change" in `AGENTS.md`), but it
still runs the applicable quality gates.

1. Read the plan file when it exists, else the request and pull request list.
   Read the complete diff against `origin/main`.
2. Run the applicable quality gates from `docs/development/quality-gates.md`:
   - `npm run verify:fast` and `npm run verify:full` (or every runnable gate,
     stating explicitly any gate whose tool is unavailable on the host);
   - when Blood source changed and `blood` is installed, build the release
     binary (`blood build --release -o ./blood-fallow`) and run
     `BLOOD_FALLOW=./blood-fallow node --test tests/report.test.mjs`;
   - when workflows changed, run `zizmor` and `actionlint`;
   - when shell scripts changed, run `shellcheck action/*.sh ci/*.sh tests/integrations.sh`
     and `bash tests/integrations.sh`;
   - when analysis rules changed, run `node scripts/ledger.mjs measure` or
     `node scripts/ledger.mjs check --bin ./blood-fallow`.
3. Apply the matching review lenses from `docs/development/review-routing.md`.
   Start one independent reviewer from another model family when the change
   alters runtime behavior, a public contract, a security guard, or CI/hook
   enforcement. Give that reviewer the diff and primary source files, not your
   conclusions.
4. Check public contracts: CLI options and exit codes, JSON protocol v1, SARIF
   and `report --from` replay parity, LSP and MCP servers, GitHub Action and
   GitLab template, generated adapters, and commit attribution rules.
5. Filter reviewer findings before acting:
   - verify every cited file, line, and call site against live source;
   - drop style preferences and speculative rewrites without a concrete defect;
   - record dismissed findings with a one-line reason.
6. Mark each accepted finding as `BLOCK` or not a block. A `BLOCK` stops the
   merge.
7. Fix every `BLOCK` finding and prove each fix with a command or test. Re-run
   affected checks. Run a second reviewer pass only when a fix changed the
   design.
