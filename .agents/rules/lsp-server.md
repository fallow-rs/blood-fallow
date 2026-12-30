---
paths:
  - "src/lsp.blood"
  - "src/lsp_tests.blood"
  - "src/rpc.blood"
  - "src/tools.blood"
  - "docs/editors.md"
---

# LSP server rules

- Keep `src/lsp.blood` a thin stdio adapter over shared analysis and
  `src/tools.blood`.
- Enforce the 64 MiB frame limit and protocol checks in `src/rpc.blood`; exit
  with code 1 and a stderr message on malformed framing or oversized frames.
- Advertise only implemented capabilities in `initialize`.
- Reject non-`file:` and remote-host workspace URIs with an explicit error
  naming the URI (`docs/editors.md`).
- Clear diagnostics (`diagnostics: []`) for files whose findings are resolved,
  and keep previous diagnostics when a mid-edit save fails to analyze.
- Cover LSP protocol changes in `src/lsp_tests.blood` and update
  `docs/editors.md` when behavior or commands change.
