### Added

- `blood-fallow mcp` now exposes typed tools (`analyze`, `audit`, `trace`, `inspect`, `guard`, `explain`, `security`, `flags`, `mutation`, `fix_preview`, `fix_apply`, `doctor`) with derived JSON Schemas, tool titles, and `Effect`-derived annotations. `check` remains accepted as a backward-compatible alias for `analyze`.
- `blood-fallow mcp` now serves read-only catalog resources (`blood-fallow://schema`, `blood-fallow://rules`, `blood-fallow://tools`, `blood-fallow://tasks`, and template `blood-fallow://explain/{rule}`), advertises `resources` capabilities and `instructions` on `initialize`, and returns `-32002` for unknown URIs.
- `blood-fallow fix --dry-run --format json` now includes an additive `plan_id` (`sha256:...`) digest. MCP `fix_apply` requires an exact `plan_id` match from `fix_preview` before writing files and stays excluded from `blood-fallow lsp`.
- `blood-fallow schema` now emits `manifest_version: "3"` with `command_details`, `flags`, `task_matrix`, `agent_rules`, `agent_guide`, `mcp_tools`, `mcp_resources`, `fix.plan_id`, and `$defs/agent-setup` derived from single-source catalogs.
