# Maintainer documentation

This is the entry point for durable knowledge in the `blood-fallow` repository.
Use the [task context map](development/task-context-map.md) to load only what a
task needs.

## Development foundations

- [Development documentation](development/README.md): routing for shared
  architecture and workflow references.
- [Task context map](development/task-context-map.md): ordered reads by task.
- [Repository map](development/repo-map.md): Blood modules, pipeline stages,
  and subsystem hotspots.
- [Quality gates](development/quality-gates.md): local verification, hook
  parity, CI workflows, and commit guards.
- [Review routing](development/review-routing.md): review lenses by changed
  path.
- [AI tooling](development/ai-tooling.md): canonical `.agents/` sources,
  generated `.claude/` and `.codex/` adapters, and the fresh-clone contract.

## Product, quality, and operations

- [Editors and coding tools](editors.md): `blood-fallow lsp` and
  `blood-fallow mcp` setup and protocol behavior.
- [Quality ledger](ledger.md): pinned Blood corpus, oracle matching, precision
  reviews, and performance checks.
- [Security candidates](security.md): `blood-fallow security` rules, filters,
  and measured precision.
- [Release procedure](release-procedure.md): tag-last release workflow,
  provenance attestations, and signed publication steps.

## Placement rule

Store stable facts, architecture, and operating procedures under `docs/`. Store
repeatable agent workflows under `.agents/skills/`. Keep `AGENTS.md` and
`CLAUDE.md` as compact routers. Workflow scratch state belongs in the ignored
`.plans/` directory and must not become a second documentation tree.
