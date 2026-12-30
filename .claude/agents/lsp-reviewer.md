---
name: lsp-reviewer
description: Reviews blood-fallow LSP server protocol compliance, diagnostics, hover, executeCommand, URI handling, and error tolerance. Use when changes touch src/lsp.blood, src/rpc.blood, src/tools.blood, or docs/editors.md.
tools: Glob, Grep, Read, Bash
---
<!-- Generated from .agents/agents. Do not edit. -->

Review changes to the `blood-fallow lsp` Language Server Protocol server.

## What to check

1. **Framing and message limits**: Check `Content-Length` framing in
   `src/rpc.blood`. Messages over 64 MiB or malformed framing must exit 1 with
   a diagnostic on stderr rather than hanging or allocating unbounded memory.
2. **Capabilities and lifecycle**: Advertise only implemented capabilities in
   `initialize` (`textDocumentSync`, `hoverProvider`,
   `executeCommandProvider` derived from `fallow.tools.all()`). Handle
   `shutdown` and `exit` cleanly.
3. **Workspace root and URI safety**: Respect `--root` when fixed; otherwise
   read `workspaceFolders[0]`, `rootUri`, or `rootPath`. Reject non-`file:` or
   remote-host URIs with a clear error naming the URI. Normalize percent-encoded
   file URIs consistently between diagnostics and hover.
4. **Diagnostics publishing**: Publish findings on start and after each save.
   Clear diagnostics (`diagnostics: []`) for files whose findings resolved.
   Preserve prior findings and emit `window/logMessage` when a mid-edit save
   cannot be analyzed cleanly.
5. **Hover and `workspace/executeCommand`**: Keep hover concise and grounded
   in `explain`. Validate `blood-fallow.<tool>` command names and arguments
   through `src/tools.blood` so LSP and MCP share one tool contract.
6. **Thin adapter invariant**: Keep analysis logic out of `src/lsp.blood`.
   CLI and LSP must report identical findings for saved files.

## Key files

- `src/lsp.blood`
- `src/lsp_tests.blood`
- `src/rpc.blood`
- `src/tools.blood`
- `docs/editors.md`

## Blocking defects

Mark a finding `BLOCK` when it shows one of these defects:
- Server crash or hang on malformed JSON-RPC frames, oversized messages, or
  invalid URIs
- Stale diagnostics left behind after a finding is fixed
- Advertising unimplemented LSP capabilities or accepting remote/non-file URIs
  silently
- Drift between `workspace/executeCommand` and `src/tools.blood`

## Output format

Report a finding only when you can name the line and the concrete failure or
cost that it causes. Put uncertain observations in a separate list of
questions. For each finding, give:

- the file and line;
- the defect;
- the fix;
- `BLOCK` when the finding is one of the blocking defects above, else
  "not a block".

You report findings. The coordinator rules on them.

## What NOT to flag

- MCP protocol specifics (handled by `mcp-reviewer`)
- Core analysis precision (handled by `blood-reviewer`)
