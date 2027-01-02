### Added

- Add `blood-fallow mutation verify-tests [--base REF]` to run changed tests against isolated head and base benches (reverting only production hunks in base), classify each test (`fail_to_pass`, `needs_new_code`, `passes_on_base`, `fails_on_head`, or `timeout`), warn on mixed production-and-test hunks, and evaluate the `tests-detect-change` gate.
- Register `mutation verify-tests` in the schema capability manifest (`subcommand_details`, `subcommands.mutation`, and `$defs["mutation-verify-tests"]`) with `agent_use: "ask-first"`, enforce MCP/LSP refusal in the server dispatch path, and add offline skill-eval negative controls for the shim `ask-first` policy.
