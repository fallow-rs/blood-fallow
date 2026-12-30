### Changed

- `dead-code` reads the type of `x` in a call `x.close()` from the code, for example from a parameter, a field,
  a literal or the result of a function. The call then keeps only the `close` of that type alive, so
  `dead-code` finds more dead and test-only methods without `--type-aware`. When the code does not show the
  type, the call still keeps each `close` alive.

### Fixed

- `dead-code` no longer reports code of a workspace member `std` that another member uses without a dependency.
- `dead-code` no longer reports `test-only-dependency` for a package that has only tests.
- `dead-code` no longer reports a dependency as unused when its name has four or more parts, such as `a.b.c.d`.
- A definition with an incomplete name, such as `pub fn .total`, now has a `?` for the absent part in its
  label. The label was `app..` before.

### Performance

- `mutation --plan` skips the analysis that it does not need and no longer reads each file again for each
  mutant. The plan of a project with 1.2 million mutants takes about a fifth of the time and 40% less
  memory.
