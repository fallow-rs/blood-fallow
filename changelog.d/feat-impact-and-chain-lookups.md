### Added

- Add `inspect --impact-closure PATH` to report transitive affected files, affected packages, coordination gaps, possible method-call consumers, and unread sources (`kind: "impact-closure"`).
- Extend `trace SYMBOL` with `--callers`, `--callees`, `--depth N` (default `1`), `--limit N`, hop depths, `symbol_found`, `best_effort`, `callees_omitted`, and `unresolved_callees`.
- Add `trace --symbol-impact SYMBOL` to report direct consumers, transitively affected files, targeted tests, and resolution confidence (`kind: "symbol-impact"`).
