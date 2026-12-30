### Changed

- With `--only-analyses` and `--skip-analyses`, the run refuses an option that only other analyses use, for example
  `--only-analyses architecture --coverage x`. The message names the missing analysis. Before, the option had no effect.
- `health` refuses `--sort`, `--since`, `--min-commits` and `--top` when no selected section uses them.
- The shell hook of `setup hooks` exits 1 with a message when it cannot read its event. Before, it did no check and gave
  no message. Exit code 1 does not block the command.
- A mistake in `package.blood` or `workspace.blood` stops the run and names the line. Before, the run went on with the
  part of the manifest before the mistake.

### Fixed

- A string without an end or a bracket without a partner no longer gives wrong `dead-public`, `dead-private`,
  `test-only`, `unused-file` and dependency findings about code that the hidden part of the file can use.
- A bracket that is missing in one definition and too much in a later one gives a `parse-error`.
- `trace`, `inspect`, `flags` and `fix` tell about a file with a mistake.
- A byte that is not UTF-8 text in a comment or a string gives a `parse-error`.
- The definition after a `/* */` comment is in the report.
- The shell hook reads an event that starts with a byte order mark or is larger than 1 MiB.
- Source files with a drop of blood as the extension (`main.🩸`) are a part of the project.
- `**/` in `unloaded` and `batches` also matches no folder, and `members` accepts `*` and `**`, as in Blood.
- Another workspace in a folder is not a part of the project.
- `main` in a namespace with a capital letter, such as `App.Core`, is the main function of the program.
