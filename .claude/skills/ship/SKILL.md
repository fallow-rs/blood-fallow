---
name: ship
description: Land completed blood-fallow work after review, run pre-push parity, wait for green PR and merged-commit CI, and leave repositories clean. Use when asked to ship, merge, or move approved work to main.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Ship

1. Check for a competing open pull request with
   `gh pr list --state open --search "<key terms>"`. Do not merge a duplicate
   over an earlier contributor pull request.
2. Confirm that `git status` and the diff against `origin/main` match the
   reviewed scope. Confirm that every comment, doc, commit message, and pull
   request body is written for a reader without session context and contains no
   em-dashes or AI attribution.
3. Commit with `git commit -S -s` using a conventional subject at most 100
   characters. Never add AI attribution or AI `Co-Authored-By` trailers.
4. Rebase onto `origin/main` if `main` moved and created a conflict or touched
   generated adapters, then re-run affected checks.
5. Mirror the `hk.pkl` pre-commit, commit-msg, and pre-push checks when hooks
   did not run.
6. Push the branch with plain `git push` (never `--signed`). Open a ready pull
   request with a conventional title, behavior before and after, blast radius,
   and exact verification evidence.
7. Wait for all required CI checks (`CI`, `Commit messages`,
   `Integration checks passed`) to finish green. Diagnose and fix each failure;
   stop and report `BLOCKED` after 3 failed pushes for the same failure or when
   a fix needs a redesign.
8. Squash-merge the pull request once all required checks are green:

   ```bash
   gh pr merge <number> --squash --match-head-commit <reviewed sha> --subject "<type>: <summary> (#<number>)"
   ```

   For a release pull request, omit `(#<number>)` and follow
   `docs/release-procedure.md` (`--subject "chore: release vX.Y.Z"`).
9. Wait for CI on the merged `main` commit (`gh run list --commit <merge sha>`)
   to complete and pass. Armed auto-merge is not done.
10. Return touched checkouts to a clean state. Keep `.plans/<task>.md` until
    `sweep` finishes.
11. Run `sweep` as the final step of the objective.
12. Start the final report with one status line: `DONE`,
    `BLOCKED: <owner>: <next action>`, or `RUNNING: <what>, expected <time>`.
    Include the pull request URL, the merge commit SHA, and any skipped step
    with its reason.
