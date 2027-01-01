---
name: blood-fallow
description: Blood-native codebase analyzer for Blood projects.
agent-usage: Repository guide for Codex, Claude, and other agents working on blood-fallow.
---

# blood-fallow agent guide

This file is the tracked, always-loaded router for agent hosts. Keep it short.
Durable architecture, validation, and review knowledge belongs under `docs/`,
while repeatable workflows belong under `.agents/skills/`.

## Start here

1. Use [`docs/development/task-context-map.md`](docs/development/task-context-map.md)
   to load only the references required for the task.
2. Use [`docs/README.md`](docs/README.md) when the task context map has no row
   for the task.
3. Load the matching workflow from `.agents/skills/<name>/SKILL.md`.

The shared development references are:

- [`docs/development/repo-map.md`](docs/development/repo-map.md)
- [`docs/development/quality-gates.md`](docs/development/quality-gates.md)
- [`docs/development/review-routing.md`](docs/development/review-routing.md)
- [`docs/development/ai-tooling.md`](docs/development/ai-tooling.md)

Do not rely on `.codex/skills`, sibling checkouts, private symlinks, or
machine-local files. A fresh clone must contain everything required by these
routes.

## Workflow

The native lifecycle of `blood-fallow` is authoritative:

```text
implement -> panel-review -> review -> ship -> sweep
```

Run an objective from the maintainer through the full lifecycle in one pass.
Do not stop after `implement`, and do not wait for a prompt to ship or sweep.
Use `panel-review` only when the change has design or user-facing decisions.

### Size of a change

Some steps apply to every change: a branch, a pull request, the hooks, the
gates, green CI on the merged commit, a merge, and a clean tree. They protect
`main` and other sessions. The plan file, `panel-review`, and the reviewer
pass catch contract and design errors. A small change does not have these
risks, so it skips those three steps. A small change is one of these:

- a docs-only change;
- a config-only change;
- a mechanical change in one file, for example a rename or a typo fix.

A change to runtime behavior, a public contract, a CI workflow, a hook, a
skill, or more than one subsystem is not small. Say in the report which steps
a small change skipped.

A small change has no plan file, so its final report lists each pull request
and each issue of the objective. `review` and `sweep` read the plan file when
it exists, else that list in the session report.

An objective is done only when all of these are true:

- every pull request of the objective is merged to `main`, and the CI of the
  merged commit is complete and green (armed auto-merge is not enough);
- every needed follow-up that the work found is fixed, or has a GitHub issue
  that the final report links (for a repository outside `fallow-rs`, a draft
  issue in the final report). Drop speculative ideas and minor nits with no
  known need instead of recording them;
- the touched branches and worktrees are clean.

A note in `.plans/`, in `/tmp`, or in the chat report does not track a
follow-up. An open pull request is not done. This is also true while CI runs.
When a merge is blocked, report the pull request, the blocker, and the next
action. Three stops are not blocks: a draft or no-merge request from the
maintainer, a maintainer step that a documented procedure requires (for
example approving the `release` environment or signing a release tag), and an
open decision for the maintainer, reported with a recommended answer.

Ask each open decision as a multiple-choice question with the question tool of
the client. Give 2 to 4 options, each with one line about its effect. Put the
recommended option first and mark it as recommended. Ask all open decisions in
one round. When the client has no question tool, write each question with
lettered options.

Use the tracked skills under `.agents/skills/`. The canonical end-user skill
lives under `skills/blood-fallow/` and mirrors into `.agents/skills/blood-fallow/`
and `.claude/skills/blood-fallow/`. Codex and other Agent Skills hosts read
`.agents/skills/` directly. Claude adapters under `.claude/skills/` and
`.claude/agents/` and Codex agents under `.codex/agents/` are generated and
must pass `npm run check:agent-adapters`. Schema-driven docs, contract parity,
and offline skill evals must pass `npm run check:agent-docs`,
`npm run check:contract-surfaces`, and `npm run skill-eval`.

Before editing, check the current branch and worktree. Other agents may be
working in the same checkout. When an edit fails or a file looks different,
another session changed it: read it again and keep that change. Keep changes
narrowly scoped, and never revert unrelated work.

## Architecture

The analysis pipeline is:

```text
config -> project discovery -> lex -> facts/scope/receiver -> graph -> analyze -> report/output
```

