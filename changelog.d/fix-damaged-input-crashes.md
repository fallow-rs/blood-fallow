### Fixed

- `security` no longer stops with exit code 101 on a string with a damaged escape or a missing quote next to a character
  that is not ASCII, for example in a file that is not UTF-8 text.
- `duplication --near` no longer stops with exit code 101 on a file that ends with `r#`. An `r#` without a name gives a
  `parse-error`, as in Blood.
