---
name: blood-fallow
description: Analyze Blood codebases for dead code, architecture cycles and boundaries, duplication, complexity hotspots, feature flags, security candidates, and mutation testing. Use when auditing a Blood change, tracing symbols, auto-fixing supported findings, or running blood-fallow.
license: MIT
compatibility: Requires a shell and the blood-fallow binary on PATH, or a connected blood-fallow MCP server.
---
<!-- Generated from .agents/skills. Do not edit. -->

# blood-fallow: keep Blood codebases clean

`blood-fallow` analyzes Blood projects (`package.blood`, `workspace.blood`, `src/*.blood`) for dead code, namespace cycles, boundary violations, duplication, complexity hotspots, coverage gaps, feature flags, opt-in security candidates, and opt-in mutation testing.

## When to Use

- Find unused files, dead public or private definitions, test-only definitions, and unused or misplaced dependencies.
- Check namespace cycles and boundary rules before or after edits (`blood-fallow guard`, `blood-fallow architecture`).
- Detect exact, structural, or loose code duplication and near-clone groups (`blood-fallow duplication`).
- Triage complexity, maintainability scores, Git hotspots, refactoring targets, and coverage gaps (`blood-fallow health`).
- Audit findings introduced in a branch or pull request (`blood-fallow audit --base <ref>`).
- Trace callers, callees, namespace paths, dependency sites, or clone groups (`blood-fallow trace`, `blood-fallow inspect`).
- Apply supported dead-code, dependency, and stale-suppression edits through an approved plan (`blood-fallow fix --dry-run` then `blood-fallow fix --plan`).
- Inspect feature flags (`blood-fallow flags`), surface opt-in security candidates (`blood-fallow security`), or plan mutation testing (`blood-fallow mutation --plan`).

## When NOT to Use

- Compiler type checking or borrow checking (use `blood check`).
- Running the project test suite directly (use `blood test`).
- Non-Blood repositories.

## Agent Rules

1. **Always pass `--format json --quiet`** and parse stdout as JSON. Keep compact JSON (do not pass `--pretty`) and do not merge stderr into stdout with `2>&1`.
2. **Preserve and check the exit code.** Exit `0` means no enforced gate failed. Exit `1` means an enforced gate failed. Exit `2` means invalid input or an execution error. Use `--report-only` to inspect findings and `gate_outcomes` without failing on gates.
3. **Check the root `kind` field** to distinguish JSON envelopes (`dead-code`, `architecture`, `duplication`, `health`, `combined`, `audit`, `security`, `trace`, `inspect-target`, `guard`, `fix`, `mutation-plan`, `mutation`, `mutation-tasks`, `mutation-inspect`, `mutation-verify-tests`, `flags`, `explain`, `doctor`, `hooks`, `agent-setup`, `init`). On exit `2`, parse the error document (`error: true`, `message`, `exit_code: 2`).
4. **Preview fixes and wait for approval.** Run `blood-fallow fix --dry-run --format json --quiet > plan.json`, show the proposed edits, and apply only after approval with `blood-fallow fix --plan plan.json --format json --quiet`. Never run bare `blood-fallow fix` in a non-interactive shell.
5. **Plan mutations before running tests, then read saved tasks.** Always run `blood-fallow mutation --plan --format json --quiet` first. Without `--plan`, `mutation` executes the project test suite against each mutant, and `mutation verify-tests` executes changed tests against head and base benches, so ask the user before running either command. After a run, use read-only `blood-fallow mutation tasks --format json --quiet` and `blood-fallow mutation inspect <mutant-id> --format json --quiet` (or MCP `mutation_tasks` and `mutation_inspect`) to inspect surviving and uncovered mutants without executing tests.
6. **Never run interactive `blood-fallow watch`.** It waits for file changes and does not exit. Use a single run command (or `watch --once` only when explicitly testing watch mode).
7. **Inspect live capabilities with `blood-fallow schema`.** It prints the capability manifest and JSON Schema for protocol v1 output. Use `blood-fallow <command> --help` for live flags.
8. **Use the right filter flag.** Use `--only-analyses` or `--skip-analyses` on bare runs and `audit`. Use `--only-rules` or `--skip-rules` on standalone analyses (`dead-code`, `architecture`, `duplication`, `health`, `security`) and `fix`. An option that cannot affect the chosen command exits `2`.
9. **Treat default analysis as syntactic.** Add `--type-aware` on bare runs, `dead-code`, or `health` when you need compiler-resolved method callers. Treat unavailable `--type-aware` results as syntactic evidence, not deletion proof.
10. **Verify before deleting.** Trace a symbol (`blood-fallow trace <symbol>`) or dependency (`blood-fallow trace --dependency <name>`) before removing it, and check `blood-fallow guard <files>` before editing shared namespaces.

