---
name: panel-review
description: Review a blood-fallow design, plan, CLI surface, output contract, or workflow with representative end-user and domain-expert perspectives. Use before implementing a user-facing or design-heavy change.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Panel review

1. Read the controlling plan or specification first.
2. Build one evidence package from current `src/*.blood`, live CLI output, and
   relevant docs (`docs/editors.md`, `docs/ledger.md`, `docs/security.md`).
3. Select representative Blood developer and CI operator situations from
   `.agents/agents/user-panel.md` plus specialists for CLI output, JSON/SARIF
   contracts, LSP/MCP, or CI security as needed.
4. Ask reviewers for concrete blockers, concerns, follow-ups, and no-action
   decisions.
5. Verify load-bearing claims against source before accepting them.
6. Filter findings first. Drop style preferences and alternative designs unless
   the reviewer shows a concrete defect or cost. Trace call sites before
   accepting a bug claim. Put dropped findings under No action with one reason.
7. Synthesize consensus under:
   - Fix before change
   - Fix now
   - Follow-up
   - No action
8. Record approved decisions in the active `.plans/<task>.md`.

Do not expose private source text or internal review labels in public output.
Panel feedback is evidence, not authority over tested contracts.
