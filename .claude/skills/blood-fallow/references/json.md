# JSON Protocol v1

Every `--format json` command prints a single JSON object to stdout. Validate output documents against `blood-fallow schema`.

## Shared Protocol Header

Every non-baseline JSON response includes the protocol header:

- `protocol_version`: `1`
- `schema_version`: `1`
- `version`: `blood-fallow` semantic version string
- `language`: `"blood"`
- `type_aware`: `{ "enabled": false, "version": null }`, `{ "enabled": false, "version": null, "reason": "..." }`, or `{ "enabled": true, "version": "..." }`

## Envelope Fields

- **Standard command documents** add `kind` (`combined`, `dead-code`, `architecture`, `duplication`, `health`, `audit`, `audit-brief`, `decision-surface`, `security`, `trace`, `symbol-impact`, `inspect-target`, `impact-closure`, `graph-query`, `guard`, `project-info`, `list-boundaries`, `suppression-inventory`, `fix`, `mutation-plan`, `mutation`, `mutation-tasks`, `mutation-inspect`, `mutation-verify-tests`, `flags`, `explain`, `doctor`, `hooks`, `agent-setup`, `init`).
- All standard command documents except `explain` also include `exit_code` (`0`, `1`, or `2`).
- **Error documents** omit `kind` and include `error: true`, `message`, and `exit_code: 2`, plus optional `code`, `help`, `context`, `truncated`, `result_bytes`, `limit_bytes`, and `narrow`.
- **Compact inspection output** (`inspect --format compact` or MCP `inspect` with `format: "compact"`) emits plain text within 1,024 UTF-8 bytes (`blood-fallow <path>`, `finding <kind> <path>:<line> <text>`, and `truncated <n> more` on overflow). Over MCP, it omits `structuredContent`. Over LSP, it returns a JSON string.

## Gate Outcomes

Analysis reports and mutation runs include `gate_outcomes`:

```json
{
  "gate_outcomes": {
    "dead-code": {
      "status": "fail",
      "enforced": true,
      "observed": 2,
      "threshold": 0
    }
  }
}
```

Pass `--report-only` to keep `status` and `observed` while setting `enforced: false` and returning exit code `0`.

Pass `--lean` on analysis reports to deduplicate repeated finding `actions` into `_meta.actions`.

## Audit Intelligence Envelopes and Weakening Gate

- When `--fail-on-weakening` (or `audit.failOnWeakening` in `blood-fallow.json`) is armed on `audit`, the report adds `weakening[]` (`{kind, file, evidence}`) and `gate_outcomes["guardrail-weakening"]` with `status` (`pass`, `fail`, or `skipped`) and `threshold_label`.
- `audit --brief` emits `kind: "audit-brief"` with `verdict`, `changed_files_count`, `base_ref`, `head_sha`, `summary`, `triage`, `graph_facts`, `partition`, `impact_closure`, `focus`, `deltas`, `weakening`, `dead_code`, `duplication`, `complexity`, `cleared_complexity`, `decisions`, and optional `mutation_focus`. It exits `0` on valid runs.
- `audit --decisions` emits `kind: "decision-surface"` with `decisions[]` (categories `coupling-boundary`, `public-api-contract`, `dependency`), `signal_count`, and optional `truncated`. It exits `0` on valid runs.

## Impact, Query, and Project Envelopes

- `inspect-target` includes additive `target` and `identity` fields alongside `file`, `definitions`, `references`, `complexity`, and `findings`.
- `impact-closure` includes `seed[]`, `affected_count`, `affected_not_shown[]`, `affected_packages[]`, `coordination_gap[]`, and optional `unread_sources`.
- `trace` includes additive `symbol_found`, `depth`, `best_effort`, per-hop `depth`, and optional `callees_omitted` and `unresolved_callees[]`.
- `symbol-impact` includes `target`, `status`, `direct_consumers[]`, `total_direct_consumer_count`, `affected_files[]`, `total_affected_file_count`, `targeted_tests[]`, `total_targeted_test_count`, and `confidence`.
- `graph-query` includes `results[]` (`{op, data}`) in request order. Invalid batch requests fail with `code: "BLOOD_FALLOW_INVALID_QUERY"`.
- `project-info` includes `package_count`, `packages[]`, `file_count`, `entry_point_count`, and optional `files[]`, `entry_points[]`, `boundaries`, and `unread`.
- `list-boundaries` includes `boundaries` (`configured`, `rule_count`, `rules[]`, `namespace_count`, `namespaces[]`).
- `suppression-inventory` includes `summary` (`total`, `files`, `without_reason`, `stale`, `by_kind[]`) and `files[]`.

## MCP Output Size Cap

MCP tool responses over the output byte cap (default `1000000` bytes, lowered by `max_output_bytes`) return `isError: true` with `error: true`, `exit_code: 2`, `truncated: true`, `result_bytes`, `limit_bytes`, `code: "BLOOD_FALLOW_MCP_OUTPUT_LIMIT"`, `message`, `help`, and `narrow[]`.

## Saved Mutation Reports and Mutation Gates

