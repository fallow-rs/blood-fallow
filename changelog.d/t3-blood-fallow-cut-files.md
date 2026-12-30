### Fixed

- A source file that ends with `@` no longer stops the run with exit code 101.

### Performance

- A project with many large files needs less memory. The run reads at most 4 MiB
  of source text at the same time, or one larger file.
