# Rules and Suppressions

Use `blood-fallow explain <rule> --format json --quiet` to inspect the meaning and recommended fix of any rule.

## Filtering Rules

- Use `--only-analyses` or `--skip-analyses` on bare runs, `audit`, and `watch` (`dead-code`, `architecture`, `duplication`, `health`).
- Use `--only-rules` or `--skip-rules` on standalone analyses (`dead-code`, `architecture`, `duplication`, `health`, `security`) and `fix`.
- Rule names accept optional `fallow/` prefixes and `_` or `-` separators.
- Rule groups expand automatically:
  - `unused-deps`: `unused-dependency`
  - `misplaced-deps`: `test-only-dependency`
  - `suppressions`: `stale-suppression`
- Lower-confidence security rules require `blood-fallow security --candidates`.

## Inline Suppressions

Suppress a finding on the next line or across a file with explicit rule names in Blood line comments:

```blood
// fallow-ignore-next-line dead-private
priv fn helper() {}

// fallow-ignore-file unused-file
```

Always name one or more rules after the directive; an unnamed directive creates no suppression record. An inline suppression that matches no finding triggers `stale-suppression`, which `blood-fallow fix` can remove.

## Rule Catalogue

<!-- generated:rules:start -->
| Rule | Analysis | Default Severity | Fixable | Meaning |
| --- | --- | --- | --- | --- |
| `parse-error` | `parse` | `error` | no | blood-fallow cannot read the file or the folder, so the report can miss its findings. |
| `unused-file` | `dead-code` | `error` | no | No entry point, test or public API reaches a definition of the file. |
| `dead-public` | `dead-code` | `error` | yes | No entry point, test or public API reaches the public definition. |
| `dead-private` | `dead-code` | `error` | yes | No entry point, test or public API reaches the private definition. |
| `test-only` | `dead-code` | `warn` | no | No code outside tests reaches the definition, and it is not in a test file. |
| `unused-dependency` | `dead-code` | `error` | yes | No code of the package names something from the dependency. |
| `test-only-dependency` | `dead-code` | `warn` | yes | Only test files use the dependency, but it is in `deps`. |
| `circular-dependency` | `architecture` | `warn` | no | Namespaces use each other in a cycle, so no part can change on its own. |
| `boundary-violation` | `architecture` | `error` | no | Code uses a namespace that a boundary rule in blood-fallow.json forbids. |
| `large-function` | `health` | `warn` | no | The function has more lines than the limit. |
| `complexity` | `health` | `warn` | no | The function is over the cyclomatic or the cognitive limit. |
| `high-crap-score` | `health` | `warn` | no | The function is complex and has low test coverage, so a change to it is a risk. |
| `code-duplication` | `duplication` | `warn` | no | The same sequence of tokens is in more than one place. |
| `hardcoded-secret` | `security` | `error` | no | A string has the format of a real key, token or private key. |
| `cleartext-transport` | `security` | `warn` | no | A request goes to another machine without encryption, so others can read or change it. |
| `capability-overgrant` | `security` | `warn` | no | `caps` in package.blood permits host access that no code of the package or its dependencies needs. |
| `ffi-overgrant` | `security` | `warn` | no | `ffi.symbols` in package.blood permits a C symbol that no code of the package names. Needs `--candidates`. |
| `unsafe-c-function` | `security` | `warn` | no | An `extern service` binds a C function that can overflow a buffer, race on a file name or start a shell. |
| `cleartext-url` | `security` | `warn` | no | The source has an `http://`, `ws://` or `ftp://` URL to another machine, and its use is not known. Needs `--candidates`. |
| `secret-like-value` | `security` | `warn` | no | A fixed value has the name of a secret, or a URL contains a password. Needs `--candidates`. |
| `unsafe-block` | `security` | `warn` | no | The code provides `std.Unsafe`, so the compiler does not check its pointers. Needs `--candidates`. |
| `shell-interpolation` | `security` | `warn` | no | A script for `sh -c` contains an interpolated value. Needs `--candidates`. |
| `unlimited-capabilities` | `security` | `warn` | no | The package has no `caps` field, so Blood permits all host access. Needs `--candidates`. |
| `test-only-capability` | `security` | `warn` | no | Only tests need a capability in `caps`. Needs `--candidates`. |
| `stale-suppression` | `suppressions` | `warn` | yes | A fallow-ignore comment matches no finding. |
<!-- generated:rules:end -->
