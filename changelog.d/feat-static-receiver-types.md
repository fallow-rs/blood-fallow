### Added

- `dead-code` finds more dead and test-only methods without `--type-aware`. A call now counts only for the type of its
  value in more forms: the result of a generic function, the parameters of a closure, most functions and types of `std`,
  the items of a list, the error in a `catch`, the last value of a block, and a name from `is .Some(x)` in the rest of an
  `&&`.
