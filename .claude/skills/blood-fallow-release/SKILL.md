---
name: blood-fallow-release
description: Prepare and execute a blood-fallow release including changelog collection, version parity, workflow dispatch, signed tag, and GitHub Release publication. Use when releasing a new version of blood-fallow.
---
<!-- Generated from .agents/skills. Do not edit. -->

# blood-fallow release

`docs/release-procedure.md` and `.github/workflows/release.yml` are canonical.
When this skill disagrees with them, follow `docs/release-procedure.md` and
update this skill.

## Rules

- Sign every commit (`git commit -S -s`) and tag (`git tag -s`). Add no AI
  attribution and no em-dashes.
- Tag comes last: `.github/workflows/release.yml` builds, attests, and stages
  binaries while the `vX.Y.Z` tag is still absent.
- Merge nothing else to `main` between merging the release commit and pushing
  the signed tag.
- Never move or force-push a version tag. Repair a published issue with a new
  patch release.

## Steps

1. Pre-flight on clean `origin/main`:
   - Confirm the target `vX.Y.Z` tag does not exist on origin.
   - Confirm `CI`, `Commit messages`, and `Integration checks passed` are green
     on `main`.
2. Prepare the release branch:
   - `git switch -c chore/release-vX.Y.Z`
   - Run `node scripts/changelog-fragments.mjs collect`.
   - In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD`
     and add an empty `## [Unreleased]` section above it.
   - Update the version in `package.blood` and in `VERSION` and `HEADER` in
     `src/report.blood`.
   - Update release tag examples in `README.md` if applicable.
   - Run `node scripts/verify-release-metadata.mjs --tag vX.Y.Z`.
3. Commit, verify, and merge without a tag:
   - Commit with exact subject `chore: release vX.Y.Z` (`git commit -S -s`).
   - Run `npm run verify:full` after committing so `changelog-fragments.mjs`
     recognizes the release commit subject.
   - Open a pull request and wait for all required checks.
   - Squash-merge with the exact subject (no `(#N)` suffix):
     ```bash
     gh pr merge <N> --squash --match-head-commit <head SHA> --subject "chore: release vX.Y.Z"
     ```
   - Capture the merged commit SHA on `main`.
4. Verify release commit CI (including `Ledger`):
   ```bash
   node scripts/verify-release-ci.mjs --sha <release commit SHA> --dispatch-missing
   ```
5. Dispatch the release workflow:
   - Dry run first: `gh workflow run release.yml --ref main`
   - Release run: `gh workflow run release.yml --ref main -f version=X.Y.Z -f dry-run=false`
   - Wait for maintainer approval of the `release` environment (`attest` job).
   - Wait for `Release ready for signed tag` to pass.
6. Publish the signed tag and GitHub Release:
   - Write user-facing release notes in a file outside the repository (no
     em-dashes, ending with the compare URL).
   - Preview first with `--check-only`, then publish from a clean checkout:
     ```bash
     node scripts/publish-github-release.mjs --run <run ID> --version X.Y.Z \
       --title "vX.Y.Z: <summary>" --notes <file>
     ```
7. Verify `release-published.yml` finishes green on the new tag and report the
   release URL and tag SHA.
