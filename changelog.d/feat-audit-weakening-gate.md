### Added

- `blood-fallow audit` now supports `--fail-on-weakening[=KINDS]`,
  `--no-fail-on-weakening`, and `audit.failOnWeakening` in `blood-fallow.json`
  to gate changes that add suppressions, weaken tests, lower config thresholds
  or rule severities, or remove Blood CI checks.
