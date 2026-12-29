# Security candidates

```sh
blood-fallow security                 # the default rules
blood-fallow security --candidates    # also the rules with lower confidence
blood-fallow security -f json --report-only
blood-fallow security -f sarif -o security.sarif
```

`security` is a separate command. Bare runs, `watch`, `audit` and `fix` never run its rules.
It supports the formats `human`, `json` and `sarif`. A finding is a candidate, not proof of a
vulnerability. Review each one before you change code.

The rules read tokens and manifests. They do not follow data between functions. Test code is not
part of the source rules. A report never contains the secret itself.

## Default rules

| Rule | Severity | Finds |
| --- | --- | --- |
| `hardcoded-secret` | error | a string in the format of a real key or token, or a private key with its body |
| `cleartext-transport` | warn | a request, or a `curl` or `wget` command, with an `http://`, `ws://` or `ftp://` URL to another machine |
| `capability-overgrant` | warn | an entry in `caps` that no code of the package or its dependencies needs |
| `unsafe-c-function` | warn | an `extern service` that binds a C function such as `strcpy`, `gets` or `system` |

## Rules for `--candidates`

| Rule | Finds |
| --- | --- |
| `ffi-overgrant` | an entry in `ffi.symbols` that no code of the package names |
| `cleartext-url` | a cleartext URL to another machine without a known request |
| `secret-like-value` | a fixed value with the name of a secret, or a URL with a password |
| `unsafe-block` | code that provides `std.Unsafe` |
| `shell-interpolation` | a script for `sh -c` with an interpolated value |
| `unlimited-capabilities` | a package without a `caps` field |
| `test-only-capability` | a capability in `caps` that only tests need |

Local addresses, private networks and reserved example names do not count as another machine.
If a dependency is not in the scan, `capability-overgrant` stays silent when the manifest does not limit that dependency.

## Filters

Use `--only-rules`, `--skip-rules`, `rules` in `blood-fallow.json`, baselines and `fallow-ignore`
comments as for other rules. Comments do not work in `package.blood`, so use `rules`, `ignore` or a
baseline there.

## Measured precision

The rules were fixed before the measurement. A later review changed `cleartext-transport`,
and a second run gave the same findings for the default rules. The target for a default rule is 90% on code that did
not shape the rules. The measurement used Blood 0.0.26 and two sets of projects:

- the ten `held_out` projects in `benchmarks/ledger.json`, at their pinned commits (884 files)
- 27 more public repositories (9,347 files): all repositories in the first 100 results of a GitHub
  search for `package.blood`, without `anomalyco/blood`, which is a tuning project

| Rule | Held-out findings | Findings in the other repositories | Precision |
| --- | --- | --- | --- |
| `capability-overgrant` | 0 (67 with full grants, see below) | 1, correct | 67 of 67, 95% interval 94.6% to 100% |
| `hardcoded-secret` | 0 | 0 | not measured |
| `cleartext-transport` | 0 | 0 | not measured |
| `unsafe-c-function` | 0 | 0 | not measured |
| `ffi-overgrant` | 0 | 14, of which 11 correct | 79%, so it needs `--candidates` |

The held-out projects have no unused capability at their pinned commits. To measure the rule, each
package got all ten capabilities in a scratch copy. The rule then reported the ones that no code needs.
The compiler was the judge: `blood check` had to pass after the removal of all reported entries.
It passed for all 14 packages that build with Blood 0.0.26 and have a finding, at least one from each of
the ten projects. Packages that did not build in the copy are not in the number.
Some copies needed a newer toolchain pin and a new lock file.

Three rules have no finding in either set. This shows no false positive, but it does not prove their
precision. They stay on because each one needs an exact format or name.
