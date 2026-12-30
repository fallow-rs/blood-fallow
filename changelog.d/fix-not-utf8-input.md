### Fixed

- `lsp` no longer stops with exit code 101 on a `textDocument/hover` request for the largest line number.
- `mcp` and `lsp` no longer stop with exit code 101 on a tool argument with the name `from,to`. `lsp` also refuses
  `arguments` that are not a list.
- An argument that is not UTF-8 text now gives exit code 2. Before, such a `--root` or `--config` could select a
  different project or file.
- `audit` no longer stops with exit code 2 when a manifest of the base version is not UTF-8 text. It now treats this as
  any other mistake in a manifest there. It also no longer reports an old finding as new when the file is not UTF-8 text
  in the base version.
- `mutation` now stops when a `workspace.blood` in a folder above the project is not UTF-8 text or has a mistake,
  because Blood refuses such a project. Before, it could test the project on its own and pass. It also stops when it
  cannot read a source file that gets no mutants.
- `mutation` now names on stderr each file and folder that the copy for the tests leaves out because its name is not
  UTF-8 text. It gives this message, and the message about a symbolic link, also with `--quiet`.
- `health` and `mutation` no longer give the Git history of a file with a name that is not UTF-8 text to another file.
- `health` now refuses an LCOV `DA` record with more than three fields.
- `watch` now sees a change to the set of files that it cannot read.
- `report` now refuses a saved report when its exit code does not agree with its gates, or when a health score is out of
  range.
- A rule that occurs twice in the configuration, and a field that occurs twice in a manifest, now give exit code 2.
  Before, the last one was used without a message.
- `doctor` now gives an error for a source file that is not UTF-8 text, because Blood refuses it. Before, the project
  was `ok`. It also finds the `blood-fallow` command in a CI file that is not UTF-8 text.
