# blood-fallow

Codebase analysis for [Blood](https://github.com/anomalyco/blood) projects, written in Blood. It is
the Blood version of [fallow](https://github.com/fallow-rs/fallow) and
[cargo-fallow](https://github.com/fallow-rs/cargo-fallow).

> Blood is pre-alpha, and so is this tool. This version was built and tested with Blood 0.0.26 on
> macOS arm64.

## Use

```sh
blood build --release -o blood-fallow
./blood-fallow                       # all checks on the current folder
./blood-fallow audit --base main     # only what your branch adds; exits 1 on an error
./blood-fallow --format json
./blood-fallow explain dead-public
```

| Command | Finds |
| --- | --- |
| `dead-code` | definitions and files that nothing uses, and code that only tests use |
| `deps` | dependencies that no code uses, or that only tests use |
| `boundaries` | namespaces that use each other in a cycle, and broken boundary rules |
| `size`, `complexity` | functions over the limits |
| `dupes` | repeated code |

The output formats are `human`, `json`, `compact`, `github-annotations` and `sarif`. Exit code 0 is a
pass, 1 is a failed check that you enforce, and 2 is a run that did not complete. `check` enforces
its result only with `--fail-on-issues`.

## Configure

`blood-fallow.json` in the project root is optional.

```json
{
  "internalPackages": ["app.*"],
  "ignore": ["src/generated/*"],
  "rules": { "test-only": "off" },
  "boundaries": [{ "from": "app.view", "deny": ["app.store"], "reason": "use app.logic" }],
  "limits": { "maxCyclomatic": 20, "maxCognitive": 25, "maxFunctionLines": 60 },
  "duplicates": { "minTokens": 50, "minLines": 5, "mode": "strict" }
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
- `deps` does not report dependencies from other Git repositories.
- There is no auto-fix and no mutation testing yet.
