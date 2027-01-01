### Added

- Persist the last `mutation` run report atomically to `.blood-fallow/cache/mutation/last.json` (with `.blood-fallow/.gitignore` created on first write) unless `--no-cache` is passed.
- Add `files` (32-hex BLAKE3 digests) and `covering_tests` (up to 5 nearest reaching test names for `survived` mutants, empty for `no_coverage`) to the `mutation` JSON report.
- Add read-only `mutation tasks` and `mutation inspect <MUTANT_ID>` subcommands (with `--report FILE`) and matching `mutation_tasks` and `mutation_inspect` MCP and LSP tools.
