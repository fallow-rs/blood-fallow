# Editors and coding tools

`blood-fallow` has two servers. Both use stdin and stdout, and both run the same code as the command
line, so the answers are the same.

- `blood-fallow lsp` shows findings in an editor (Language Server Protocol).
- `blood-fallow mcp` gives the analyses to a coding tool (Model Context Protocol).

Put `blood-fallow` on `PATH` first. The servers accept `--root`, `--config` and `--quiet`.
They read saved files, so save a file to update its findings.
A message larger than 64 MiB, or input that does not follow the protocol, ends the session with exit code 1. The
server writes the cause to stderr, which most clients show in their log. This also applies to an MCP message at the end of
the input that is not complete. A complete last message gets its answer, also without a line break.

## Language server

The server publishes the findings of a bare run at the start and after each save. Hover over a
finding to read its rule and fix. The project folder is `--root`, or else the first workspace folder.
Without both, it is the current folder of the server. When the folder has a URI of another host or another type than
`file:`, the server answers `initialize` with an error that names the URI. Then start the server on the machine with the
files, or use `--root`.

`workspace/executeCommand` runs a read-only tool. The first argument is an object, as in the table below.
The command name is `blood-fallow.` and the tool name, for example `blood-fallow.trace`.
LSP exposes only read-only tools (`fix_apply` stays MCP-only) and ignores `max_output_bytes`, which applies to MCP only.

| Tool | Effect | Arguments |
| --- | --- | --- |
| `analyze` (aliases `check`, `flags`) | read-only | optional `kind` (`combined`, `dead-code`, `architecture`, `duplication`, `health`, `flags`; or `analysis` on `check`), `report_only` (default `true`), rule/analysis filters, duplication, complexity, health section, `type_aware`, `near`, `lean`, `max_output_bytes` |
| `audit` | read-only | optional `kind` (`report`, `brief`, `decision-surface`), `report_only` (default `true`), `base`, `fail_on_weakening`, `mutation_report`, `max_decisions`, analysis filters, duplication, complexity, `near`, `lean`, `max_output_bytes` |
| `inspect` | read-only | optional `kind` (`target`, `file`, `symbol`, `impact-closure`, `query`; alias `export`), `target`, `file`, `symbol`, `file` + `export_name`, `format` (`json` or `compact`; compact returns a JSON string in LSP), `queries`, `max_output_bytes` |
| `trace` | read-only | optional `kind` (`symbol`, `import-path`, `dependency`, `symbol-chain`, `clone`, `symbol-impact`), `symbol` (or `file` + `export_name`), `callers`, `callees`, `depth` (default `2` on `symbol-chain`), `limit`, `from` and `to`, `package_name` (legacy `dependency`), `fingerprint` (legacy `clone`), `max_output_bytes` |
| `guard` | read-only | `files`, optional `max_output_bytes` |
| `explain` | read-only | `rules`, optional `max_output_bytes` |
| `security` | read-only | optional `report_only` (default `true`), `candidates`, `only_rules`, `skip_rules`, `max_output_bytes` |
| `mutation` (aliases `mutation_tasks`, `mutation_inspect`) | read-only | optional `kind` (`plan`, `tasks`, `inspect`), plan options (`paths`, `base`, `all`, `skipped`, `operators`, `exclude_operators`, `mutants`), saved-report options (`report`, `mutant_id`), `max_output_bytes`; never executes tests |
| `project` | read-only | optional `kind` (`info`, `boundaries`, `suppressions`), `sections` (`entry_points`, `files`, `boundaries`), `files`, `changed_since`, `max_output_bytes` |
| `fix_preview` | read-only | optional `only_rules`, `skip_rules`, `max_output_bytes` (returns edit preview and `plan_id`) |
| `fix_apply` (MCP only) | writes | required `plan_id`, optional `only_rules`, `skip_rules` |
| `doctor` | read-only | optional `max_output_bytes` |

### Neovim

Neovim 0.11 or later needs no plugin. Add this to `init.lua`:

```lua
vim.filetype.add({ extension = { blood = "blood" } })
vim.lsp.config("blood_fallow", {
  cmd = { "blood-fallow", "lsp" },
  filetypes = { "blood" },
  root_markers = { { "workspace.blood", "blood-fallow.json" }, "package.blood", ".git" },
})
vim.lsp.enable("blood_fallow")
```

Use `:checkhealth vim.lsp` to see the client. This example traces a symbol:

```lua
local client = vim.lsp.get_clients({ name = "blood_fallow" })[1]
client:request("workspace/executeCommand", {
  command = "blood-fallow.trace",
  arguments = { { symbol = "app.main" } },
}, function(err, result) vim.print(err or result) end)
```

