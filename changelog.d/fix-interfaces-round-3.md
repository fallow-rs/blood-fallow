### Changed

- `trace`, `inspect`, `guard` and `duplication --trace` refuse each option that cannot change their answer, for example
  `trace --baseline` or `guard --max-crap`. Before, most of these options had no effect and gave no message.
- `lsp` refuses to start for a project folder on another host or with another URI than `file:`. Before, it silently used
  its current folder, which can be another project.
- A symbolic link to a source file or a folder, and a source name that is not UTF-8, give a `parse-error` finding,
  because Blood refuses such a project. Before, the report left them out without a message.
- An empty command, as in `blood-fallow "$COMMAND"` with an unset variable, stops with exit code 2. Before, it ran all
  analyses. An empty hook target, as in `setup hooks "$TARGET"`, no longer installs all hooks.

### Fixed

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
