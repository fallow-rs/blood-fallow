# Changelog

## [Unreleased]

## [0.1.0] - 2026-12-30

### Added

- Find dead code, unused files, unused dependencies, namespace cycles, boundary violations, complex functions
  and repeated code in Blood projects.
- Remove findings that have a safe edit with `blood-fallow fix`.
- Find weak tests with `blood-fallow mutation`.
- Render reports as human text, JSON, SARIF, Markdown, Code Climate, annotations and badges.
- Run the checks from a GitHub Action, a GitLab CI template, Git hooks and coding agents.

- `--type-aware` resolves method calls with the Blood compiler in bare runs, `dead-code`, `health` and
  `watch`. A call `x.close()` then keeps only the `close` of the type of `x` alive, so more dead and
  test-only code gets a finding. When Blood cannot answer, the run matches by name and gives the reason.

- `blood-fallow security` finds security candidates: hardcoded secrets, requests
  without encryption, unused entries in `caps` and unsafe C functions.
  `--candidates` adds rules with lower confidence. No other command runs these rules.
- `blood-fallow flags` lists environment variables, fixed switches and flag checks,
  with their reachability and the lines that never run.
- `blood-fallow lsp` shows findings in an editor, and `blood-fallow mcp` gives the
  analyses to a coding tool. `docs/editors.md` has guides for VS Code, Neovim and Zed.

### Changed

- An unknown setting in `blood-fallow.json` stops the run with exit code 2. Before, a setting with a spelling
  error had no effect and gave no message. The key `$schema` is permitted.

- `--only-rules` and `--only-analyses` without a name stop with exit code 2. Before, `--only-rules ""` checked nothing
  and passed, for example with an empty CI variable.
- A folder without read permission no longer stops the analysis. The other files get their checks, and the folder
  gives a `parse-error` finding, so the gate fails. `mutation` stops, and `fix` plans no edits.
- `explain` refuses options that have no effect on it, and formats other than `human` and `json`.

- `trace`, `inspect`, `guard` and `duplication --trace` refuse each option that cannot change their answer, for example
  `trace --baseline` or `guard --max-crap`. Before, most of these options had no effect and gave no message.
- `lsp` refuses to start for a project folder on another host or with another URI than `file:`. Before, it silently used
  its current folder, which can be another project.
- A symbolic link to a source file or a folder, and a source name that is not UTF-8, give a `parse-error` finding,
  because Blood refuses such a project. Before, the report left them out without a message.
- An empty command, as in `blood-fallow "$COMMAND"` with an unset variable, stops with exit code 2. Before, it ran all
  analyses. An empty hook target, as in `setup hooks "$TARGET"`, no longer installs all hooks.

- Each command refuses the options that cannot change its result, for example `architecture --coverage` or
  `audit --no-baseline`. The message names the option and the commands that use it. Before, many of these options had no
  effect and gave no message. The README has a table of the options and their commands.
- `schema --ci` stops with exit code 2, because `--ci` never had an effect on it.

- `dead-code` reads the type of `x` in a call `x.close()` from the code, for example from a parameter, a field,
  a literal or the result of a function. The call then keeps only the `close` of that type alive, so
  `dead-code` finds more dead and test-only methods without `--type-aware`. When the code does not show the
  type, the call still keeps each `close` alive.

- With `--only-analyses` and `--skip-analyses`, the run refuses an option that only other analyses use, for example
  `--only-analyses architecture --coverage x`. The message names the missing analysis. Before, the option had no effect.
- `health` refuses `--sort`, `--since` and `--min-commits` when no selected section uses them.
- The shell hook of `setup hooks` exits 1 with a message when it cannot read its event. Before, it did no check and gave
  no message. Exit code 1 does not block the command.
- A mistake in `package.blood` or `workspace.blood` stops the run and names the line. Before, the run went on with the
  part of the manifest before the mistake.

