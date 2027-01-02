# CLI Reference

Run `blood-fallow --help` for live usage or `blood-fallow schema` for the machine-readable capability manifest.

## Usage Notes

- Running `blood-fallow` with no command executes `dead-code`, `architecture`, `duplication`, and `health` in one pass (`kind: "combined"`).
- Every option is validated against the selected command. An option that cannot change the output of the command returns exit `2` and names the valid commands.
- Always pass `--format json --quiet` in coding agents and keep stdout separate from stderr.
- Do not pass `--pretty` when parsing JSON programmatically.
- Pass `--root <dir>` when running from outside the Blood project directory.

## Commands

<!-- generated:commands:start -->
| Command | Usage | Summary | Agent Use |
| --- | --- | --- | --- |
| `dead-code` | `blood-fallow dead-code [OPTIONS]` | Find unused code, unused files, and dependency hygiene issues. | run |
| `architecture` | `blood-fallow architecture [OPTIONS]` | Find namespace cycles and boundary rule violations. | run |
| `duplication` | `blood-fallow duplication [OPTIONS]` | Find exact, structural, loose, and near code duplication. | run |
| `health` | `blood-fallow health [OPTIONS]` | Measure health score, complexity, file scores, hotspots, targets, and coverage gaps. | run |
| `combined` | `blood-fallow [OPTIONS]` | Run dead-code, architecture, duplication, and health analyses together. | run |
| `audit` | `blood-fallow audit [OPTIONS]` | Report findings introduced since --changed-since or --base. | run |
| `security` | `blood-fallow security [OPTIONS]` | Find security candidates that require human review. | run |
| `watch` | `blood-fallow watch [OPTIONS]` | Repeat analyses when project files change. | never |
| `report` | `blood-fallow report --from FILE [OPTIONS]` | Render a saved JSON report in another format without reading the project. | run |
| `trace` | `blood-fallow trace SYMBOL [--callers] [--callees] [--depth N] [--limit N] \| --symbol-impact SYMBOL \| --path FROM TO \| --dependency NAME` | Trace callers, callees, symbol impact, namespace paths, or dependency uses. | run |
| `inspect` | `blood-fallow inspect --file PATH \| --symbol SYMBOL \| --impact-closure PATH \| --query JSON` | Show definitions, references, complexity, findings, impact closure, or batch graph queries. | run |
| `guard` | `blood-fallow guard FILE...` | Show boundary rules and active violations for source files. | run |
| `project` | `blood-fallow project info \| boundaries \| suppressions [OPTIONS]` | Inspect project packages, files, entry points, boundaries, and suppressions. | run |
| `fix` | `blood-fallow fix [--dry-run \| --plan FILE]` | Remove auto-fixable dead definitions, dependencies, and stale suppressions. | preview-first |
| `mutation` | `blood-fallow mutation [--plan] [PATH...]` | Plan or run mutation tests against the test suite. | plan-first |
| `flags` | `blood-fallow flags [OPTIONS]` | List environment variables, fixed switches, and flag checks with reachability. | run |
| `lsp` | `blood-fallow lsp [OPTIONS]` | Serve an editor over stdin and stdout using the Language Server Protocol. | never |
| `mcp` | `blood-fallow mcp [OPTIONS]` | Serve a coding tool over stdin and stdout using the Model Context Protocol. | never |
| `explain` | `blood-fallow explain RULE...` | Explain one or more rules and their fixes. | run |
| `init` | `blood-fallow init [--guide] [--agents] [--hooks]` | Create blood-fallow.json with optional AGENTS.md guide, agent setup, and Git hooks. | ask-first |
| `doctor` | `blood-fallow doctor [OPTIONS]` | Check the project, configuration, toolchain, coding-agent setup, hooks, and CI. | run |
| `setup` | `blood-fallow setup agent [ACTION] \| setup hooks [TARGET] [ACTION]` | Install, check, or remove coding-agent integrations and Git/agent hooks. | ask-first |
| `schema` | `blood-fallow schema` | Print the protocol v1 JSON Schema and CLI capability manifest. | run |
| `help` | `blood-fallow --help` | Print CLI usage and options. | run |
| `version` | `blood-fallow --version` | Print the blood-fallow version. | run |
| `project info` | `blood-fallow project info [--files] [--entry-points] [--boundaries]` | Show project packages, file count, entry points, and optional listings. | run |
| `project boundaries` | `blood-fallow project boundaries` | Show configured namespace boundary rules and project namespaces. | run |
| `project suppressions` | `blood-fallow project suppressions [--file PATH]... [--changed-since REF]` | List fallow-ignore suppression comments with reasons and staleness. | run |
| `mutation tasks` | `blood-fallow mutation tasks [--report FILE]` | List surviving and uncovered mutants from a saved mutation report with source context. | run |
| `mutation inspect` | `blood-fallow mutation inspect MUTANT_ID [--report FILE]` | Show full details and source context for one mutant from a saved mutation report. | run |
| `mutation verify-tests` | `blood-fallow mutation verify-tests [--base REF]` | Verify that changed tests detect production changes since a Git base ref. | ask-first |
<!-- generated:commands:end -->

