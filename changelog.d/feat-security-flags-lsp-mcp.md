### Added

- `blood-fallow security` finds security candidates: hardcoded secrets, requests
  without encryption, unused entries in `caps` and unsafe C functions.
  `--candidates` adds rules with lower confidence. No other command runs these rules.
- `blood-fallow flags` lists environment variables, fixed switches and flag checks,
  with their reachability and the lines that never run.
- `blood-fallow lsp` shows findings in an editor, and `blood-fallow mcp` gives the
  analyses to a coding tool. `docs/editors.md` has guides for VS Code, Neovim and Zed.
