### Added

- `setup agent [install|status|uninstall]` installs, inspects, and removes `AGENTS.md` guides, MCP server entries, and
  hooks across Claude Code, OpenAI Codex, OpenCode, Cursor, Gemini CLI, and GitHub Copilot. The installer preserves
  unrelated JSON keys, formatting, and TOML comments, guards against symlinks that leave the project root, and reports
  structured JSON (`kind: "agent-setup"`) and human output.
