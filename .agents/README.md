# Maintainer agent resources

`.agents/` is the client-neutral source of truth for `blood-fallow` repository
workflows, reviewer agents, and shared subsystem rules.

## Skills

Canonical maintainer workflows live at:

```text
.agents/skills/<skill-name>/SKILL.md
```

Codex and other Agent Skills hosts read this tree directly. Claude adapters
under `.claude/skills/` are generated from it:

```bash
npm run generate:agent-adapters
npm run check:agent-adapters
```

Never edit generated Claude skill copies. Do not rely on `.codex/skills/`,
sibling checkouts, or machine-local symlinks.

Every skill must:

- use matching lowercase kebab-case directory and frontmatter `name` values,
- include a single-line trigger-oriented `description` with no YAML hazards,
- keep procedural instructions concise,
- route stable architecture and reference knowledge into `docs/`,
- avoid private context and local absolute paths.

## Reviewer agents

Canonical reviewer agent definitions live at:

```text
.agents/agents/<agent-name>.md
```

The generator writes two adapters from each definition:

- a Claude agent at `.claude/agents/<agent-name>.md`,
- a Codex custom agent at `.codex/agents/<agent-name>.toml`.

Codex loads custom agents only from `.codex/agents/`. Run the generator after
any edit to `.agents/agents/`:

```bash
npm run generate:agent-adapters
npm run check:agent-adapters
```

Never edit generated Claude or Codex agent copies. `.agents/agents/_template.md`
is a starting point for new agents and is not emitted as an adapter.

## Shared rules

`.agents/rules/` holds short host-neutral subsystem rules referenced by skills
and `docs/development/review-routing.md`.

## Runtime-specific configuration

- `AGENTS.md` is the universal repository router.
- `CLAUDE.md` is the thin Claude adapter.
- `.claude/rules/` contains short path-scoped Claude rules.
- `.claude/settings.json` and `.claude/hooks/` hold Claude attribution settings
  and pre-tool, session-start, and stop hooks.
