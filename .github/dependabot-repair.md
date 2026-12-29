# Dependabot repair notes for blood-fallow

The org-wide Dependabot workflow in `fallow-rs/.github` reads the `main` copy
of this file when it repairs a failed Dependabot pull request in this
repository. Its generic rules are in `dependabot/instructions.md` there.

## Rules

1. Add no sign-off or co-author lines. The App is the author of the commit,
   and the DCO check does not run on Dependabot pull requests.
2. The commit subject must pass commitlint: a conventional prefix and at most
   100 characters.
3. Add no file to `changelog.d/`.

## Install command

`npm ci --no-audit --no-fund --ignore-scripts` in the root. To change the
lockfile, use `npm install --package-lock-only --ignore-scripts`.

## Known causes and fixes

| Failed job | Cause | Fix |
| --- | --- | --- |
| `Scripts and ledger`, step `oxfmt --check` | A new oxfmt version formats the scripts in another way. | Run `npm run fmt:js`. Commit only the formatted files. |
| `Scripts and ledger`, step `oxlint` | A new oxlint version has a new rule in an enabled category. | Fix the reported code. Do not turn the rule off. |
| `Analyze (*)` with "must use the same version" | The `github/codeql-action` sub-actions differ. The fix is in `.github/`. | Report "not fixed". |
| `Actions Security` | An update of an action adds a zizmor finding. The fix is in `.github/`. | Report "not fixed". |

## Local checks by job

- `Scripts and ledger`: the install command, then `npm run lint:js`,
  `npm run fmt:js:check` and `npm run test:scripts`.
- The `Test and build` jobs need the Blood toolchain. No Dependabot update
  changes it.
