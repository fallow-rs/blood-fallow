### Added

- Add `--min-score PCT`, `--min-coverage PCT`, and `--compare FILE` to `blood-fallow mutation` to enforce score, coverage, and regression gates (`mutation-score`, `mutation-coverage`, `mutation-regressions`) and emit `compare` summaries (`compared`, `not_compared`, `regressions[]` with earlier `killed_by`, `improvements`, `new`, `missing`).
- Keep `mutation-survivors` in `gate_outcomes` with `enforced: false` when `--min-score` or `mutation.minScore` is set, and pass threshold gates with `observed: null` when no testable mutants exist.
- Add the `mutation` configuration section in `blood-fallow.json` with camelCase keys (`minScore`, `minCoverage`, `operators`, `excludeOperators`, `workers`, `mutantTimeCap`, `ignore`), strict unknown-key rejection, additive `mutation.ignore` merging, and CLI-over-config precedence.
- Add `threshold_gate`, `mutation_regression`, and `mutation_compare` definitions to the protocol v1 JSON Schema.
