### Fixed

- `lsp` no longer stops with exit code 101 on a `textDocument/hover` request for the largest line number.
- `audit` no longer stops with exit code 2 when a manifest of the base version is not UTF-8 text. It now treats this as
  any other mistake in a manifest there. It also no longer reports an old finding as new when the file is not UTF-8 text
  in the base version.
- `mutation` no longer tests a member of a workspace on its own when `workspace.blood` is not UTF-8 text. It stops with
  the message of Blood, which refuses such a workspace. A message on stderr now names each file and folder that the copy
  for the tests leaves out because its name is not UTF-8 text.
- `doctor` now gives an error for a source file that is not UTF-8 text, because Blood refuses it. Before, the project
  was `ok`.
