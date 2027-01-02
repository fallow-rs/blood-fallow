# blood-fallow

Codebase analysis for [Blood](https://github.com/anomalyco/blood) projects, written in Blood. It is
the Blood version of [fallow](https://github.com/fallow-rs/fallow) and
[cargo-fallow](https://github.com/fallow-rs/cargo-fallow), sharing the fallow v4 CLI surface.

> Blood is pre-alpha, and so is this tool. This version was built and tested with Blood 0.0.26 on
> macOS arm64.

## Use

Build the binary and put it on `PATH`, or [download a release](#ci-and-release-binaries):

```sh
git clone https://github.com/fallow-rs/blood-fallow
cd blood-fallow
blood build --release -o blood-fallow
export PATH="$PWD:$PATH"                    # for this shell only
```

Then go to the folder of your project, which has a `package.blood` or a `workspace.blood`:

```sh
blood-fallow                              # all analyses on the current folder
blood-fallow dead-code                    # unused code, unused files, and dependency hygiene
blood-fallow architecture                 # namespace cycles and boundary rules
blood-fallow duplication --mode structural # copies with consistent local names
blood-fallow health                       # score, complexity, hotspots, and refactoring targets
blood-fallow audit --base main            # only findings introduced by your branch
blood-fallow --format json --report-only  # JSON output without failing the exit code
blood-fallow fix --dry-run                # show the edits and change no files
blood-fallow mutation --plan              # show the mutants of your changes and run no tests
blood-fallow explain dead-public
```

| Command | Finds |
| --- | --- |
| `dead-code` | definitions and files that nothing uses, test-only code, and unused or test-only dependencies |
| `architecture` | namespaces that use each other in a cycle, and broken boundary rules |
| `duplication` | repeated code (`--mode exact`, `structural`, or `loose`) |
| `health` | functions over the complexity, line, or CRAP limits, plus the [sections below](#health-sections) |
| `audit` | findings introduced since `--changed-since` / `--base` |
| `fix` | nothing new: it removes the findings with `auto_fixable: true` (see [Fix](#fix)) |
| `security` | security candidates, only with this command (see [Security](docs/security.md)) |
| `flags` | environment variables, fixed switches and flag checks (see [Flags](#flags)) |
| `mutation` | small code changes that your tests do not detect (see [Mutation testing](#mutation-testing)) |

A method call counts for the type of its value when the code shows that type, and for each method with the
name otherwise. The compiler resolves all of them with [`--type-aware`](#resolve-method-calls-with-the-compiler).

Filter analyses in bare or `audit` mode with `--only-analyses` and `--skip-analyses`. Filter rules
with `--only-rules` and `--skip-rules` (including the v4 groups `unused-deps`, `misplaced-deps`,
and `suppressions`). `--only-analyses` and `--only-rules` need one or more names: an empty value, for example from an
unset CI variable, stops the run with exit code 2. An empty `--skip-rules` skips nothing.
An option that only other analyses use, for example `--only-analyses architecture --coverage x`, also stops the run.

### Options and commands

An option that cannot change the result of a command stops the run with exit code 2. The message names the option and the
commands that use it, for example for `architecture --coverage lcov.info`. Each command accepts `--root`, `--format`,
`--output-file`, `--pretty` and `--quiet`. The commands that use the configuration also accept `--config`. `lsp`, `mcp` and
`setup hooks run` have a fixed output, so they accept fewer options.

| Options | Commands |
| --- | --- |
| `--json-file`, `--sarif-file`, `--report-path-prefix`, `--lean`, `--all` | bare, the analyses, `security`, `audit`, `watch`, `report` (`--all` also with `mutation`) |
| `--report-only`, `--fail-on-findings`, `--ci` | bare, the analyses, `security`, `audit`, `watch` (`--report-only` also with `mutation`) |
| `--only-analyses`, `--skip-analyses` | bare, `audit`, `watch` |
| `--only-rules`, `--skip-rules` | the analyses, `security`, `fix` |
| `--baseline`, `--no-baseline` | bare, the analyses, `security`, `watch`, `inspect`, `guard` |
| `--save-baseline` | bare, the analyses, `security` |
| `--changed-since`, `--base` | `audit`, `mutation` |
| `--mode`, `--min-tokens`, `--min-lines`, `--min-occurrences`, `--skip-local` | bare, `duplication`, `health`, `audit`, `watch`, `inspect`, `fix` |
| `--near` | bare, `duplication`, `audit`, `watch` |
| `--max-cyclomatic`, `--max-cognitive`, `--max-crap` | bare, `health`, `audit`, `watch`, `inspect`, `fix` |
| `--coverage` | bare, `health`, `watch`, `inspect`, `fix` |
| `--type-aware` | bare, `dead-code`, `health`, `watch` |

Bare is a run without a command. The analyses are `dead-code`, `architecture`, `duplication` and `health`. The other options
belong to the command that describes them.

## Reports and watch mode

Use `-f` or `--format` to select an analysis report.

| Format | Output |
| --- | --- |
| `human` | Terminal report with fixes. Use `--all` to show all rows. |
| `compact` | One line per finding |
| `json` | Protocol v1 report with findings, totals and gate results |
| `sarif` | SARIF 2.1.0 for code scanners |
| `codeclimate` | GitLab Code Quality JSON array |
| `github-annotations` | File annotations for GitHub Actions |
| `markdown`, `github-summary` | Markdown table for a document or a GitHub job summary |
| `pr-comment-github`, `pr-comment-gitlab` | Markdown with a stable marker for a pull request or merge request |
| `badge` | SVG with the health score, or the finding count when the report has no score |

```sh
blood-fallow --report-only --json-file report.json --sarif-file scan.sarif
blood-fallow report --from report.json -f markdown -o findings.md
blood-fallow report --from report.json -f sarif
blood-fallow health -f badge --output-file health.svg
blood-fallow watch --only-analyses dead-code -f compact
```

- `-o` or `--output-file` sends the primary output to a file. Use separate paths for each file.
  The CLI refuses to write a report or a baseline to a `.blood` file, a link, the configuration or the
  coverage report. A report also cannot replace the baseline. The folder of the file must exist.
- The formats with lines, such as `human` and `compact`, show a line break or a terminal code in a file name as `\n` or
  `\x1b`. They also escape text that a GitHub runner would read as a command, so a name cannot make a false row.
- `--report-path-prefix DIR` adds the project folder to paths in CI formats, including SARIF.
  Both CI integrations set it for projects inside a repository. The JSON report preserves the prefix for replay.
  With `report --from`, a new prefix replaces the one in the saved report.
- `--json-file` and `--sarif-file` save additional reports from the same run.
- `--pretty` indents JSON. With `-f json --lean`, each rule shares its actions in `_meta.actions`.
  A finding with different actions keeps its own list. `--json-file` always saves the full report.
- `report --from FILE` reads a full or lean JSON analysis report. It needs no project or Git history.
  A successful conversion returns 0. The report retains the original gate result.
  The optional `summary` field preserves project counts and the health limit for the human report.
  Older reports without it omit the project counts on replay.
- `watch` runs the selected analyses immediately. It checks Blood files, configuration, baseline and coverage files every half second.
  Each change starts a new run. Use `--once` for one run with the normal exit code.
  Press Ctrl+C to stop continuous checks.

Exit code 0 means success. Exit code 1 means that an enforced gate failed.
Exit code 2 means invalid input or an execution error. An argument that is not UTF-8 text is invalid input.
The exit code stays the same when a program such as `head` stops reading the output.
Errors fail a gate by default. A source file or folder that the system refuses to read gives a `parse-error` finding and
a message on stderr. The same applies to a symbolic link and to a source name that is not UTF-8, because Blood refuses
them. A name that is not UTF-8 gives no finding when `unloaded` or `batches` leaves the file out.
The other files still get their checks, but the gate fails, also with a baseline and in `audit`.
The report then leaves out what the missing code could make wrong: definitions that it could use, dependencies, and
comments without a finding. Correct the permissions, or add the path to `ignore` to accept this. `mutation` stops
instead, and `fix` makes no edits.
A character that Blood does not accept in code, such as a NUL byte, also gives a `parse-error` finding, on its line.
Use `--report-only` to keep exit code 0 for findings.
Use `--fail-on-findings` to fail on warnings too. `--ci` also selects SARIF and quiet mode.

`audit` compares with the last common commit of `HEAD` and the base, so a CI job needs the Git history
(`fetch-depth: 0` in `actions/checkout`). When that commit has no Blood project in the folder, each finding is new.

## CI and release binaries

Use a release tag such as `v0.2.0` in these examples.
The GitHub Action verifies the checksum and the build provenance of the binary. It then prints file
annotations and writes a job summary. The runner needs the GitHub CLI (`gh`), as GitHub-hosted runners have.
Its `json` and `sarif` outputs give the report paths. It does not post comments.

```yaml
steps:
  - uses: actions/checkout@v4
  - uses: fallow-rs/blood-fallow@v0.2.0
    id: checks
    with:
      root: .
      fail-on-findings: 'true'
```

Use `report-only: 'true'` for an advisory run. The action installs the version of its own tag.
Set `version` for another release, or `install: path` for a `blood-fallow` that is already on the `PATH`.

GitLab CI can include the template and publish the findings as a Code Quality report.

```yaml
include:
  - remote: https://raw.githubusercontent.com/fallow-rs/blood-fallow/v0.2.0/ci/gitlab-ci.yml

blood-checks:
  extends: .blood-fallow
  variables:
    BLOOD_FALLOW_VERSION: v0.2.0
    BLOOD_FALLOW_ROOT: .
```

Each release has native binaries for Linux x86_64, Linux arm64 and macOS arm64, and `SHA256SUMS`.
The Linux binaries need glibc 2.34 or newer. Each binary has a build provenance attestation.
For a manual install, download the binary and `SHA256SUMS` from the same release.
Verify the binary before you give it execute permission.

```sh
file=blood-fallow-linux-x86_64
grep "  ${file}$" SHA256SUMS | shasum -a 256 -c -
gh attestation verify "$file" --repo fallow-rs/blood-fallow
chmod +x "$file"
./"$file" --version
```

## Set up a project

```sh
blood-fallow init
blood-fallow init --guide --hooks
blood-fallow init --agents
blood-fallow doctor
blood-fallow doctor -f json
blood-fallow setup agent status
blood-fallow setup agent install --harness claude,codex
blood-fallow setup agent status --check
blood-fallow setup agent uninstall --harness claude
blood-fallow setup hooks --status
blood-fallow setup hooks --target git
blood-fallow setup hooks claude
blood-fallow setup hooks codex --check
blood-fallow setup hooks --remove
blood-fallow schema
```

`init` writes the default settings to `blood-fallow.json`.
Use `--guide` to add or update the coding-agent guide in `AGENTS.md`, `--agents` to run `setup agent install` after `init`, and `--hooks` for the Git pre-commit hook.
`init` skips an existing `blood-fallow.json` and an existing Git hook. The output tells if it did not install the Git hook, and why. Use `--root DIR` to select another project.

`blood new` also creates `AGENTS.md`, so `--guide` adds its text at the end, between two lines that start with
`<!-- blood-fallow guide`. A second run replaces only the text between these lines. Write your own text above or below them.
`init` does not change the file when one of the lines is missing or occurs twice, when the file is read-only or not
UTF-8 text, or when it is a link to a file outside the project. The output gives the reason.

`doctor` reads local files and checks for an executable `blood` on `PATH`. It also tells if `blood-fallow` is not on
`PATH`, because the hooks start it by name.
It checks the root, package or workspace, config, hooks, detected coding-agent integrations, and CI files, and that each source file that Blood loads is UTF-8 text.
It accepts `human` and `json`. A broken project, invalid config or missing tool returns 2.
The config, hooks, agent integrations, and CI files are optional.

`setup agent` installs, inspects (`status`), or removes (`uninstall`) coding-agent integrations (`AGENTS.md`, embedded skill files, MCP configuration, and hooks) for Claude Code, OpenAI Codex, OpenCode, Cursor, Gemini CLI, and GitHub Copilot.
Use `--harness` to select hosts (`auto` by default, or a comma-separated list of host names or `all`), `--without` to skip steps (`guide`, `skill`, `mcp`, `hooks`), `--user` for user-scope installs, `--dry-run` to preview changes, `--force` to back up and replace edited or foreign files, and `--check` to exit 1 if any step is not installed.

`setup hooks` installs all targets by default. Select `git`, `claude` or `codex` to change only one.
`--status` lists the hooks. `--check` returns 1 if any selected hook is missing or inactive.
A hook is inactive if its matcher does not cover shell commands or if `disableAllHooks` is set.
`--remove` removes only the hooks that blood-fallow recognizes.

- Put `blood-fallow` on `PATH` before you use the hooks.
- Git runs the checks on the working tree before a commit, including unstaged edits.
  The installer needs a Blood project, a local `.git` directory and the default Git hook path.
  It skips custom pre-commit hooks. Use `setup hooks git --check` to verify the hook path with Git.
- Claude Code and Codex use `.claude/settings.json` and `.codex/hooks.json`.
  The installer keeps other settings and hooks.
  The shell hook checks direct `git commit` and `git push` commands, including commands after shell separators.
  It follows `cd`, `pushd`, `popd`, `git -C` and `git --work-tree` to the folder of the command. For
  `git --git-dir=app/.git` without a work tree, it uses `app`. `GIT_WORK_TREE=app git commit` and
  `GIT_DIR=app/.git git commit` give the same folders, but it does not follow an earlier `export`. It does nothing in a folder without a Blood project.
  It does not see Git commands inside scripts, aliases or wrapper programs such as `timeout`.
  It uses the enclosing workspace when you run a command in a member package.
  It reads the command from a `PreToolUse` event and never executes it. When it cannot read the event, it does not
  block the command: it exits 1 with a message on stderr.

`schema` always prints JSON. The document contains a CLI capability manifest (`manifest_version: "3"`)
and a JSON Schema (draft 2020-12). Use `commands`, `command_details`, `global_flags`, `flags`, `agent_hosts`, `rules`,
`task_matrix`, `agent_rules`, `mcp_tools`, and `mcp_resources` to discover the CLI and MCP surface.
Validate JSON reports, baseline files, and error responses against the whole document.

## Resolve method calls with the compiler

```sh
blood-fallow dead-code --type-aware
blood-fallow --type-aware -f json
```

By default, blood-fallow compiles nothing. It reads the type of `x` in `x.close()` from the code, for example
from a parameter, a field, a literal or the result of a function. When the code does not show the type, the
call keeps each `close` companion alive. With `--type-aware`, blood-fallow asks the Blood compiler which code
calls each companion.
A `close` that no code calls for its own type is then a finding, together with the code that only it uses.

- The flag applies to bare runs, `dead-code`, `health` and `watch`. The other commands refuse it.
- It needs `blood` on `PATH` and a project that passes `blood check`. It runs Blood with `--frozen`, so it
  uses no network and does not change the project. Run `blood pkg fetch` first to get the dependencies.
- When Blood gives no answer, the run continues with matches by name. The exit code follows those findings.
  A line on stderr, the human report and the JSON report give the reason.
- JSON reports have `"type_aware":{"enabled":true,"version":"0.0.26"}` when the compiler gave the calls.
  Without an answer, `enabled` is `false` and `reason` tells why.
- Blood does not load each file, for example when the manifest has `batches`. The definitions in such a file,
  and other definitions that the compiler does not know, still match by name. `unresolved` has their number.
- Only the dead-code and test-only results, and the health numbers that use them, change. Cycles, boundary
  rules, dependencies, fan-in and `fix` still use names.
- `fix` finds only what the default mode finds. Delete the other definitions by hand.
- Use the same mode for a baseline and for the runs that read it.

## Find repeated code

```sh
blood-fallow duplication --mode structural --min-occurrences 3 --skip-local
blood-fallow duplication --near -f json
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
blood-fallow trace fallow.cli.command
blood-fallow trace --path fallow fallow.graph
blood-fallow trace --dependency std
blood-fallow duplication --trace 'dup:<id>'
blood-fallow inspect --file src/main.blood
blood-fallow inspect --symbol fallow.cli.command -f json
blood-fallow guard src/main.blood src/cli.blood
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
Lookups refuse an option that cannot change their answer, as in [the table of options](#options-and-commands).
`duplication --trace` accepts `--mode`, `--min-tokens`, `--min-lines`, `--min-occurrences` and `--skip-local`.
Lookups accept `-f human` and `-f json`. They return 0 for a known target, even with findings.
Unknown targets, ambiguous names, and invalid paths return 2.

## Security

`blood-fallow security` finds hardcoded secrets, cleartext requests, unused entries in `caps` and unsafe C functions.
Bare runs and `audit` never include these rules. `--candidates` adds rules with lower confidence.
It accepts `human`, `json` and `sarif`. Read [docs/security.md](docs/security.md) for the rules and their measured precision.

## Flags

`blood-fallow flags` lists the switches of a project and compares each use with the dead code.

| Kind | Finds |
| --- | --- |
| `environment` | reads of an environment variable with a fixed name, for example `std.sys.Env.var("APP_HOME")` |
| `constant` | a top-level constant with the value `true` or `false` that a condition reads, or with a name such as `ENABLE_SYNC` |
| `check` | calls such as `is_enabled("new-ui")` |

The status is `active`, `always-on`, `always-off`, `test-only` or `unused`. An `unused` flag has only
uses in dead code. For a fixed constant, the report gives the lines that never run.
The command accepts `human` and `json`, skips the files in `ignore`, and has no gate.

## Editors and coding tools

`blood-fallow lsp` shows findings in an editor and exposes read-only `workspace/executeCommand`
tools. `blood-fallow mcp` exposes analysis, lookup, read-only mutation planning (`--plan`) and saved
report queries (`mutation_tasks`, `mutation_inspect`), two-step
`fix_preview` / `fix_apply` (guarded by `plan_id`), `doctor`, and catalog resources
(`blood-fallow://schema`, `rules`, `tools`, `tasks`, `explain/{rule}`, and `skill://blood-fallow/{path}`).
Both servers use the code of the command line. Read [docs/editors.md](docs/editors.md) for VS Code, Neovim and Zed.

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
blood-fallow health --file-scores --top 5         # the five most urgent files
blood-fallow health --hotspots --since 6m --min-commits 5
blood-fallow health --complexity --sort cognitive # or cyclomatic, lines, severity
blood-fallow health --coverage coverage.lcov --max-crap 40
```

- `--since` accepts a duration (`90d`, `2w`, `6m`, `1y`) or a date (`2025-06-01`). The default is
  `12m`, counted back from the last commit. `--min-commits` is 3 by default. Outside a Git repository,
  the section says that the hotspots are not measured, and the exit code does not change. A shallow
  clone gives a note, because its older commits are missing.
- `--sort`, `--since` and `--min-commits` stop the run when no selected section uses them.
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
blood-fallow fix --dry-run                          # show the edits
blood-fallow fix                                    # show the edits, ask, and apply them
blood-fallow fix --dry-run --format json > plan.json
blood-fallow fix --plan plan.json                   # apply only the reviewed preview
```

- `--dry-run` changes no files. The JSON preview has a `plan_id` (`sha256:...`), a `fixes` list,
  and `plan.files` with byte edits and the SHA-256 hash of each file.
- `--plan <FILE>` applies a reviewed JSON preview. `--plan -` reads it from stdin. Give the same
  options as for the preview, in the same project folder. When a file changed since the preview, or when the current edits are
  different, the command changes no files and exits 2.
- Without a terminal, `fix` needs `--plan`.
- `--only-rules` and `--skip-rules` select the rules. `fix` does not use a baseline.
- A finding without a safe edit has a `skip_reason` in the preview. Examples are code that a kept
  definition still names, a file with a parse error in the project, a generated file, and a
  dependency that a grant names.
- In the folder of a workspace member, `fix` removes only `priv` definitions, because another package can use the
  others. Use `--root` with the folder of the workspace to remove those too. The same applies to a package that two
  workspaces have. Edit its other definitions by hand. `fix` also keeps each suppression of the code that stays
  in these packages, because a finding of the workspace can need it.
- In a workspace, `fix` keeps a dependency on another member when the project does not have the code of that member, or
  when two workspaces have the package with the dependency. The same applies to a dependency with a `.Path` source. A package of the Blood release has a known namespace, so `fix` can
  remove or move it.
- After you confirm, `fix` checks the project again. If the edits are not the same, it changes no files.
- `fix` reads each edited text again before it writes. All other code must be the same, or the file
  stays as it is. It does not run the compiler, so run `blood check` and `blood test` after it.
- One run can show more dead code. Run `fix` again until it has no edits.

## Mutation testing

`blood-fallow mutation` makes one small change (a mutant) at a time and runs the tests that reach the
changed function. A mutant that no test detects survives. The command runs only when you ask for it,
and it needs `blood` on `PATH`.

```sh
blood-fallow mutation --plan                  # show the mutants and run no tests
blood-fallow mutation --plan --skipped        # also show the equivalent mutants
blood-fallow mutation --base main             # test the functions that your branch changes
blood-fallow mutation src/lex.blood           # test some files or folders
blood-fallow mutation --all --max-mutants 50  # test all production code, at most 50 mutants
blood-fallow mutation --mutants mutants.json  # test hand-authored mutants only
blood-fallow mutation tasks                   # list surviving and uncovered mutants from the last run
blood-fallow mutation inspect <mutant-id>     # inspect one mutant by full ID or unique prefix (>= 6 chars)
blood-fallow mutation verify-tests --base main # verify that changed tests detect production changes (runs the tests)
```

| Flag | Effect |
| --- | --- |
| `--plan` | shows the planned mutants and the number of skipped mutants, and runs no tests |
| `--skipped` | with `--plan`, also shows each skipped mutant |
| `--changed-since`, `--base` | takes the functions changed since the merge base with this Git ref (default `origin/main`), also in files without a commit |
| `PATH...` | takes all functions in these files or folders |
| `--all` | takes all functions of production code |
| `--max-mutants <N>` | tests only the first N mutants |
| `--mutant-time-cap <TIME>` | stops a mutant after this time, for example `90s` or `10m` (default `3m`) |
| `--workers <N>` | parallel worker benches from `1` to `64` (default `clamp(cores / 4, 1, 4)`) |
| `--kill-matrix` | runs all reaching tests without stopping at the first killer and reports per-test `kills` and `unique_kills` (raise `--mutant-time-cap` if slow or hanging tests hit the per-mutant cap) |
| `--operators <LIST>` | selects mutation operators or groups (`default`, `opt-in`, `all`) |
| `--exclude-operators <LIST>` | excludes mutation operators or groups |
| `--mutants <FILE>` | reads a JSON array of authored mutants (`id`, `source`, `find`, `replace`, optional `intent`, `author`, `source_hash`) |
| `--min-score <PCT>` | fails `mutation-score` when mutation score percentage is below `PCT` (`0` to `100`), making `mutation-survivors` advisory |
| `--min-coverage <PCT>` | fails `mutation-coverage` when mutation coverage percentage is below `PCT` (`0` to `100`) |
| `--compare <FILE>` | compares results by `mutant_id` with a previous `mutation` JSON report and fails `mutation-regressions` on regressions |
| `--no-cache` | skips saving `.blood-fallow/cache/mutation/last.json` |
| `--report <FILE>` | saved mutation JSON report for `mutation tasks` and `mutation inspect` |
| `--report-only` | keeps exit code 0 when any mutation gate fails |

| Operator | Tier | Change |
| --- | --- | --- |
| `relational-operator` | default | `<` and `<=`, `>` and `>=`, `==` and `!=` change places |
| `negate-condition` | default | the condition of an `if`, a `while`, or a guard becomes its opposite |
| `boolean-literal` | default | `true` and `false` change places |
| `numeric-literal` | default | `1` becomes `0`, and another whole number becomes the next number; a fraction becomes `0.0`, and `0.0` becomes `1.0` |
| `removed-call` | default | a call whose result is not used goes away |
| `removed-assignment` | default | an assignment to an existing variable or field goes away |
| `arithmetic-operator` | default | binary `+`/`-`, `*`/`/`, `%` to `*`, and compound assignments swap |
| `logical-operator` | default | `&&` and `\|\|` change places |
| `unary-operator` | default | unary `!` or `-` goes away |
| `range-boundary` | default | exclusive `..` and inclusive `..=` swap |
| `return-value` | default | a returned expression becomes the default value of the declared type |
| `string-literal` | opt-in | a non-empty string becomes `""` and an empty string becomes `"fallow"` |
| `predicate-pair` | opt-in | paired `std` predicates (`is_some`/`is_none`, `is_ok`/`is_err`, `starts_with`/`ends_with`, `any`/`all`), `std.num.min`/`std.num.max`, and `.Some(_)`/`.None`/`.Ok(_)`/`.Err(_)` pattern checks swap |
| `coalesce-fallback` | opt-in | `LHS ?? RHS` becomes `RHS` |
| `match-arm` | opt-in | one non-wildcard arm goes away when the `match` has an unconditional `_ =>` arm |
| `block-statement` | opt-in | the body of a function without a return type becomes `{}`, or a `return`, `break`, or `continue` statement goes away |

A plan leaves out the mutants that no test can detect. The reasons are `duplicate` (another mutant
gives the same program), `equal-branches` (`if a < b { a } else { b }` with `<=` on integers, or a
`match` arm with the same body as `_ =>`), `capacity-hint` (`Vec.with_capacity(n)`, or
`xs.reserve(n)` when the function shows that `xs` is a collection of `std`), `identity-operand`
(right-hand arithmetic identities such as `x + 0` or `x * 1`), and `debug-output` (a `dbg` call, or
a string argument of `dbg`, `eprintln`, `write_err*`, `fail_msg`, or the label of
`std.test.assert_eq`).

| Status | Meaning |
| --- | --- |
| `killed` | a test failed, so the tests detect the change |
| `timeout` | a test did not end in time; this also counts as detected |
| `survived` | all tests that reach the function passed |
| `no_coverage` | no test reaches the function |
| `compile_error` | the mutant does not compile |
| `runtime_error` | Blood gave no test result |
| `pending` | `--max-mutants` or `--mutant-time-cap` stopped the mutant |

- The score is the detected part of the `killed`, `timeout`, and `survived` mutants.
- Exit code 1 means that an enforced mutation gate failed:
  - By default, `mutation-survivors` fails when one or more mutants survive.
  - `--min-score PCT` (or `mutation.minScore` in `blood-fallow.json`) enforces `mutation-score` and keeps `mutation-survivors` in `gate_outcomes` with `enforced: false`.
  - `--min-coverage PCT` (or `mutation.minCoverage`) enforces `mutation-coverage`.
  - `--compare FILE` enforces `mutation-regressions` when any previously `killed` or `timeout` mutant becomes `survived` or `no_coverage`.
- Exit code 2 means invalid input, an unknown ref, a missing or unrelated `--compare` report, or tests that do not pass without a mutant.
- The mutants go into a copy in the temporary folder (`TMPDIR`, or `/tmp`), and the command removes
  the copy at the end, also when you stop the command with Ctrl-C. It never writes to your project. The
  copy has no `.git` folder and no link to a folder outside the project. Git in a test does not find a
  repository around the temporary folder.
- `--mutant-time-cap` and Ctrl-C stop all programs that the run started. When Blood itself stops a slow
  test, a program that the test started can go on, as in `blood test`.
- Each mutant starts with a new copy, so the files of one test run do not change the next one.
- The tests run with your permissions, as in `blood test`. A test that writes to an absolute path or to
  a network service also does that for a mutant.
- A test can run for 1.5 times the duration of all selected tests without a mutant, plus 5 seconds.
- Blood selects tests by definition. For an operation in an `impl`, `layer`, `trait`, or `service`
  block, the tests that reach both the type and the trait run. When such a mutant survives, one more run shows
  whether a test calls the operation. If not, the status is `no_coverage`.
- Every non-`--plan` mutation run writes `.blood-fallow/cache/mutation/last.json` atomically and creates `.blood-fallow/.gitignore` on the first write. Pass `--no-cache` to skip writing the cache.
- The `mutation` JSON report includes `files` (32-hex BLAKE3 digests of mutated files) and `covering_tests` (up to 5 nearest reaching test names for each `survived` mutant, and an empty list for `no_coverage` mutants).
- `mutation tasks` and `mutation inspect <mutant-id>` are read-only queries over `last.json` (or `--report FILE`). They report whether each mutant is `fresh`, `relocated`, or `stale` (`file-missing`, `mutant-gone`, or `not-applied`) and never execute project tests. To pass a file or folder literally named `tasks`, `inspect`, or `verify-tests` as a scope path, write `./tasks`, `./inspect`, or `./verify-tests`.
- `mutation verify-tests [--base REF]` is a CLI-only subcommand that proves changed tests detect production changes since the merge base with `REF` (default `origin/main`). It runs changed tests in isolated `head` and `base` benches (reverting only production hunks in `base`), classifies each test as `fail_to_pass`, `needs_new_code`, `passes_on_base`, `fails_on_head`, or `timeout`, emits warnings for mixed production-and-test hunks, and enforces the `tests-detect-change` gate (passes when every head run passes and either `fail_to_pass + needs_new_code >= 1` or no production change exists). Pass `--report-only` to keep exit code 0 when the gate fails. Only Blood source files are reverted; changes to `package.blood` or data files are not reverted.
- `--mutants <FILE>` runs authored mutants from a JSON array (up to 16 MiB). Each entry requires `id` (`[A-Za-z0-9._-]{1,64}`), project-relative production `source`, non-empty `find`, and a differing `replace`, with optional `intent`, `author`, and 32-hex `source_hash`. With no paths, no `--all`, and no `--changed-since`, it runs only the authored mutants (`scope.mode: "authored"`). Authored mutants appear in `authored[]` outside `summary` and the automated mutation score, with per-entry `not_applied` reasons (`hash-mismatch`, `find-missing`, `find-ambiguous`, `outside-function`) and a `mutation-authored-survivors` gate. `mutation tasks` and `mutation inspect` read authored mutants directly from the saved report without `--mutants`.
- If the manifest has `batches`, the files of a batch with the mark `.Test` get no mutants.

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
  },
  "mutation": {
    "minScore": 80,
    "minCoverage": 90,
    "operators": ["default"],
    "excludeOperators": [],
    "workers": 2,
    "mutantTimeCap": "3m",
    "ignore": ["src/generated/**"]
  },
  "audit": {
    "failOnWeakening": false
  }
}
```

`audit.failOnWeakening` accepts `true`, `false`, or an array of weakening kinds
(`suppression-added`, `test-weakened`, `threshold-lowered`, `security-check-removed`).
CLI `--fail-on-weakening` overrides the configured kinds, and `--no-fail-on-weakening` turns the
gate off for one run.

A setting with an unknown name, or a rule that occurs twice, stops the run with exit code 2. The key `$schema` is permitted.
`baseline` names a file from `--save-baseline`. Its path and the path in `health.coverage` start at the
project root, unless they are absolute.

A package without a `main` is a library, and its public definitions are an API. To report unused
ones, add the package to `internalPackages`.

To keep one finding, put a comment on the line above it:

```blood
// fallow-ignore-next-line dead-private -- a plugin calls it
```

Documentation and attributes can stand between the comment and the definition.

## Quality ledger

`benchmarks/ledger.json` measures precision, recall, parse errors, runtime, peak memory, and
release binary size on a pinned corpus of open-source Blood projects. The corpus separates
`held_out` projects from `tuning` projects, and uses `blood lint --dead --json` as the compiler
oracle for dead-code rules.

See [`benchmarks/ledger-summary.md`](benchmarks/ledger-summary.md) for the current numbers and
[`docs/ledger.md`](docs/ledger.md) for the method and commands.

## Files with a mistake

A missing quote or bracket hides a part of the file. The run gives a `parse-error` finding for the file and goes on.
It also finds a misplaced bracket when the numbers of brackets are equal, but only if a definition then starts in a place
where Blood accepts none, such as the arguments of an attribute, or if no definition comes after the code. Other
misplaced brackets can give no message and a wrong finding. For example, `f(x)` without its `(` reads as the name `fx`.

- A definition or a dependency that a word in the hidden part can use gets no finding. Other findings stay.
- `fix` changes no files, and `mutation` stops, until you correct the mistake.
- The hidden part can change a type. A call `x.close()` that needs a type from there keeps each `close` alive.
- `trace`, `inspect`, `flags` and `fix` name the file and the line on stderr. The other commands do so when their
  result does not have the `parse-error`, for example because the base version of `audit` or a baseline has it too.
- `audit` leaves out a finding that the base version can also have when a mistake there hides it. A message on stderr
  gives the number of such findings. This also applies to a mistake in a manifest of the base version.

Blood accepts a function in the braces of a `trait` or `service` that is not indented more than its owner. A bracket can
be missing there, so the run keeps what the function can use and gives a message on stderr.

More than 128 strings or 256 brackets in each other also give a `parse-error` finding. Blood refuses such code too. The
hidden part then starts at the outermost string or bracket.

Very large or damaged functions can need too many steps to read. The limit for a file is 20 million steps, plus 64 for
each word or sign. One string with about 1,600 calls such as `${x.close()}` reaches it. Then the types of the values in
that function are unknown, so the results can leave out findings, but they give no wrong ones. A message on stderr names
the function and its file. Functions that come first in the file use the steps first.

A byte that is not UTF-8 text also gives a `parse-error` finding, because Blood refuses such a file. A mistake in
`package.blood` or `workspace.blood` stops the run with exit code 2. This check reads only the fields that the analyses
use. Run `blood check` to find other mistakes there, such as a field with an unknown name. In the folder of a workspace
member, only `doctor`, `mutation` and `--type-aware` also read the other members, so only they find a member that is
absent.

## Limits

- By default, blood-fallow knows the type of `x` in `x.close()` only when the code shows it. For generic code,
  most closures and some library functions, the call keeps each `close` companion alive that the package can
  see. Such definitions can be dead without a finding. Use `--type-aware` to find them.
  Fan-in, fan-out, and test reach use the same names, so they can be too high.
- `circular-dependency` and `boundary-violation` use only full names. They can miss a dependency that
  exists only through a call such as `x.close()`.
- `dead-code` does not report unused dependencies from other Git repositories.
- `fix` does not delete files, so an `unused-file` finding needs a person.
- A file that no batch of the manifest includes still counts as a user of other code, although Blood does not load it.
- blood-fallow reads names and brackets, not the full grammar, so many other syntax errors give no message. Use
  `blood check` to find them. Two missing quotes, or a missing `#` of a raw string, can make code look like the text of a
  string. `fix` finds only the missing `#`, and then keeps what the string names.
- `mutation` reads tokens, not types, so some mutants do not compile. They do not count in the score.

## Contribute

[`CONTRIBUTING.md`](CONTRIBUTING.md) has the build, the checks and the commit rules.
Report a vulnerability as described in [`SECURITY.md`](SECURITY.md).
