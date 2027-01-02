# MCP Server

`blood-fallow mcp` exposes a stdio Model Context Protocol server over the same analysis engine as the CLI. Start it with `--root <dir>` when the workspace differs from the current directory.

## Capability Discovery

Inspect `initialize` capabilities and `tools/list` before invoking optional tools or resources:

- **v2 servers** expose read-only tools (`check`, `trace`, `inspect`, `guard`, `explain`, `security`, `flags`) and do not advertise `resources`.
- **v3 servers** add `analyze`, `audit`, `doctor`, two-step `fix_preview` / `fix_apply`, plan-only `mutation`, read-only `mutation_tasks` and `mutation_inspect`, static `blood-fallow://` resources, and the `skill://blood-fallow/{path}` resource template.
- **v4 servers** expose 12 canonical tools routed by `kind` with flat schemas (`analyze`, `audit` with `report`/`brief`/`decision-surface` and `fail_on_weakening`, `inspect` with `target`/`file`/`symbol`/`impact-closure`/`query` and `format: "compact"`, `trace` with `symbol`/`import-path`/`dependency`/`symbol-chain`/`clone`/`symbol-impact`, `project` with `info`/`boundaries`/`suppressions`, and `mutation` with `plan`/`tasks`/`inspect`), add `report_only` (default `true`) and `max_output_bytes`, serve per-tool guides at `blood-fallow://tools/{name}`, and keep legacy names (`check`, `flags`, `mutation_tasks`, `mutation_inspect`) callable as aliases.

## Tool Guidelines

- Prefer MCP tools over shelling out when `blood-fallow mcp` is connected.
- Parse `structuredContent` from JSON tool results. Calling `inspect` with `format: "compact"` returns plain text in `content` (within 1,024 UTF-8 bytes) and omits `structuredContent`.
- Validation and runtime failures return `isError: true` with a protocol error JSON document (`{"error":true,"message":...,"exit_code":2}`) and parameter hints so the caller can correct arguments.
- **Output size cap (`max_output_bytes`):** Successful read-only tool output over the cap (default `1000000` bytes, lowered by `max_output_bytes`) returns `isError: true` with `code: "BLOOD_FALLOW_MCP_OUTPUT_LIMIT"`, `truncated: true`, `result_bytes`, `limit_bytes`, `help`, and `narrow[]`. Retry with the parameters listed in `narrow[]`. `fix_apply` does not accept `max_output_bytes`, and exit-code-2 errors are not capped.
- **Per-tool guides:** Read `blood-fallow://tools/{name}` for detailed parameters, kinds, and narrowing hints for one canonical tool. Unknown names and path traversal return JSON-RPC `-32002`.
- **Two-step fix workflow:** Call `fix_preview` first to inspect proposed edits and obtain a `plan_id`. Show the proposed edits to the user. After approval, call `fix_apply` with the exact `plan_id` and matching scope. `fix_apply` fails closed if the `plan_id` is unknown, the scope differs, or any target file changed on disk after preview.
- **Read-only mutation tool:** `mutation` routes `kind = plan` (`--plan`), `kind = tasks`, and `kind = inspect` (legacy aliases `mutation_tasks` and `mutation_inspect` remain callable). No MCP tool executes the project test suite.
- Read-only tools (`analyze`, `audit`, `inspect`, `trace`, `guard`, `explain`, `security`, `mutation`, `project`, `fix_preview`, `doctor`) never modify project files.

## MCP Tools

<!-- generated:mcp-tools:start -->
| Tool | Kinds | Read Only | Modifies Source | CLI Equivalent | Description |
| --- | --- | --- | --- | --- | --- |
| `analyze` | `combined`, `dead-code`, `architecture`, `duplication`, `health`, `flags` | yes | no | `blood-fallow --report-only \| blood-fallow dead-code --report-only \| blood-fallow architecture --report-only \| blood-fallow duplication --report-only \| blood-fallow health --report-only \| blood-fallow flags` | Finds dead code, broken boundaries, repeated code, complex functions, and feature flags. |
| `audit` | `report`, `brief`, `decision-surface` | yes | no | `blood-fallow audit --report-only \| blood-fallow audit --brief \| blood-fallow audit --decisions` | Reports diff findings, review briefs, or structural review decisions since a Git base ref. |
| `inspect` | `target`, `file`, `symbol`, `impact-closure`, `query` | yes | no | `blood-fallow inspect --file {file} \| blood-fallow inspect --symbol {symbol} \| blood-fallow inspect --impact-closure {file} \| blood-fallow inspect --query {queries}` | Inspects a file or symbol, computes impact closure, or runs batch graph queries. |
| `trace` | `symbol`, `import-path`, `dependency`, `symbol-chain`, `clone`, `symbol-impact` | yes | no | `blood-fallow trace {symbol} \| blood-fallow trace --path {from} {to} \| blood-fallow trace --dependency {package_name} \| blood-fallow trace {symbol} --depth {depth} \| blood-fallow duplication --trace {fingerprint} \| blood-fallow trace --symbol-impact {symbol}` | Traces symbol callers/callees, symbol impact, namespace paths, dependencies, or clones. |
| `guard` | none | yes | no | `blood-fallow guard {files}` | Shows boundary rules and violations of source files. Use before editing. |
| `explain` | none | yes | no | `blood-fallow explain {rules}` | Explains rules and their fixes. |
| `security` | none | yes | no | `blood-fallow security --report-only` | Finds security candidates. A person must verify each one. |
| `mutation` | `plan`, `tasks`, `inspect` | yes | no | `blood-fallow mutation --plan \| blood-fallow mutation --plan {paths} \| blood-fallow mutation tasks \| blood-fallow mutation inspect {mutant_id}` | Plans mutation tests or reads saved mutation reports without running tests. |
| `project` | `info`, `boundaries`, `suppressions` | yes | no | `blood-fallow project info \| blood-fallow project boundaries \| blood-fallow project suppressions` | Lists packages, files, entry points, boundary rules, or fallow-ignore suppressions. |
| `fix_preview` | none | yes | no | `blood-fallow fix --dry-run` | Previews auto-fixable edits and returns a plan_id without modifying files. |
| `fix_apply` | none | no | yes | `blood-fallow fix --plan FILE` | Applies the exact autofix plan identified by plan_id from fix_preview. |
| `doctor` | none | yes | no | `blood-fallow doctor` | Checks the project, configuration, hooks, CI, and Blood toolchain. |
<!-- generated:mcp-tools:end -->

## MCP Resources

<!-- generated:mcp-resources:start -->
| URI | Name | MIME Type | Template | Description |
| --- | --- | --- | --- | --- |
| `blood-fallow://schema` | schema | `application/schema+json` | no | Protocol v1 JSON Schema and CLI capability manifest. |
| `blood-fallow://rules` | rules | `application/json` | no | All analysis rules with default severity, meaning, fix guidance, and fixability. |
| `blood-fallow://tools` | tools | `application/json` | no | MCP tool catalog with safety metadata, CLI mapping, and input schemas. |
| `blood-fallow://tasks` | tasks | `application/json` | no | Coding agent task matrix, safety rules, exit codes, and rule groups. |
| `blood-fallow://tools/{name}` | tool-guide | `application/json` | yes | Detailed parameter, kind, and output guide for one canonical MCP tool. |
| `blood-fallow://explain/{rule}` | explain | `application/json` | yes | Explanation and fix guidance for a rule or rule group. |
| `skill://blood-fallow/{path}` | skill | `text/markdown` | yes | Embedded blood-fallow coding-agent skill Markdown and reference files. |
<!-- generated:mcp-resources:end -->
