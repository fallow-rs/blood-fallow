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
- Audit branch changes, render a review brief, extract structural decisions, or gate guardrail weakening (`blood-fallow audit --base <ref>`, `blood-fallow audit --brief`, `blood-fallow audit --decisions`, `blood-fallow audit --fail-on-weakening`).
- Trace callers, callees, multi-hop chains, symbol impact, namespace paths, dependency sites, or clone groups (`blood-fallow trace`, `blood-fallow inspect`).
- Compute file impact closures, run batch graph queries, or get compact file summaries within 1,024 bytes (`blood-fallow inspect --impact-closure`, `blood-fallow inspect --query`, `blood-fallow inspect --format compact`).
- Inspect project packages, entry points, boundaries, and suppressions (`blood-fallow project info`, `blood-fallow project boundaries`, `blood-fallow project suppressions`).
- Apply supported dead-code, dependency, and stale-suppression edits through an approved plan (`blood-fallow fix --dry-run` then `blood-fallow fix --plan`).
- Inspect feature flags (`blood-fallow flags`), surface opt-in security candidates (`blood-fallow security`), or plan mutation testing (`blood-fallow mutation --plan`).

## When NOT to Use

- Compiler type checking or borrow checking (use `blood check`).
- Running the project test suite directly (use `blood test`).
- Non-Blood repositories.

## Agent Rules

1. **Always pass `--format json --quiet`** and parse stdout as JSON. Keep compact JSON (do not pass `--pretty`) and do not merge stderr into stdout with `2>&1`.
2. **Preserve and check the exit code.** Exit `0` means no enforced gate failed. Exit `1` means an enforced gate failed. Exit `2` means invalid input or an execution error. Use `--report-only` to inspect findings and `gate_outcomes` without failing on gates.
3. **Check the root `kind` field** to distinguish JSON envelopes (`dead-code`, `architecture`, `duplication`, `health`, `combined`, `audit`, `audit-brief`, `decision-surface`, `security`, `trace`, `symbol-impact`, `inspect-target`, `impact-closure`, `graph-query`, `guard`, `project-info`, `list-boundaries`, `suppression-inventory`, `fix`, `mutation-plan`, `mutation`, `mutation-tasks`, `mutation-inspect`, `mutation-verify-tests`, `flags`, `explain`, `doctor`, `hooks`, `agent-setup`, `init`). On exit `2`, parse the error document (`error: true`, `message`, `exit_code: 2`).
4. **Preview fixes and wait for approval.** Run `blood-fallow fix --dry-run --format json --quiet > plan.json`, show the proposed edits, and apply only after approval with `blood-fallow fix --plan plan.json --format json --quiet`. Never run bare `blood-fallow fix` in a non-interactive shell.
5. **Plan mutations before running tests, then read saved tasks.** Always run `blood-fallow mutation --plan --format json --quiet` first. Without `--plan`, `mutation` executes the project test suite against each mutant, and `mutation verify-tests` executes changed tests against head and base benches, so ask the user before running either command. After a run, use read-only `blood-fallow mutation tasks --format json --quiet` and `blood-fallow mutation inspect <mutant-id> --format json --quiet` (or MCP `mutation` with `kind = tasks` or `kind = inspect`) to inspect surviving and uncovered mutants without executing tests.
6. **Never run interactive `blood-fallow watch`.** It waits for file changes and does not exit. Use a single run command (or `watch --once` only when explicitly testing watch mode).
7. **Inspect live capabilities with `blood-fallow schema`.** It prints the capability manifest and JSON Schema for protocol v1 output. Over MCP, read `blood-fallow://tools/{name}` for per-tool guides, and narrow large responses using `narrow[]` or `max_output_bytes`. Use `blood-fallow <command> --help` for live flags.
8. **Use the right filter flag.** Use `--only-analyses` or `--skip-analyses` on bare runs and `audit`. Use `--only-rules` or `--skip-rules` on standalone analyses (`dead-code`, `architecture`, `duplication`, `health`, `security`) and `fix`. An option that cannot affect the chosen command exits `2`.
9. **Treat default analysis as syntactic.** Add `--type-aware` on bare runs, `dead-code`, or `health` when you need compiler-resolved method callers. Treat unavailable `--type-aware` results as syntactic evidence, not deletion proof.
10. **Verify before deleting.** Trace a symbol (`blood-fallow trace <symbol>`) or dependency (`blood-fallow trace --dependency <name>`) before removing it, and check `blood-fallow guard <files>` before editing shared namespaces.

