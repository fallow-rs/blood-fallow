### Changed

- Each command refuses the options that cannot change its result, for example `architecture --coverage` or
  `audit --no-baseline`. The message names the option and the commands that use it. Before, many of these options had no
  effect and gave no message. The README has a table of the options and their commands.
- `schema --ci` stops with exit code 2, because `--ci` never had an effect on it.

### Fixed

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
