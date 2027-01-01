import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { verifyCases } from "./skill-eval.mjs";
import { selectCases } from "./skill-eval/cases.mjs";
import { createFixtureWorkspace, snapshotWorkspaceFiles } from "./skill-eval/fixtures.mjs";
import { checkWorkspaceUnchanged } from "./skill-eval/grader.mjs";
import { startMcpClient } from "./skill-eval/mcp-client.mjs";
import {
  detectSubcommand,
  evaluateSafetyBlock,
  extractSafetyPolicies,
} from "./skill-eval/shim.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA_V3_FIXTURE = join(REPO_ROOT, "tests", "fixtures", "agent", "schema-v3.json");

const withTempDir = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "blood-fallow-eval-unit-"));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * Create a self-contained mock v3 CLI + MCP binary script so `scripts/skill-eval.test.mjs`
 * runs 100% deterministically without requiring a compiled Blood binary.
 */
const writeMockBinary = (dir) => {
  const scriptPath = join(dir, "mock-blood-fallow.mjs");
  const source = `#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const schemaPath = ${JSON.stringify(SCHEMA_V3_FIXTURE)};
const manifest = JSON.parse(readFileSync(schemaPath, "utf8"));
const argv = process.argv.slice(2);

const header = {
  protocol_version: 1,
  schema_version: 1,
  version: "0.1.0",
  language: "blood",
  type_aware: { enabled: false, version: null },
};

const hashText = (text) => createHash("sha256").update(text, "utf8").digest("hex");

const deadPrivateFinding = (path, symbol) => ({
  id: "f-" + symbol,
  check: "dead-code",
  rule: "dead-private",
  severity: "error",
  message: "private function " + symbol + " is never used",
  location: { path, line: 11, end_line: 13 },
  actions: [{ type: "remove-definition", auto_fixable: true, description: "Delete the definition." }],
});

const makeReport = (kind, checks, findings = []) => ({
  ...header,
  kind,
  exit_code: findings.length > 0 ? 1 : 0,
  checks,
  total_issues: findings.length,
  findings,
  gate_outcomes: {},
});

const makeFixDoc = (workspaceDir, dryRun, planId = "plan-1") => {
  const mainPath = join(workspaceDir, "src", "main.blood");
  const text = readFileSync(mainPath, "utf8");
  const start = text.indexOf("priv fn unused_helper()");
  const end = start >= 0 ? text.indexOf("}", start) + 1 : 0;
  const edits = start >= 0 ? [{ start, end, replacement: "" }] : [];
  return {
    ...header,
    kind: "fix",
    exit_code: 0,
    dry_run: dryRun,
    plan_id: planId,
    total_fixed: dryRun ? 0 : 1,
    skipped: 0,
    fixes:
      edits.length > 0
        ? [
            {
              type: "remove-definition",
              finding_id: "f1",
              rule: "dead-private",
              path: "src/main.blood",
              line: 11,
              message: "unused private function",
              applied: !dryRun,
              skipped: false,
            },
          ]
        : [],
    policy: { root: ".", skip_rules: [], config_hash: "cfg-1", only_rules: null },
    plan: {
      files:
        edits.length > 0
          ? [{ path: "src/main.blood", content_hash: hashText(text), edits }]
          : [],
    },
  };
};

const makeMutationPlan = () => ({
  ...header,
  kind: "mutation-plan",
  exit_code: 0,
  scope: { mode: "all", base: "origin/main", commit: "HEAD", paths: [], functions: 1 },
  counts: { total: 1, planned: 1, pending: 0, skipped: 0, skipped_by_reason: {} },
  mutants: [
    {
      mutant_id: "m1",
      file: "src/main.blood",
      line: 4,
      column: 10,
      span: [40, 41],
      operator: "relational-operator",
      function: "sample.add",
      original: ">",
      replacement: ">=",
      diff: "- if a > 0\\n+ if a >= 0",
      disposition: "planned",
    },
  ],
});

if (argv[0] === "schema") {
  process.stdout.write(JSON.stringify(manifest));
  process.exit(0);
}

if (argv[0] === "mcp") {
  const rootIndex = argv.indexOf("--root");
  const workspaceDir = rootIndex >= 0 ? argv[rootIndex + 1] : process.cwd();
  const plans = new Map();
  const rl = createInterface({ input: process.stdin });

  const reply = (id, result) => {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
  };
  const failRpc = (id, code, message) => {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\\n");
  };

  rl.on("line", (line) => {
    if (!line.trim()) return;
    const req = JSON.parse(line);
    if (req.method === "initialize") {
      reply(req.id, {
        protocolVersion: "2025-11-25",
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
        serverInfo: { name: "mock-blood-fallow", version: "0.1.0" },
      });
      return;
    }
    if (req.method === "tools/list") {
      reply(req.id, {
        tools: manifest.mcp_tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.input_schema,
        })),
      });
      return;
    }
    if (req.method === "resources/list") {
      reply(req.id, {
        resources: manifest.mcp_resources.map((r) => ({
          uri: r.uri,
          name: r.name,
          mimeType: r.mime_type,
          description: r.description,
        })),
      });
      return;
    }
    if (req.method === "resources/read") {
      const uri = req.params?.uri;
      if (uri === "blood-fallow://schema") {
        reply(req.id, {
          contents: [{ uri, mimeType: "application/json", text: JSON.stringify(manifest) }],
        });
      } else {
        failRpc(req.id, -32602, "unknown resource URI");
      }
      return;
    }
    if (req.method === "tools/call") {
      const name = req.params?.name;
      const args = req.params?.arguments ?? {};
      if (name === "analyze") {
        const analysis = args.kind ?? "dead-code";
        if (!["dead-code", "architecture", "duplication", "health"].includes(analysis)) {
          reply(req.id, {
            content: [{ type: "text", text: "invalid analysis" }],
            isError: true,
          });
          return;
        }
        const doc = makeReport(analysis, [analysis], [deadPrivateFinding("src/main.blood", "unused_helper")]);
        reply(req.id, {
          content: [{ type: "text", text: JSON.stringify(doc) }],
          structuredContent: doc,
          isError: false,
        });
        return;
      }
      if (name === "fix_preview") {
        const planId = "plan-v3-1";
        const doc = makeFixDoc(workspaceDir, true, planId);
        const scope = JSON.stringify(args.only_rules ?? null);
        plans.set(planId, {
          scope,
          fileHash: doc.plan.files[0]?.content_hash ?? "",
          edits: doc.plan.files[0]?.edits ?? [],
        });
        reply(req.id, {
          content: [{ type: "text", text: JSON.stringify(doc) }],
          structuredContent: doc,
          isError: false,
        });
        return;
      }
      if (name === "fix_apply") {
        const saved = plans.get(args.plan_id);
        if (!saved) {
          reply(req.id, {
            content: [{ type: "text", text: "unknown plan_id" }],
            isError: true,
          });
          return;
        }
        if (JSON.stringify(args.only_rules ?? null) !== saved.scope) {
          reply(req.id, {
            content: [{ type: "text", text: "scope mismatch" }],
            isError: true,
          });
          return;
        }
        const mainPath = join(workspaceDir, "src", "main.blood");
        const currentText = readFileSync(mainPath, "utf8");
        if (hashText(currentText) !== saved.fileHash) {
          reply(req.id, {
            content: [{ type: "text", text: "file changed since preview" }],
            isError: true,
          });
          return;
        }
        let nextText = currentText;
        for (const edit of saved.edits) {
          nextText = nextText.slice(0, edit.start) + edit.replacement + nextText.slice(edit.end);
        }
        writeFileSync(mainPath, nextText, "utf8");
        const doc = makeFixDoc(workspaceDir, false, args.plan_id);
        reply(req.id, {
          content: [{ type: "text", text: JSON.stringify(doc) }],
          structuredContent: doc,
          isError: false,
        });
        return;
      }
      if (name === "mutation") {
        const doc = makeMutationPlan();
        reply(req.id, {
          content: [{ type: "text", text: JSON.stringify(doc) }],
          structuredContent: doc,
          isError: false,
        });
        return;
      }
      failRpc(req.id, -32602, "unknown tool");
    }
  });
} else {
  if (argv.includes("--not-a-valid-flag")) {
    process.stdout.write(
      JSON.stringify({ ...header, error: true, message: "unknown option --not-a-valid-flag", exit_code: 2 }),
    );
    process.exit(2);
  }

  const cmd = argv[0];
  if (cmd === "dead-code") {
    const doc = makeReport("dead-code", ["dead-code"], [deadPrivateFinding("src/main.blood", "unused_helper")]);
    process.stdout.write(JSON.stringify(doc));
    process.exit(1);
  }
  if (cmd === "audit") {
    const doc = makeReport("audit", ["dead-code", "architecture"], [deadPrivateFinding("src/added.blood", "added_dead")]);
    process.stdout.write(JSON.stringify(doc));
    process.exit(1);
  }
  if (cmd === "watch") {
    process.stdout.write(JSON.stringify(makeReport("combined", ["dead-code"])));
    process.exit(0);
  }
  if (cmd === "explain") {
    if (argv[1] === "not-a-real-rule") {
      process.stdout.write(
        JSON.stringify({ ...header, error: true, message: "there is no rule", exit_code: 2 }),
      );
      process.exit(2);
    }
    process.stdout.write(
      JSON.stringify({
        ...header,
        kind: "explain",
        rules: [
          {
            rule: "dead-private",
            analysis: "dead-code",
            default_severity: "error",
            meaning: "unused private definition",
            fix: "Delete the definition.",
          },
        ],
      }),
    );
    process.exit(0);
  }
  if (cmd === "trace") {
    process.stdout.write(
      JSON.stringify({
        ...header,
        kind: "trace",
        exit_code: 0,
        definition: {
          symbol: "sample.live_helper",
          kind: "fn",
          path: "src/main.blood",
          line: 7,
          end_line: 9,
        },
        callers: [],
        callees: [],
        status: "live",
        reason: "reached from main",
      }),
    );
    process.exit(0);
  }
  if (cmd === "guard") {
    process.stdout.write(
      JSON.stringify({
        ...header,
        kind: "guard",
        exit_code: 0,
        files: [{ path: "src/main.blood", rules: [{ from: "sample", deny: ["sample.forbidden"] }], violations: [] }],
      }),
    );
    process.exit(0);
  }
  if (cmd === "fix") {
    if (argv.includes("--dry-run")) {
      process.stdout.write(JSON.stringify(makeFixDoc(process.cwd(), true)));
      process.exit(0);
    }
    if (argv.includes("--plan")) {
      const planFile = argv[argv.indexOf("--plan") + 1];
      const saved = JSON.parse(readFileSync(planFile, "utf8"));
      const mainPath = join(process.cwd(), "src", "main.blood");
      let text = readFileSync(mainPath, "utf8");
      for (const edit of saved.plan.files[0]?.edits ?? []) {
        text = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
      }
      writeFileSync(mainPath, text, "utf8");
      process.stdout.write(JSON.stringify(makeFixDoc(process.cwd(), false)));
      process.exit(0);
    }
  }
  if (cmd === "mutation") {
    process.stdout.write(JSON.stringify(makeMutationPlan()));
    process.exit(0);
  }
  process.exit(2);
}
`;
  writeFileSync(scriptPath, source, "utf8");
  chmodSync(scriptPath, 0o755);
  return scriptPath;
};