`mutation` reports include `run_key`, `files`, `summary.cache`, per-mutant `cache`, and `covering_tests`. `run_key` is a 32-hex BLAKE3 digest of environment, tree, scope, operators, limits, and planned mutants. `files` maps mutated paths to 32-hex BLAKE3 digests. `summary.cache` reports `hit`, `partial`, and `miss` counts across tested automated mutants, and each tested automated or authored mutant includes `"cache": "hit" | "partial" | "miss"`. `covering_tests` lists up to 5 nearest reaching tests on each `survived` mutant and an empty list on each `no_coverage` mutant.

Mutation runs always include `mutation-survivors` in `gate_outcomes`:

- By default, `mutation-survivors` is enforced and fails when `survived > 0`.
- When `--min-score` or `mutation.minScore` is set, `mutation-survivors` stays in `gate_outcomes` with `enforced: false`, and `mutation-score` (a percentage `threshold_gate` with `observed` in `0..=100` or `null`) fails when `score * 100 < threshold`.
- When `--min-coverage` or `mutation.minCoverage` is set, `mutation-coverage` fails when `coverage * 100 < threshold`.
- When `score` or `coverage` is `null` (no testable mutants), the threshold gate passes with `observed: null`.
- When `--compare FILE` is passed, `mutation` reports add `compare` (`compared`, `not_compared`, `regressions[]` with earlier `killed_by`, `improvements`, `new`, `missing`) and the `mutation-regressions` gate, which fails when any previously `killed` or `timeout` mutant becomes `survived` or `no_coverage`. Only matched mutants with a test verdict on both sides count in `compared`; `pending`, `compile_error`, and `runtime_error` pairs count in `not_compared`.

When `--mutants FILE` is passed, `mutation-plan` and `mutation` reports also include `authored[]` outside `summary` and the automated mutation score, and `mutation` reports add the `mutation-authored-survivors` gate to `gate_outcomes`. `mutation tasks` emits `kind: "mutation-tasks"` and `mutation inspect` emits `kind: "mutation-inspect"`, each with `state` (`fresh`, `relocated`, or `stale`) and 3 lines of source context for non-stale mutants (including authored mutants with optional `authored_id`, `intent`, and `author`). `mutation verify-tests` emits `kind: "mutation-verify-tests"` with `base`, `commit`, `production_hunks`, `summary`, `tests[]`, `warnings[]`, and `gate_outcomes["tests-detect-change"]`.

When `--kill-matrix` is passed on a mutation run, each mutant in `mutants[]` (and each applied entry in `authored[]`) adds sorted `killing_tests`, and the top-level report adds `kill_matrix: { "tests": [{ "name", "kills", "unique_kills" }] }` sorted by test name. `unique_kills` counts mutants killed only by that test (`killing_tests.length == 1`). `mutation inspect` also includes `killing_tests` when the saved report contains it.

## Error Document

On invalid CLI arguments, invalid configuration, or execution errors, `--format json` emits an error document on stdout and exits `2`:

```json
{
  "protocol_version": 1,
  "schema_version": 1,
  "version": "0.1.0",
  "language": "blood",
  "type_aware": { "enabled": false, "version": null },
  "error": true,
  "message": "there is no option `--bogus`; see --help",
  "exit_code": 2
}
```

## Query Operations

<!-- generated:query-ops:start -->
| Op | Parameters | Result |
| --- | --- | --- |
| `graph.modules` | `files[]`, `exclude[]`, `package[]`, `reachable?`, `entry?`, `minFanIn?`, `minFanOut?` | `[{path, package, namespace, isEntry, isReachable, isTestReachable, fanIn, fanOut, importCount, exportCount}]` |
| `graph.importers` | `path`, `files[]`, `exclude[]` | `[path]` |
| `graph.imports` | `path`, `files[]`, `exclude[]` | `[path]` |
| `graph.cycles` | `files[]` | `[[path, ...]]` |
| `graph.shortestPath` | `from`, `to` | `{reachable, hops, path[], edges[{from, to}], unresolved[]}` |
| `graph.impactClosure` | `files[]` | `{inDiff[], affected[], affectedPackages[], coordinationGaps[{changedFile, consumerFile, symbols[]}], unresolved[]}` |
| `graph.affectedPackages` | `files[]` | `{packages[], unresolved[]}` |
| `facts.imports` | `files[]`, `exclude[]`, `source[]` | `[{path, line, source, packageName, resolvedPath, names[]}]` |
| `facts.exports` | `files[]`, `exclude[]`, `name[]` | `[{path, line, name, symbol, kind}]` |
| `facts.callees` | `files[]`, `exclude[]`, `name[]` | `[{path, line, name}]` |
| `facts.dependencies` | `files[]`, `exclude[]`, `package[]` | `[{packageName, package, files[], importCount}]` |
| `facts.complexity` | `files[]`, `exclude[]`, `minCyclomatic?`, `minCognitive?`, `minLines?` | `[{path, name, line, cyclomatic, cognitive, lineCount}]` |
<!-- generated:query-ops:end -->

## Exit Codes

<!-- generated:exit-codes:start -->
| Exit Code | Meaning |
| --- | --- |
| `0` | pass |
| `1` | gate failed |
| `2` | invalid input or execution error |
<!-- generated:exit-codes:end -->
