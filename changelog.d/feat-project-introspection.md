### Added

- Add `blood-fallow project info [--files] [--entry-points] [--boundaries]` to report project packages, file count, entry points, and optional file, entry-point, or boundary listings in human and JSON (`project-info`) formats.
- Add `blood-fallow project boundaries` to report configured namespace boundary rules and project namespaces with file counts (`list-boundaries`).
- Add `blood-fallow project suppressions [--file PATH]... [--changed-since REF]` to list `fallow-ignore` suppression comments with extracted reasons, rule validity, staleness status, and kind totals (`suppression-inventory`).