- `dead-code` finds more dead and test-only methods without `--type-aware`, because it reads the type of `x` in
  `x.close()` in more places: a `match`, a `provide`, `(try f()).ok()`, a range such as `xs[0..2]`, a closure
  `|x: File| { .. }`, `Self` in an `impl`, and the fields of a generic struct. A call on a trait, a service or a
  type parameter, such as `Shut.close(x)`, no longer keeps each function `close` alive. A field in `x.close < 3` or
  `match x.close { .. }` is no longer a call. When the code does not show the type, the call still keeps each
  `close` alive.
- `health` gives some functions a lower estimated coverage, and so a higher CRAP score. A function no longer counts as
  tested when a test only calls a method with the same name of another type. More functions can thus be at or above
  `--max-crap`.
- The message of `test-only` is now "no code outside tests uses function `x`", because a test can also reach a method by
  its name alone.

### Fixed

- `--save-baseline` no longer replaces a source file, a manifest, a link, the configuration or the coverage report.
- `-o` can no longer replace the configured baseline or coverage report in any command, or a file that `init`
  or `setup hooks` writes.
- `fix`, `init` and `setup hooks` check that the output folder exists before they change files.
- `audit` works when the base has no Blood project yet, and tells what to do for an unknown base or a shallow clone.
- The shell hook checks a commit after `cd DIR 2>/dev/null` and `cd -- DIR`. Before, it ignored that folder.
- A reader that closes the output early no longer turns a failed gate into exit code 0. Other write errors give a message.
- An absolute `baseline` path in the configuration works together with `--root`. A baseline with another
  schema version stops the run.
- The GitHub Action exits with 2 and an annotation when the `root` folder does not exist. Before, the exit code was 1,
  as for a failed gate.

- A local variable or a parameter no longer counts as a use of the function, constant or namespace with
  the same name. `dead-code` finds more dead and test-only code, `health` no longer counts such a name
  as a test, and `architecture` no longer takes it for a dependency between namespaces.
- `dead-code` no longer reports the `lit`, `val` and `finish` methods that the compiler calls for a string
  with a tag, such as `html"<b>$name</b>"`.
- `dead-code` no longer reports a `bench_` function without `pub`, or the code that only it uses.
- The cognitive complexity of a condition no longer depends on its line breaks. Two statements or
  arguments with `&&` or `||` now each count, and a list such as `[x for x in xs]` no longer adds nesting
  to the code after it.
- A function name that is not complete, such as `pub fn .total`, no longer stops the program.

- `audit` reads base files with the attribute `export-ignore`. Before, their old findings looked new.
- `mutation --base` in a shallow clone, or with an unknown base, tells what to do.
- The shell hook follows `pushd`, `popd`, `git --work-tree` and `git --git-dir`.
- A line break, a terminal code or the start of a GitHub command in a file name can no longer make a false row or a CI
  command in the `human` and `compact` formats, the other text output and the messages on stderr.
- `mcp` accepts batches in protocol version 2025-03-26, which requires them.
- `lsp` and `mcp` write the cause to stderr when a message is larger than 64 MiB or the input does not follow the protocol.
- `lsp` and `mcp` accept `file://localhost/` URIs. Before, `lsp` used the current folder.
- `doctor`, `setup hooks` and `init --hooks` tell when `blood-fallow` is not on `PATH`, because the hooks cannot start it.
- `init --hooks` tells that it did not install the hook, together with the reason.
- A workspace without packages gets a message about `members`, not that there is no workspace.blood.
- `duplication` reports the number of definitions. Before, it was always 0.

- A source file that the system refuses to read no longer stops the run. It gives a `parse-error` finding, the other
  files get their checks, and the gate fails, also with a baseline and in `audit`.
- Code that only an unreadable file or folder could use is no longer reported as dead. The report also leaves out
  findings about dependencies, unused `caps`, missing tests and stale comments that such code could make wrong.
- `init --guide` adds the guide to an existing `AGENTS.md`, such as the one of `blood new`. It keeps all other text, and
  a second run updates only its own section.
- The shell hook follows `GIT_DIR=app/.git git commit` and `GIT_WORK_TREE=app git commit`.
- `mcp` answers a last message without a line break. When that message is not complete, it writes the cause to stderr
  and ends with exit code 1.
