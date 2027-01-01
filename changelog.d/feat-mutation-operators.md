### Added

- `blood-fallow mutation` now includes five new default mutation operators:
  `arithmetic-operator`, `logical-operator`, `unary-operator`, `range-boundary`,
  and `return-value`, plus the `identity-operand` skip reason for equivalent
  right-hand arithmetic identities.
- `blood-fallow mutation` and the `mutation` MCP tool now accept `--operators`
  and `--exclude-operators` (`operators` and `exclude_operators` in MCP) to
  filter operators by name or group (`default`, `opt-in`, `all`).
- `blood-fallow schema` now publishes `mutation_operators` with name, tier, and
  summary metadata for each mutation operator.

### Fixed

- `blood-fallow mutation` now ignores `is` pattern bindings inside closures
  when checking whether an outer `if`, `while`, or logical condition binds a
  name.
