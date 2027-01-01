# MCP Server

`blood-fallow mcp` exposes a stdio Model Context Protocol server over the same analysis engine as the CLI. Start it with `--root <dir>` when the workspace differs from the current directory.

## Capability Discovery

Inspect `initialize` capabilities and `tools/list` before invoking optional v3 tools or resources:

- **v2 servers** expose read-only tools (`check`, `trace`, `inspect`, `guard`, `explain`, `security`, `flags`) and do not advertise `resources`.
- **v3 servers** add `analyze`, `audit`, `doctor`, two-step `fix_preview` / `fix_apply`, plan-only `mutation`, read-only `mutation_tasks` and `mutation_inspect`, static `blood-fallow://` resources, and the `skill://blood-fallow/{path}` resource template.

## Tool Guidelines

- Prefer MCP tools over shelling out when `blood-fallow mcp` is connected.
- Parse `structuredContent` from tool results. A failed tool call returns `isError: true` with an error message so the caller can correct arguments.
- **Two-step fix workflow (v3):** Call `fix_preview` first to inspect proposed edits and obtain a `plan_id`. Show the proposed edits to the user. After approval, call `fix_apply` with the exact `plan_id` and matching scope. `fix_apply` fails closed if the `plan_id` is unknown, the scope differs, or any target file changed on disk after preview.
- **Read-only mutation tools (v3):** `mutation` only builds a mutation plan (`--plan`), and `mutation_tasks` and `mutation_inspect` only read saved mutation reports. No MCP tool executes the project test suite.
- Read-only tools (`analyze`, `audit`, `check`, `trace`, `inspect`, `guard`, `explain`, `security`, `flags`, `fix_preview`, `mutation`, `mutation_tasks`, `mutation_inspect`, `doctor`) never modify project files.

## MCP Tools

<!-- generated:mcp-tools:start -->
| Tool | Title | Read Only | Modifies Source | CLI Equivalent | Description |
| --- | --- | --- | --- | --- | --- |
| `analyze` | Analyze Blood project | yes | no | `blood-fallow --report-only \| blood-fallow {kind} --report-only` | Finds dead code, broken boundaries, repeated code, and complex functions in the project. |
| `audit` | Audit changes since base ref | yes | no | `blood-fallow audit --report-only` | Reports findings introduced since a Git base ref. |
| `trace` | Trace symbol, path, dependency, or clone | yes | no | `blood-fallow trace {symbol} \| blood-fallow trace --path {from} {to} \| blood-fallow trace --dependency {dependency} \| blood-fallow duplication --trace {clone}` | Shows the callers, callees, and reachability of a symbol, a path between namespaces, the uses of a dependency, or a clone group. |
| `inspect` | Inspect file or symbol | yes | no | `blood-fallow inspect --file {file} \| blood-fallow inspect --symbol {symbol}` | Shows the definitions, references, complexity, and findings of a file or a symbol. |
| `guard` | Check architecture boundaries for files | yes | no | `blood-fallow guard {files}` | Shows the boundary rules and violations of source files. Use it before an edit. |
| `explain` | Explain rules and fixes | yes | no | `blood-fallow explain {rules}` | Explains rules and their fixes. |
| `security` | Find security candidates | yes | no | `blood-fallow security --report-only` | Finds security candidates. A person must verify each one. |
| `flags` | List feature flags and switches | yes | no | `blood-fallow flags` | Lists environment variables, fixed switches, and flag checks, with their reachability. |
| `mutation` | Plan mutation tests | yes | no | `blood-fallow mutation --plan \| blood-fallow mutation --plan {paths}` | Plans mutation tests without running the test suite. |
| `mutation_tasks` | List open mutation tasks | yes | no | `blood-fallow mutation tasks` | Lists surviving and uncovered mutants from a saved mutation report with source context without running tests. |
| `mutation_inspect` | Inspect saved mutant | yes | no | `blood-fallow mutation inspect {mutant_id}` | Shows full details and source context for one mutant from a saved mutation report without running tests. |
| `fix_preview` | Preview autofix edits | yes | no | `blood-fallow fix --dry-run` | Previews auto-fixable edits and returns a plan_id without modifying files. |
| `fix_apply` | Apply approved autofix plan | no | yes | `blood-fallow fix --plan FILE` | Applies the exact autofix plan identified by plan_id from fix_preview. |
| `doctor` | Check project and toolchain setup | yes | no | `blood-fallow doctor` | Checks the project, configuration, hooks, CI, and Blood toolchain. |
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
