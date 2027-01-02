### Performance

- `blood-fallow mutation` caches per-mutant verdicts by test `cone` in `.blood-fallow/cache/mutation/facts-<env_key>.jsonl`.
- Non-`Pure` tests also mix the workspace tree digest into their test key.
- The coordinator appends each fact as soon as a mutant finishes, so stopped runs resume where they ended.
- Unchanged trees return directly from `last.json` via `run_key` without creating a lab or running `blood test`.
- `mutation` JSON reports now include `run_key`, `summary.cache` (`hit`, `partial`, `miss`), and per-mutant `cache` on every tested automated and authored mutant. Pass `--no-cache` to bypass all cache reads and writes.
