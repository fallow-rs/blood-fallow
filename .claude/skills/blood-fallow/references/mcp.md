# MCP Server

`blood-fallow mcp` exposes a stdio Model Context Protocol server over the same analysis engine as the CLI. Start it with `--root <dir>` when the workspace differs from the current directory.

## Capability Discovery

Inspect `initialize` capabilities and `tools/list` before invoking optional tools or resources:

- **v2 servers** expose read-only tools (`check`, `trace`, `inspect`, `guard`, `explain`, `security`, `flags`) and do not advertise `resources`.
- **v3 servers** add `analyze`, `audit`, `doctor`, two-step `fix_preview` / `fix_apply`, plan-only `mutation`, read-only `mutation_tasks` and `mutation_inspect`, static `blood-fallow://` resources, and the `skill://blood-fallow/{path}` resource template.
- **v4 servers** consolidate tools behind `kind` routing with flat schemas (`analyze` adds `kind = flags`, `mutation` adds `kind = tasks` and `kind = inspect`, `inspect` adds `kind = target` and `export` alias, `trace` accepts canonical `package_name` and `fingerprint`), add `report_only` (default `true`), and keep legacy names (`check`, `flags`, `mutation_tasks`, `mutation_inspect`) callable as aliases.

## Tool Guidelines

- Prefer MCP tools over shelling out when `blood-fallow mcp` is connected.
- Parse `structuredContent` from tool results. Validation and runtime failures return `isError: true` with a protocol error JSON document (`{"error":true,"message":...,"exit_code":2}`) and parameter hints so the caller can correct arguments.
- **Two-step fix workflow:** Call `fix_preview` first to inspect proposed edits and obtain a `plan_id`. Show the proposed edits to the user. After approval, call `fix_apply` with the exact `plan_id` and matching scope. `fix_apply` fails closed if the `plan_id` is unknown, the scope differs, or any target file changed on disk after preview.
- **Read-only mutation tool:** `mutation` routes `kind = plan` (`--plan`), `kind = tasks`, and `kind = inspect` (legacy aliases `mutation_tasks` and `mutation_inspect` remain callable). No MCP tool executes the project test suite.
- Read-only tools (`analyze`, `audit`, `inspect`, `trace`, `guard`, `explain`, `security`, `mutation`, `fix_preview`, `doctor`) never modify project files.

## MCP Tools

<!-- generated:mcp-tools:start -->
| Tool | Kinds | Read Only | Modifies Source | CLI Equivalent | Description |
| --- | --- | --- | --- | --- | --- |
| `analyze` | `combined`, `dead-code`, `architecture`, `duplication`, `health`, `flags` | yes | no | `blood-fallow --report-only \| blood-fallow dead-code --report-only \| blood-fallow architecture --report-only \| blood-fallow duplication --report-only \| blood-fallow health --report-only \| blood-fallow flags` | Finds dead code, broken boundaries, repeated code, complex functions, and feature flags. |
| `audit` | `report` | yes | no | `blood-fallow audit --report-only` | Reports findings introduced since a Git base ref. |
| `inspect` | `target`, `file`, `symbol` | yes | no | `blood-fallow inspect --file {file} \| blood-fallow inspect --symbol {symbol}` | Shows definitions, references, complexity, and findings of a file or symbol. |
| `trace` | `symbol`, `import-path`, `dependency`, `clone` | yes | no | `blood-fallow trace {symbol} \| blood-fallow trace --path {from} {to} \| blood-fallow trace --dependency {package_name} \| blood-fallow duplication --trace {fingerprint}` | Traces symbol callers/callees, namespace paths, dependency uses, or clone groups. |
| `guard` | none | yes | no | `blood-fallow guard {files}` | Shows boundary rules and violations of source files. Use before editing. |
| `explain` | none | yes | no | `blood-fallow explain {rules}` | Explains rules and their fixes. |
| `security` | none | yes | no | `blood-fallow security --report-only` | Finds security candidates. A person must verify each one. |
| `mutation` | `plan`, `tasks`, `inspect` | yes | no | `blood-fallow mutation --plan \| blood-fallow mutation --plan {paths} \| blood-fallow mutation tasks \| blood-fallow mutation inspect {mutant_id}` | Plans mutation tests or reads saved mutation reports without running tests. |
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
| `blood-fallow://explain/{rule}` | explain | `application/json` | yes | Explanation and fix guidance for a rule or rule group. |
| `skill://blood-fallow/{path}` | skill | `text/markdown` | yes | Embedded blood-fallow coding-agent skill Markdown and reference files. |
<!-- generated:mcp-resources:end -->