## Task Matrix

Route by task before running a full scan.

<!-- generated:task-matrix:start -->
| Task | MCP Tool | Command | Notes |
| --- | --- | --- | --- |
| Run all default analyses without failing the exit code | `analyze` | `blood-fallow --format json --quiet --report-only` | Covers dead-code, architecture, duplication, and health. |
| Audit findings introduced on the current branch | `audit` | `blood-fallow audit --base origin/main --format json --quiet --report-only` | Compares against the merge base with the base ref. |
| Trace callers, callees, namespace paths, dependencies, or clones | `trace` | `blood-fallow trace SYMBOL --format json --quiet` | Also supports --path FROM TO, --dependency NAME, and duplication --trace ID. |
| Inspect definitions, references, complexity, and findings of a file or symbol | `inspect` | `blood-fallow inspect --file PATH --format json --quiet` | Use --symbol SYMBOL to inspect one definition. |
| Check architecture boundary rules before editing files | `guard` | `blood-fallow guard FILE... --format json --quiet` | Reports active rules and violations for the listed files. |
| Explain rules and their recommended fixes | `explain` | `blood-fallow explain RULE... --format json --quiet` | Reads no project files. |
| Scan for security candidates | `security` | `blood-fallow security --format json --quiet --report-only` | Pass --candidates for lower-confidence rules; a person must verify each finding. |
| List environment variables, fixed switches, and feature flags | `analyze` | `blood-fallow flags --format json --quiet` | Pass kind = flags (or legacy alias flags). Shows reachability and dead branches for each switch. |
| Preview autofix edits without modifying source files | `fix_preview` | `blood-fallow fix --dry-run --format json --quiet` | Returns the edit plan and plan_id required before applying edits. |
| Apply a reviewed autofix plan | `fix_apply` | `blood-fallow fix --plan FILE --format json --quiet` | Requires the exact plan_id from fix_preview in MCP or a saved preview file on CLI. |
| Plan mutation tests without running the test suite | `mutation` | `blood-fallow mutation --plan --format json --quiet` | Pass kind = plan (default). Always runs with --plan in MCP; ask a person before running mutants against tests. |
| List surviving and uncovered mutants from a saved mutation report | `mutation` | `blood-fallow mutation tasks --format json --quiet` | Pass kind = tasks (or legacy alias mutation_tasks). Reads .blood-fallow/cache/mutation/last.json (or --report FILE) without running tests. |
| Inspect one mutant and its source context from a saved mutation report | `mutation` | `blood-fallow mutation inspect MUTANT_ID --format json --quiet` | Pass kind = inspect (or legacy alias mutation_inspect). Accepts a full mutant_id or unique prefix of at least 6 characters without running tests. |
| Check project layout, configuration, hooks, CI, and Blood toolchain | `doctor` | `blood-fallow doctor --format json --quiet` | Returns exit code 2 when any check reports status error. |
<!-- generated:task-matrix:end -->

## Quick Commands

```bash
# Single-pass project analysis
blood-fallow --format json --quiet

# Branch diff audit
blood-fallow audit --base origin/main --format json --quiet

# Safe auto-fix workflow
blood-fallow fix --dry-run --format json --quiet > plan.json
blood-fallow fix --plan plan.json --format json --quiet

# Plan-only mutation analysis and read-only saved report queries
blood-fallow mutation --plan --base origin/main --format json --quiet
blood-fallow mutation --plan --operators all --base origin/main --format json --quiet
blood-fallow mutation tasks --format json --quiet
blood-fallow mutation inspect <mutant-id> --format json --quiet
```

## References

- [CLI Reference](references/cli.md): commands, flags, and option scope rules
- [Rules and Suppressions](references/rules.md): rule catalogue, rule groups, and inline ignore comments
- [MCP Server](references/mcp.md): stdio MCP tools, two-step fix workflow, and static resources
- [JSON Protocol v1](references/json.md): output envelopes, `gate_outcomes`, error documents, and exit codes
- [Workflows](references/workflows.md): step-by-step recipes for pre-commit, PR audit, cleanup, guard, health, and security
