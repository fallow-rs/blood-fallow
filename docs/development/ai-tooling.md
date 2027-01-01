# AI tooling

`blood-fallow` supports multiple agent hosts through one canonical, tracked
knowledge model with zero sibling-checkout dependencies.

## Canonical layers

- `AGENTS.md`: compact host-neutral router consumed by Codex, OpenCode, Gemini
  CLI, Antigravity, GitHub Copilot, and other Agent Skills hosts.
- `CLAUDE.md`: thin Claude adapter referencing `@AGENTS.md` and `@docs/README.md`.
- `docs/`: durable, host-neutral product, quality, release, and development
  documentation.
- `skills/blood-fallow/`: canonical end-user `blood-fallow` skill and reference
  files with schema-generated Markdown tables.
- `.agents/skills/<name>/SKILL.md`: canonical maintainer workflows plus the
  generated mirror of `skills/<name>/`, consumed directly by Codex and other
  Agent Skills hosts.
- `.agents/agents/<name>.md`: canonical reviewer agent definitions.
- `.agents/rules/`: shared subsystem rules referenced by skills and review
  routing.
- `.claude/skills/<name>/SKILL.md`: generated Claude skill adapters.
- `.claude/agents/<name>.md`: generated Claude reviewer agent adapters.
- `.codex/agents/<name>.toml`: generated Codex custom reviewer agents.
- `.claude/rules/`: short path-scoped rules loaded by Claude when editing
  matching paths.
- `.claude/settings.json` and `.claude/hooks/`: Claude project settings
  (attribution disabled) and hooks (Bash guard, comment quality, hidden Unicode).

Codex and other Agent Skills hosts read `.agents/skills/` directly. Generated
adapters exist only where a host does not discover `.agents/` directly:
`.claude/skills/`, `.claude/agents/`, and `.codex/agents/*.toml`. Codex custom
agents declare `name`, `description`, and `developer_instructions`; Claude
`tools` and `model` frontmatter keys have no Codex equivalent and are omitted
in TOML output. There is no `.codex/skills/` tree.

## Adapter contract

Run:

```bash
npm run generate:agent-adapters
npm run check:agent-adapters
```

`scripts/generate-agent-adapters.mjs` mirrors `skills/<name>/**` into
`.agents/skills/<name>/**` (with a generated marker), then generates
`.claude/skills/`, `.claude/agents/`, and `.codex/agents/` with byte-stable
generated markers.

Edit only `skills/<name>/` for end-user skills, or `.agents/skills/` and
`.agents/agents/` for maintainer workflows and reviewer agents. Run
`npm run generate:agent-docs` after CLI, schema, rule, or MCP catalog changes,
then run `npm run generate:agent-adapters` and commit the updated sources and
generated copies together. If your global `.gitignore` ignores `.claude/`,
stage new files with `git add -f .claude` and verify with
`git ls-files .agents/skills .claude .codex`. Both `hk.pkl` (`pre-commit`) and
`.github/workflows/ci.yml` run `npm run check:agent-adapters` and reject drift.

## Schema-driven docs and contract gates

Run against a local release build (`./blood-fallow`):

```bash
npm run generate:agent-docs
npm run check:agent-docs
npm run check:contract-surfaces
npm run skill-eval
```

- `scripts/generate-agent-docs.mjs` populates the `<!-- generated:<id>:start -->`
  tables in `skills/blood-fallow/**` and `docs/editors.md` from live
  `blood-fallow schema` output.
- `scripts/check-contract-surfaces.mjs` verifies lockstep parity across
  `--help`, `schema`, live MCP `tools/list` and `resources/list` /
  `resources/templates/list`, MCP safety invariants, skill/README/`init --guide`
  command and flag references, CI/hook gate wiring, and optional `server.json`.
- `scripts/skill-eval.mjs` runs offline CLI and MCP behavioral verification
  cases and negative controls against the compiled binary.

For generated files whose canonical source has been removed:

- tracked stale adapters are reported by `--check` and removed by generate mode;
- untracked files are left untouched and reported as skipped so local host
  installations are never deleted.

Do not hand-edit generated adapters.

## Fresh-clone contract

A fresh clone of `blood-fallow` must be 100% self-contained. It must provide:

- both root routers (`AGENTS.md`, `CLAUDE.md`),
- every indexed document under `docs/`,
- canonical `.agents/` skills, reviewer agents, and rules,
- generated `.claude/` and `.codex/` adapters matching `.agents/`,
- `.claude/settings.json`, `.claude/hooks/`, and `.claude/rules/`,
- non-mutating verification commands (`npm run check:agent-adapters`,
  `npm run verify:fast`).

Agent discovery must never rely on sibling checkouts, private symlinks,
machine-local paths, or ignored directories.

## Hidden-Unicode scanning

`scripts/scan-hidden-unicode.py` supports two modes:

- `--mode committed` (with optional `--staged`): scans tracked or staged text
  files in pre-commit hooks and CI for zero-width and bidirectional-override
  code points.
- `--mode agent`: scans `AGENTS.md`, `CLAUDE.md`, `.agents/**`, `.claude/**`,
  `.codex/**`, `.cursorrules`, `.cursor/**`, and `**/*.mcp.json` (including
  untracked or gitignored files). Hidden code points fail with exit code 1.
  Shell-execution keyword patterns on untracked agent files emit advisory
  warnings (exit 0). Claude's `SessionStart` hook and CI both run this mode.

## Context discipline

Start with [the task context map](task-context-map.md). Read only the
references and skills required for the active task. When stable knowledge
emerges from a workflow, promote it into `docs/` and link it from
`docs/development/task-context-map.md`. Keep temporary plans and scratch logs
in the gitignored `.plans/` folder.
