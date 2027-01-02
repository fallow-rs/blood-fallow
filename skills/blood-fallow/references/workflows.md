# Agent Workflows

Run all commands from the Blood project root (or pass `--root <dir>`). Always pass `--format json --quiet` and inspect the process exit code.

## 1. Pre-Commit Check

Run the combined single-pass check before committing:

```bash
blood-fallow --format json --quiet
```

- Exit `0`: no enforced gate failed.
- Exit `1`: inspect `gate_outcomes` and `findings`, fix introduced issues, and re-run.
- Exit `2`: inspect `message` in the error JSON document and fix the command or config.

## 2. Pull Request Audit

Scope findings to changes introduced since the base branch:

```bash
blood-fallow audit --base origin/main --format json --quiet
```

Use `--only-analyses` to focus on specific checks (for example `--only-analyses dead-code,architecture`). On `audit`, `dead-code` pairs with `architecture` automatically.

Arm the guardrail-weakening gate to detect added suppressions, weakened tests, lowered thresholds, or removed Blood CI checks:

```bash
blood-fallow audit --fail-on-weakening --base origin/main --format json --quiet
```

Render a review-ready branch brief (always exits `0` on valid runs, with optional `--mutation-report FILE`):

```bash
blood-fallow audit --brief --base origin/main --format json --quiet
```

Extract 3 to 5 ranked structural review decisions (always exits `0` on valid runs):

```bash
blood-fallow audit --decisions --max-decisions 4 --base origin/main --format json --quiet
```

## 3. Safe Dead-Code Cleanup (`fix --dry-run` -> `fix --plan`)

1. Inspect candidates first:

```bash
blood-fallow dead-code --format json --quiet
```

2. Trace any symbol or dependency before removing it:

```bash
blood-fallow trace <symbol> --format json --quiet
blood-fallow trace --dependency <pkg> --format json --quiet
```

3. Generate a JSON fix preview without touching files:

```bash
blood-fallow fix --dry-run --format json --quiet > plan.json
```

4. Present the proposed edits from `plan.json` to the user and wait for explicit approval.
5. Apply the exact approved plan:

```bash
blood-fallow fix --plan plan.json --format json --quiet
```

`fix --plan` verifies file content hashes and policy before writing. If any file changed since preview, re-run step 3.

## 4. Architecture Guard Before Editing

Check which boundary rules apply to target files before modifying namespaces:

```bash
blood-fallow guard src/foo.blood src/bar.blood --format json --quiet
```

To find how one namespace reaches another, trace the shortest path:

```bash
blood-fallow trace --path app.api app.storage --format json --quiet
```

## 5. Hotspot and Complexity Triage

Rank complex files that change frequently in Git and list refactoring targets:

```bash
blood-fallow health --hotspots --targets --format json --quiet
```

Inspect one file in detail (definitions, references, complexity, and findings):

```bash
blood-fallow inspect --file src/complex.blood --format json --quiet
```

Use `--format compact` for a plain-text summary within 1,024 UTF-8 bytes:

```bash
blood-fallow inspect --file src/complex.blood --format compact --quiet
```

## 5a. Transitive Impact and Batch Graph Queries

Find files transitively affected by changes to a file, with affected packages and coordination gaps:

```bash
blood-fallow inspect --impact-closure src/core.blood --format json --quiet
```

Trace multi-hop callers and callees or find direct consumers, affected files, and targeted tests for one symbol:

```bash
blood-fallow trace sample.live_helper --depth 2 --format json --quiet
blood-fallow trace --symbol-impact sample.live_helper --format json --quiet
```

Run 1 to 32 read-only `graph.*` or `facts.*` queries against one shared graph build (omit spaces inside the JSON argument in documentation and shell scripts):

```bash
blood-fallow inspect --query '[{"op":"graph.modules"},{"op":"facts.complexity","params":{"minCyclomatic":10}}]' --format json --quiet
```

## 5b. Project Introspection

Inspect project packages, file counts, entry points, configured boundary rules, and `fallow-ignore` suppressions:

```bash
blood-fallow project info --files --entry-points --boundaries --format json --quiet
blood-fallow project boundaries --format json --quiet
blood-fallow project suppressions --format json --quiet
```

Filter suppressions to specific files or to files changed since a Git ref:

```bash
blood-fallow project suppressions --file src/main.blood --changed-since origin/main --format json --quiet
```

## 6. Security Review

Run high-confidence security checks first:

