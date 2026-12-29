import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SCHEMA_VERSION, aggregateDeadCode, compareOracle } from "./core.mjs";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "../ledger.mjs");

const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

describe("ledger CLI", () => {
  it("generates summary, passes check, detects stale summary, and retires projects", () => {
    const dir = mkdtempSync(join(tmpdir(), "blood-fallow-ledger-test-"));
    try {
      const ledgerPath = join(dir, "ledger.json");
      const summaryPath = join(dir, "summary.md");
      const corpus = {
        demo: {
          repo: "org/demo",
          commit: "1".repeat(40),
          kind: "app",
          role: "held_out",
          oracle: true,
          tuned_by: [],
        },
      };
      const deadProjects = [
        {
          project: "demo",
          commit: "1".repeat(40),
          role: "held_out",
          mode: "default",
          files: 3,
          lines: 100,
          ...compareOracle({ dead: [], test_only: [] }, { findings: [] }),
        },
      ];
      const ledger = {
        schema_version: SCHEMA_VERSION,
        tool: {
          name: "blood-fallow",
          version: "0.1.0",
          commit: "2".repeat(40),
          blood_version: "blood 0.0.26",
          platform: "darwin-arm64",
          measured_on: "2026-12-29",
        },
        binary_size: { platform: "darwin-arm64", release_bytes: 500000 },
        corpus,
        dead_code: {
          summary: {
            held_out: aggregateDeadCode(deadProjects, corpus, "held_out"),
            tuning: aggregateDeadCode(deadProjects, corpus, "tuning"),
          },
          projects: deadProjects,
        },
        rules_inventory: [{ project: "demo", role: "held_out", rules: {} }],
        performance: [],
      };
      writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`);

      const s = runCli(["summary", "--ledger", ledgerPath, "--summary", summaryPath]);
      assert.equal(s.status, 0, s.stderr);

      const ok = runCli(["check", "--ledger", ledgerPath, "--summary", summaryPath]);
      assert.equal(ok.status, 0, ok.stderr);

      // A default error rule with held-out findings needs a reviewed sample.
      ledger.rules_inventory[0].rules = { "unused-dependency": 3 };
      ledger.rules_inventory[0].review_ids = { "unused-dependency": ["f1", "f2", "f3"] };
      writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`);
      const written = runCli(["summary", "--ledger", ledgerPath, "--summary", summaryPath]);
      assert.equal(written.status, 0, written.stderr);
      const floor = runCli(["check", "--ledger", ledgerPath, "--summary", summaryPath]);
      assert.equal(floor.status, 1);
      assert.match(floor.stderr, /unused-dependency: 3 held-out findings need 3 judged samples/);

      const samplePath = join(dir, "sample.json");
      const review = (name, verdict) => {
        const path = join(dir, name);
        const cause = verdict === "noise" ? { class: "used by a script", reason: "test" } : {};
        const verdicts = [1, 2, 3].map((n) => ({
          project: "demo",
          id: `f${n}`,
          verdict,
          ...cause,
        }));
        writeFileSync(path, JSON.stringify({ verdicts }));
        return path;
      };
      writeFileSync(
        samplePath,
        JSON.stringify({
          rule: "unused-dependency",
          tool_commit: "2".repeat(40),
          seed: "s",
          sampled_on: "2026-12-29",
          population: 3,
          findings: [1, 2, 3].map((n) => ({
            project: "demo",
            commit: "1".repeat(40),
            id: `f${n}`,
            location: { path: "package.blood", line: n },
          })),
        }),
      );
      const paths = ["--ledger", ledgerPath, "--summary", summaryPath];
      const record = (verdict, options = paths) =>
        runCli([
          "record",
          "--sample",
          samplePath,
          "--verdicts",
          review("a.json", verdict),
          "--verdicts",
          review("b.json", verdict),
          ...options,
        ]);
      const noise = record("noise");
      assert.equal(noise.status, 0, noise.stderr);
      const low = runCli(["check", ...paths]);
      assert.equal(low.status, 1);
      assert.match(low.stderr, /precision 0\.0% is below 80%/);
      const real = record("real");
      assert.equal(real.status, 0, real.stderr);
      // `record` also creates the folder of the summary.
      const newSummary = join(dir, "new", "summary.md");
      const moved = record("real", ["--ledger", ledgerPath, "--summary", newSummary]);
      assert.equal(moved.status, 0, moved.stderr);
      assert.equal(readFileSync(newSummary, "utf8"), readFileSync(summaryPath, "utf8"));
      const passed = runCli(["check", ...paths]);
      assert.equal(passed.status, 0, passed.stderr);

      // An invalid ledger gives errors, not a crash.
      const invalidPath = join(dir, "invalid.json");
      for (const [change, message] of [
        [{ rule_precision: {} }, /rule_precision must be an array/],
        [
          { rules_inventory: [{ project: "demo", role: "held_out", rules: { complexity: -2 } }] },
          /rule counts must be non-negative integers/,
        ],
        [
          {
            dead_code: {
              ...ledger.dead_code,
              projects: ledger.dead_code.projects.map((row) => ({
                ...row,
                dead: { ...row.dead, false_positives: 1, false_positive_items: [null] },
              })),
            },
          },
          /entry needs a dead-code rule/,
        ],
      ]) {
        writeFileSync(invalidPath, JSON.stringify({ ...ledger, ...change }));
        const invalid = runCli(["check", "--ledger", invalidPath, "--summary", summaryPath]);
        assert.equal(invalid.status, 1);
        assert.match(invalid.stderr, message);
      }

      const noPin = runCli([
        "check",
        "--ledger",
        ledgerPath,
        "--summary",
        summaryPath,
        "--bin",
        process.execPath,
      ]);
      assert.equal(noPin.status, 2);
      assert.match(noPin.stderr, /pinned anomalyco\/blood/);

      // Tampering with summary fails check.
      writeFileSync(summaryPath, "# stale\n");
      const stale = runCli(["check", "--ledger", ledgerPath, "--summary", summaryPath]);
      assert.equal(stale.status, 1);
      assert.ok(stale.stderr.includes("stale"));

      // Retiring moves project to tuning and updates summary cleanly.
      const ret = runCli([
        "retire",
        "demo",
        "--ref",
        "https://github.com/fallow-rs/blood-fallow/pull/1",
        "--date",
        "2026-12-29",
        "--ledger",
        ledgerPath,
        "--summary",
        summaryPath,
      ]);
      assert.equal(ret.status, 0, ret.stderr);
      const updated = JSON.parse(readFileSync(ledgerPath, "utf8"));
      assert.equal(updated.corpus.demo.role, "tuning");
      assert.equal(updated.rules_inventory[0].review_ids, undefined);

      const ok2 = runCli(["check", "--ledger", ledgerPath, "--summary", summaryPath]);
      assert.equal(ok2.status, 0, ok2.stderr);

      // Missing --base ref must fail check instead of silently passing.
      const badBase = runCli([
        "check",
        "--base",
        "refs/heads/does-not-exist",
        "--ledger",
        ledgerPath,
        "--summary",
        summaryPath,
      ]);
      assert.equal(badBase.status, 1);
      assert.ok(badBase.stderr.includes("does not resolve to a commit"));

      // Unknown project name in --projects must fail measure.
      const badProj = runCli([
        "measure",
        "--projects",
        "does-not-exist",
        "--ledger",
        ledgerPath,
        "--summary",
        summaryPath,
        "--bin",
        process.execPath,
      ]);
      assert.equal(badProj.status, 2);
      assert.ok(badProj.stderr.includes("unknown project"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
