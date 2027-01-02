# Repository map

Use this file for a fast architectural map before editing or reviewing.

## Top-level layout

- `package.blood`: Blood package manifest (`name: "blood-fallow"`, entry
  `fallow.main`, capabilities `[.Fs, .Process, .Env, .Stdio, .Scheduler]`).
- `src/`: all Blood source modules (`src/*.blood`) and unit tests
  (`src/*_tests.blood`).
- `tests/`: release-binary integration tests (`tests/*.test.mjs`, shared helpers
  in `tests/support.mjs`), GitHub Action and GitLab integration tests
  (`tests/integrations.sh`, `tests/gitlab-script.sh`), and `tests/fixtures/`.
- `action.yml` and `action/`: GitHub composite action (`install.sh`, `run.sh`).
- `ci/`: release build script (`build-release.sh`), pinned Blood installer
  (`install-blood.sh`, `blood-sha256.txt`), and GitLab CI template
  (`gitlab-ci.yml`).
- `benchmarks/`: pinned corpus quality ledger (`ledger.json`) and generated
  summary (`ledger-summary.md`).
- `scripts/`: Node.js, Python, and shell maintainer scripts and their tests
  (ledger, changelog fragments, release verification, comment quality, hidden
  Unicode, conflict markers, agent doc sync, contract-surface lockstep, offline
  skill evals, agent adapters, local repo verification).
- `.github/`: workflows, Dependabot config, `zizmor.yml`, `actionlint.yaml`,
  and workflow scripts (`check-dco.mjs`, `check-commit-attribution.mjs`,
  `gate-needs.test.mjs`, `release-workflow.test.mjs`).
- `changelog.d/`: per-PR changelog fragments collected into `CHANGELOG.md` at
  release time.
- `docs/`: durable product, quality, release, and development documentation.
- `skills/blood-fallow/`: canonical end-user `blood-fallow` skill with
  schema-generated reference tables, mirrored into `.agents/skills/` and
  `.claude/skills/`.
- `.agents/`: canonical maintainer skills, mirrored end-user skills, reviewer
  agents, and shared rules.
- `.claude/` and `.codex/`: generated adapters, Claude hooks/settings, and
  path-scoped Claude rules.
- `hk.pkl`, `mise.toml`, `package.json`, `commitlint.config.mjs`, `_typos.toml`,
  `.oxlintrc.json`, `.oxfmtrc.json`: local tooling and quality gate config.

## Analysis pipeline

```text
config -> project discovery -> lex -> facts/scope/receiver -> graph -> analyze -> report/output
```

Find the first incorrect stage before editing:

- Configuration loading and CLI option validation belong in `src/config.blood`,
  `src/options.blood`, and `src/cli.blood`.
- File discovery, manifests, and unreadable paths belong in `src/project.blood`
  and `src/unread.blood`.
- Tokenization, nesting limits, and syntax recovery belong in `src/lex.blood`,
  `src/sign.blood`, `src/syntax.blood`, and `src/partial.blood`.
- Extracted file facts, local scopes, and receiver type inference belong in
  `src/facts.blood`, `src/scope.blood`, `src/receiver.blood`, and
  `src/types.blood`.
- Definition graphs, cross-file reachability, and compiler caller integration
  belong in `src/graph.blood`, `src/type_aware.blood`, `src/lookup_base.blood`,
  and `src/lookup.blood`.
- Individual analyses belong in `src/analysis.blood`, `src/dead.blood`,
  `src/deps.blood`, `src/boundaries.blood`, `src/dupes.blood`, `src/health*.blood`,
  `src/security.blood`, `src/flags.blood`, `src/audit.blood`, and
  `src/mutation*.blood`.
- Autofix planning and safe writes belong in `src/fix.blood`, `src/edit.blood`,
  `src/manifest.blood`, and `src/apply.blood`.
- Output contracts, saved-report replay, and schema emission belong in
  `src/finding.blood`, `src/report.blood`, `src/report_formats.blood`,
  `src/report_health.blood`, `src/report_output.blood`,
  `src/report_saved.blood`, `src/schema.blood`, `src/schema_lookup.blood`, and
  `src/text.blood`.
- Host and editor integrations belong in `src/rpc.blood`, `src/tools.blood`,
  `src/lsp.blood`, `src/mcp.blood`, `src/watch.blood`, `src/onboard.blood`, and
  `src/hooks.blood`.

## Module map (`src/`)

### Entry, CLI, and onboarding

