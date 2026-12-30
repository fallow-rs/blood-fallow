---
paths:
  - "src/mcp.blood"
  - "src/mcp_tests.blood"
  - "src/rpc.blood"
  - "src/tools.blood"
  - "docs/editors.md"
---

# MCP server rules

- Keep `src/mcp.blood` a thin stdio adapter over `src/tools.blood` and shared
  analysis. Every MCP tool must remain read-only (`readOnlyHint: true`,
  `openWorldHint: false`).
- Keep protocol version negotiation explicit (`VERSIONS` in `src/mcp.blood`)
  and allow JSON-RPC batches only for `2025-03-26` (`BATCHES`), never for
  `initialize` or empty batches.
- Handle a complete trailing message without a newline, and exit 1 with a
  stderr message on truncated trailing messages or frames over 64 MiB.
- Return `isError: true` with actionable CLI error text for invalid arguments
  or failed tool runs, and return both `content` and `structuredContent` on
  success.
- Cover MCP changes in `src/mcp_tests.blood` and update `docs/editors.md` when
  tool contracts change.
