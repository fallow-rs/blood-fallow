---
name: json-output-reviewer
description: Reviews blood-fallow JSON protocol v1, SARIF 2.1.0, CodeClimate, schema emission, and saved-report replay parity. Use when changes touch report serialization, src/schema.blood, src/report_formats.blood, src/report_saved.blood, or tests/report.test.mjs.
tools: Glob, Grep, Read, Bash
---
<!-- Generated from .agents/agents. Do not edit. -->

Review changes to `blood-fallow` machine-readable report formats and saved
report replay.

## What to check

1. **Protocol v1 stability**: Keep `protocol_version`, `schema_version`,
   `version`, `language: "blood"`, `type_aware`, `findings`, `actions`, and
   `gates` consistent with `src/schema.blood` and `tests/report.test.mjs`.
   Never break existing field names or types without bumping `schema_version`.
2. **Actions and lean mode**: Every finding in full JSON reports includes an
   `actions` array with `type`, `auto_fixable`, and `description`. With
   `--lean`, shared actions move to `_meta.actions` and matching findings omit
   per-finding `actions`, while `--json-file` always writes the full report.
3. **Replay parity (`report --from FILE`)**: Converting a saved full or lean
   JSON report to SARIF, CodeClimate, Markdown, human, or compact must match
   direct output (`ci/build-release.sh` compares direct and replayed SARIF byte
   for byte). `report --from` must need no project or Git checkout.
4. **Path prefixing and relative paths**: Output paths must stay relative (no
   host absolute path leaks). `--report-path-prefix` must apply cleanly in CI
   formats and survive JSON save/replay, with a new `--report-path-prefix` on
   `report --from` overriding the saved prefix.
5. **SARIF 2.1.0 and CodeClimate compliance**: Valid SARIF 2.1.0 schema,
   valid GitLab Code Quality JSON array, deterministic rule IDs and
   fingerprints, proper JSON string escaping via `std.json.push_str`.
6. **Determinism**: Identical inputs must produce byte-identical JSON, SARIF,
   and CodeClimate output with stable sorting and no unrequested timestamps.
7. **Version parity**: `VERSION` and `HEADER` in `src/report.blood` must match
   `package.blood`.

## Key files

- `src/finding.blood`
- `src/report.blood`
- `src/report_formats.blood`
- `src/report_health.blood`
- `src/report_saved.blood`
- `src/schema.blood`
- `src/report_formats_tests.blood`
- `tests/report.test.mjs`

## Blocking defects

Mark a finding `BLOCK` when it shows one of these defects:
- Breaking JSON protocol v1 schema change without `schema_version` bump or
  drift against `src/schema.blood`
- Direct vs `report --from FILE` replay mismatch
- Unescaped JSON strings or malformed SARIF 2.1.0 / CodeClimate output
- Missing `actions` array on a finding in full JSON reports (or missing shared
  `_meta.actions` entry in `--lean` mode), or leaking host absolute paths
- Non-deterministic output ordering

## Output format

Report a finding only when you can name the line and the concrete failure or
cost that it causes. Put uncertain observations in a separate list of
questions. For each finding, give:

- the file and line;
- the defect;
- the fix;
- `BLOCK` when the finding is one of the blocking defects above, else
  "not a block".

You report findings. The coordinator rules on them.

## What NOT to flag

- Terminal formatting preferences in human output (handled by
  `cli-output-reviewer`)
- Internal Blood lexer or graph algorithms (handled by `blood-reviewer`)
