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
./blood-fallow duplication --mode loose     # exact or loose code duplication
./blood-fallow health                       # complexity, large functions, and health score
./blood-fallow audit --base main            # only findings introduced by your branch
./blood-fallow --format json --report-only  # JSON output without failing the exit code
./blood-fallow explain dead-public
```

| Command | Finds |
| --- | --- |
| `dead-code` | definitions and files that nothing uses, test-only code, and unused or test-only dependencies |
| `architecture` | namespaces that use each other in a cycle, and broken boundary rules |
| `duplication` | repeated code (`--mode exact` or `--mode loose`) |
| `health` | functions over the cyclomatic, cognitive, or line limits |
| `audit` | findings introduced since `--changed-since` / `--base` |

Filter analyses in bare or `audit` mode with `--only-analyses` and `--skip-analyses`. Filter rules
with `--only-rules` and `--skip-rules` (including the v4 groups `unused-deps`, `misplaced-deps`,
and `suppressions`).

The output formats (`-f` / `--format`) are `human`, `json`, `compact`, `github-annotations`, and
`sarif`. Exit code 0 is a pass, 1 is a failed enforced gate, and 2 is invalid input or an execution
error. Error-severity findings fail by default in every format; pass `--report-only` to keep exit 0
or `--fail-on-findings` (or `--ci`) to fail on warnings too.

## Configure

`blood-fallow.json` in the project root is optional (or pass `-c` / `--config <FILE>`).

```json
{
  "internalPackages": ["app.*"],
  "ignore": ["src/generated/*"],
  "rules": { "test-only": "off" },
  "boundaries": [{ "from": "app.view", "deny": ["app.store"], "reason": "use app.logic" }],
  "health": { "maxCyclomatic": 20, "maxCognitive": 25, "maxFunctionLines": 60 },
  "duplication": { "minTokens": 50, "minLines": 5, "mode": "exact" }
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
- `dead-code` does not report unused dependencies from other Git repositories.
- There is no auto-fix and no mutation testing yet.
