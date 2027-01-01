# CLI Reference

Run `blood-fallow --help` for live usage or `blood-fallow schema` for the machine-readable capability manifest.

## Usage Notes

- Running `blood-fallow` with no command executes `dead-code`, `architecture`, `duplication`, and `health` in one pass (`kind: "combined"`).
- Every option is validated against the selected command. An option that cannot change the output of the command returns exit `2` and names the valid commands.
- Always pass `--format json --quiet` in coding agents and keep stdout separate from stderr.
- Do not pass `--pretty` when parsing JSON programmatically.
- Pass `--root <dir>` when running from outside the Blood project directory.

## Commands

<!-- generated:commands:start -->
| Command | Usage | Summary | Agent Use |
| --- | --- | --- | --- |
| `combined` | `blood-fallow [OPTIONS]` | Run dead-code, architecture, duplication, and health in one pass. | safe |
| `dead-code` | `blood-fallow dead-code [OPTIONS]` | Find unused files, definitions, and dependencies. | safe |
| `architecture` | `blood-fallow architecture [OPTIONS]` | Check namespace cycles and boundary rules. | safe |
| `duplication` | `blood-fallow duplication [OPTIONS]` | Find exact, structural, and loose code clones. | safe |
| `health` | `blood-fallow health [OPTIONS]` | Compute complexity, file scores, hotspots, targets, and coverage gaps. | safe |
| `audit` | `blood-fallow audit --base <REF> [OPTIONS]` | Report findings introduced since the base Git ref. | safe |
| `trace` | `blood-fallow trace <SYMBOL> [OPTIONS]` | Show callers, callees, paths, or dependency sites. | safe |
| `inspect` | `blood-fallow inspect --file <PATH> \| --symbol <SYMBOL>` | Show definitions, references, complexity, and findings. | safe |
| `guard` | `blood-fallow guard <FILE>...` | Show boundary rules and violations for specific files. | safe |
| `fix` | `blood-fallow fix --dry-run \| --plan <FILE>` | Preview or apply approved edits for fixable findings. | preview-then-plan |
| `mutation` | `blood-fallow mutation --plan [PATH...]` | Plan or run mutation testing against project tests. | plan-only |
| `security` | `blood-fallow security [OPTIONS]` | Surface opt-in security candidates for human review. | safe |
| `flags` | `blood-fallow flags [OPTIONS]` | List environment variables, fixed switches, and flag checks. | safe |
| `explain` | `blood-fallow explain <RULE>...` | Explain one or more rules and how to fix them. | safe |
| `watch` | `blood-fallow watch [--once]` | Repeat checks when project files change. | avoid-interactive |
| `schema` | `blood-fallow schema` | Print the capability manifest and JSON Schema. | safe |
<!-- generated:commands:end -->

## Flags

<!-- generated:flags:start -->
| Flag | Aliases | Value | Commands | Description |
| --- | --- | --- | --- | --- |
| `--root` | `-r` | `DIR` | all | Project root directory (default: .). |
| `--config` | `-c` | `FILE` | combined, dead-code, architecture, duplication, health, audit, fix, mutation, security, flags | Path to blood-fallow.json. |
| `--format` | `-f` | `FORMAT` | all | Output format (use json for agents). |
| `--quiet` | `-q` | none | all | Suppress progress output on stderr. |
| `--only-analyses` | none | `LIST` | combined, audit, watch | Run only listed analyses. |
| `--skip-analyses` | none | `LIST` | combined, audit, watch | Skip listed analyses. |
| `--only-rules` | none | `LIST` | dead-code, architecture, duplication, health, security, fix | Report or fix only listed rules or groups. |
| `--skip-rules` | none | `LIST` | dead-code, architecture, duplication, health, security, fix | Exclude listed rules or groups. |
| `--changed-since` | `--base` | `REF` | audit, mutation | Git base ref (default: origin/main). |
| `--dry-run` | none | none | fix | Preview edits as JSON without modifying files. |
| `--plan` | none | `FILE` | fix, mutation | Apply an approved fix plan or plan mutants without running tests. |
| `--report-only` | none | none | combined, dead-code, architecture, duplication, health, audit, watch, mutation | Print findings and gate_outcomes with exit code 0. |
| `--type-aware` | none | none | combined, dead-code, health, watch | Resolve method callers using the Blood compiler. |
<!-- generated:flags:end -->
