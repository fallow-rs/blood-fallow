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
LSP exposes only read-only tools (`fix_apply` stays MCP-only).

| Tool | Effect | Arguments |
| --- | --- | --- |
| `analyze` (alias `check`) | read-only | optional `kind` (or `analysis` on `check`), rule/analysis filters, duplication, complexity, health section, `type_aware`, `near`, `lean` |
| `audit` | read-only | optional `base`, analysis filters, duplication, complexity, `near`, `lean` |
| `trace` | read-only | `symbol`, or `from` and `to`, or `dependency`, or `clone` |
| `inspect` | read-only | `file` or `symbol` |
| `guard` | read-only | `files` |
| `explain` | read-only | `rules` |
| `security` | read-only | optional `candidates`, `only_rules`, `skip_rules` |
| `flags` | read-only | none |
| `mutation` | read-only | optional `paths`, `base`, `all`, `skipped`, `operators`, `exclude_operators`, `mutants` (always runs `--plan`, never executes tests) |
| `mutation_tasks` | read-only | optional `report` (reads saved mutation report, never executes tests) |
| `mutation_inspect` | read-only | required `mutant_id`, optional `report` (reads saved mutation report, never executes tests) |
| `fix_preview` | read-only | optional `only_rules`, `skip_rules` (returns edit preview and `plan_id`) |
| `fix_apply` (MCP only) | writes | required `plan_id`, optional `only_rules`, `skip_rules` |
| `doctor` | read-only | none |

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

The server exposes the 14 tools below. Thirteen tools are read-only
(`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`)
and never change project files. `mutation` always passes `--plan`, and `mutation_tasks` and
`mutation_inspect` read saved reports only, so MCP never executes project tests.

`fix_apply` is the single mutating tool (`readOnlyHint: false`, `destructiveHint: true`,
`idempotentHint: false`, `openWorldHint: false`). Run `fix_preview` first, review its edits and
`plan_id`, then pass that exact `plan_id` (with the same `only_rules` / `skip_rules` filters) to
`fix_apply`. If a file or option changed since the preview, `fix_apply` returns `isError: true` and
modifies no files. Run `blood check` and `blood test` after `fix_apply`.

`tools/list` advertises `analyze` and `tools/call` accepts the legacy `check` alias (mapping
`analysis` to `kind`). A failed tool gives `isError: true` and the message of the command line.
The server accepts a JSON-RPC batch only in protocol version `2025-03-26`, because the other
versions do not have batches.

### MCP tools

<!-- generated:mcp-tools:start -->
| Tool | Title | Read Only | Modifies Source | CLI Equivalent | Description |
| --- | --- | --- | --- | --- | --- |
| `analyze` | Analyze Blood project | yes | no | `blood-fallow --report-only \| blood-fallow {kind} --report-only` | Finds dead code, broken boundaries, repeated code, and complex functions in the project. |
| `audit` | Audit changes since base ref | yes | no | `blood-fallow audit --report-only` | Reports findings introduced since a Git base ref. |
| `trace` | Trace symbol, path, dependency, or clone | yes | no | `blood-fallow trace {symbol} \| blood-fallow trace --path {from} {to} \| blood-fallow trace --dependency {dependency} \| blood-fallow duplication --trace {clone}` | Shows the callers, callees, and reachability of a symbol, a path between namespaces, the uses of a dependency, or a clone group. |
| `inspect` | Inspect file or symbol | yes | no | `blood-fallow inspect --file {file} \| blood-fallow inspect --symbol {symbol}` | Shows the definitions, references, complexity, and findings of a file or a symbol. |
| `guard` | Check architecture boundaries for files | yes | no | `blood-fallow guard {files}` | Shows the boundary rules and violations of source files. Use it before an edit. |
| `explain` | Explain rules and fixes | yes | no | `blood-fallow explain {rules}` | Explains rules and their fixes. |
| `security` | Find security candidates | yes | no | `blood-fallow security --report-only` | Finds security candidates. A person must verify each one. |
| `flags` | List feature flags and switches | yes | no | `blood-fallow flags` | Lists environment variables, fixed switches, and flag checks, with their reachability. |
| `mutation` | Plan mutation tests | yes | no | `blood-fallow mutation --plan \| blood-fallow mutation --plan {paths}` | Plans mutation tests without running the test suite. |
| `mutation_tasks` | List open mutation tasks | yes | no | `blood-fallow mutation tasks` | Lists surviving and uncovered mutants from a saved mutation report with source context without running tests. |
| `mutation_inspect` | Inspect saved mutant | yes | no | `blood-fallow mutation inspect {mutant_id}` | Shows full details and source context for one mutant from a saved mutation report without running tests. |
| `fix_preview` | Preview autofix edits | yes | no | `blood-fallow fix --dry-run` | Previews auto-fixable edits and returns a plan_id without modifying files. |
| `fix_apply` | Apply approved autofix plan | no | yes | `blood-fallow fix --plan FILE` | Applies the exact autofix plan identified by plan_id from fix_preview. |
| `doctor` | Check project and toolchain setup | yes | no | `blood-fallow doctor` | Checks the project, configuration, hooks, CI, and Blood toolchain. |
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
