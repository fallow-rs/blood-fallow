---
name: sweep
description: Audit the current blood-fallow session for missed work, incomplete verification, stale docs or adapters, and cleanup before completion. Use as the final step of every blood-fallow objective.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Sweep

Run this audit at the end of every objective without waiting for a prompt.

1. Re-read the full request, the active plan file (when present), the diff, and
   the live pull request state.
2. Map every requirement to concrete command or test evidence.
3. Check for missed consumers, CLI formats, `report --from` replay parity,
   LSP/MCP schemas, CI scripts, `hk.pkl`, docs, and generated adapters
   (`npm run check:agent-adapters`).
4. Re-run any stale or incomplete check.
5. Fix each in-scope omission now. After a merge, open a follow-up pull request
   and send it through `review` and `ship`. For separate needed work that does
   not belong in the current change, open a GitHub issue in
   `fallow-rs/blood-fallow` (or draft one in the report for external repos) and
   link it. Drop speculative ideas and minor nits.
6. Verify each pull request of the objective is merged and its merged-commit CI
   on `main` is complete and green via `gh pr view` and `gh run list --commit`.
7. Verify branches, worktrees, and generated files are clean. When status is
   `DONE` and no open items remain, delete `.plans/<task>.md` and
   `.plans/<task>/`. Keep them when status is `BLOCKED` or `RUNNING`.
8. Check whether any lesson from the session should become a durable lint,
   test, script, hook, or doc update. Store lessons in the strongest form: code
   check first, prose last.
