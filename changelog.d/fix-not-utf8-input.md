### Fixed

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
  the comment. It removes both when the comment is stale and the run selects `stale-suppression`.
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
