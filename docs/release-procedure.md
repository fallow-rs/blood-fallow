# Release procedure

The owner starts a release by hand on `main`. The tag comes last: the workflow builds and attests the binaries while the tag is still absent. Then the owner creates the signed tag and the GitHub release on the release commit. The procedure is the same as in cargo-fallow, without a package registry.

## What the release workflow does

`.github/workflows/release.yml` has two inputs. `version` is the version to release, for example `0.2.0`. `dry-run` is true by default.

1. `plan` stops a release when one of these is true. A dry run gives warnings for the first two groups and skips the last one.
   - The ref is not `main`, HEAD is not `origin/main`, the subject of HEAD is not exactly `chore: release vX.Y.Z`, the version is not the `package.blood` version, or the tag exists.
   - `CHANGELOG.md` has no valid `## [X.Y.Z] - YYYY-MM-DD` section, `[Unreleased]` is not empty, or `changelog.d/` has a fragment.
   - `CI`, `CodeQL`, `Commitlint`, `Integrations`, `Ledger` or `Scorecard` has no successful run on the release commit.
2. `build` runs `ci/build-release.sh` on Linux x86_64, Linux arm64 and macOS arm64. The script runs the tests and lints, builds the binary and checks its version and reports.
3. `attest` writes a build provenance attestation for each binary, in the `release` environment.
4. `release-assets` stores the binaries, their `.sha256` files and `SHA256SUMS` as one artifact.
5. `release-ready` ("Release ready for signed tag") checks that the tag is still absent.

Steps 3 to 5 run only for a release. `.github/scripts/release-workflow.test.mjs` checks these rules.

After the publication, `release-published.yml` checks the title and the body. Repair a failure with `gh release edit`. It also runs the Action of the tag with the published binary on each platform. When that job fails, the assets cannot change, so release a new version.

## Prepare the release commit

Merge nothing else to `main` from the merge of the release commit until the tag push. The Dependabot automation stops by itself in that time.

1. Make a branch from the newest `main`: `git switch -c chore/release-vX.Y.Z`.
2. Run `node scripts/changelog-fragments.mjs collect`.
3. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` and add an empty `## [Unreleased]` section above it.
4. Set the version in `package.blood` and in `VERSION` and `HEADER` in `src/report.blood`. The build fails when they are not equal.
5. Run `node scripts/verify-release-metadata.mjs --tag vX.Y.Z`.
6. Commit with the subject `chore: release vX.Y.Z` and open a pull request.
7. Merge it with the exact subject. The default subject adds ` (#N)`, and the `plan` job then stops:

   ```bash
   gh pr merge <N> --squash --match-head-commit <head SHA> --subject "chore: release vX.Y.Z"
   ```

8. Wait for CI on the release commit. This command also starts the `Ledger` run:

   ```bash
   node scripts/verify-release-ci.mjs --sha <release commit SHA> --dispatch-missing
   ```

## Run the release

1. Run a dry run: `gh workflow run release.yml --ref main`.
2. Start the release: `gh workflow run release.yml --ref main -f version=X.Y.Z -f dry-run=false`.
3. Approve the `release` environment for the `attest` job.
4. Wait until `Release ready for signed tag` passes.

## Create the tag and the GitHub release

Write the release notes in a file outside the repository. Tell the user what changed. The notes contain no em dash and end with the compare URL, `https://github.com/fallow-rs/blood-fallow/compare/vP.Q.R...vX.Y.Z`. For the first release, use `https://github.com/fallow-rs/blood-fallow/commits/vX.Y.Z`.

Run this command from a clean checkout with your signing key. Add `--check-only` first to change nothing.

```bash
node scripts/publish-github-release.mjs --run <run ID> --version X.Y.Z \
  --title "vX.Y.Z: <summary>" --notes <file>
```

The script checks the run, the release commit, the notes, the checksums and the attestations. Then it pushes the signed tag and creates the GitHub release. If the release creation fails after the tag push, keep the tag and run `gh release create` again with the same values.

## Repository settings

- The `release` environment has the owner as required reviewer and admits only the branch `main`.
- A tag ruleset for `v*` lets only the owner create, update or delete a tag.
- A branch ruleset for `main` requires a pull request and the checks `CI`, `Commit messages` and `Integration checks passed`. Only squash merges are allowed.
- Immutable releases and private vulnerability reporting are on.
