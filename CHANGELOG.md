# Changelog

## [Unreleased]

## [0.2.0] - 2027-01-01

### Added

- `dead-code` finds more dead and test-only methods without `--type-aware`. A call now counts only for the type of its
  value in more forms: the result of a generic function, the parameters of a closure, most functions and types of `std`,
  the items of a list, the error in a `catch`, the last value of a block, and a name from `is .Some(x)` in the rest of an
  `&&`.
- `blood-fallow mcp` exposes typed tools (`analyze`, `audit`, `trace`, `inspect`, `guard`, `explain`, `security`,
  `flags`, `mutation`, `fix_preview`, `fix_apply`, `doctor`) with derived JSON Schemas, titles, and effect-derived
  annotations. `check` stays accepted as an alias for `analyze`.
- `blood-fallow mcp` serves read-only catalog resources (`blood-fallow://schema`, `blood-fallow://rules`,
  `blood-fallow://tools`, `blood-fallow://tasks`, `blood-fallow://explain/{rule}`, and `skill://blood-fallow/{path}`).
  It advertises `resources` capabilities and `instructions` on `initialize`, and returns `-32002` for unknown URIs.
- `blood-fallow fix --dry-run --format json` includes a `plan_id` (`sha256:...`) digest. MCP `fix_apply` requires an
  exact `plan_id` match from `fix_preview` before it writes files, and stays absent from `blood-fallow lsp`.
- `blood-fallow schema` emits `manifest_version: "3"` with `command_details`, `flags`, `agent_hosts`, `task_matrix`,
  `agent_rules`, `agent_guide`, `mcp_tools`, `mcp_resources`, `fix.plan_id`, and `$defs/agent-setup`.
- `setup agent [install|status|uninstall]` installs, inspects, and removes `AGENTS.md` guides, embedded skill files,
  MCP server entries, and hooks across Claude Code, OpenAI Codex, OpenCode, Cursor, Gemini CLI, and GitHub Copilot.
  It supports `--harness`, `--without`, `--user`, `--dry-run`, `--force`, and `--check`, preserves unrelated JSON keys
  and TOML comments, deduplicates shared skill directories, writes version and hash markers, and blocks symlinks outside
  the project root.
- `init --agents` runs `setup agent install` after initialization, and `doctor` reports health rows for detected
  coding-agent hosts.

### Changed

- A function that needs too many steps to read, for example with more than about 1,600 calls in one string, now has values
  of an unknown type. The results can then leave out findings, and a message on stderr names the function and its file.
- `init --guide` renders the `AGENTS.md` marker block from the canonical agent guide catalog and upgrades older marked
  blocks in place.
- `setup hooks` and `setup agent` share JSON parsing, member editing, and format-preserving serialization.

### Fixed

- `security` no longer stops with exit code 101 on a string with a damaged escape or a missing quote next to a character
  that is not ASCII, for example in a file that is not UTF-8 text.
- `duplication --near` no longer stops with exit code 101 on a file that ends with `r#`. An `r#` without a name gives a
  `parse-error`, as in Blood.

- A file with thousands of strings or brackets in each other no longer stops the run with a stack overflow. More than 128
  strings or 256 brackets in each other give a `parse-error`. Blood refuses such code too.

- `lsp` no longer stops with exit code 101 on a `textDocument/hover` request for the largest line number.
- `mcp` and `lsp` no longer stop with exit code 101 on a tool argument with the name `from,to`. `lsp` also refuses
  `arguments` that are not `null` or a list with at most one item.
- An argument that is not UTF-8 text now gives exit code 2. Before, such a `--root` or `--config` could select a
  different project or file.
- `audit` no longer stops with exit code 2 when a manifest of the base version is not UTF-8 text. It now treats this as
  any other mistake in a manifest there. It also no longer reports an old finding as new when the file is not UTF-8 text
  in the base version.
- Each analysis now stops with exit code 2 when a `workspace.blood` in a folder above the project is not UTF-8 text or
  has a mistake, because Blood refuses such a project. Before, `mutation` could test the project on its own and pass.
- A source file with the name `workspace.blood` above the project no longer hides the workspace above it. In a workspace
  member, such a file is now one of its source files.
- `mutation` now stops when it cannot read a source file that Blood loads, also when that file gets no mutants or is in
  another member.
- `mutation` now names on stderr each file and folder that the copy for the tests leaves out because its name is not
  UTF-8 text. It gives this message, and the message about a symbolic link, also with `--quiet`.
