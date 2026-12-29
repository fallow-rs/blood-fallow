### Added

- `--type-aware` resolves method calls with the Blood compiler in bare runs, `dead-code`, `health` and
  `watch`. A call `x.close()` then keeps only the `close` of the type of `x` alive, so more dead and
  test-only code gets a finding. When Blood cannot answer, the run matches by name and gives the reason.
