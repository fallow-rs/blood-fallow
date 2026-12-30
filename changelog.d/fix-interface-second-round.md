### Changed

- `--only-rules` and `--only-analyses` without a name stop with exit code 2. Before, `--only-rules ""` checked nothing
  and passed, for example with an empty CI variable.
- A folder without read permission no longer stops the analysis. The other files get their checks, and the folder
  gives a `parse-error` finding, so the gate fails. `mutation` stops, and `fix` plans no edits.
- `explain` refuses options that have no effect on it, and formats other than `human` and `json`.

### Fixed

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
