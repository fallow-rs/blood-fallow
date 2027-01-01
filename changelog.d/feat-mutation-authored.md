### Added

- Add `--mutants FILE` to `blood-fallow mutation` to plan and run authored mutants from a validated JSON array (`id`, `source`, `find`, `replace`, optional `intent`, `author`, and `source_hash`).
- Run authored mutants alone (`scope.mode: "authored"`) when `--mutants FILE` is passed without paths, `--all`, or `--changed-since`, or combine them with generated mutants when a scope is given.
- Emit authored mutants in `authored[]` outside `summary` and the automated mutation score, with per-entry `not_applied` reasons (`hash-mismatch`, `find-missing`, `find-ambiguous`, `outside-function`) and a `mutation-authored-survivors` gate.
- Include open authored mutants in `mutation tasks` (with relocation from stored `find`/`replace` and optional `intent`/`author`) and support inspecting authored mutants in `mutation inspect` without `--mutants`.
- Add the read-only `mutants` parameter to the MCP `mutation` planning tool.