### VS Code

VS Code starts a language server from an extension. Make a folder with these two files, then run
`npm install` in it.

`package.json`:

```json
{
  "name": "blood-fallow-client",
  "publisher": "local",
  "version": "0.0.1",
  "engines": { "vscode": "^1.91.0" },
  "main": "./extension.js",
  "activationEvents": ["workspaceContains:**/package.blood"],
  "dependencies": { "vscode-languageclient": "^9.0.1" }
}
```

`extension.js`:

```js
const { LanguageClient } = require('vscode-languageclient/node');
let client;
exports.activate = () => {
  client = new LanguageClient(
    'blood-fallow',
    { command: 'blood-fallow', args: ['lsp'] },
    { documentSelector: [{ scheme: 'file', pattern: '**/*.blood' }] },
  );
  return client.start();
};
exports.deactivate = () => client?.stop();
```

Start it with `code --extensionDevelopmentPath=/path/to/folder`, or package it with `npx @vscode/vsce package`.

### Zed

Zed also starts a language server from an extension. The extension needs a language with the name
`Blood` from another extension. Make a folder with these files, then run `zed: install dev extension`.

`extension.toml`:

```toml
id = "blood-fallow"
name = "blood-fallow"
version = "0.0.1"
schema_version = 1
authors = ["You"]

[language_servers.blood-fallow]
name = "blood-fallow"
languages = ["Blood"]
```

`Cargo.toml`:

```toml
[package]
name = "blood-fallow-zed"
version = "0.0.1"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
zed_extension_api = "0.7"
```

`src/lib.rs`:

```rust
use zed_extension_api::{self as zed, Command, LanguageServerId, Result, Worktree};

struct Fallow;

impl zed::Extension for Fallow {
    fn new() -> Self {
        Fallow
    }

    fn language_server_command(&mut self, _: &LanguageServerId, worktree: &Worktree) -> Result<Command> {
        let command = worktree.which("blood-fallow").ok_or("blood-fallow is not on PATH")?;
        Ok(Command { command, args: vec!["lsp".into()], env: vec![] })
    }
}

zed::register_extension!(Fallow);
```

## MCP server

The server exposes the 12 canonical tools below. Eleven tools are read-only
(`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`)
and never change project files. `mutation` routes `plan` (`--plan`), `tasks`, and `inspect`
without executing project tests.

`fix_apply` is the single mutating tool (`readOnlyHint: false`, `destructiveHint: true`,
`idempotentHint: false`, `openWorldHint: false`). Run `fix_preview` first, review its edits and
`plan_id`, then pass that exact `plan_id` (with the same `only_rules` / `skip_rules` filters) to
`fix_apply`. If a file or option changed since the preview, `fix_apply` returns `isError: true` and
modifies no files. Run `blood check` and `blood test` after `fix_apply`.

Multi-operation tools route by `kind` and use flat input schemas without top-level `oneOf`.
`tools/call` also accepts the legacy aliases `check` (mapping `analysis` to `kind`), `flags`
(`analyze` with `kind = flags`), `mutation_tasks` (`mutation` with `kind = tasks`), and
`mutation_inspect` (`mutation` with `kind = inspect`), while `tools/list` advertises only the
canonical tools. `lsp` advertises both canonical and legacy read-only names so existing editor
bindings keep working.

An unknown tool returns JSON-RPC `-32602` with nearest-name or replacement hints. Validation and
runtime failures return `isError: true` with a protocol error JSON document
(`{"error":true,"message":...,"exit_code":2}`) and actionable parameter hints. Responses from successful read-only tool calls over the output cap (default `1000000` bytes,
lowered by `max_output_bytes`) return `isError: true` with `code: "BLOOD_FALLOW_MCP_OUTPUT_LIMIT"`,
`truncated: true`, `result_bytes`, `limit_bytes`, `help`, and `narrow[]`. `fix_apply` does not accept
`max_output_bytes`, and exit-code-2 error responses are not truncated. `analyze`, `audit` (`kind = report`), and `security` default `report_only` to
`true`; pass `report_only: false` to get the enforced exit code in the returned report document.
`inspect` with `format: "compact"` returns plain text in `content` and omits `structuredContent`.
Read `blood-fallow://tools/{name}` for per-tool guides. The server accepts a JSON-RPC batch only in
protocol version `2025-03-26`, because the other versions do not have batches.

### MCP tools