## Flags

<!-- generated:flags:start -->
| Flag | Aliases | Value | Commands | Description |
| --- | --- | --- | --- | --- |
| `--root` | `-r` | `DIR` | combined, dead-code, architecture, duplication, health, security, audit, watch, report, trace, trace --path, trace --dependency, trace --symbol-impact, duplication --trace, inspect, inspect --impact-closure, inspect --query, guard, project, project info, project boundaries, project suppressions, fix, mutation, mutation tasks, mutation inspect, mutation verify-tests, flags, explain, init, doctor, setup, schema, lsp, mcp, setup hooks run | Project folder (default: current folder). |
| `--config` | `-c` | `FILE` | combined, dead-code, architecture, duplication, health, security, audit, watch, trace, trace --path, trace --dependency, trace --symbol-impact, duplication --trace, inspect, inspect --impact-closure, inspect --query, guard, project, project info, project boundaries, project suppressions, fix, mutation, mutation verify-tests, flags, doctor, lsp, mcp | Path to a blood-fallow.json configuration file. |
| `--quiet` | `-q` | none | combined, dead-code, architecture, duplication, health, security, audit, watch, report, trace, trace --path, trace --dependency, trace --symbol-impact, duplication --trace, inspect, inspect --impact-closure, inspect --query, guard, project, project info, project boundaries, project suppressions, fix, mutation, mutation tasks, mutation inspect, mutation verify-tests, flags, explain, init, doctor, setup, schema, lsp, mcp | Suppress progress output. |
| `--format` | `-f` | `FORMAT` | combined, dead-code, architecture, duplication, health, security, audit, watch, report, trace, trace --path, trace --dependency, trace --symbol-impact, duplication --trace, inspect, inspect --impact-closure, inspect --query, guard, project, project info, project boundaries, project suppressions, fix, mutation, mutation tasks, mutation inspect, mutation verify-tests, flags, explain, init, doctor, setup, schema | Output format. |
| `--output-file` | `-o` | `PATH` | combined, dead-code, architecture, duplication, health, security, audit, watch, report, trace, trace --path, trace --dependency, trace --symbol-impact, duplication --trace, inspect, inspect --impact-closure, inspect --query, guard, project, project info, project boundaries, project suppressions, fix, mutation, mutation tasks, mutation inspect, mutation verify-tests, flags, explain, init, doctor, setup, schema | Write the primary report to PATH instead of stdout. |
| `--pretty` | none | none | combined, dead-code, architecture, duplication, health, security, audit, watch, report, trace, trace --path, trace --dependency, trace --symbol-impact, duplication --trace, inspect, inspect --impact-closure, inspect --query, guard, project, project info, project boundaries, project suppressions, fix, mutation, mutation tasks, mutation inspect, mutation verify-tests, flags, explain, init, doctor, setup, schema | Indent JSON output. |
| `--json-file` | none | `PATH` | combined, dead-code, architecture, duplication, health, security, audit, watch, report | Also write the full JSON report to PATH. |
| `--sarif-file` | none | `PATH` | combined, dead-code, architecture, duplication, health, security, audit, watch, report | Also write SARIF output to PATH. |
| `--report-path-prefix` | none | `DIR` | combined, dead-code, architecture, duplication, health, security, audit, watch, report | Project folder relative to the repository root for CI reports. |
| `--lean` | none | none | combined, dead-code, architecture, duplication, health, security, audit, watch, report | Share repeated actions in _meta.actions in JSON output. |
| `--from` | none | `FILE` | report | Read a saved JSON report file to render in another format. |
| `--once` | none | none | watch | Run watch once and return the gate exit code. |
| `--all` | none | none | combined, dead-code, architecture, duplication, health, security, audit, watch, report, mutation | Show every finding in human output, or mutate all production code. |
| `--only-analyses` | none | `LIST` | combined, audit, watch | Run only the listed analyses. |
| `--skip-analyses` | none | `LIST` | combined, audit, watch | Skip the listed analyses. |
| `--only-rules` | none | `LIST` | dead-code, architecture, duplication, health, security, fix | Report or fix only the listed rules or rule groups. |
| `--skip-rules` | none | `LIST` | dead-code, architecture, duplication, health, security, fix | Exclude the listed rules or rule groups. |
| `--changed-since` | `--base` | `REF` | audit, mutation, mutation verify-tests, project suppressions | Git base ref for audit, mutation, mutation verify-tests (default: origin/main), and project suppressions (no default). |
| `--save-baseline` | none | `FILE` | combined, dead-code, architecture, duplication, health, security | Write current findings to a baseline file. |
| `--baseline` | none | `FILE` | combined, dead-code, architecture, duplication, health, security, watch, inspect, guard | Omit findings present in the baseline file. |
| `--no-baseline` | none | none | combined, dead-code, architecture, duplication, health, security, watch, inspect, guard | Ignore a baseline configured in blood-fallow.json. |
| `--report-only` | none | none | combined, dead-code, architecture, duplication, health, security, audit, watch, mutation, mutation verify-tests | Print findings and gate verdicts with exit code 0. |
| `--fail-on-findings` | none | none | combined, dead-code, architecture, duplication, health, security, audit, watch | Promote warnings and fail the gate on any finding. |
| `--ci` | none | none | combined, dead-code, architecture, duplication, health, security, audit, watch | Equivalent to --format sarif --fail-on-findings --quiet. |
| `--mode` | none | `MODE` | combined, duplication, duplication --trace, health, audit, watch, inspect, fix | Duplication mode: exact, structural, or loose. |
| `--min-tokens` | none | `N` | combined, duplication, duplication --trace, health, audit, watch, inspect, fix | Minimum token count for a clone group. |
| `--min-lines` | none | `N` | combined, duplication, duplication --trace, health, audit, watch, inspect, fix | Minimum line count for a clone group. |
| `--min-occurrences` | none | `N` | combined, duplication, duplication --trace, health, audit, watch, inspect, fix | Minimum copies per clone group (default: 2). |
| `--skip-local` | none | none | combined, duplication, duplication --trace, health, audit, watch, inspect, fix | Report only clone groups that span directories. |
| `--near` | none | none | combined, duplication, audit, watch | Show similar functions as advisory near matches. |
| `--type-aware` | none | none | combined, dead-code, health, watch | Resolve method calls with the Blood compiler. |
| `--max-cyclomatic` | none | `N` | combined, health, audit, watch, inspect, fix | Maximum cyclomatic complexity before reporting. |
| `--max-cognitive` | none | `N` | combined, health, audit, watch, inspect, fix | Maximum cognitive complexity before reporting. |
| `--max-crap` | none | `N` | combined, health, audit, watch, inspect, fix | Maximum CRAP score before reporting (default: 30; 0 disables). |
| `--coverage` | none | `FILE` | combined, health, watch, inspect, fix | LCOV coverage file for CRAP scores. |
| `--score` | none | none | health | Show only the project health score section. |
| `--complexity` | none | none | health | Show only function complexity findings. |
| `--file-scores` | none | none | health | Show only per-file maintainability scores. |
| `--hotspots` | none | none | health | Show only complex files with high Git churn. |
| `--targets` | none | none | health | Show only ranked refactoring targets. |
| `--coverage-gaps` | none | none | health | Show only production files and exports not reached by tests. |
| `--top` | none | `N` | health | Show only the first N functions, files, hotspots, and targets. |
| `--sort` | none | `KEY` | health | Sort functions by cyclomatic, cognitive, lines, or severity. |
| `--since` | none | `WINDOW` | health | Git history window for hotspots (default: 12m). |
| `--min-commits` | none | `N` | health | Minimum commits for a hotspot (default: 3). |
| `--candidates` | none | none | security | Include lower-confidence security candidate rules. |
| `--file` | none | `PATH` | inspect, project suppressions | Inspect one source file, or filter project suppressions to PATH (repeatable). |
| `--symbol` | none | `SYMBOL` | inspect | Inspect one symbol. |
| `--impact-closure` | none | `PATH` | inspect, inspect --impact-closure | Show files transitively affected by changes to PATH. |
| `--query` | none | `JSON` | inspect, inspect --query | Run 1 to 32 graph or fact queries in one batch. |
| `--symbol-impact` | none | `SYMBOL` | trace, trace --symbol-impact | Show direct consumers, affected files, and targeted tests for SYMBOL. |
| `--callers` | none | none | trace | Walk callers up from the traced symbol. |
| `--callees` | none | none | trace | Walk callees down from the traced symbol. |
| `--depth` | none | `N` | trace | Maximum caller and callee chain depth (default: 1). |
| `--limit` | none | `N` | trace | Maximum resolved callee hops to show. |
| `--path` | none | `FROM TO` | trace, trace --path | Find the shortest directed path between two namespaces. |
| `--dependency` | none | `NAME` | trace, trace --dependency | List declarations and uses of a package. |
| `--trace` | none | `ID` | duplication, duplication --trace | Show all locations of a clone group. |
| `--files` | none | none | project info | Include the sorted list of project source files in project info. |
| `--entry-points` | none | none | project info | Include entry points in project info. |
| `--boundaries` | none | none | project info | Include boundary rules and namespaces in project info. |
| `--brief` | none | none | audit | Render a review-ready audit brief (always exits 0 unless invalid input). |
| `--decisions` | none | none | audit | Render ranked structural review decisions (always exits 0 unless invalid input). |
| `--max-decisions` | none | `N` | audit | Maximum decisions returned by audit --decisions, from 3 to 5 (default: 4). |
| `--mutation-report` | none | `FILE` | audit | Saved mutation JSON report for audit --brief focus scoring and survivors. |
| `--fail-on-weakening` | none | none | audit | Fail when the change weakens guardrails (optional =KINDS list; bare means all). |
| `--no-fail-on-weakening` | none | none | audit | Disable audit.failOnWeakening from blood-fallow.json for this run. |
| `--dry-run` | none | none | fix, setup | Preview autofix edits or setup agent changes without modifying files. |
| `--plan` | none | `[FILE]` | fix, mutation | Apply a preview file for fix (--plan FILE), or plan mutants without running tests for mutation (--plan). |
| `--skipped` | none | none | mutation | Include equivalent skipped mutants in mutation --plan output. |
| `--max-mutants` | none | `N` | mutation | Test at most N mutants. |
| `--mutant-time-cap` | none | `TIME` | mutation | Maximum time for one mutant (default: 3m). |
| `--workers` | none | `N` | mutation, mutation verify-tests | Number of parallel worker benches for mutation runs (1 to 64; default: auto). |
| `--kill-matrix` | none | none | mutation | Run all reaching tests without stopping at the first killer and report a test kill matrix. |
| `--operators` | none | `LIST` | mutation | Run only these mutation operators or groups (default, opt-in, all). |
| `--exclude-operators` | none | `LIST` | mutation | Exclude these mutation operators or groups. |
| `--report` | none | `FILE` | mutation tasks, mutation inspect | Saved mutation JSON report to read (default: .blood-fallow/cache/mutation/last.json). |
| `--no-cache` | none | none | mutation | Do not read or write .blood-fallow/cache/mutation/ verdict cache or last.json. |
| `--min-score` | none | `PCT` | mutation | Fail when mutation score percentage is below PCT (0 to 100). |
| `--min-coverage` | none | `PCT` | mutation | Fail when mutation coverage percentage is below PCT (0 to 100). |
| `--compare` | none | `FILE` | mutation | Fail on regressions compared with a previous mutation JSON report. |
| `--mutants` | none | `FILE` | mutation | JSON file of authored mutants to plan or run. |
| `--guide` | none | none | init | Add or update the coding agent guide in AGENTS.md. |
| `--agents` | none | none | init | Create blood-fallow.json and install coding-agent integrations via setup agent. |
| `--hooks` | none | none | init | Install the Git pre-commit hook. |
| `--harness` | none | `LIST` | setup | Select coding-agent hosts for setup agent: auto, claude, codex, opencode, cursor, gemini, copilot, or all. |
| `--without` | none | `LIST` | setup | Skip setup agent steps: guide, skill, mcp, or hooks. |
| `--user` | none | none | setup | Install or inspect coding-agent integrations at user scope. |
| `--force` | none | none | setup | Back up and replace edited or foreign files during setup agent. |
| `--target` | none | `TARGET` | setup | Select hook target (git, claude, codex, all) or setup agent host. |
| `--status` | none | none | setup | Show hook or agent setup status without modifying files. |
| `--check` | none | none | setup | Return exit code 1 if any selected hook or agent integration is missing or stale. |
| `--remove` | none | none | setup | Remove recognized blood-fallow hooks or agent integrations. |
| `--version` | `-v`, `-V` | none |  | Print the blood-fallow version. |
| `--help` | `-h` | none |  | Print CLI usage and options. |
<!-- generated:flags:end -->