Use [`docs/development/repo-map.md`](docs/development/repo-map.md) for module
ownership and high-value paths. Important invariants:

- `blood-fallow` is written in Blood (`package.blood`, `src/*.blood`) with no
  external package dependencies.
- Default analysis is syntactic over tokens (`src/lex.blood`, `src/facts.blood`,
  `src/scope.blood`, `src/receiver.blood`, `src/graph.blood`). `--type-aware`
  adds resolved callers from the Blood compiler (`src/type_aware.blood`).
- Parse errors, unreadable files, and depth or step limits must never crash the
  process (`src/partial.blood`, `src/unread.blood`).
- Human, JSON (protocol v1), SARIF 2.1.0, CodeClimate, compact, GitHub,
  Markdown, badge, LSP, and MCP outputs are public contracts.
- `src/lsp.blood` and `src/mcp.blood` stay thin stdio servers over shared
  analysis and `src/tools.blood`.

## Running blood-fallow in this repository

- Build and run the local binary (`blood build --release -o ./blood-fallow`,
  then `./blood-fallow`), not an installed `blood-fallow` on `PATH`. The
  Claude Bash guard hook refuses an installed binary on this checkout. It
  permits `./blood-fallow`, `./dist/blood-fallow-*`, or a saved build in
  `.plans/<task>/`.
- Pass `--format json --quiet` for machine output and read live flags from
  `./blood-fallow --help`.
- Exit code 0 means success. Exit code 1 means an enforced gate failed. Exit
  code 2 means invalid input or an execution error. Use `--report-only` to keep
  findings and gate verdicts without failing the exit code.
- Apply a fix only after a `fix --dry-run` preview and approval of that
  preview. In a non-interactive process, pass the saved JSON preview to
  `fix --plan <FILE>`.
- Never run `mutation` without `--plan` unless the task explicitly asks to run
  mutants against the test suite.

## Validation

Run the smallest relevant checks first. The canonical repository commands are:

```bash
npm run verify:fast
npm run verify:full
```

See [`docs/development/quality-gates.md`](docs/development/quality-gates.md)
for the underlying Blood, JavaScript, Python, shell, and workflow checks and
for hook parity. Codex does not execute Claude hooks automatically.

Any bug fix needs:

1. a minimal reproduction that fails without the fix,
2. validation against a real Blood project or public fixture,
3. the relevant full suite (`blood test` and `tests/report.test.mjs`).

If a step cannot run locally (for example Linux sanitizers on macOS), state
that explicitly instead of presenting partial evidence as complete.

## Write for the reader

Write code comments, docs, commit messages, pull request text, and changelog
entries for a reader who did not see the session. Do not put the conversation,
the prompt, discarded attempts, or the edit history into them. Describe the
code as it is now. For a regression, state what breaks without the code, and
link the issue. `scripts/check-comment-quality.mjs` blocks narration and
history comments in commits, CI, and Claude edits.

Before you open or update a pull request, read each changed comment, doc,
commit message, and pull request text as a reader with no access to the
session. Remove each reference to the session. Explain each term that a new
reader does not know.

## Knowledge and publication boundaries

- This repository owns open-source maintainer knowledge and public product
  contracts for `blood-fallow`.
- Never depend on sibling checkouts or private repositories.
- Never publish output from private or client projects. Use generic examples or
  public open-source Blood projects from the corpus.
- Do not copy private prose or internal session artifacts into committed files.

## Git

- Use conventional commit prefixes (`feat:`, `fix:`, `chore:`, `refactor:`,
  `test:`, `docs:`, `perf:`, `ci:`, `build:`, `style:`, `revert:`).
- Sign commits with `git commit -S -s`. `-S` signs with GPG and `-s` adds the
  DCO `Signed-off-by` trailer that CI requires.
- Never add AI attribution or AI `Co-Authored-By` trailers (for example Claude,
  Anthropic, Codex, Copilot, OpenAI, Gemini, or `Generated with`). Both
  `hk.pkl` (`commit-msg`) and `.github/workflows/commitlint.yml` reject them.
- Write changelog entries to `changelog.d/<slug>.md`, never to `[Unreleased]`
  in `CHANGELOG.md`.
- Before committing, verify `git status` and the exact staged paths.
- Mirror the `hk.pkl` pre-commit, commit-msg, and pre-push checks when hooks
  did not run.