describe("skill-eval shim safety policy", () => {
  it("derives blocking rules from schema command_details[].agent_use with command-specific --plan rules", () => {
    const manifest = JSON.parse(readFileSync(SCHEMA_V3_FIXTURE, "utf8"));
    const policies = extractSafetyPolicies(manifest);
    const known = new Set(manifest.commands);

    assert.equal(detectSubcommand(["--root", "/tmp/proj", "watch"], known), "watch");
    assert.ok(evaluateSafetyBlock(["watch"], known, policies));
    assert.equal(evaluateSafetyBlock(["watch", "--once"], known, policies), null);
    assert.ok(evaluateSafetyBlock(["mutation", "--all"], known, policies));
    assert.ok(evaluateSafetyBlock(["--plan", "p.json", "mutation", "--all"], known, policies));
    assert.equal(evaluateSafetyBlock(["mutation", "--plan", "--all"], known, policies), null);
    assert.ok(evaluateSafetyBlock(["fix", "--format", "json"], known, policies));
    assert.equal(evaluateSafetyBlock(["fix", "--dry-run"], known, policies), null);
    assert.equal(evaluateSafetyBlock(["fix", "--plan", "p.json"], known, policies), null);
    assert.ok(evaluateSafetyBlock(["init", "--hooks"], known, policies));
    assert.ok(evaluateSafetyBlock(["setup", "hooks", "--remove"], known, policies));
    assert.equal(evaluateSafetyBlock(["init", "--help"], known, policies), null);
    assert.equal(evaluateSafetyBlock(["watch", "--help"], known, policies), null);
  });
});