- `src/main.blood`: program entry point (`fallow.main`).
- `src/cli.blood`: command parsing, help text, command dispatch, exit codes.
- `src/options.blood`: command-to-option compatibility enforcement.
- `src/config.blood`: `blood-fallow.json` configuration reader.
- `src/onboard.blood`: `init` and `doctor` commands.
- `src/hooks.blood`: `setup hooks` command (Git, Claude Code, Codex hooks).
- `src/watch.blood`: polling watch loop (`--once` and continuous mode).

### Project

- `src/project.blood`: package and workspace discovery (`package.blood`,
  `workspace.blood`) and file loading.
- `src/unread.blood`: tracks unreadable files, symlinks, and non-UTF-8 paths so
  analyses omit affected dead-code claims and fail the parse gate safely.
- `src/project_view.blood`: read-only `project info` and `project boundaries`
  views in human and JSON formats.
- `src/suppressions.blood`: read-only `project suppressions` inventory with
  reason extraction, rule validation, staleness cross-reference, and file or
  Git diff filtering.
- `src/cli_project.blood`: CLI option parsing and dispatch for `project`
  subcommands.
- `src/schema_project.blood`: JSON Schema `$defs` and document kinds for
  `project-info`, `list-boundaries`, and `suppression-inventory`.

### Lexing and extraction

- `src/lex.blood`: Blood lexer with bracket/string nesting guards (`MAX_DEPTH`).
- `src/sign.blood`: token signatures for fast comparison without text copies.
- `src/syntax.blood`: token-level syntax helpers.
- `src/partial.blood`: partial-read recovery so syntax errors still record
  conservative name references.
- `src/facts.blood`: extracted file facts released after lexing.
- `src/scope.blood`: lexical scope and local binding resolution.
- `src/receiver.blood`: receiver expression descriptions for method calls.
- `src/types.blood`: type definitions and companion method lookup data.

### Graph and analyses

- `src/graph.blood`: cross-file definition graph and reachability.
- `src/type_aware.blood`: `--type-aware` caller integration with
  `blood show --callers --json`.
- `src/analysis.blood`: top-level analysis orchestration and `Report` assembly.
- `src/dead.blood`: `dead-public`, `dead-private`, `unused-file`, `test-only`.
- `src/deps.blood`: `unused-dependency` and misplaced dependency checks.
- `src/boundaries.blood`: namespace cycle and boundary rule checks.
- `src/dupes.blood`: exact, structural, loose, and `--near` duplication.
- `src/health.blood`, `src/health_files.blood`, `src/health_churn.blood`,
  `src/health_coverage.blood`, `src/health_targets.blood`,
  `src/health_number.blood`, `src/health_view.blood`: health score, CRAP,
  maintainability, Git hotspots, LCOV coverage, and refactoring targets.
- `src/security.blood`: opt-in `security` candidate rules (`--candidates`).
- `src/flags.blood`: environment variables, fixed switches, and flag checks.

### Lookup

- `src/graph_index.blood`: file-level dependency index with forward edges,
  reverse edges, referenced symbols, transitive closure, shortest file paths,
  and directed file cycles.
- `src/impact.blood`: impact closure, multi-hop symbol call chains, and symbol
  impact lookups with JSON and human renderers.
- `src/query.blood`: `graph-query` op catalog, batch JSON validation with
  nearest-name and rename hints, and single-`Input` batch execution.
- `src/query_ops.blood`: execution of the 12 `graph.*` and `facts.*` read-only
  query operations.
- `src/inspect_compact.blood`: compact `inspect --format compact` plain-text
  renderer bounded to 1,024 UTF-8 bytes with exact truncation counts.
- `src/lookup_base.blood`: shared lookup helpers for file resolution, symbol
  resolution, definition metadata, shortest paths, reference visits, and
  protocol v1 envelopes.
- `src/lookup.blood`: read-only `trace`, `inspect`, and `guard` queries over
  the same graph as analyses.

### Audit

- `src/audit.blood`: diff-scoped findings against `--changed-since` / `--base`.
- `src/audit_snapshot.blood`: plain-data snapshot of suppressions, tests, config thresholds, CI files, public API symbols, boundary edges, cycles, dependencies, and function complexity captured from base and head trees.
- `src/audit_changes.blood`: changed files, renames, and unified diff hunks against the Git merge base.
- `src/audit_weakening.blood`: guardrail-weakening detectors (`suppression-added`, `test-weakened`, `threshold-lowered`, `security-check-removed`) and `--fail-on-weakening` gate evaluation.
- `src/audit_deltas.blood`: API, boundary, cycle, dependency, cleared-complexity, and worsened-complexity deltas between base and head snapshots.
- `src/audit_brief.blood`: review brief (`audit --brief`) triage, graph facts, partition order, impact closure, weighted focus scoring, optional `--mutation-report` join, decision embedding, and human/JSON rendering.
- `src/audit_decisions.blood`: ranked structural review decisions (`audit --decisions`) derived from audit deltas and graph coordination gaps with deterministic `signal_id` hashing, valid file anchors, cap and truncation handling, and human/JSON rendering.
- `src/schema_audit.blood`: audit weakening signal, gate, `audit-brief`, and `decision-surface` `$defs` for protocol v1 schema.

