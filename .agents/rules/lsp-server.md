---
paths:
  - "src/lsp.blood"
  - "src/lsp_tests.blood"
  - "src/rpc.blood"
  - "src/tools.blood"
  - "src/tools_args.blood"
  - "docs/editors.md"
---

# LSP server rules

- Keep `src/lsp.blood` a thin stdio adapter over shared analysis,
  `src/tools.blood`, and `src/tools_args.blood`.
- Advertise all canonical read-only tools (including `project`) and legacy read
  aliases (`check`, `flags`, `mutation_tasks`, `mutation_inspect`) in
  `executeCommandProvider.commands`, while keeping `fix_apply` excluded.
- Return a JSON string for `Call.text` tool responses (such as `inspect` with
  `format: "compact"`).
- Enforce the 64 MiB frame limit and protocol checks in `src/rpc.blood`; exit
  with code 1 and a stderr message on malformed framing or oversized frames.
- Advertise only implemented capabilities in `initialize`.
- Reject non-`file:` and remote-host workspace URIs with an explicit error
  naming the URI (`docs/editors.md`).
- Clear diagnostics (`diagnostics: []`) for files whose findings are resolved,
  and keep previous diagnostics when a mid-edit save fails to analyze.
- Cover LSP protocol changes in `src/lsp_tests.blood` and update
  `docs/editors.md` when behavior or commands change.
