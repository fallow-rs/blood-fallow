### Fixed

- A file with thousands of strings or brackets in each other no longer stops the run with a stack overflow. More than 128
  strings or 256 brackets in each other give a `parse-error`. Blood refuses such code too.

### Performance

- The analysis of a file that repeats a short text many times, such as a quote or `let a=`, no longer takes a time that
  grows with the square of the file size. A file of 200 kB could take more than 15 seconds.
