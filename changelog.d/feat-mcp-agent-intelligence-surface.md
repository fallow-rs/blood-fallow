### Added

- Expose new audit, lookup, and project capabilities on MCP and LSP:
  - Add `brief`, `decision-surface`, and `fail_on_weakening` on `audit`.
  - Add `impact-closure`, `query`, and `format` (`json` or `compact`) on `inspect`.
  - Compact `inspect` output omits `structuredContent` in MCP and returns a JSON string in LSP.
  - Add `symbol-chain` (default `depth: 2`) and `symbol-impact` on `trace`.
  - Add read-only `project` (`info`, `boundaries`, `suppressions`) on MCP and LSP.
- Add `max_output_bytes` enforcement to read-only MCP tool calls. Oversized responses return `isError: true` with `code: "BLOOD_FALLOW_MCP_OUTPUT_LIMIT"`, `limit_bytes`, and `narrow[]`.
- Add the `blood-fallow://tools/{name}` MCP resource template for per-tool guides. Unknown names and traversal paths return JSON-RPC `-32002`.
