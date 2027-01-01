### Added

- Embedded the `blood-fallow` coding-agent skill into the binary (`src/skill.generated.blood`) and added the `skill` install, status, and uninstall step to `blood-fallow setup agent` with shared-directory deduplication, frontmatter version/hash markers, `--force` backups, and symlink containment checks.
- Completed the `setup agent` CLI grammar (`--harness`, `--without`, `--user`, `--dry-run`, `--force`, `--check`), wired `init --agents` to run `setup agent install`, and added detected coding-agent host health rows to `doctor`.
- Added the `skill://blood-fallow/{path}` MCP resource template and `agent_hosts` manifest entries in `blood-fallow schema`.

### Changed

- Updated `init --guide` to render the `AGENTS.md` marker block from the canonical agent guide catalog and upgrade older marked blocks in place.
- Shared JSON parsing, member editing, and format-preserving serialization between `setup hooks` and `setup agent`.
