---
paths:
  - "scripts/**"
  - ".github/scripts/**"
---

# Maintainer script rules

- Use Node.js built-ins or Python stdlib; do not add runtime dependencies.
- Pass `npm run lint:js`, `npm run fmt:js:check`, `npm run test:scripts`, and
  `node scripts/check-comment-quality.mjs --all`.
- Add a sibling `*.test.mjs` test file for every new `.mjs` script, including
  a subprocess CLI invocation test when the script has a main guard.
- Keep `package.json` scope lists in `lint:js`, `fmt:js`, and `fmt:js:check`
  identical (`scripts/js-lint-scopes.mjs`).
