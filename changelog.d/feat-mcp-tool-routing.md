### Added
- Route MCP tools by `kind` with flat `inputSchema` objects (no top-level `oneOf`), legacy alias table (`check`, `flags`, `mutation_tasks`, `mutation_inspect`), `inspect` `target` lifting and `file` + `export_name` pairs, `trace` canonical `package_name` and `fingerprint` keys, and a `report_only` toggle (default `true`) on `analyze`, `audit`, and `security`.
- Add nearest-name and `camelCase` parameter hints, rename hints (`workspace` to `package`, `export_name` alone to `symbol`, `rule` to `rules`, `compact` to `format`), v3 tool replacement hints, and protocol error JSON documents on MCP `isError` responses.
- Bump the capability manifest to `manifest_version: "4"` with `mcp_tool_aliases`, `mcp_tools[].cli_commands`, and the `mcp-routes` contract surface check.
