# Security Policy

## Reporting a Vulnerability

Report a vulnerability through [GitHub's private vulnerability reporting](https://github.com/fallow-rs/blood-fallow/security/advisories/new), not in a public issue. If you cannot use GitHub, send the report by email to [security@fallow.tools](mailto:security@fallow.tools).

Include a description of the vulnerability, the steps to reproduce it, and the version that you use.

## Supported versions

Only the latest minor release receives security fixes. A fix goes to `main` first.

## Scope

- The static checks read the Blood source, the manifests and the configuration. They do not compile or run the project and use no network. Checks of changed files and of hotspots also run `git`.
- `mutation` runs the tests of the project with your permissions, in a copy of the project. Run it only on code that you would test yourself.
- `fix` edits source files and manifests. `init`, `setup hooks` and the output flags write files.
- The analyzed project controls the files that blood-fallow reads. A source file must not crash the run or change files outside the project.

## Release binaries

The release workflow builds each binary and writes a build provenance attestation for it. `SHA256SUMS` holds the checksums.

```bash
gh attestation verify blood-fallow-linux-x86_64 --repo fallow-rs/blood-fallow
```

The GitHub Action checks the SHA-256, the attestation and the version of the binary. It stops when one of them is wrong. The GitLab template checks only the SHA-256.

`ci/blood-sha256.txt` pins the checksum of the Blood toolchain that builds the binaries.

## Agent-instruction surface

`scripts/scan-hidden-unicode.py` runs in the pre-commit hook and in CI. It fails on hidden Unicode characters in tracked text files. `.github/CODEOWNERS` names the owner of workflows and agent-instruction files.
