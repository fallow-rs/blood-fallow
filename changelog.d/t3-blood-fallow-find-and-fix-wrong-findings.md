### Fixed

- A local variable or a parameter no longer counts as a use of the function, constant or namespace with
  the same name. `dead-code` finds more dead and test-only code, `health` no longer counts such a name
  as a test, and `architecture` no longer takes it for a dependency between namespaces.
- `dead-code` no longer reports the `lit`, `val` and `finish` methods that the compiler calls for a string
  with a tag, such as `html"<b>$name</b>"`.
- `dead-code` no longer reports a `bench_` function without `pub`, or the code that only it uses.
- The cognitive complexity of a condition no longer depends on its line breaks. Two statements or
  arguments with `&&` or `||` now each count, and a list such as `[x for x in xs]` no longer adds nesting
  to the code after it.
- A function name that is not complete, such as `pub fn .total`, no longer stops the program.
