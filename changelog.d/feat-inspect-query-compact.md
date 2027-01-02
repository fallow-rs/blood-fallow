### Added

- Add `inspect --query JSON` to execute 1 to 32 read-only `graph.*` and `facts.*` query operations in one batch over a single graph build (`kind: "graph-query"`), with structured `BLOOD_FALLOW_INVALID_QUERY` validation errors and `query_ops` in `blood-fallow schema`.
- Add `inspect --format compact` for file and symbol targets, emitting plain text within 1,024 UTF-8 bytes and a `truncated <n> more` footer when findings overflow.
- Add additive `target` and `identity` fields to `inspect-target` JSON output.
