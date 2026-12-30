### Changed

- With `--only-analyses` and `--skip-analyses`, the run refuses an option that only other analyses use, for example
  `--only-analyses architecture --coverage x`. The message names the missing analysis. Before, the option had no effect.
- `health` refuses `--sort`, `--since` and `--min-commits` when no selected section uses them.
- The shell hook of `setup hooks` exits 1 with a message when it cannot read its event. Before, it did no check and gave
  no message. Exit code 1 does not block the command.
- A mistake in `package.blood` or `workspace.blood` stops the run and names the line. Before, the run went on with the
  part of the manifest before the mistake.

### Fixed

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
