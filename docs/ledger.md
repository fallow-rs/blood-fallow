# Quality ledger

`benchmarks/ledger.json` records the measured quality of `blood-fallow` on a pinned
corpus of open-source Blood projects. `benchmarks/ledger-summary.md` shows the same
data in Markdown tables. `scripts/ledger.mjs` writes both files. Do not edit the
summary by hand.

## What the ledger measures

Every run records the first four measurements. Reviewers add the fifth:

1. **Compiler-judged dead-code precision and recall.** The Blood compiler
   (`blood lint --dead --json`) serves as the independent oracle for `dead-public`,
   `dead-private`, `unused-file`, and `test-only`.
2. **Parse errors on valid projects.** Every oracle project compiles with the Blood
   compiler, so `parse-error` findings must stay zero.
3. **Full-check finding inventory.** Counts of findings for every check in default
   mode across the corpus.
4. **Runtime, memory, and binary size.** Release binary size, median wall time
   across repeated runs, min and max wall time, and peak resident set size (RSS).
5. **Reviewed precision.** The compiler cannot judge dependencies, cycles, repeated code, large
   functions and complexity. For these rules, reviewers judge a seeded sample of held-out findings.

## Corpus split: `held_out` vs `tuning`

Each project in `corpus` pins a public GitHub repository and a full 40-character
commit SHA, and carries a `role`:

- `held_out`: never used to develop or tune `blood-fallow` rules. Its `tuned_by`
  list must be empty. Held-out numbers measure generalization on unseen code.
- `tuning`: used to build, debug, or tune `blood-fallow` rules. Its `tuned_by` list
  must record at least one `{ ref, date }` entry explaining why it moved.

The transition from `held_out` to `tuning` is one-way. Once you inspect findings on
a held-out project to tune a rule, retire that project first:

```sh
node scripts/ledger.mjs retire <project> --ref https://github.com/fallow-rs/blood-fallow/pull/123
```

`node scripts/ledger.mjs check --base origin/main` rejects any change that moves a
`tuning` project back to `held_out` or drops a `tuned_by` entry.

## Oracle matching rules

The Blood compiler (`blood lint --dead --json`) checks definitions from program
entry points (`main`), `bench_*` functions, tests, trait impls, and runtime hooks.
It does not treat `pub` definitions of a library package as entry points.

Some projects have more `main` programs than the manifest names, such as test programs that a shell
script runs. The script finds them and runs the oracle again with `--entry` for each group. A
definition is dead only if it is dead in every run. A `main` in a test file counts as a test.

- On executable packages, `blood-fallow dead-code --report-only` runs in default mode.
- On library packages and workspaces with library members (`internal_for_oracle: true`),
  `blood-fallow dead-code --report-only --config <tmpfile>` passes a temporary
  `{"internalPackages": ["*"]}` configuration outside the checkout so both tools use the
  same entry-point rule without modifying the repository tree.

Matching compares `(file, symbol_name)` pairs after POSIX path normalization:

- **`dead-public` / `dead-private` precision**: share of reported dead definitions
  present in `compiler.dead` with matching visibility (`dead-private` for compiler
  `~priv:` bindings, `dead-public` otherwise). A reported item with wrong visibility,
  in `compiler.test_only`, absent from `compiler.dead`, or missing a parseable symbol
  counts as a false positive.
- **`dead-public` / `dead-private` recall**: share of `compiler.dead` items reported
  directly (with matching visibility) or covered by a verified `unused-file` finding
  on the same path. False-positive `unused-file` findings receive no recall credit.
- **`unused-file` precision**: a reported `unused-file` counts as verified when
  `compiler.dead` has at least one item in that file and `compiler.test_only` has
  zero items in that file. Because `blood lint --dead` does not list live definitions,
  a file that holds both a dead definition and an undetected live definition would
  still need manual review; every `unused-file` finding is listed in `ledger.json`.
- **`test-only` precision and recall**: exact `(file, symbol_name)` match against
  `compiler.test_only`.