## Task Matrix

Route by task before running a full scan.

<!-- generated:task-matrix:start -->
| Task | MCP Tool | Command | Notes |
| --- | --- | --- | --- |
| Run all default analyses without failing the exit code | `analyze` | `blood-fallow --format json --quiet --report-only` | Covers dead-code, architecture, duplication, and health. |
| Audit findings introduced on the current branch | `audit` | `blood-fallow audit --base origin/main --format json --quiet --report-only` | Compares against the merge base with the base ref. Pass fail_on_weakening or --fail-on-weakening to detect guardrail weakening. |
| Render a review-ready branch audit brief | `audit` | `blood-fallow audit --brief --base origin/main --format json --quiet` | Pass kind = brief (optional mutation_report). Summarizes triage, impact closure, focus ranking, weakening signals, and decisions; always exits 0. |
| Extract ranked structural review decisions for a branch | `audit` | `blood-fallow audit --decisions --base origin/main --format json --quiet` | Pass kind = decision-surface and optional max_decisions (3 to 5). Always exits 0. |
| Trace callers, callees, namespace paths, dependencies, or clones | `trace` | `blood-fallow trace SYMBOL --format json --quiet` | Supports symbol, import-path (--path), dependency (--dependency), and clone (duplication --trace). |
| Trace multi-hop callers and callees of a symbol | `trace` | `blood-fallow trace SYMBOL --depth 2 --format json --quiet` | Pass kind = symbol-chain (defaults depth to 2). Scope traversal with callers, callees, depth, and limit. |
| Find direct consumers, affected files, and targeted tests of a symbol | `trace` | `blood-fallow trace --symbol-impact SYMBOL --format json --quiet` | Pass kind = symbol-impact. Accepts symbol or file plus export_name. |
| Inspect definitions, references, complexity, and findings of a file or symbol | `inspect` | `blood-fallow inspect --file PATH --format json --quiet` | Use --symbol SYMBOL for one definition, or --format compact for a summary within 1024 bytes. |
| Find files transitively affected by changes to a file | `inspect` | `blood-fallow inspect --impact-closure PATH --format json --quiet` | Pass kind = impact-closure. Reports affected files, affected packages, and coordination gaps. |
| Run 1 to 32 graph or fact queries in one pass | `inspect` | `blood-fallow inspect --query '[{"op":"graph.modules"}]' --format json --quiet` | Pass kind = query. Builds the graph once for the batch; see Query Operations for op names. |
| Check architecture boundary rules before editing files | `guard` | `blood-fallow guard FILE... --format json --quiet` | Reports active rules and violations for the listed files. |
| Inspect project packages, files, entry points, and boundaries | `project` | `blood-fallow project info --format json --quiet` | Pass kind = info with optional sections (entry_points, files, boundaries), or kind = boundaries for blood-fallow project boundaries. |
| List fallow-ignore suppressions with reasons and staleness | `project` | `blood-fallow project suppressions --format json --quiet` | Pass kind = suppressions with optional files or changed_since filters. |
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

# Branch diff audit, review brief, decisions, and weakening gate
blood-fallow audit --base origin/main --format json --quiet
blood-fallow audit --brief --base origin/main --format json --quiet
blood-fallow audit --decisions --base origin/main --format json --quiet
blood-fallow audit --fail-on-weakening --base origin/main --format json --quiet

# Impact closure, batch graph queries, compact inspection, and symbol impact
blood-fallow inspect --impact-closure src/main.blood --format json --quiet
blood-fallow inspect --query '[{"op":"graph.modules"}]' --format json --quiet
blood-fallow inspect --file src/main.blood --format compact --quiet
blood-fallow trace --symbol-impact sample.live_helper --format json --quiet

# Project structure, boundaries, and suppressions
blood-fallow project info --files --entry-points --boundaries --format json --quiet
blood-fallow project boundaries --format json --quiet
blood-fallow project suppressions --format json --quiet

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
