# Development documentation

Start with the smallest route that matches the task:

- [Task context map](task-context-map.md) for ordered reads and explicit skips.
- [Repository map](repo-map.md) for Blood module and pipeline ownership.
- [Quality gates](quality-gates.md) before validation, review, commit, or push.
- [Review routing](review-routing.md) when a change crosses analysis, output,
  or integration surfaces.
- [AI tooling](ai-tooling.md) when changing agent instructions, skills, agents,
  hooks, or adapters.
- [Agent template](../../.agents/agents/_template.md) when adding a new
  repository-tracked specialist reviewer agent.
- [Release procedure](../release-procedure.md) for maintainer publication steps.
- [Quality ledger](../ledger.md) when a rule change affects precision, recall,
  or performance measurements.

These references are tool-neutral and tracked. Codex, Claude, and other agent
hosts must route to the same files rather than maintaining separate factual
copies.
