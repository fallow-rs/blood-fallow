### Changed

- `dead-code` finds more dead and test-only methods without `--type-aware`, because it reads the type of `x` in
  `x.close()` in more places: a `match`, a `provide`, `(try f()).ok()`, a range such as `xs[0..2]`, a closure
  `|x: File| { .. }`, `Self` in an `impl`, and the fields of a generic struct. A call on a trait, a service or a
  type parameter, such as `Shut.close(x)`, no longer keeps each function `close` alive. A field in `x.close < 3` or
  `match x.close { .. }` is no longer a call. When the code does not show the type, the call still keeps each
  `close` alive.
- `health` gives some functions a lower estimated coverage, and so a higher CRAP score. A function no longer counts as
  tested when a test only calls a method with the same name of another type. More functions can thus be at or above
  `--max-crap`.
- The message of `test-only` is now "no code outside tests uses function `x`", because a test can also reach a method by
  its name alone.

### Fixed

- A string with a tag in the code of another string, such as `"${html"<b>$name</b>"}"`, uses the methods `lit`, `val` and
  `finish`. `dead-code` no longer reports them.
- `if is(limit) { .. }` calls a function with the name `is`. `dead-code` no longer reports the constant `limit`.
- A name such as `r#match` is never read as a keyword.