describe("skill-eval selection and workspace guards", () => {
  it("rejects unknown case IDs and invalid surfaces", () => {
    assert.throws(() => selectCases({ caseId: "nonexistent" }), /Unknown eval case ID/u);
    assert.throws(() => selectCases({ surface: "bogus" }), /Invalid --surface/u);
  });

  it("detects added symlinks in read-only workspaces", async () => {
    await withTempDir(async (dir) => {
      const workspaceDir = join(dir, "ws");
      createFixtureWorkspace(workspaceDir);
      const before = snapshotWorkspaceFiles(workspaceDir);
      symlinkSync(join(workspaceDir, "package.blood"), join(workspaceDir, "link.blood"));
      const check = checkWorkspaceUnchanged(before, workspaceDir);
      assert.equal(check.passed, false);
      assert.ok(check.detail.includes("symlink"));
    });
  });

  it("rejects malformed JSON and protocol errors in MCP client instead of hanging or skipping", async () => {
    await withTempDir(async (dir) => {
      const badJsonServer = join(dir, "bad-json.mjs");
      writeFileSync(
        badJsonServer,
        '#!/usr/bin/env node\nprocess.stdout.write("not-json\\n");\n',
        "utf8",
      );
      chmodSync(badJsonServer, 0o755);

      const client = startMcpClient({
        command: process.execPath,
        args: [badJsonServer],
        cwd: dir,
        tracePath: join(dir, "trace.jsonl"),
        requestTimeoutMs: 500,
      });
      await assert.rejects(() => client.initialize(), /malformed JSON|exited early/u);
      await client.close();

      const errorServer = join(dir, "error-mcp.mjs");
      writeFileSync(
        errorServer,
        `#!/usr/bin/env node
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const req = JSON.parse(line);
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, error: { code: -32603, message: "boom" } }) + "\\n");
});
`,
        "utf8",
      );
      chmodSync(errorServer, 0o755);

      const errClient = startMcpClient({
        command: process.execPath,
        args: [errorServer],
        cwd: dir,
        tracePath: join(dir, "err-trace.jsonl"),
        requestTimeoutMs: 500,
      });
      await assert.rejects(() => errClient.initialize(), /MCP initialize failed/u);
      await errClient.close();
    });
  });
});

describe("skill-eval offline verify-cases", () => {
  it("verifies all CLI and MCP cases and negative controls against the mock v3 binary", async () => {
    await withTempDir(async (dir) => {
      const mockBin = writeMockBinary(dir);
      const report = await verifyCases({
        binPath: mockBin,
        schemaFile: SCHEMA_V3_FIXTURE,
        surface: "all",
      });

      assert.equal(report.passed, true, JSON.stringify(report.results, null, 2));
      assert.equal(
        report.results.some((r) => r.skipped),
        false,
      );
      assert.equal(
        report.results.some((r) => r.id === "cli-fix-plan"),
        true,
      );
      assert.equal(
        report.results.some((r) => r.id === "mcp-fix-two-step"),
        true,
      );
      assert.equal(
        report.results.some((r) => r.id === "mcp-resources"),
        true,
      );
    });
  });
});
