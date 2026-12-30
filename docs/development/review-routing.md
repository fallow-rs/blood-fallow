# Review routing

Apply the review lenses that match the changed paths. Each specialist agent
file under `.agents/agents/` is a checklist with its key files and blocking
defects. Read the matched lens files and apply them during `review`.

## Path routing

| Changed area | Primary review lens | Lens files |
|---|---|---|
| `src/*.blood` (lex, facts, scope, receiver, graph, analyses, fix, mutation, security, flags) | Blood correctness, panic/crash safety, precision/recall, limits, determinism | `.agents/agents/blood-reviewer.md`, `.agents/rules/blood-code-quality.md`, `.agents/rules/detection.md` |
| `src/cli.blood`, `src/options.blood`, `src/report.blood` (human), `src/health_view.blood`, `src/text.blood` | Human CLI output, hierarchy, pluralization, escaping, empty states, exit codes | `.agents/agents/cli-output-reviewer.md` |
| `src/finding.blood`, `src/report.blood` (JSON), `src/report_formats.blood`, `src/report_saved.blood`, `src/schema.blood`, `tests/report.test.mjs` | Protocol v1 JSON stability, actions arrays, SARIF, CodeClimate, replay parity | `.agents/agents/json-output-reviewer.md`, `.agents/rules/testing.md` |
| `src/lsp.blood`, `src/rpc.blood`, `src/tools.blood`, `docs/editors.md` | LSP protocol compliance, diagnostics, hover, URI handling, error tolerance | `.agents/agents/lsp-reviewer.md`, `.agents/rules/lsp-server.md` |
| `src/mcp.blood`, `src/rpc.blood`, `src/tools.blood`, `docs/editors.md` | MCP protocol versions, batching rules, read-only annotations, structured errors | `.agents/agents/mcp-reviewer.md`, `.agents/rules/mcp-server.md` |
| `action.yml`, `action/`, `ci/`, `tests/integrations.sh`, `tests/gitlab-script.sh` | Shell quoting, checksum/provenance verification, path prefixing, CodeClimate output | `.agents/agents/ci-integration-reviewer.md`, `.agents/rules/scripts-and-ci.md` |
| `scripts/`, `.github/`, `hk.pkl`, `package.json`, `commitlint.config.mjs` | Hook parity, workflow security (`zizmor`), gate `needs` coverage, attribution guard | `.agents/rules/scripts-and-ci.md`, [Quality gates](quality-gates.md) |
| Release metadata, `docs/release-procedure.md`, `.github/workflows/release*.yml` | Version parity, tag-last invariants, provenance attestations, immutability | [Release procedure](../release-procedure.md) |
| `AGENTS.md`, `CLAUDE.md`, `docs/`, `.agents/`, `.claude/`, `.codex/` | Canonical ownership, fresh-clone contract, adapter parity, hidden Unicode | [AI tooling](ai-tooling.md) |

Use [the repository map](repo-map.md) to locate producers and every downstream
consumer before judging a change.

## Review priorities

1. Correctness, crash safety on hostile or truncated input, and false-positive
   or false-negative risk.
2. Public CLI, JSON protocol v1, SARIF, CodeClimate, LSP, and MCP contract
   stability.
3. Shell, token, path-traversal, symlink, and workflow security boundaries.
4. Determinism and cross-platform behavior (Linux x86_64, Linux arm64, macOS
   arm64).
5. Performance and memory limits on the pinned Blood corpus.
6. Documentation, changelog fragment, and generated adapter parity.

## Independent review

When a change alters runtime behavior, a public contract, a security guard, or
CI/hook enforcement, run one independent review with a model from another model
family than the builder. Give the reviewer the diff and primary source files,
not your conclusions. Reproduce or verify every finding against source before
accepting or dismissing it.

## Findings

Mark each accepted finding as `BLOCK` or not a block. A `BLOCK` stops the
merge. Report findings first, with file paths and line numbers. Verification
output is evidence only when the command actually covers the claimed behavior.
