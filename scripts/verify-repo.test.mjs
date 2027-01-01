import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";

import { commandsForMode, parseArgs, runVerification } from "./verify-repo.mjs";

test("parseArgs defaults to fast mode and rejects invalid combinations", () => {
  assert.deepEqual(parseArgs([]), { mode: "fast", help: false });
  assert.deepEqual(parseArgs(["--full"]), { mode: "full", help: false });
  assert.deepEqual(parseArgs(["--help"]), { mode: "fast", help: true });
  assert.throws(() => parseArgs(["--fast", "--full"]), /cannot be combined/u);
  assert.throws(() => parseArgs(["--nope"]), /Unknown argument: --nope/u);
});

test("runVerification stops before commands when local installs fail", () => {
  const ran = [];
  const output = [];
  const code = runVerification("fast", {
    assertInstall: ({ dependency }) => {
      throw new Error(`missing ${dependency}`);
    },
    runCommand: (command) => {
      ran.push(command.label);
      return 0;
    },
    write: (message) => output.push(message),
  });
  assert.equal(code, 1);
  assert.deepEqual(ran, []);
  assert.match(output.join(""), /Local installs are missing or stale/u);
});

test("runVerification skips ref-dependent commands when origin/main is absent", () => {
  const ran = [];
  const output = [];
  const code = runVerification("fast", {
    assertInstall: () => {},
    hasRef: () => false,
    runCommand: (command) => {
      ran.push(command.label);
      return 0;
    },
    write: (message) => output.push(message),
  });
  assert.equal(code, 0);
  assert.ok(ran.includes("Agent adapter drift"));
  assert.ok(!ran.includes("Changelog fragments"));
  assert.ok(!ran.includes("Ledger and summary"));
  assert.match(output.join(""), /skipped because origin\/main does not exist/u);
});

test("runVerification stops on the first failing command and returns its exit code", () => {
  const ran = [];
  const code = runVerification("full", {
    assertInstall: () => {},
    hasRef: () => true,
    runCommand: (command) => {
      ran.push(command.label);
      return command.label === "JavaScript linting" ? 3 : 0;
    },
    write: () => {},
  });
  assert.equal(code, 3);
  assert.deepEqual(ran, ["Agent adapter drift", "Embedded skill", "JavaScript linting"]);
});

test("runVerification skips platform-specific commands on other platforms", () => {
  const ran = [];
  const output = [];
  const code = runVerification("full", {
    assertInstall: () => {},
    hasRef: () => true,
    platform: "darwin",
    runCommand: (command) => {
      ran.push(command.label);
      return 0;
    },
    write: (message) => output.push(message),
  });
  assert.equal(code, 0);
  assert.ok(!ran.includes("Integration script tests"));
  assert.match(output.join(""), /skipped on darwin \(requires linux\)/u);
});

test("full mode includes fast checks plus script, Blood, contract, and integration checks", () => {
  const labels = new Set(commandsForMode("full").map((item) => item.label));
  assert.ok(labels.has("Agent adapter drift"));
  assert.ok(labels.has("Embedded skill"));
  assert.ok(labels.has("Hidden Unicode (agent surface)"));
  assert.ok(labels.has("Script and hook tests"));
  assert.ok(labels.has("Blood lint"));
  assert.ok(labels.has("Blood tests"));
  assert.ok(labels.has("Local release binary"));
  assert.ok(labels.has("Generated agent docs"));
  assert.ok(labels.has("Contract surfaces"));
  assert.ok(labels.has("Offline skill evals"));
  assert.ok(labels.has("Integration script tests"));
});

test("CLI invocation supports --help and exits 2 on unknown option", () => {
  const cwd = join(import.meta.dirname, "..");
  const help = spawnSync(process.execPath, ["scripts/verify-repo.mjs", "--help"], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node scripts\/verify-repo\.mjs/u);

  const bad = spawnSync(process.execPath, ["scripts/verify-repo.mjs", "--bogus"], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /Unknown argument: --bogus/u);
});
