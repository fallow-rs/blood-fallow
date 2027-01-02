### Added

- Add `blood-fallow audit --brief` to render a deterministic review brief in human or JSON format:
  - Reports triage metrics, graph orientation facts, by-module review partition and order, and transitive impact closure with coordination gaps.
  - Ranks changed files with a weighted focus map and computes API, boundary, cycle, dependency, weakening, and cleared-complexity deltas.
  - Accepts `--mutation-report FILE` to join fresh added-line surviving mutants into focus scoring and `mutation_focus`.
  - Exits 0 on valid runs even when the diff introduces failing audit findings.