- `trace` and `inspect` accept `FILE:SYMBOL` for a file name with a colon.

- A character that Blood does not accept in code, such as a NUL byte or a no-break space, gives a `parse-error`
  finding. Before, the definition after it was missing from the report without a message.
- Definitions after a form feed, a vertical tab or a carriage return without a line feed are in the report.
- A first line such as `#!/usr/bin/env blood` can have quotes and brackets. Before, it gave a wrong `parse-error`.
- `"$Aé"` counts as a use of `A`. Before, a constant with only such a use was reported as dead.
- The `parse-error` finding tells if a bracket, a string or a character is the cause. Before, it always named a string.
- When a program such as `head` stops reading the output, the exit code is the gate result, also in a shell with the
  default signal settings. Before, the signal SIGPIPE ended blood-fallow there, and a script with `pipefail` got 141.
- `doctor` reports a source file that it cannot read. Before, it reported that the project is correct.
- `blood-fallow.json`, hook settings, LCOV reports, baselines, saved reports and `fix` previews can start with a byte
  order mark, which some editors write. Before, the messages told that the file was not valid.

- `dead-code` no longer reports code of a workspace member `std` that another member uses without a dependency.
- `dead-code` no longer reports `test-only-dependency` for a package that has only tests.
- `dead-code` no longer reports a dependency as unused when its name has four or more parts, such as `a.b.c.d`.
- A definition with an incomplete name, such as `pub fn .total`, now has a `?` for the absent part in its
  label. The label was `app..` before.

- A missing quote or bracket in one file no longer gives `dead-public`, `dead-private`, `test-only`, `unused-file` and
  dependency findings about code that a name in the hidden part of the file can use. Text in a string after a missing
  quote no longer gives a `circular-dependency` finding. A method call gets no type from the hidden part.
- A definition in a place where Blood accepts none, for example a test in the braces of a function, gives a
  `parse-error`, because a bracket is missing before it. Before, `fix` could delete such a definition.
- `audit` does not report old code as new when a change corrects a missing quote or bracket, or a mistake in a manifest.
  A message tells how many findings it cannot decide. When the same mistake is still there, a message names the file.
- `fix` does not delete a definition or a dependency that code after a raw string without its last `#` names.
- `trace`, `inspect`, `flags` and `fix` tell about a file with a mistake.
- A byte that is not UTF-8 text in a comment or a string gives a `parse-error`.
- The definition after a `/* */` comment is in the report.
- The shell hook reads an event that starts with a byte order mark or is larger than 1 MiB.
- Source files with a drop of blood as the extension (`main.🩸`) are a part of the project.
- `**/` in `unloaded` and `batches` also matches no folder, a pattern such as `src/./a` matches nothing, and
  `members` accepts `*` and `**`, as in Blood.
- Another workspace in a folder is not a part of the project.
- A `pub fn main` in a namespace with a capital letter, such as `App.Core`, is the main function of the program.

- An attribute whose `)` comes after a definition, for example after a `pub fn`, gives a `parse-error`. This also
  applies at the end of a file and to an attribute in an `impl`. Before, `fix` could delete code that the hidden
  definition uses.

- A source file that ends with `@` no longer stops the run with exit code 101.

- A string with a tag in the code of another string, such as `"${html"<b>$name</b>"}"`, uses the methods `lit`, `val` and
  `finish`. `dead-code` no longer reports them.
- `if is(limit) { .. }` calls a function with the name `is`. `dead-code` no longer reports the constant `limit`.
- A name such as `r#match` is never read as a keyword.

### Performance

- `mutation --plan` skips the analysis that it does not need and no longer reads each file again for each
  mutant. The plan of a project with 1.2 million mutants takes about a fifth of the time and 40% less
  memory.

- The analysis is faster and gives the same results. On the workspace of Blood
  itself, `dead-code` runs 38% fewer instructions, and a run of all analyses
  runs 34% fewer. On three processor cores, both take about 30% less time.

- A project with many source files of 4 MiB or more needs less memory. The run
  reads at most 4 MiB of source text at the same time, or one larger file.