- `health` and `mutation` no longer give the Git history of a file with a name that is not UTF-8 text to another file.
- `health` now refuses an LCOV `DA` record with more than three fields, a record with a name that LCOV does not have, a
  counter that is not a number, and a NUL byte. It also refuses a control character in a `BRDA` record, and such a
  record that can hide the next one when `LF` does not agree with the measured lines. Before, such damage could give a
  better coverage.
- `health` now accepts a number of hits such as `1.5` or `2e+20` in an LCOV report, which LCOV itself can write.
- A command now gives exit code 2 when the path of the project has a folder name that is not UTF-8 text, also without
  `--root`. Before, it could miss the workspace above the project.
- `watch` now sees a change to the set of files that it cannot read, and to a `workspace.blood` above the project.
- `report` now refuses a saved report when its exit code does not agree with its gates, or when a gate does not agree
  with the findings. It also refuses a report with a member that occurs twice, with an unknown or absent section, with
  coverage gaps that do not agree with their lists, or with a score in the tables of `health` that is absent or out of
  range.
- A rule that occurs twice in the configuration, and a field that occurs twice in a manifest, now give exit code 2.
  Before, only one of the two was used without a message.
- A manifest now stops the run when a field that the analyses read has a value that Blood refuses, for example
  `entry: app.main` without its quotes or with a wrong escape. Before, `fix` could propose to delete the entry point.
  The same applies to a package name with a wrong character, a path in `src`, `unloaded` or `batches` outside the
  package, a grant with fewer than two names, and a pattern that does not start with the folder of the source files. It
  also applies to a dependency, member or package that occurs twice, two grants for one package, a `src` folder in
  another package, a symbolic link in `src`, a manifest that is a symbolic link, and a package without source files or
  batches. `doctor`, `mutation` and each command at the workspace also stop for a member without a `package.blood`.
- `fix` in the folder of a workspace member now keeps each definition that is not `priv`, because another package can
  use it. Run `fix` with `--root` at the workspace to remove such a definition. `fix` also keeps it in a package that
  two workspaces have. When the patterns of such a package can select other files, `fix` does not edit the package. In
  all these packages, `fix` also keeps each suppression of the code that stays.
- In a workspace, `fix` now keeps a dependency on another member when the project does not have the code of that member.
  The same applies to a dependency with a `.Path` source. Before, it could remove a dependency whose namespace has
  another name. It also keeps such a dependency when two workspaces have the package. `fix` also adds no second
  `test_deps` field when the first one is in parentheses.
- A pattern in `unloaded` or `batches` can now start with the name of the folder of the package when no workspace has
  the package, as in Blood. Before, the analysis read other files than Blood, and `fix` could remove code in use.
- `fix` now keeps a definition with a `fallow-ignore-file` comment in it, because the other code of the file can need
  the comment. It removes both when the comment is stale and the run selects the rules of both.
- The analysis now tells of each symbolic link that Blood refuses, also a link without a target, a link to another file
  type, and a link that `unloaded` names. Before, `fix` could remove code that a member behind such a link uses.
- `lsp` now refuses a project folder that is not text, for example `"rootUri": 42`. Before, it analyzed the current
  folder.
- An explicit member of a workspace in a hidden folder, for example `.lib`, and a hidden `src` folder are now part of
  the project. Before, `fix` could propose to delete code that only they use. A symbolic link in such a path stops the
  run.
- `security` now also reads `caps: [Fs]` and an `ffi` value in parentheses or in `.Some { value: .. }`.
- A project whose manifest leaves out all its files no longer gives exit code 2.
- A manifest now also works with parentheses around a value or a name before `{`, for example `entry: ("app.main")` or
  `(Dep) { name: "lib" }`.
- A pattern such as `r#"""a.blood"#` now keeps its quotes. A block string in a manifest keeps the indentation that its
  last line does not have, as in Blood.
- In the folder of a workspace member, the patterns of `unloaded` and `batches` now start at the workspace, as in Blood.
  A file with a name that is not UTF-8 text gives no `parse-error` when it is in no batch, because Blood does not load
  it.
- A command with `--baseline` now also gives a message on stderr for a file that is not UTF-8 text when the baseline has
  that finding.
- `doctor` now gives an error for a source file that is not UTF-8 text when Blood loads it, also in another member of
  the workspace. Before, the project was `ok`. It also finds the `blood-fallow` command in a CI file that is not UTF-8
  text.

### Performance

- Most damaged code that repeats a short text, such as a quote or `let a: Vec<`, no longer takes a time that grows with
  the square of its size in the default checks. A file of 200 kB could take more than 15 seconds.
- `duplication --mode structural` is much faster for a string with many equal `${..}` parts: 0.1 seconds instead of 8
  seconds for a file of 19 kB.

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

