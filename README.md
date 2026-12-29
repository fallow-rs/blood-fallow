# blood-fallow

Codebase analysis for [Blood](https://github.com/anomalyco/blood) projects, written in Blood. It is
the Blood version of [fallow](https://github.com/fallow-rs/fallow) and
[cargo-fallow](https://github.com/fallow-rs/cargo-fallow), sharing the fallow v4 CLI surface.

> Blood is pre-alpha, and so is this tool. This version was built and tested with Blood 0.0.26 on
> macOS arm64.

## Use

```sh
blood build --release -o blood-fallow
./blood-fallow                              # all analyses on the current folder
./blood-fallow dead-code                    # unused code, unused files, and dependency hygiene
./blood-fallow architecture                 # namespace cycles and boundary rules
./blood-fallow duplication --mode structural # copies with consistent local names
./blood-fallow health                       # score, complexity, hotspots, and refactoring targets
./blood-fallow audit --base main            # only findings introduced by your branch
./blood-fallow --format json --report-only  # JSON output without failing the exit code
./blood-fallow fix --dry-run                # show the edits and change no files
./blood-fallow explain dead-public
```

| Command | Finds |
| --- | --- |
| `dead-code` | definitions and files that nothing uses, test-only code, and unused or test-only dependencies |
| `architecture` | namespaces that use each other in a cycle, and broken boundary rules |
| `duplication` | repeated code (`--mode exact`, `structural`, or `loose`) |
| `health` | functions over the complexity, line, or CRAP limits, plus the [sections below](#health-sections) |
| `audit` | findings introduced since `--changed-since` / `--base` |
| `fix` | nothing new: it removes the findings with `auto_fixable: true` (see [Fix](#fix)) |

Filter analyses in bare or `audit` mode with `--only-analyses` and `--skip-analyses`. Filter rules
with `--only-rules` and `--skip-rules` (including the v4 groups `unused-deps`, `misplaced-deps`,
and `suppressions`).

The output formats (`-f` / `--format`) are `human`, `json`, `compact`, `github-annotations`, and
`sarif`. Exit code 0 is a pass, 1 is a failed enforced gate, and 2 is invalid input or an execution
error. Error-severity findings fail by default in every format; pass `--report-only` to keep exit 0
or `--fail-on-findings` (or `--ci`) to fail on warnings too.

## Set up a project

```sh
./blood-fallow init
./blood-fallow init --guide --hooks
./blood-fallow doctor
./blood-fallow doctor -f json
./blood-fallow setup hooks --status
./blood-fallow setup hooks --target git
./blood-fallow setup hooks claude
./blood-fallow setup hooks codex --check
./blood-fallow setup hooks --remove
./blood-fallow schema
```

`init` writes the default settings to `blood-fallow.json`.
Use `--guide` for a project guide and `--hooks` for the Git pre-commit hook.
`init` skips existing files. Use `--root DIR` to select another project.

`doctor` reads local files and checks for an executable `blood` on `PATH`.
It checks the root, package or workspace, source files, config, hooks and CI files.
It accepts `human` and `json`. A broken project, invalid config or missing tool returns 2.
The config, hooks and CI files are optional.

`setup hooks` installs all targets by default. Select `git`, `claude` or `codex` to change only one.
`--status` lists the hooks. `--check` returns 1 if any selected hook is missing or inactive.
`--remove` removes only the hooks that blood-fallow recognizes.

- Put `blood-fallow` on `PATH` before you use the hooks.
- Git runs the checks on the working tree before a commit, including unstaged edits.
  The installer needs a local `.git` directory and the default Git hook path.
  It skips custom pre-commit hooks. Use `setup hooks git --check` to verify the hook path with Git.
- Claude Code and Codex use `.claude/settings.json` and `.codex/hooks.json`.
  The installer keeps other settings and hooks.
  The shell hook checks direct `git commit` and `git push` commands, including commands after shell separators.
  It uses the enclosing workspace when you run a command in a member package.
  It reads the command from a `PreToolUse` event and never executes it.

`schema` always prints JSON. The document contains a CLI manifest and a JSON Schema (draft 2020-12).
Use `commands`, `global_flags` and `rules` to discover the CLI.
Validate JSON reports, baseline files and error responses against the whole document.

## Find repeated code

```sh
./blood-fallow duplication --mode structural --min-occurrences 3 --skip-local
./blood-fallow duplication --near -f json
```

- `exact` compares token values. This is the default.
- `structural` permits a consistent one-to-one rename of parameters and local variables within each copy.
  Free names, member names, and literal values must match.
- `loose` treats lowercase names alike and ignores literal values.

Use `--min-tokens` and `--min-lines` to set the minimum size of a copy.
Use `--min-occurrences` to set the minimum group size. The minimum and default are both 2.
Use `--skip-local` to keep only groups with copies in different directories.
These filters also apply to near matches.

Use `--near` to compare whole functions in loose mode, independent of `--mode`.
The detector compares sets of seven consecutive tokens. Each pair must share at least 80% of the union.
A group that already covers all functions in a near match appears only once.
To limit work on repetitive projects, the detector checks up to 256 candidate groups per function and 1,000,000 pairs per run.
It can miss near matches after either limit.

The human report lists near matches separately. JSON adds `near_clone_groups` with locations and the lowest similarity in each group.
Near matches do not affect findings, gates, exit codes, or health scores.

## Check the impact of an edit

```sh
./blood-fallow trace fallow.cli.command
./blood-fallow trace --path fallow fallow.graph
./blood-fallow trace --dependency std
./blood-fallow duplication --trace 'dup:<id>'
./blood-fallow inspect --file src/main.blood
./blood-fallow inspect --symbol fallow.cli.command -f json
./blood-fallow guard src/main.blood src/cli.blood
```

- `trace` lists callers and callees. It shows the path from an entry point, public API, external caller, or test when one exists.
- `trace --path` finds the shortest directed path between namespaces. Two known namespaces can have no path between them.
- `trace --dependency` lists declarations and source locations for a package. Use `std` for the standard library.
  Git packages can use different namespaces, so the list can be incomplete.
- `duplication --trace` lists all copies in a clone group, even if a baseline hides the finding.
  Replace `<id>` with the finding ID from `duplication -f json`. Use the same mode and limits.
- `inspect` shows definitions, references, complexity, and active findings for a file or symbol.
- `guard` shows the boundary rules and active violations for each file.

Use a full symbol name or a unique suffix. For duplicate names, use `FILE:SYMBOL`.
For an operation inside a block, use its full name from `health`.
The lookup shows the enclosing block because the graph tracks references at that level.

Use absolute file paths or paths relative to the project root.
Lookups accept `-f human` and `-f json`. They return 0 for a known target, even with findings.
Unknown targets, ambiguous names, and invalid paths return 2.

## Health sections

`blood-fallow health` shows each section below, except the coverage gaps. One or more section flags
show only those sections, in all formats that have them (`human` and `json`).

| Flag | Section |
| --- | --- |
| `--score` | the health score of the project |
| `--complexity` | functions over a complexity, line, or CRAP limit |
| `--file-scores` | the maintainability of each file (0 to 100), from complexity density, dead code, and fan-out, plus fan-in and the highest CRAP score |
| `--hotspots` | complex files that change often in Git, with a trend |
| `--targets` | files to refactor, ranked by the result for the effort |
| `--coverage-gaps` | files and public functions that no test reaches |

```sh
./blood-fallow health --file-scores --top 5         # the five most urgent files
./blood-fallow health --hotspots --since 6m --min-commits 5
./blood-fallow health --complexity --sort cognitive # or cyclomatic, lines, severity
./blood-fallow health --coverage coverage.lcov --max-crap 40
```

- `--since` accepts a duration (`90d`, `2w`, `6m`, `1y`) or a date (`2025-06-01`). The default is
  `12m`, counted back from the last commit. `--min-commits` is 3 by default. Outside a Git repository,
  the section says that the hotspots are not measured, and the exit code does not change. A shallow
  clone gives a note, because its older commits are missing.
- `--top` cuts the functions, files, hotspots, and targets. `--sort` orders the functions in each rule. Neither
  flag changes the totals, the gates, or the exit code.
- The CRAP score of a function combines its cyclomatic complexity and its test coverage. A score at or
  above `--max-crap` (default 30) gives a `high-crap-score` warning, also in bare, `audit`, and
  `inspect` runs. 0 turns the rule off.
- Without a coverage report, the coverage is an estimate: 85% for a function that a test names, 40%
  for one that a test reaches through other code, and 0% for the rest. `--coverage` (or
  `health.coverage`) reads an LCOV report instead, for example from
  [bloodwork](https://github.com/gothammm/bloodwork). A relative path starts at the project root. `audit` always uses the estimate. The coverage
  gaps do not use the report.
- The health score does not depend on Git history, so hotspots do not change it.
- File scores, hotspots, targets, and gaps are about production files only, and skip the files in
  `ignore`. They are not findings and never fail a gate. A section flag without `--complexity` also
  leaves the complexity findings out of the gate.

## Fix

`blood-fallow fix` removes findings that have a safe edit:

| Rule | Edit |
| --- | --- |
| `dead-public`, `dead-private` | deletes the definition, with its comments and the `impl` blocks of a deleted type |
| `unused-dependency` | deletes the entry from `deps` or `test_deps` |
| `test-only-dependency` | moves the entry from `deps` to `test_deps` |
| `stale-suppression` | deletes the rule name, or the full comment when no name stays |

```sh
./blood-fallow fix --dry-run                          # show the edits
./blood-fallow fix                                    # show the edits, ask, and apply them
./blood-fallow fix --dry-run --format json > plan.json
./blood-fallow fix --plan plan.json                   # apply only the reviewed preview
```

- `--dry-run` changes no files. The JSON preview has a `fixes` list, and `plan.files` has the byte
  edits and the SHA-256 hash of each file.
- `--plan <FILE>` applies a reviewed JSON preview. `--plan -` reads it from stdin. Give the same
  options as for the preview, in the same project folder. When a file changed since the preview, or when the current edits are
  different, the command changes no files and exits 2.
- Without a terminal, `fix` needs `--plan`.
- `--only-rules` and `--skip-rules` select the rules. `fix` does not use a baseline.
- A finding without a safe edit has a `skip_reason` in the preview. Examples are code that a kept
  definition still names, a file with a parse error in the project, a generated file, and a
  dependency that a grant names.
- `fix` reads each edited text again before it writes. All other code must be the same, or the file
  stays as it is. It does not run the compiler, so run `blood check` and `blood test` after it.
- One run can show more dead code. Run `fix` again until it has no edits.

## Configure

`blood-fallow.json` in the project root is optional (or pass `-c` / `--config <FILE>`).

```json
{
  "internalPackages": ["app.*"],
  "ignore": ["src/generated/*"],
  "rules": { "test-only": "off" },
  "boundaries": [{ "from": "app.view", "deny": ["app.store"], "reason": "use app.logic" }],
  "health": { "maxCyclomatic": 20, "maxCognitive": 25, "maxFunctionLines": 60, "maxCrap": 30, "coverage": "" },
  "duplication": {
    "mode": "structural",
    "minTokens": 50,
    "minLines": 5,
    "minOccurrences": 3,
    "skipLocal": true,
    "near": true
  }
}
```

A package without a `main` is a library, and its public definitions are an API. To report unused
ones, add the package to `internalPackages`.

To keep one finding, put a comment on the line above it:

```blood
// fallow-ignore-next-line dead-private -- a plugin calls it
```

## Quality ledger

`benchmarks/ledger.json` measures precision, recall, parse errors, runtime, peak memory, and
release binary size on a pinned corpus of open-source Blood projects. The corpus separates
`held_out` projects from `tuning` projects, and uses `blood lint --dead --json` as the compiler
oracle for dead-code rules.

See [`benchmarks/ledger-summary.md`](benchmarks/ledger-summary.md) for the current numbers and
[`docs/ledger.md`](docs/ledger.md) for the method and commands.

## Limits

- blood-fallow resolves names, not types. A call `x.close()` keeps each `close` companion alive that
  the package can see. Such definitions can be dead without a finding.
  Fan-in, fan-out, and test reach use the same names, so they can be too high.
- `dead-code` does not report unused dependencies from other Git repositories.
- `fix` does not delete files, so an `unused-file` finding needs a person.
- There is no mutation testing yet.
