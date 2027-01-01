# Quality gates

Use this reference before validation, review, commit, or push. It aligns with
`CONTRIBUTING.md`, `hk.pkl`, `.github/workflows/ci.yml`,
`.github/workflows/commitlint.yml`, `.github/workflows/integrations.yml`, and
`.github/workflows/ledger.yml`.

## One-time local setup

```bash
mise install   # Optional: pinned Node.js, typos, zizmor, actionlint, hk, pkl
hk install     # Enable pre-commit, commit-msg, and pre-push Git hooks
npm ci --no-audit --no-fund --ignore-scripts
```

`ci/install-blood.sh` pins the Blood toolchain version that CI uses, and
`ci/blood-sha256.txt` holds its checksums. Change both files together when
updating Blood.

## Local resolution invariant

Every checkout runs the Node.js devDependencies it pins in `package.json` and
`package-lock.json` (`@commitlint/cli`, `@commitlint/config-conventional`,
`oxfmt`, `oxlint`). Because Node walks ancestor `node_modules` directories, a
worktree without its own `npm ci` could resolve an outer checkout's version.

`scripts/assert-local-resolution.mjs` prevents that escape in `npm run lint:js`,
`npm run fmt:js`, `npm run fmt:js:check`, and `scripts/verify-repo.mjs`. When
it fails, run `npm ci --no-audit --no-fund --ignore-scripts` inside the active
checkout.

`.npmrc` disables npm lifecycle scripts by default. Keep `--ignore-scripts`
explicit on CI installs.

## Canonical commands

Run the smallest relevant scope first, then run the repository verification
commands:

```bash
npm run verify:fast
npm run verify:full
```

`verify:fast` checks local Node installs, then runs:

- `npm run check:agent-adapters`
- `npm run lint:js`
- `npm run fmt:js:check`
- `node scripts/check-comment-quality.mjs --all`
- `python3 scripts/scan-hidden-unicode.py --mode committed`
- `python3 scripts/scan-hidden-unicode.py --mode agent`
- `sh scripts/check-conflict-markers.sh`
- `node scripts/changelog-fragments.mjs check --base origin/main` (when `origin/main` exists)
- `node scripts/ledger.mjs check --base origin/main` (when `origin/main` exists)
- `typos`
- `blood check`

`verify:full` runs `verify:fast` plus:

- `npm run test:scripts`
- `bash scripts/test-scan-hidden-unicode.sh`
- `bash scripts/test-check-conflict-markers.sh`
- `blood lint`
- `blood test`
- `blood build --release -o ./blood-fallow`
- `node scripts/generate-agent-docs.mjs --check --bin ./blood-fallow`
- `node scripts/check-contract-surfaces.mjs --bin ./blood-fallow`
- `node scripts/skill-eval.mjs --verify-cases --bin ./blood-fallow`
- `bash tests/integrations.sh` (Linux only; skipped on macOS)

## Underlying gates and CI mapping

