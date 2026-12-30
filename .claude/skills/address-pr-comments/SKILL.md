---
name: address-pr-comments
description: Triage and address GitHub pull request review feedback for blood-fallow, then implement agreed fixes. Use when inspecting PR comments, requested changes, or unresolved review threads.
---
<!-- Generated from .agents/skills. Do not edit. -->

# Address pull request comments

Use GitHub review metadata together with the local checkout.

1. Fetch pull request metadata and review comments. Confirm the local branch is
   at the pull request head SHA.
2. Verify every comment against source code at the head SHA before changing
   code. Trace call sites for any crash, bypass, or correctness claim.
3. Sort each comment into one group:
   - Act on: verified defect or contract violation. Only these change code.
   - Consider: valid suggestion with scope or design cost. Ask the maintainer.
   - Noted: true observation, no code change needed now.
   - Dismissed: incorrect, preference only, or missing context. Give one
     concrete reason.
4. Implement the Act on fixes one item at a time.
5. Run relevant validation (`npm run verify:fast`, `npm run test:scripts`,
   `blood test`, `tests/report.test.mjs`, or workflow checks as applicable).
6. Draft one concise reply per review thread for the maintainer to approve.
   Never post replies or resolve threads without approval.
7. Summarize each group and the reason for every Dismissed comment.

Follow `AGENTS.md`: signed DCO commits (`git commit -S -s`), no AI attribution,
no em-dashes.