<!-- generated:mcp-tools:start -->
| Tool | Kinds | Read Only | Modifies Source | CLI Equivalent | Description |
| --- | --- | --- | --- | --- | --- |
| `analyze` | `combined`, `dead-code`, `architecture`, `duplication`, `health`, `flags` | yes | no | `blood-fallow --report-only \| blood-fallow dead-code --report-only \| blood-fallow architecture --report-only \| blood-fallow duplication --report-only \| blood-fallow health --report-only \| blood-fallow flags` | Finds dead code, broken boundaries, repeated code, complex functions, and feature flags. |
| `audit` | `report`, `brief`, `decision-surface` | yes | no | `blood-fallow audit --report-only \| blood-fallow audit --brief \| blood-fallow audit --decisions` | Reports diff findings, review briefs, or structural review decisions since a Git base ref. |
| `inspect` | `target`, `file`, `symbol`, `impact-closure`, `query` | yes | no | `blood-fallow inspect --file {file} \| blood-fallow inspect --symbol {symbol} \| blood-fallow inspect --impact-closure {file} \| blood-fallow inspect --query {queries}` | Inspects a file or symbol, computes impact closure, or runs batch graph queries. |
| `trace` | `symbol`, `import-path`, `dependency`, `symbol-chain`, `clone`, `symbol-impact` | yes | no | `blood-fallow trace {symbol} \| blood-fallow trace --path {from} {to} \| blood-fallow trace --dependency {package_name} \| blood-fallow trace {symbol} --depth {depth} \| blood-fallow duplication --trace {fingerprint} \| blood-fallow trace --symbol-impact {symbol}` | Traces symbol callers/callees, symbol impact, namespace paths, dependencies, or clones. |
| `guard` | none | yes | no | `blood-fallow guard {files}` | Shows boundary rules and violations of source files. Use before editing. |
| `explain` | none | yes | no | `blood-fallow explain {rules}` | Explains rules and their fixes. |
| `security` | none | yes | no | `blood-fallow security --report-only` | Finds security candidates. A person must verify each one. |
| `mutation` | `plan`, `tasks`, `inspect` | yes | no | `blood-fallow mutation --plan \| blood-fallow mutation --plan {paths} \| blood-fallow mutation tasks \| blood-fallow mutation inspect {mutant_id}` | Plans mutation tests or reads saved mutation reports without running tests. |
| `project` | `info`, `boundaries`, `suppressions` | yes | no | `blood-fallow project info \| blood-fallow project boundaries \| blood-fallow project suppressions` | Lists packages, files, entry points, boundary rules, or fallow-ignore suppressions. |
| `fix_preview` | none | yes | no | `blood-fallow fix --dry-run` | Previews auto-fixable edits and returns a plan_id without modifying files. |
| `fix_apply` | none | no | yes | `blood-fallow fix --plan FILE` | Applies the exact autofix plan identified by plan_id from fix_preview. |
| `doctor` | none | yes | no | `blood-fallow doctor` | Checks the project, configuration, hooks, CI, and Blood toolchain. |
<!-- generated:mcp-tools:end -->

### MCP resources

The server exposes read-only catalog resources (`resources/list`, `resources/templates/list`,
`resources/read`) that read no project files and start no commands. Unknown URIs return JSON-RPC
error `-32002`.

<!-- generated:mcp-resources:start -->
| URI | Name | MIME Type | Template | Description |
| --- | --- | --- | --- | --- |
| `blood-fallow://schema` | schema | `application/schema+json` | no | Protocol v1 JSON Schema and CLI capability manifest. |
| `blood-fallow://rules` | rules | `application/json` | no | All analysis rules with default severity, meaning, fix guidance, and fixability. |
| `blood-fallow://tools` | tools | `application/json` | no | MCP tool catalog with safety metadata, CLI mapping, and input schemas. |
| `blood-fallow://tasks` | tasks | `application/json` | no | Coding agent task matrix, safety rules, exit codes, and rule groups. |
| `blood-fallow://tools/{name}` | tool-guide | `application/json` | yes | Detailed parameter, kind, and output guide for one canonical MCP tool. |
| `blood-fallow://explain/{rule}` | explain | `application/json` | yes | Explanation and fix guidance for a rule or rule group. |
| `skill://blood-fallow/{path}` | skill | `text/markdown` | yes | Embedded blood-fallow coding-agent skill Markdown and reference files. |
<!-- generated:mcp-resources:end -->

VS Code reads `.vscode/mcp.json`:

```json
{
  "servers": {
    "blood-fallow": { "type": "stdio", "command": "blood-fallow", "args": ["mcp", "--root", "${workspaceFolder}"] }
  }
}
```

Zed reads `context_servers` in its settings:

```json
{
  "context_servers": {
    "blood-fallow": { "command": "blood-fallow", "args": ["mcp", "--root", "/path/to/project"] }
  }
}
```

Other clients need the same command and arguments. A Neovim client plugin for MCP can use them too.
