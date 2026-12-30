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

`workspace/executeCommand` runs a tool. The first argument is an object, as in the table below.
The command name is `blood-fallow.` and the tool name, for example `blood-fallow.trace`.

| Tool | Arguments |
| --- | --- |
| `check` | none, or `analysis` |
| `trace` | `symbol`, or `from` and `to`, or `dependency`, or `clone` |
| `inspect` | `file` or `symbol` |
| `guard` | `files` |
| `explain` | `rules` |
| `security` | none, or `candidates` |
| `flags` | none |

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

The server has the tools in the table above. It never changes project files. A failed tool gives
`isError: true` and the message of the command line. It accepts a batch only in protocol version 2025-03-26, because
the other versions do not have batches.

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
