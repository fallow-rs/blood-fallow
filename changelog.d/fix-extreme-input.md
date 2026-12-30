### Fixed

- A file with thousands of strings or brackets in each other no longer stops the run with a stack overflow. More than 128
  strings or 256 brackets in each other give a `parse-error`. Blood refuses such code too.

### Changed

- A function that needs too many steps to read, for example with more than about 1,600 calls in one string, now has values
  of an unknown type. The results can then leave out findings, and a message on stderr names the function and its file.

### Performance

- Most damaged code that repeats a short text, such as a quote or `let a: Vec<`, no longer takes a time that grows with
  the square of its size in the default checks. A file of 200 kB could take more than 15 seconds.
- `duplication --mode structural` is much faster for a string with many equal `${..}` parts: 0.1 seconds instead of 8
  seconds for a file of 19 kB.
