# MCP Server

`blood-fallow mcp` exposes a stdio Model Context Protocol server over the same analysis engine as the CLI. Start it with `--root <dir>` when the workspace differs from the current directory.

## Capability Discovery

Inspect `initialize` capabilities and `tools/list` before invoking optional v3 tools or resources:

- **v2 servers** expose read-only tools (`check`, `trace`, `inspect`, `guard`, `explain`, `security`, `flags`) and do not advertise `resources`.
- **v3 servers** add `analyze`, two-step `fix_preview` / `fix_apply`, plan-only `mutation`, and static `blood-fallow://` resources.

## Tool Guidelines

- Prefer MCP tools over shelling out when `blood-fallow mcp` is connected.
- Parse `structuredContent` from tool results. A failed tool call returns `isError: true` with an error message so the caller can correct arguments.
- **Two-step fix workflow (v3):** Call `fix_preview` first to inspect proposed edits and obtain a `plan_id`. Show the proposed edits to the user. After approval, call `fix_apply` with the exact `plan_id` and matching scope. `fix_apply` fails closed if the `plan_id` is unknown, the scope differs, or any target file changed on disk after preview.
- **Plan-only mutation (v3):** The `mutation` MCP tool only builds a mutation plan and never runs the project test suite.
- Read-only tools (`analyze`, `check`, `trace`, `inspect`, `guard`, `explain`, `security`, `flags`, `fix_preview`, `mutation`) never modify project files.

## MCP Tools

<!-- generated:mcp-tools:start -->
| Tool | Title | Read Only | Modifies Source | CLI Equivalent | Description |
| --- | --- | --- | --- | --- | --- |
| `analyze` | Analyze project | yes | no | `blood-fallow --report-only` | Run dead-code, architecture, duplication, or health analysis. |
| `fix_preview` | Preview fixes | yes | no | `blood-fallow fix --dry-run` | Compute a fix plan and return a plan_id without editing files. |
| `fix_apply` | Apply fix plan | no | yes | `blood-fallow fix --plan <FILE>` | Apply a previously previewed fix plan by plan_id. |
| `mutation` | Plan mutations | yes | no | `blood-fallow mutation --plan` | List candidate mutants without executing project tests. |
| `trace` | Trace symbol or path | yes | no | `blood-fallow trace` | Show callers, callees, namespace paths, dependency sites, or clone groups. |
| `guard` | Guard files | yes | no | `blood-fallow guard` | Show boundary rules and violations for source files. |
| `explain` | Explain rules | yes | no | `blood-fallow explain` | Explain rules and recommended fixes. |
<!-- generated:mcp-tools:end -->

## MCP Resources

<!-- generated:mcp-resources:start -->
| URI | Name | MIME Type | Template | Description |
| --- | --- | --- | --- | --- |
| `blood-fallow://schema` | Capability manifest and JSON Schema | `application/json` | no | Full protocol v1 manifest and output schema. |
| `blood-fallow://rules` | Rule catalogue | `application/json` | no | All analysis rules, default severities, and fixability. |
| `blood-fallow://task-matrix` | Task routing matrix | `application/json` | no | Intent-to-command routing table for coding agents. |
<!-- generated:mcp-resources:end -->
