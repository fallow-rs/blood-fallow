---
name: implement
description: Research, implement, test, document, and review a blood-fallow feature, fix, refactor, or repository improvement. Use when asked to build or change blood-fallow.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Implement

Deliver the requested change through the native `blood-fallow` lifecycle.

1. Find the row for the task in `docs/development/task-context-map.md`.
2. Inspect the live branch, worktree, open pull requests, and `origin/main`.
   Search with `gh pr list --state all --search "<terms>"` so you do not open a
   competing pull request for work already in flight. Repeat that search and
   check `origin/main` before opening the pull request.
3. Write the acceptance criteria and verification plan to the gitignored
   `.plans/<task>.md`. Put scratch logs, builds, and probes in `.plans/<task>/`.
   A small change skips the plan file (see "Size of a change" in `AGENTS.md`).
4. Resolve open decisions before editing. Sort each open question:
   - fact: the source, docs, or Git history hold the answer; inspect them;
   - observable: build locally (`blood build --release -o ./blood-fallow`) and
     probe with `--format json --quiet`;
   - decision: scope, naming, contract, or trade-off; ask the maintainer in one
     round with a recommended option for each question.
5. For changes with user-facing design decisions, run `panel-review` before
   editing. A small change skips this step.
6. Create a branch with a conventional prefix (`feat/`, `fix/`, `refactor/`,
   `perf/`, `docs/`, `chore/`, `test/`, `ci/`). Record the pull request URL in
   `.plans/<task>.md` when opened (or in the session report for a small change).
7. Implement in pipeline order (`config -> discovery -> lex -> facts/scope/receiver -> graph -> analyze -> report/output`).
   For a bug fix, reproduce the failure before changing code. Keep `VERSION`
   and `HEADER` in `src/report.blood` aligned with `package.blood`. Write
   user-visible changelog entries to `changelog.d/<slug>.md`, never to
   `[Unreleased]` in `CHANGELOG.md`.
8. Run the focused checks for the touched area while building. Run
   `npm run generate:agent-adapters` after editing `.agents/`.
9. Update the pull request body with verification evidence and note any check
   that could not run locally.
10. Continue with `review`, then `ship`, then `sweep` in the same session. Do
    not stop after implementation or wait for a prompt unless blocked on a
    maintainer decision.

Preserve unrelated work. Never create process artifacts under committed `docs/`.
