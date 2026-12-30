### Changed

- `dead-code` finds more dead and test-only methods without `--type-aware`, because it reads the type of `x` in
  `x.close()` in more places: a `match`, a `provide`, `(try f()).ok()`, a range such as `xs[0..2]`, a closure
  `|x: File| { .. }`, `Self` in an `impl`, and the fields of a generic struct. A call on a trait, a service or a
  type parameter, such as `Shut.close(x)`, no longer keeps each function `close` alive. A field in `x.close < 3` or
  `match x.close { .. }` is no longer a call. When the code does not show the type, the call still keeps each
  `close` alive.
