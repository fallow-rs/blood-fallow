# Contributing to blood-fallow

## Build and test

```bash
blood check
blood test
blood build --release -o blood-fallow
```

`ci/install-blood.sh` holds the Blood version that CI uses, and `ci/blood-sha256.txt` its checksums. Change both files together.
Then write the types of `std` again with `node scripts/std-shapes.mjs <toolchain>/share/skill/std.sig <version> > src/standard.blood`.

Add a test for each change that a user can see. Put it in the `src/*_tests.blood` file of the module. The tests in `tests/report.test.mjs` run the release binary.

## Quality gates

Run `hk install` once per clone to enable the Git hooks, and `npm ci` to install commitlint, oxlint and oxfmt. `mise.toml` pins the version of each other tool.

| Gate | Command | Hook | CI |
| --- | --- | --- | --- |
| Compile | `blood check` | pre-commit | `ci.yml` |
| Lints | `blood lint` | pre-push | `ci.yml` |
| Tests | `blood test` | none | `ci.yml`, Linux and macOS |
| Release build, report tests and self-check | `bash ci/build-release.sh <platform>` | none | `ci.yml`, Linux and macOS |
| Performance | `node scripts/ledger.mjs check --bin <binary>` | none | `ci.yml`, macOS |
| Ledger and summary | `node scripts/ledger.mjs check --base origin/main` | none | `ci.yml` |
| Corpus regression | `measure --out` and `compare` in `docs/ledger.md` | none | `ledger.yml`, weekly and on each release commit |
| Sanitizers | `blood test --asan`, `--tsan` and `--ubsan` | none | `ci.yml`, Linux |
| Typos | `typos` | pre-commit | `ci.yml` |
| Hidden Unicode | `python3 scripts/scan-hidden-unicode.py --mode committed` and `--mode agent` | pre-commit | `ci.yml` |
| Agent adapters | `npm run check:agent-adapters` | pre-commit | `ci.yml` |
| Conflict markers | `sh scripts/check-conflict-markers.sh` | pre-commit | `ci.yml` |
| Comment quality | `node scripts/check-comment-quality.mjs --all` | pre-commit | `ci.yml` |
| JS lint and format | `npm run lint:js` and `npm run fmt:js:check` | pre-commit | `ci.yml` |
| Script tests | `npm run test:scripts` | none | `ci.yml` |
| Changelog fragments | `node scripts/changelog-fragments.mjs check --base origin/main` | pre-commit | `ci.yml` |
| Workflow security | `uvx zizmor@1.26.1 --config .github/zizmor.yml --min-confidence medium .github/ action.yml` | none | `ci.yml` |
| GitHub Action and GitLab template | `bash tests/integrations.sh` and `shellcheck action/*.sh ci/*.sh tests/*.sh` | none | `integrations.yml` |
| Static analysis | CodeQL, for the scripts and the workflows | none | `codeql.yml` |
| Supply chain | OpenSSF Scorecard | none | `scorecard.yml`, main and weekly |
| Commit messages | `commitlint` | commit-msg | `commitlint.yml` |
| DCO sign-off | `node .github/scripts/check-dco.mjs` | commit-msg | `commitlint.yml` |
| AI attribution | `node .github/scripts/check-commit-attribution.mjs` | commit-msg | `commitlint.yml` |

Run `actionlint` by hand after a change to a workflow.

These fallow gates do not apply:

- Line coverage: `blood test` has no coverage output.
- CodeQL for the source: CodeQL does not support Blood.
- An SBOM in the release: the package has no dependencies. Add one with the first dependency.

`scripts/check-comment-quality.mjs`, the hidden Unicode scan, the conflict marker check and the release scripts come from fallow and cargo-fallow. Take a general fix there too.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit subjects and pull request titles, with at most 100 characters.
- Sign off each commit with `git commit -s`. The sign-off certifies the [Developer Certificate of Origin](https://developercertificate.org/).
- Add a fragment to `changelog.d/` for a change that a user can see. `changelog.d/README.md` has the format.

`docs/release-procedure.md` describes a release.