| Gate | Command | Hook (`hk.pkl`) | CI workflow |
| --- | --- | --- | --- |
| Compile | `blood check` | pre-commit | `ci.yml` |
| Lints | `blood lint` | pre-push | `ci.yml` |
| Tests | `blood test` | none | `ci.yml` (Linux, macOS) |
| Release build, report tests, self-check | `bash ci/build-release.sh <platform>` | none | `ci.yml` (Linux, macOS) |
| Performance check | `node scripts/ledger.mjs check --bin <binary>` | none | `ci.yml` (macOS) |
| Ledger and summary | `node scripts/ledger.mjs check --base origin/main` | none | `ci.yml` |
| Corpus regression | `scripts/ledger.mjs measure` + `compare` | none | `ledger.yml` (weekly, release) |
| Sanitizers | `blood test --asan`, `--tsan`, `--ubsan` | none | `ci.yml` (Linux) |
| Agent adapter drift | `npm run check:agent-adapters` | pre-commit | `ci.yml` |
| Generated agent docs | `npm run check:agent-docs` | none | `ci.yml` (Linux, macOS) |
| Contract surface parity | `npm run check:contract-surfaces` | none | `ci.yml` (Linux, macOS) |
| Offline skill evals | `npm run skill-eval` | none | `ci.yml` (Linux, macOS) |
| Typos | `typos` | pre-commit | `ci.yml` |
| Hidden Unicode (committed) | `python3 scripts/scan-hidden-unicode.py --mode committed` | pre-commit | `ci.yml` |
| Hidden Unicode (agent surface) | `python3 scripts/scan-hidden-unicode.py --mode agent` | Claude `SessionStart` | `ci.yml` |
| Conflict markers | `sh scripts/check-conflict-markers.sh` | pre-commit | `ci.yml` |
| Comment quality | `node scripts/check-comment-quality.mjs --all` | pre-commit, Claude hooks | `ci.yml` |
| JS lint and format | `npm run lint:js`, `npm run fmt:js:check` | pre-commit | `ci.yml` |
| Script and hook tests | `npm run test:scripts` | none | `ci.yml` |
| Changelog fragments | `node scripts/changelog-fragments.mjs check --base origin/main` | pre-commit | `ci.yml` |
| Workflow security | `zizmor --config .github/zizmor.yml --min-confidence medium .github/ action.yml` | none | `ci.yml` |
| Workflow syntax | `actionlint` | none | local manual check |
| Integrations and shell scripts | `bash tests/integrations.sh`, `shellcheck action/*.sh ci/*.sh tests/integrations.sh` | none | `integrations.yml` |
| Commit messages | `commitlint` | commit-msg | `commitlint.yml` |
| DCO sign-off | `node .github/scripts/check-dco.mjs` | commit-msg | `commitlint.yml` |
| AI attribution guard | `node .github/scripts/check-commit-attribution.mjs` | commit-msg, Claude Bash hook | `commitlint.yml` |
| Static analysis | CodeQL (scripts and workflows) | none | `codeql.yml` |
| Supply chain | OpenSSF Scorecard | none | `scorecard.yml` |

Required branch-protection checks on `main`: `CI` (`ci-ok`), `Commit messages`,
and `Integration checks passed` (`integrations-ok`).
`.github/scripts/gate-needs.test.mjs` asserts that `ci-ok` and
`integrations-ok` depend on every other job in their workflow.

## Hook parity

Codex and non-Claude hosts do not execute `.claude/settings.json` hooks. Mirror
the checks manually when hooks did not run.

Pre-commit parity:

```bash
blood check
typos
python3 scripts/scan-hidden-unicode.py --mode committed --staged
python3 scripts/scan-hidden-unicode.py --mode agent
sh scripts/check-conflict-markers.sh --staged
node scripts/check-comment-quality.mjs --staged
npm run check:agent-adapters
npm run lint:js
npm run fmt:js:check
sh scripts/hook-changelog-fragments.sh
```

Commit-msg parity:

- Conventional commit subject at most 100 characters (`commitlint.config.mjs`).
- DCO `Signed-off-by:` trailer matching the commit author (`git commit -S -s`).
- No AI attribution (`Co-Authored-By` for AI tools/agents or `Generated with`).
  Legitimate human `Co-Authored-By` trailers remain allowed.

Pre-push parity:

```bash
blood lint
```

## Blood and test conventions

- Put unit tests in `src/*_tests.blood` beside the module under test.
- Put release-binary report and CLI contract tests in `tests/report.test.mjs`
  (`BLOOD_FALLOW=./blood-fallow node --test tests/report.test.mjs`).
- Keep `src/cut_tests.blood` and `src/extreme_tests.blood` covering truncated,
  malformed, deeply nested, and repetitive inputs.
- Never loosen a check or delete a test to make a gate pass.
- Write changelog entries to `changelog.d/<slug>.md` for user-visible changes.
  Never edit `[Unreleased]` in `CHANGELOG.md` on a feature branch.

## Test evidence

Prove every bug fix with a reproduction that fails before the fix and passes
after it. Commit a new test when it guards a real contract, edge case, or
regression without duplicating existing coverage. Keep tests deterministic: no
wall-clock assumptions, no unseeded randomness, and no dependency on host
environment files outside the test workspace.

When a change alters analysis rules, run `node scripts/ledger.mjs measure` (or
`check --bin ./blood-fallow` for performance) and update `benchmarks/ledger.json`
and `benchmarks/ledger-summary.md` in the same pull request as documented in
[Quality ledger](../ledger.md).