Confidence intervals are two-sided 95% exact Clopper-Pearson intervals.

## `dead-code --type-aware`

`dead_code_type_aware` has the same measurements for `dead-code --type-aware`, with its own commit,
platform and date. `measure` runs this mode directly after the oracle, while the refreshed lock file
is in place. It stops with an error when the report has `"enabled": false`.

This mode reads the resolved callers from `blood show --callers --json`. It does not read
`blood lint --dead`. The entry points and the reachability rules are those of blood-fallow, but both
sides use the name resolution of the compiler. The oracle is thus independent for the default mode, and
only in part for this mode.

## Commands

```sh
blood build --release -o blood-fallow
node scripts/ledger.mjs measure
node scripts/ledger.mjs measure --type-aware-only  # keep the other sections
node scripts/ledger.mjs check
node --test scripts/ledger/*.test.mjs
```

`measure` caches cloned repositories under `~/Library/Caches/blood-fallow-corpus`
(override with `--corpus-dir`). Projects with lockfiles written by an older Blood
toolchain set `refresh_lock: true`; the script runs `blood pkg lock` for the oracle
pass and restores `package.lock` afterward so the checkout stays clean.

Use `--keep-performance` to keep the recorded performance samples, for example on another platform.
The summary then names the commit and platform of the samples.

The `Ledger` workflow measures the corpus each week, and on each release commit. It first runs `blood test`
and `blood lint --dead` on blood-fallow. It fails if the findings are not equal to the ledger. Run the same check with a measurement from `measure --out <file>`:

```sh
node scripts/ledger.mjs compare --with <file>
```

After a change to a rule, run `measure` and commit the new ledger in the same pull request.

## Review the precision of a rule

```sh
node scripts/ledger.mjs sample --out samples
node scripts/ledger.mjs record --sample samples/complexity.json --verdicts a.json --verdicts b.json
```

1. `sample` takes up to 30 findings for each rule from the held-out projects. The seed makes the
   selection repeatable. Change it with `--seed`, and the size with `--size`.
2. Two reviewers judge all findings independently. Each verdict is `real`, `noise` or `unsure`.
   A `noise` verdict needs a `class` and a `reason`.
3. A third reviewer judges only the disagreements. `record` stops until those verdicts are present.

`check` applies a floor to the rules that fail a run by default. Held-out precision must be 80% or more.

- `unused-dependency` and `boundary-violation` each need 30 judged held-out findings, or all of them
  when there are fewer.
  `measure` stores the IDs of these findings, and only a verdict for one of them at the
  same project commit counts.
  `check` fails when findings exist without a review.
  Findings with the verdict `unsure` do not count.
- The compiler judges each finding of `dead-public`, `dead-private` and `unused-file`. Each rule has its own floor.
- A `parse-error` in a held-out project always fails, because the compiler accepts these projects.

The summary has a row for each sampled rule. A rule without a judged held-out sample has no precision (`n/a`).
`measure` and `record` also write results below the floor, and `check` then fails.

A review shows whether a rule is noisy. To correct the rule, find and reproduce the cause in a
`tuning` project or in a new test. If you need the held-out code for that, retire the project first.
After a correction, the row still describes the old rule. Take a new sample if findings remain.

## Performance check

Run the check with a release binary to measure the pinned Blood workspace.

```sh
node scripts/ledger.mjs check --bin ./blood-fallow
```

The check uses the same checkout cache as `measure`. Use `--corpus-dir` to select a dedicated cache.
The check leaves the ledger and its summary unchanged.

The script runs the combined JSON report five times. Each report must cover the file and line totals in the ledger.
The script reports the median and range of wall time. It takes the highest memory measurement from all runs.

The macOS release job checks these limits on pull requests.

- Median wall time must stay below 5 seconds.
- Peak RSS must stay below 512 MiB.
- On macOS, peak memory footprint must also stay below 512 MiB.

Without `--bin`, the check validates the recorded samples and the summary. Historical samples can exceed the current limits.
