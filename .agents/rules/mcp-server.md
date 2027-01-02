---
paths:
  - "src/mcp.blood"
  - "src/mcp_tests.blood"
  - "src/nearest.blood"
  - "src/nearest_tests.blood"
  - "src/resources.blood"
  - "src/rpc.blood"
  - "src/tools.blood"
  - "src/tools_args.blood"
  - "src/tools_args_tests.blood"
  - "src/tools_tests.blood"
  - "docs/editors.md"
---

# MCP server rules

- Keep `src/mcp.blood` a thin stdio adapter over `src/tools.blood`,
  `src/tools_args.blood`, `src/resources.blood`, and shared analysis. Derive
  tool annotations from `fallow.tools.Effect`: every `Reads` tool sets
  `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, and
  `openWorldHint: false`.
- Keep every tool `inputSchema` flat (`additionalProperties: false`, no
  top-level `oneOf`) and route multi-operation tools through `kind` with legacy
  aliases (`check`, `flags`, `mutation_tasks`, `mutation_inspect`) callable on
  `tools/call` and omitted from `tools/list`.
- `fix_apply` is the single approved mutating MCP tool (`Effect.Writes`:
  `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`,
  `openWorldHint: false`). It must require an exact `plan_id` from
  `fix_preview`, fail with `isError: true` and modify no files on mismatch, and
  stay excluded from `src/lsp.blood` (`fallow.tools.reads()`).
- Keep `mutation` restricted to `--plan`, `tasks`, or `inspect` in every route
  (`plan`, `tasks`, `inspect`, and legacy aliases `mutation_tasks`,
  `mutation_inspect`) so MCP never runs arbitrary test suites, and keep `watch`,
  `lsp`, `mcp`, `init`, `setup`, and `report` unreachable from MCP.
- Serve `resources/list`, `resources/templates/list`, and `resources/read`
  (including `blood-fallow://tools/{name}`, `blood-fallow://explain/{rule}`,
  and `skill://blood-fallow/{path}`) without reading project files or running
  commands. Return JSON-RPC error `-32002` for unknown resource URIs, legacy
  aliases, or traversal paths.
- Keep protocol version negotiation explicit (`VERSIONS` in `src/mcp.blood`)
  and allow JSON-RPC batches only for `2025-03-26` (`BATCHES`), never for
  `initialize` or empty batches.
- Handle a complete trailing message without a newline, and exit 1 with a
  stderr message on truncated trailing messages or frames over 64 MiB.
- Enforce the response size cap (`DEFAULT_MAX_OUTPUT_BYTES = 1_000_000`,
  lowered by `max_output_bytes`) in `src/mcp.blood`. Return `isError: true`
  with `code: "BLOOD_FALLOW_MCP_OUTPUT_LIMIT"`, `truncated: true`,
  `result_bytes`, `limit_bytes`, `help`, and `narrow[]` from
  `fallow.tools.narrow_params`.
- Emit `--format=<fmt>` with `=` whenever a tool route overrides format
  (`inspect` `format: "json" | "compact"`) so `src/cli.blood` omits the default
  `--format=json` flag instead of failing duplicate-flag checks.
- Return JSON-RPC `-32602` with nearest-name or replacement hints for unknown
  tool names. Return `isError: true` with a protocol error JSON document for
  invalid arguments or failed tool runs, and return both `content` and
  `structuredContent` on JSON tool success (omitting `structuredContent` when
  `Call.text` is true).
- Cover MCP changes in `src/mcp_tests.blood`, `src/tools_tests.blood`, and
  `src/tools_args_tests.blood`, and update `docs/editors.md` when tool or
  resource contracts change.
