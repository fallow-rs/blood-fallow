# Task context map

Read the rows in order for the task at hand. Skip the listed surfaces unless
the change reaches them. For a large reference, search for the section that the
task needs. Do not read the whole file.

| Task | Read in order | Skip by default |
|---|---|---|
| Understand the codebase | [Repository map](repo-map.md), [Quality gates](quality-gates.md) | Release and integration docs |
| Implement a feature or fix | Matching `.agents/skills` workflow, [Repository map](repo-map.md), [Quality gates](quality-gates.md) | Unchanged output and integration lenses |
| Change lexing, scoping, graph, or detection | [Repository map](repo-map.md), `.agents/rules/detection.md`, `.agents/rules/blood-code-quality.md`, [Quality ledger](../ledger.md), [Review routing](review-routing.md) | LSP, MCP, and CI action scripts unless output changes |
| Change health, duplication, security, flags, or mutation | [Repository map](repo-map.md), `.agents/rules/blood-code-quality.md`, [Security](../security.md) when security changes, [Review routing](review-routing.md) | Unrelated analyzers and release docs |
| Change human CLI output or options | [Repository map](repo-map.md), `.agents/agents/cli-output-reviewer.md`, [Review routing](review-routing.md) | LSP, MCP, and CI scripts unless shared |
| Change JSON, SARIF, CodeClimate, or saved-report replay | [Repository map](repo-map.md), `.agents/agents/json-output-reviewer.md`, `tests/report.test.mjs`, [Review routing](review-routing.md) | Human CLI styling unless shared |
| Change LSP or MCP server | [Repository map](repo-map.md), [Editors](../editors.md), `.agents/rules/lsp-server.md` or `.agents/rules/mcp-server.md`, [Review routing](review-routing.md) | Unrelated analyzers |
| Change GitHub Action or GitLab CI template | `action.yml`, `action/`, `ci/`, `tests/integrations.sh`, `.agents/agents/ci-integration-reviewer.md`, [Review routing](review-routing.md) | Blood analyzers and editor servers |
| Change hooks, scripts, or GitHub Actions workflows | [Quality gates](quality-gates.md), `.agents/rules/scripts-and-ci.md`, `hk.pkl`, `.github/workflows/` | Blood analyzer internals |
| Change docs, skills, reviewer agents, or adapters | [AI tooling](ai-tooling.md), `.agents/README.md`, [Quality gates](quality-gates.md) | Blood analyzer internals |
| Investigate a false positive or false negative | `.agents/skills/debug-false-positive/SKILL.md`, [Repository map](repo-map.md), [Quality ledger](../ledger.md) | Release and CI integration docs |
| Prepare a release | [Release procedure](../release-procedure.md), `.agents/skills/blood-fallow-release/SKILL.md`, [Quality gates](quality-gates.md) | Unchanged analyzer internals |
| Prepare a commit or push | [Quality gates](quality-gates.md), active workflow skill | Unrelated reference docs |
| Review a cross-surface change | [Review routing](review-routing.md), [Quality gates](quality-gates.md), affected specialist reviewer agents | Unaffected specialist lenses |

Use `./blood-fallow --help` and `./blood-fallow schema` for live CLI flags and
schema details. Do not copy full flag or rule catalogues into root routers.