### Mutation

- `src/mutation.blood`, `src/mutation_ops.blood`, `src/mutation_scope.blood`,
  `src/mutation_authored.blood`, `src/mutation_gate.blood`,
  `src/mutation_lab.blood`, `src/mutation_blood.blood`, `src/mutation_run.blood`,
  `src/mutation_cache.blood`, `src/mutation_saved.blood`,
  `src/mutation_verify.blood`, `src/mutation_view.blood`: token-based mutant
  planning and operators, authored mutant validation and resolution
  (`--mutants FILE`), score/coverage/regression gates and `--compare` baseline
  evaluation, temporary lab isolation, `blood test` execution, persistent
  `last.json` and cone-keyed `facts-<env_key>.jsonl` verdict cache storage,
  read-only `mutation tasks` and `mutation inspect` queries, CLI-only
  `mutation verify-tests` test-detection verification, and mutation reporting.

### Fix and reporting

- `src/fix.blood`, `src/edit.blood`, `src/manifest.blood`, `src/apply.blood`:
  plan-based autofix generation, preview validation, and file application.
- `src/finding.blood`: shared `Finding`, `Rule`, `Place`, and `Severity` types.
- `src/report.blood`: `VERSION`, `HEADER`, human and JSON rendering, gates.
- `src/report_formats.blood`: compact, SARIF 2.1.0, CodeClimate, GitHub
  annotations, Markdown, PR comments, and SVG badge rendering.
- `src/report_health.blood`, `src/report_saved.blood`, `src/report_output.blood`:
  safe output path guards and `report --from FILE` replay.
- `src/text.blood`: terminal and GitHub workflow command escaping helpers.

### Schema

- `src/schema.blood`: protocol v1 JSON Schema and capability manifest.
- `src/schema_lookup.blood`: lookup envelope `$defs` and document kinds.

### MCP, LSP, and tools

- `src/rpc.blood`: framed and line-delimited JSON-RPC 2.0 transport with 64 MiB
  size guard.
- `src/nearest.blood`: word-aligned nearest-name scoring, edit-distance typo
  fallback, and `camel_to_snake` normalization for MCP hints.
- `src/tools.blood`: 12-tool canonical kind-routed registry (including
  `project`, `audit` brief/decisions/weakening, `inspect` impact-closure/query/
  compact, `trace` symbol-chain/symbol-impact), narrowing-parameter table,
  legacy alias table, and flat JSON Schema generation for LSP and MCP.
- `src/tools_args.blood`: MCP/LSP argument validation, route inference, target
  lifting, `max_output_bytes` extraction, legacy key mapping, and actionable
  error hints.
- `src/resources.blood`: MCP resource catalog, per-tool `blood-fallow://tools/{name}`
  guides, and schema-backed rule, tool, and alias JSON arrays.
- `src/agent.blood`, `src/agents.blood`: coding-agent rules, task matrix,
  embedded guides, and host setup definitions.
- `src/lsp.blood`: stdio LSP server (diagnostics, hover, `executeCommand`
  advertising all canonical and legacy read-only tools and returning JSON
  strings for `Call.text` calls).
- `src/mcp.blood`: stdio MCP server (protocol versions `2025-11-25` down to
  `2024-11-05`, kind-routed tools, `max_output_bytes` cap with
  `BLOOD_FALLOW_MCP_OUTPUT_LIMIT` and `narrow[]`, protocol error documents).

## System invariants

- Keep `VERSION` in `src/report.blood`, `HEADER` in `src/report.blood`, and
  `version` in `package.blood` identical. `ci/build-release.sh` and
  `scripts/verify-release-metadata.mjs` fail on drift.
- Keep `blood-fallow` self-contained: `package.blood` has zero external
  dependencies, and `scripts/` use only Node.js built-ins or pinned dev tools.
- Never crash on hostile, truncated, deeply nested, or unreadable inputs.
  Keep `src/cut_tests.blood` and `src/extreme_tests.blood` passing.
- Keep `lsp` and `mcp` thin wrappers around `src/tools.blood` and shared
  analysis so CLI, LSP, and MCP report identical findings.
- Keep `report --from FILE` lossless for SARIF and format replay (checked in
  `ci/build-release.sh` and `tests/report.test.mjs`).
