### Performance

- `blood-fallow mutation` runs nearest and fastest reaching tests first in up to three cumulative-time stages, reuses clean worker trees between mutants with automatic copy-mode fallback on dirty writes, and runs mutants across bounded parallel worker benches via `--workers N` (1 to 64; default `clamp(cores / 4, 1, 4)`).
