### Added

- Add five opt-in mutation operators to `blood-fallow mutation`: `string-literal`, `predicate-pair`, `coalesce-fallback`, `match-arm`, and `block-statement`. Select them with `--operators opt-in`, `--operators all`, individual names, or `mutation.operators` in `blood-fallow.json`.
- Add `--kill-matrix` to `blood-fallow mutation` to run every reaching test without stopping at the first killer, emit sorted `killing_tests` on each mutant, and report top-level `kill_matrix.tests` with `kills` and `unique_kills` counts (highlighting tests with zero unique kills as redundancy candidates).
- Update `blood-fallow schema` (`mutation_operators`, `mutant.killing_tests`, `authored_mutant.killing_tests`, `mutation.kill_matrix`, and `mutation-inspect.killing_tests`) and `mutation inspect` to display `killing_tests` from saved kill-matrix reports.
