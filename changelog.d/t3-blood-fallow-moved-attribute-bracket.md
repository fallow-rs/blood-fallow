### Fixed

- An attribute whose `)` comes after a definition, for example after a `pub fn`, gives a `parse-error`. This also
  applies at the end of a file and to an attribute in an `impl`. Before, `fix` could delete code that the hidden
  definition uses.
