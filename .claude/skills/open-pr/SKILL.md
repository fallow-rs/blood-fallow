---
name: open-pr
description: Prepare local blood-fallow changes for review with a signed conventional commit, push, and ready pull request. Use when publishing work or opening a PR.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Open a pull request

`blood-fallow` pull requests are ready for review. Open a draft only when the
maintainer explicitly asks for a draft.

1. Review `git status` and the full diff to confirm scope.
2. Run the smallest relevant validation for the touched area, including
   `npm run check:agent-adapters` when `.agents/` changed. Record any skipped
   check with its reason.
3. Use a branch name with a conventional prefix (`feat/<slug>`, `fix/<slug>`,
   `refactor/<slug>`, `perf/<slug>`, `docs/<slug>`, `chore/<slug>`,
   `test/<slug>`, `ci/<slug>`).
4. Commit with `git commit -S -s` (GPG signature plus DCO sign-off) and a
   conventional subject at most 100 characters. Add no AI attribution or AI
   `Co-Authored-By` trailers.
5. Push the branch with `git push -u origin <branch>`.
6. Write a concise pull request body covering:
   - closing keyword (`Closes #N` or `N/A`),
   - behavior before and after,
   - door (one-way or two-way) and blast radius,
   - test plan with measured verification results and any skipped checks.
   Write for a reader without session context and use no em-dashes or AI
   attribution.
7. Open a ready pull request with a conventional title. If you later edit the
   title, let the `edited` event trigger a new `Commit messages` run rather than
   rerunning the stale check.