```bash
blood-fallow security --format json --quiet
```

Include lower-confidence candidates when performing a broader audit:

```bash
blood-fallow security --candidates --format json --quiet
```

Every security finding is a local candidate that requires human verification.

## 7. Mutation Testing Loop (`plan` -> `run` -> `tasks` -> `inspect`)

1. Plan mutants for changed functions without running tests:

```bash
blood-fallow mutation --plan --base origin/main --format json --quiet
```

2. Ask a person for approval before running mutants against the test suite. Every run saves `.blood-fallow/cache/mutation/last.json` and appends cone-keyed facts to `.blood-fallow/cache/mutation/facts-<env_key>.jsonl`. Unchanged trees skip lab setup, stopped runs resume where they ended, and new tests run only against open mutants. Pass `--no-cache` to skip all reads and writes under `.blood-fallow/`:

```bash
blood-fallow mutation --base origin/main --format json --quiet
```

3. List surviving and uncovered mutants with surrounding source lines (read-only, never runs tests):

```bash
blood-fallow mutation tasks --format json --quiet
```

4. Inspect one mutant by full ID or unique prefix (at least 6 characters):

```bash
blood-fallow mutation inspect <mutant-id> --format json --quiet
```

5. Pass `--report <file>` to `mutation tasks` or `mutation inspect` when reading a saved report from another path. To mutate a path literally named `tasks` or `inspect`, pass `./tasks` or `./inspect`. Add or strengthen tests to kill surviving mutants, then re-run step 2.

6. To plan or run hand-authored mutants from a JSON array file (`id`, `source`, `find`, `replace`, optional `intent`, `author`, `source_hash`), pass `--mutants <file>`:

```bash
blood-fallow mutation --plan --mutants mutants.json --format json --quiet
```

With no path, no `--all`, and no `--changed-since`, `--mutants <file>` plans or runs only the authored mutants (`scope.mode: "authored"`). Combine it with paths, `--all`, or `--changed-since` to include both generated and authored mutants. Authored mutants appear in `authored[]` outside `summary`, and `mutation tasks` and `mutation inspect` read them from the saved report without `--mutants`.

7. Enforce score, coverage, and regression gates on mutation runs (or configure defaults in `blood-fallow.json` under `"mutation"`):

```bash
blood-fallow mutation --base origin/main --min-score 80 --min-coverage 90 --compare baseline.json --format json --quiet
```

CLI flags override `blood-fallow.json` `mutation` keys (`minScore`, `minCoverage`, `operators`, `excludeOperators`, `workers`, `mutantTimeCap`), and `mutation.ignore` merges additively with top-level `ignore`. Setting `--min-score` or `mutation.minScore` keeps `mutation-survivors` in `gate_outcomes` with `enforced: false`.

8. To verify that changed tests detect the production changes against a base ref, ask a person for approval first (this command runs project tests and is CLI-only):

```bash
blood-fallow mutation verify-tests --base origin/main --format json --quiet
```

`mutation verify-tests` runs every changed test in isolated `head` and `base` benches (reverting only production hunks in `base`), classifies each test as `fail_to_pass`, `needs_new_code`, `passes_on_base`, `fails_on_head`, or `timeout`, and evaluates the `tests-detect-change` gate. Pass `--report-only` to inspect the verdicts with exit code `0`. To mutate a path literally named `verify-tests`, pass `./verify-tests`.

9. Select opt-in mutation operators (`string-literal`, `predicate-pair`, `coalesce-fallback`, `match-arm`, `block-statement`) with `--operators opt-in`, `--operators all`, or individual names, or set `mutation.operators` in `blood-fallow.json`:

```bash
blood-fallow mutation --plan --operators opt-in --base origin/main --format json --quiet
```

10. To identify redundant tests that kill no mutants uniquely, ask a person for approval and run `--kill-matrix` (cannot be combined with `--plan`):

```bash
blood-fallow mutation --base origin/main --kill-matrix --format json --quiet
```

`--kill-matrix` runs all reaching tests for each mutant without stopping at the first killer, records sorted `killing_tests` on each mutant, and emits top-level `kill_matrix.tests[]` with `kills` and `unique_kills`. Tests with `unique_kills: 0` in a complete run (`completion: "complete"`) are redundancy candidates. Because every reaching test runs against each mutant, raise `--mutant-time-cap` when slow or hanging tests would otherwise exceed the per-mutant cap and mark a mutant `pending`.
