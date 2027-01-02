### Added

- Add `blood-fallow audit --decisions` and `--max-decisions N` (range 3 to 5, default 4) to render ranked structural review decisions in human or JSON format:
  - Emits the three decision categories (`coupling-boundary`, `public-api-contract`, `dependency`) with deterministic `signal_id` hashes and valid 1-based file anchors.
  - Ranks decisions by consequence and reversibility weight, caps the surface at `max_decisions`, and records collapsed remainder counts in `truncated`.
  - Populates `decisions[]` in `audit --brief` and adds `decision-surface` to the protocol v1 JSON Schema.
  - Exits 0 on valid runs even when the diff introduces failing audit findings or parse errors.
