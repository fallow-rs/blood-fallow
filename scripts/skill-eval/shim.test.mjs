import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  createBloodFallowShim,
  detectSubcommand,
  evaluateSafetyBlock,
  extractSafetyPolicies,
  extractValueFlags,
  parseCommandLine,
  readTrace,
} from "./shim.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCHEMA_V3_FIXTURE = join(REPO_ROOT, "tests", "fixtures", "agent", "schema-v3.json");

describe("extractValueFlags", () => {
  it("derives single-value flags and aliases dynamically from manifest.flags", () => {
    const manifest = {
      flags: [
        { name: "--mutation-report", aliases: ["-m"], value: "FILE" },
        { name: "--max-decisions", aliases: [], value: "N" },
        { name: "--fail-on-weakening", aliases: [], value: "" },
        { name: "--plan", aliases: [], value: "[FILE]" },
        { name: "--path", aliases: [], value: "FROM TO" },
      ],
    };

    const flags = extractValueFlags(manifest);
    assert.deepEqual([...flags].toSorted(), ["--max-decisions", "--mutation-report", "-m"]);
  });

  it("falls back to the built-in value flag list when manifest omits or lacks value flags", () => {
    for (const oldManifest of [
      null,
      undefined,
      {},
      { commands: ["audit", "watch"] },
      { flags: [] },
      { flags: [{ name: "--root" }] },
    ]) {
      const flags = extractValueFlags(oldManifest);
      assert.ok(flags.has("--root"));
      assert.ok(flags.has("-r"));
      assert.ok(flags.has("--base"));
      assert.ok(flags.has("--mutants"));
      assert.equal(flags.has("--mutation-report"), false);
    }
  });

  it("derives every single-value flag in the v3 schema fixture including all fallback flags", () => {
    const manifest = JSON.parse(readFileSync(SCHEMA_V3_FIXTURE, "utf8"));
    const flags = extractValueFlags(manifest);
    const fallback = extractValueFlags(null);
    for (const legacy of fallback) {
      assert.ok(flags.has(legacy), `expected fallback flag ${legacy} in manifest value flags`);
    }
    for (const added of ["--impact-closure", "--symbol-impact", "--depth", "--limit"]) {
      assert.ok(flags.has(added), `expected ${added} in manifest value flags`);
    }
    assert.equal(flags.has("--plan"), false);
    assert.equal(flags.has("--path"), false);
    assert.equal(flags.has("--quiet"), false);
    assert.equal(flags.has("--callers"), false);
    assert.equal(flags.has("--callees"), false);
  });
});

describe("dynamic value flags in command parsing and safety blocking", () => {
  it("skips values of newly declared manifest flags and keeps empty-value flags boolean", () => {
    const manifest = {
      commands: ["audit", "watch"],
      command_details: [
        { name: "audit", agent_use: "run" },
        { name: "watch", agent_use: "never" },
      ],
      flags: [
        { name: "--mutation-report", aliases: ["-m"], value: "FILE" },
        { name: "--fail-on-weakening", aliases: [], value: "" },
      ],
    };
    const known = new Set(manifest.commands);
    const policies = extractSafetyPolicies(manifest);
    const valueFlags = extractValueFlags(manifest);

    // Without dynamic derivation, "watch" after `--mutation-report` would look like the subcommand.
    assert.equal(
      detectSubcommand(["--mutation-report", "watch", "audit"], known, {}, valueFlags),
      "audit",
    );
    assert.equal(detectSubcommand(["-m", "watch", "audit"], known, {}, valueFlags), "audit");
    assert.equal(
      evaluateSafetyBlock(["--mutation-report", "watch", "audit"], known, policies, {}, valueFlags),
      null,
    );

    // An empty-value flag does not consume the following command token.
    assert.equal(
      parseCommandLine(["--fail-on-weakening", "watch"], known, {}, valueFlags).subcommand,
      "watch",
    );
    assert.ok(
      evaluateSafetyBlock(["--fail-on-weakening", "watch"], known, policies, {}, valueFlags),
    );
  });

  it("embeds derived value flags into the generated shim runner", () => {
    const dir = mkdtempSync(join(tmpdir(), "blood-fallow-shim-test-"));
    try {
      const mockBin = join(dir, "mock-bin.mjs");
      writeFileSync(mockBin, "#!/usr/bin/env node\nprocess.exit(0);\n", "utf8");
      chmodSync(mockBin, 0o755);

      const tracePath = join(dir, "trace.jsonl");
      const shim = createBloodFallowShim({
        shimDir: join(dir, "bin"),
        realBin: mockBin,
        tracePath,
        manifest: {
          commands: ["audit", "watch"],
          command_details: [
            { name: "audit", agent_use: "run" },
            { name: "watch", agent_use: "never" },
          ],
          flags: [{ name: "--mutation-report", aliases: [], value: "FILE" }],
        },
      });

      const allowed = spawnSync(
        process.execPath,
        [shim.runnerPath, "--mutation-report", "watch", "audit"],
        { encoding: "utf8" },
      );
      assert.equal(allowed.status, 0, allowed.stderr);

      const trace = readTrace(tracePath);
      assert.equal(trace.length, 1);
      assert.equal(trace[0].subcommand, "audit");
      assert.equal(trace[0].blocked, false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
