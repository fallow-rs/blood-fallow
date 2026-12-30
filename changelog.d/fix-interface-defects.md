### Changed

- An unknown setting in `blood-fallow.json` stops the run with exit code 2. Before, a setting with a spelling
  error had no effect and gave no message. The key `$schema` is permitted.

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
