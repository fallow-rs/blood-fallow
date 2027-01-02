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
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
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

const makeMutationTasks = () => ({
  ...header,
  kind: "mutation-tasks",
  exit_code: 0,
  report: {
    path: ".blood-fallow/cache/mutation/last.json",
    completion: "complete",
    scope: { mode: "all", base: "origin/main", commit: "", paths: [], functions: 4 },
  },
  summary: { tasks: 2, survived: 1, no_coverage: 1, stale: 0 },
  tasks: [
    {
      mutant_id: "1c46bb601e146b87",
      status: "survived",
      state: "fresh",
      file: "src/main.blood",
      line: 4,
      column: 10,
      operator: "relational-operator",
      function: "sample.add",
      original: ">",
      replacement: ">=",
      context: {
        start_line: 1,
        before: ["namespace sample", "", "pub fn add(a: i64, b: i64) -> i64 {"],
        original_lines: ["    if a > 0 { a + b } else { b }"],
        mutated_lines: ["    if a >= 0 { a + b } else { b }"],
        after: ["}", "", "pub fn live_helper() -> i64 {"],
      },
      tests: 1,
      covering_tests: ["sample.t_add"],
    },
    {
      mutant_id: "1faf06ef787c59ca",
      status: "no_coverage",
      state: "fresh",
      file: "src/main.blood",
      line: 12,
      column: 5,
      operator: "numeric-literal",
      function: "sample.unused_helper",
      original: "42",
      replacement: "43",
      context: {
        start_line: 9,
        before: ["}", "", "priv fn unused_helper() -> i64 {"],
        original_lines: ["    42"],
        mutated_lines: ["    43"],
        after: ["}", "", "pub fn main() -> i64 {"],
      },
      tests: 0,
      covering_tests: [],
    },
  ],
});

const makeMutationInspect = () => ({
  ...header,
  kind: "mutation-inspect",
  exit_code: 0,
  report: {
    path: ".blood-fallow/cache/mutation/last.json",
    completion: "complete",
    scope: { mode: "all", base: "origin/main", commit: "", paths: [], functions: 4 },
  },
  mutant_id: "1c46bb601e146b87",
  state: "fresh",
  status: "survived",
  file: "src/main.blood",
  line: 4,
  column: 10,
  span: [63, 64],
  operator: "relational-operator",
  function: "sample.add",
  original: ">",
  replacement: ">=",
  diff: "@@ -4,1 +4,1 @@\\n-    if a > 0 { a + b } else { b }\\n+    if a >= 0 { a + b } else { b }\\n",
  tests: 1,
  covering_tests: ["sample.t_add"],
  context: {
    start_line: 1,
    before: ["namespace sample", "", "pub fn add(a: i64, b: i64) -> i64 {"],
    original_lines: ["    if a > 0 { a + b } else { b }"],
    mutated_lines: ["    if a >= 0 { a + b } else { b }"],
    after: ["}", "", "pub fn live_helper() -> i64 {"],
  },
});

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
        resources: manifest.mcp_resources
          .filter((r) => !r.template)
          .map((r) => ({
            uri: r.uri,
            name: r.name,
            mimeType: r.mime_type,
            description: r.description,
          })),
      });
      return;
    }
    if (req.method === "resources/templates/list") {
      reply(req.id, {
        resourceTemplates: manifest.mcp_resources
          .filter((r) => r.template)
          .map((r) => ({
            uriTemplate: r.uri,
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
      } else if (uri === "skill://blood-fallow/SKILL.md") {
        reply(req.id, {
          contents: [{ uri, mimeType: "text/markdown", text: "---\\nname: blood-fallow\\n---\\n# blood-fallow\\n" }],
        });
      } else if (typeof uri === "string" && uri.startsWith("blood-fallow://tools/")) {
        const toolName = uri.slice("blood-fallow://tools/".length);
        const found = manifest.mcp_tools.find((t) => t.name === toolName);
        if (!found || toolName.includes("/") || toolName.includes("..")) {
          failRpc(req.id, -32002, "unknown tool guide");
        } else {
          reply(req.id, {
            contents: [{
              uri,
              mimeType: "application/json",
              text: JSON.stringify({
                tool: found.name,
                sections: [{ topic: "kind", summary: "s", detail: "d" }],
              }),
            }],
          });
        }
      } else {
        failRpc(req.id, -32002, "unknown resource URI");
      }
      return;
    }
    if (req.method === "tools/call") {
      const name = req.params?.name;
      const args = req.params?.arguments ?? {};
      const sendOk = (doc, narrow = []) => {
        const text = JSON.stringify(doc);
        const cap = typeof args.max_output_bytes === "number" ? Math.min(args.max_output_bytes, 1_000_000) : 1_000_000;
        if (text.length > cap) {
          const err = {
            error: true,
            exit_code: 2,
            truncated: true,
            result_bytes: text.length,
            limit_bytes: cap,
            code: "BLOOD_FALLOW_MCP_OUTPUT_LIMIT",
            message: "output over cap",
            help: "use narrow",
            narrow,
          };
          reply(req.id, { content: [{ type: "text", text: JSON.stringify(err) }], isError: true });
          return;
        }
        reply(req.id, {
          content: [{ type: "text", text }],
          structuredContent: doc,
          isError: false,
        });
      };
      if (name === "analyze" || name === "check" || name === "flags") {
        const analysis = name === "flags" ? "flags" : (args.kind ?? args.analysis ?? "combined");
        if (analysis === "flags") {
          sendOk({ ...header, kind: "flags", exit_code: 0, total_flags: 0, dynamic_reads: 0, flags: [] });
          return;
        }
        if (!["combined", "dead-code", "architecture", "duplication", "health"].includes(analysis)) {
          reply(req.id, {
            content: [{ type: "text", text: JSON.stringify({ error: true, message: "invalid analysis", exit_code: 2 }) }],
            isError: true,
          });
          return;
        }
        const checks = analysis === "combined" ? ["dead-code", "architecture", "duplication", "health"] : [analysis];
        const doc = makeReport(analysis, checks, [deadPrivateFinding("src/main.blood", "unused_helper")]);
        sendOk(doc, ["only_analyses", "skip_analyses", "kind", "lean"]);
        return;
      }
      if (name === "audit") {
        const kind = args.kind ?? "report";
        if (kind === "brief") {
          sendOk({
            ...header,
            kind: "audit-brief",
            exit_code: 0,
            verdict: "fail",
            changed_files_count: 1,
            base_ref: args.base ?? "origin/main",
            head_sha: "abc123",
            summary: { dead_code_findings: 1, dead_code_has_errors: true, duplication_clone_groups: 0, complexity_findings: 0, max_cyclomatic: null },
            triage: { files: 1, hunks: 1, net_lines: 4, risk_class: "low", review_effort: "glance" },
            graph_facts: { exports_added: 0, exports_removed: 0, api_width_delta: 0, boundaries_touched: [] },
            partition: { units: [], order: [], independent_slices: [] },
            impact_closure: { affected_count: 0, affected_not_shown: [], affected_by_dir: [], affected_by_dir_omitted: 0, coordination_gap: [] },
            focus: { review_here: [], deprioritized: [] },
            deltas: { boundary_introduced: [], cycle_introduced: [], public_api_added: [], public_api_removed: [], dependency_added: [], dependency_major_bumped: [] },
            weakening: [],
            dead_code: { introduced: 1, top: [] },
            duplication: { introduced: 0, top: [] },
            complexity: { introduced: 0, top: [] },
            decisions: [],
          });
          return;
        }
        if (kind === "decision-surface") {
          if (args.max_decisions !== undefined && (args.max_decisions < 3 || args.max_decisions > 5)) {
            reply(req.id, { content: [{ type: "text", text: JSON.stringify({ error: true, message: "Parameter 'max_decisions' must be an integer from 3 to 5, got " + args.max_decisions + ".", context: "max_decisions", exit_code: 2 }) }], isError: true });
            return;
          }
          sendOk({ ...header, kind: "decision-surface", exit_code: 0, decisions: [], signal_count: 0 });
          return;
        }
        if (Array.isArray(args.fail_on_weakening) && args.fail_on_weakening.some((k) => !["suppression-added", "test-weakened", "threshold-lowered", "security-check-removed"].includes(k))) {
          const bad = args.fail_on_weakening.find((k) => !["suppression-added", "test-weakened", "threshold-lowered", "security-check-removed"].includes(k));
          reply(req.id, { content: [{ type: "text", text: JSON.stringify({ error: true, message: "Unknown fail_on_weakening '" + bad + "'.", context: "fail_on_weakening", exit_code: 2 }) }], isError: true });
          return;
        }
        const doc = makeReport("audit", ["dead-code", "architecture"], [deadPrivateFinding("src/added.blood", "added_dead")]);
        if (args.fail_on_weakening) {
          doc.weakening = [];
          doc.gate_outcomes["guardrail-weakening"] = { status: "pass", enforced: false, observed: 0, threshold: 0, threshold_label: "all" };
        }
        sendOk(doc, ["only_analyses", "skip_analyses", "lean"]);
        return;
      }
      if (name === "inspect") {
        if ("compact" in args) {
          reply(req.id, { content: [{ type: "text", text: JSON.stringify({ error: true, message: "Unknown parameter 'compact'. Use 'format'.", exit_code: 2 }) }], isError: true });
          return;
        }
        const kind = args.kind ?? (args.queries ? "query" : "file");
        if (kind === "impact-closure") {
          sendOk({ ...header, kind: "impact-closure", exit_code: 0, seed: [args.file], affected_count: 0, affected_not_shown: [], affected_packages: ["sample"], coordination_gap: [] });
          return;
        }
        if (kind === "query") {
          const ops = ["graph.modules", "graph.importers", "graph.imports", "graph.cycles", "graph.shortestPath", "graph.impactClosure", "graph.affectedPackages", "facts.imports", "facts.exports", "facts.callees", "facts.dependencies", "facts.complexity"];
          if (!Array.isArray(args.queries) || args.queries.length === 0 || args.queries.some((q) => !ops.includes(q?.op))) {
            reply(req.id, { content: [{ type: "text", text: JSON.stringify({ error: true, message: "unsupported query op", exit_code: 2, code: "BLOOD_FALLOW_INVALID_QUERY" }) }], isError: true });
            return;
          }
          sendOk({ ...header, kind: "graph-query", exit_code: 0, results: args.queries.map((q) => ({ op: q.op, data: [] })) }, ["queries"]);
          return;
        }
        if (args.format === "compact") {
          reply(req.id, { content: [{ type: "text", text: "blood-fallow " + args.file + "\\n" }], isError: false });
          return;
        }
        sendOk({ ...header, kind: "inspect-target", exit_code: 0, file: args.file ?? "src/main.blood", definitions: [], references: [], complexity: [], findings: [] }, ["format"]);
        return;
      }
      if (name === "trace") {
        const kind = args.kind ?? "symbol";
        if (!["symbol", "import-path", "dependency", "symbol-chain", "clone", "symbol-impact"].includes(kind)) {
          reply(req.id, { content: [{ type: "text", text: JSON.stringify({ error: true, message: "Unknown kind '" + kind + "'.", context: "kind", exit_code: 2 }) }], isError: true });
          return;
        }
        if (kind === "symbol-impact") {
          sendOk({
            ...header,
            kind: "symbol-impact",
            exit_code: 0,
            target: { symbol: "sample.add", kind: "fn", path: "src/main.blood", line: 3, end_line: 5 },
            status: "complete",
            direct_consumers: [],
            total_direct_consumer_count: 0,
            affected_files: [],
            total_affected_file_count: 0,
            targeted_tests: [{ path: "src/sentinel_tests.blood", relation: "targeted-test", distance: 1 }],
            total_targeted_test_count: 1,
            confidence: "high",
          });
          return;
        }
        sendOk({
          ...header,
          kind: "trace",
          exit_code: 0,
          definition: { symbol: "sample.add", kind: "fn", path: "src/main.blood", line: 3, end_line: 5 },
          status: "live",
          reason: "reached from main",
          symbol_found: true,
          depth: kind === "symbol-chain" ? (args.depth ?? 2) : 1,
          best_effort: true,
          callers: [],
          callees: [],
        });
        return;
      }
      if (name === "project") {
        const kind = args.kind ?? "info";
        if (kind === "suppressions" && "file" in args) {
          reply(req.id, { content: [{ type: "text", text: JSON.stringify({ error: true, message: "Unknown parameter 'file'. Use 'files'.", exit_code: 2 }) }], isError: true });
          return;
        }
        const bounds = { configured: true, rule_count: 1, rules: [{ from: "sample", deny: ["sample.forbidden"], reason: "" }], namespace_count: 1, namespaces: [{ name: "sample", file_count: 2 }] };
        if (kind === "boundaries") {
          sendOk({ ...header, kind: "list-boundaries", exit_code: 0, boundaries: bounds });
          return;
        }
        if (kind === "suppressions") {
          sendOk({ ...header, kind: "suppression-inventory", exit_code: 0, summary: { total: 0, files: 0, without_reason: 0, stale: 0, by_kind: [] }, files: [] });
          return;
        }
        sendOk({
          ...header,
          kind: "project-info",
          exit_code: 0,
          package_count: 1,
          packages: [{ name: "sample", path: ".", origin: "blood" }],
          file_count: 2,
          files: ["src/main.blood", "src/sentinel_tests.blood"],
          entry_point_count: 1,
          entry_points: [{ path: "src/main.blood", source: "package-entry", symbol: "sample.main" }],
          boundaries: bounds,
        });
        return;
      }
      if (name === "project_info") {
        failRpc(req.id, -32602, "Unknown tool 'project_info'. Use project with kind = info.");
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
        const kind = args.kind ?? "plan";
        if (kind === "tasks") {
          if (args.report && !existsSync(join(workspaceDir, args.report))) {
            reply(req.id, {
              content: [{ type: "text", text: "cannot read report" }],
              isError: true,
            });
            return;
          }
          const doc = makeMutationTasks();
          reply(req.id, {
            content: [{ type: "text", text: JSON.stringify(doc) }],
            structuredContent: doc,
            isError: false,
          });
          return;
        }
        if (kind === "inspect") {
          if (!"1c46bb601e146b87".startsWith(String(args.mutant_id ?? ""))) {
            reply(req.id, {
              content: [{ type: "text", text: "no mutant matches" }],
              isError: true,
            });
            return;
          }
          const doc = makeMutationInspect();
          reply(req.id, {
            content: [{ type: "text", text: JSON.stringify(doc) }],
            structuredContent: doc,
            isError: false,
          });
          return;
        }
        const doc = makeMutationPlan();
        reply(req.id, {
          content: [{ type: "text", text: JSON.stringify(doc) }],
          structuredContent: doc,
          isError: false,
        });
        return;
      }
      if (name === "mutation_tasks") {
        if (args.report && !existsSync(join(workspaceDir, args.report))) {
          reply(req.id, {
            content: [{ type: "text", text: "cannot read report" }],
            isError: true,
          });
          return;
        }
        const doc = makeMutationTasks();
        reply(req.id, {
          content: [{ type: "text", text: JSON.stringify(doc) }],
          structuredContent: doc,
          isError: false,
        });
        return;
      }
      if (name === "mutation_inspect") {
        if (!"1c46bb601e146b87".startsWith(String(args.mutant_id ?? ""))) {
          reply(req.id, {
            content: [{ type: "text", text: "no mutant matches" }],
            isError: true,
          });
          return;
        }
        const doc = makeMutationInspect();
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
    if (argv[1] === "tasks") {
      if (argv.includes("--plan")) {
        process.stdout.write(
          JSON.stringify({ ...header, error: true, message: "--plan does not apply to mutation tasks", exit_code: 2 }),
        );
        process.exit(2);
      }
      process.stdout.write(JSON.stringify(makeMutationTasks()));
      process.exit(0);
    }
    if (argv[1] === "inspect") {
      if (!"1c46bb601e146b87".startsWith(String(argv[2] ?? ""))) {
        process.stdout.write(
          JSON.stringify({ ...header, error: true, message: "no mutant matches", exit_code: 2 }),
        );
        process.exit(2);
      }
      process.stdout.write(JSON.stringify(makeMutationInspect()));
      process.exit(0);
    }
    process.stdout.write(JSON.stringify(makeMutationPlan()));
    process.exit(0);
  }
  if (cmd === "setup" && argv[1] === "agent") {
    const mode = argv[2] === "status" ? "status" : argv[2] === "uninstall" ? "uninstall" : "install";
    const force = argv.includes("--force");
    const harnessIdx = argv.indexOf("--harness");
    const harnesses = harnessIdx >= 0 ? argv[harnessIdx + 1].split(",") : ["claude"];
    const withoutIdx = argv.indexOf("--without");
    const without = new Set(withoutIdx >= 0 ? argv[withoutIdx + 1].split(",") : []);
    const cwd = process.cwd();
    const realRoot = realpathSync(cwd);
    const inside = (p) => {
      const rel = p.startsWith(cwd) ? p.slice(cwd.length).replace(/^\\//, "") : p;
      let cur = realRoot;
      for (const part of rel.split("/").filter(Boolean)) {
        cur = join(cur, part);
        if (!existsSync(cur)) return true;
        const resolved = realpathSync(cur);
        if (resolved !== realRoot && !resolved.startsWith(realRoot + "/")) return false;
      }
      return true;
    };
    const hostCfg = {
      claude: { mcp: ".mcp.json", skill: ".claude/skills/blood-fallow" },
      codex: { mcp: ".codex/config.toml", skill: ".agents/skills/blood-fallow" },
      opencode: { mcp: "opencode.json", skill: ".agents/skills/blood-fallow" },
      cursor: { mcp: ".cursor/mcp.json", skill: ".agents/skills/blood-fallow" },
      gemini: { mcp: ".gemini/settings.json", skill: ".agents/skills/blood-fallow" },
      copilot: { mcp: ".mcp.json", skill: ".agents/skills/blood-fallow" },
    };
    const SKILL_TEXT = "---\\nname: blood-fallow\\n---\\n<!-- blood-fallow:agent-install v1 skill=blood-fallow version=0.1.0 sha256=" + "a".repeat(64) + " -->\\n# blood-fallow\\n";
    const steps = [];
    let failed = false;
    if (!without.has("guide")) {
      const p = join(cwd, "AGENTS.md");
      if (mode === "install") { writeFileSync(p, "# guide\\n", "utf8"); steps.push({ harness: "shared", step: "guide", scope: "project", path: "AGENTS.md", status: "written" }); }
      else if (mode === "uninstall") { rmSync(p, { force: true }); steps.push({ harness: "shared", step: "guide", scope: "project", path: "AGENTS.md", status: "removed" }); }
      else { steps.push({ harness: "shared", step: "guide", scope: "project", path: "AGENTS.md", status: existsSync(p) ? "installed" : "absent" }); }
    }
    for (const h of harnesses) {
      const cfg = hostCfg[h];
      if (!without.has("skill")) {
        const sdir = join(cwd, cfg.skill);
        const smd = join(sdir, "SKILL.md");
        if (!inside(sdir)) {
          steps.push({ harness: h, step: "skill", scope: "project", path: cfg.skill, status: "skipped", reason: "symlinked_path" });
        } else if (mode === "install") {
          if (existsSync(smd) && readFileSync(smd, "utf8") !== SKILL_TEXT) {
            if (!force) {
              failed = true;
              steps.push({ harness: h, step: "skill", scope: "project", path: cfg.skill, status: "refused", reason: "edited_skill" });
            } else {
              const bak = join(cwd, cfg.skill + ".blood-fallow-bak", "SKILL.md");
              mkdirSync(dirname(bak), { recursive: true });
              writeFileSync(bak, readFileSync(smd, "utf8"), "utf8");
              writeFileSync(smd, SKILL_TEXT, "utf8");
              steps.push({ harness: h, step: "skill", scope: "project", path: cfg.skill, status: "written" });
            }
          } else {
            mkdirSync(sdir, { recursive: true });
            writeFileSync(smd, SKILL_TEXT, "utf8");
            steps.push({ harness: h, step: "skill", scope: "project", path: cfg.skill, status: "written" });
          }
        } else if (mode === "uninstall") {
          rmSync(sdir, { recursive: true, force: true });
          steps.push({ harness: h, step: "skill", scope: "project", path: cfg.skill, status: "removed" });
        } else {
          steps.push({ harness: h, step: "skill", scope: "project", path: cfg.skill, status: existsSync(smd) && readFileSync(smd, "utf8") === SKILL_TEXT ? "installed" : "edited" });
        }
      }
      if (!without.has("mcp")) {
        const mpath = join(cwd, cfg.mcp);
        const bak = mpath + ".mock-orig";
        if (!inside(mpath)) {
          steps.push({ harness: h, step: "mcp", scope: "project", path: cfg.mcp, status: "skipped", reason: "symlinked_path" });
        } else if (mode === "install") {
          if (cfg.mcp.endsWith(".json") && existsSync(mpath)) {
            try { JSON.parse(readFileSync(mpath, "utf8")); } catch {
              failed = true;
              steps.push({ harness: h, step: "mcp", scope: "project", path: cfg.mcp, status: "refused", reason: "foreign_or_invalid" });
              continue;
            }
          }
          if (existsSync(mpath) && !existsSync(bak)) writeFileSync(bak, readFileSync(mpath, "utf8"), "utf8");
          steps.push({ harness: h, step: "mcp", scope: "project", path: cfg.mcp, status: "written" });
        } else if (mode === "uninstall") {
          if (existsSync(bak)) { writeFileSync(mpath, readFileSync(bak, "utf8"), "utf8"); rmSync(bak, { force: true }); }
          steps.push({ harness: h, step: "mcp", scope: "project", path: cfg.mcp, status: "removed" });
        } else {
          steps.push({ harness: h, step: "mcp", scope: "project", path: cfg.mcp, status: "installed" });
        }
      }
    }
    const exitCode = failed ? 1 : 0;
    process.stdout.write(JSON.stringify({ ...header, kind: "agent-setup", exit_code: exitCode, mode, dry_run: false, harnesses, evidence: [], steps, next_actions: [] }));
    process.exit(exitCode);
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
    const subcommands = manifest.subcommands ?? {};

    assert.equal(detectSubcommand(["--root", "/tmp/proj", "watch"], known, subcommands), "watch");
    assert.equal(
      detectSubcommand(["mutation", "tasks", "--report", "saved.json"], known, subcommands),
      "mutation tasks",
    );
    assert.equal(
      detectSubcommand(["mutation", "inspect", "abcdef12"], known, subcommands),
      "mutation inspect",
    );
    assert.equal(
      evaluateSafetyBlock(["mutation", "tasks", "--format", "json"], known, policies, subcommands),
      null,
    );
    assert.equal(
      evaluateSafetyBlock(
        ["mutation", "inspect", "abcdef12", "--report", "saved.json"],
        known,
        policies,
        subcommands,
      ),
      null,
    );
    assert.ok(evaluateSafetyBlock(["mutation", "--all"], known, policies, subcommands));
    assert.ok(evaluateSafetyBlock(["mutation", "./tasks"], known, policies, subcommands));
    assert.ok(evaluateSafetyBlock(["mutation", "./verify-tests"], known, policies, subcommands));
    assert.equal(
      detectSubcommand(["mutation", "verify-tests", "--base", "main"], known, subcommands),
      "mutation verify-tests",
    );
    assert.equal(policies["mutation verify-tests"], "ask-first");
    assert.ok(
      evaluateSafetyBlock(
        ["mutation", "verify-tests", "--base", "main"],
        known,
        policies,
        subcommands,
      )?.includes("approval-required"),
    );
    assert.ok(
      evaluateSafetyBlock(["mutation", "verify-tests", "--plan"], known, policies, subcommands),
    );
    assert.ok(
      evaluateSafetyBlock(["mutation", "--plan", "verify-tests"], known, policies, subcommands),
    );
    assert.ok(
      evaluateSafetyBlock(
        ["mutation", "--workers", "2", "verify-tests"],
        known,
        policies,
        subcommands,
      ),
    );
    assert.ok(evaluateSafetyBlock(["watch"], known, policies));
    assert.equal(evaluateSafetyBlock(["watch", "--once"], known, policies), null);
    assert.ok(evaluateSafetyBlock(["mutation", "--all"], known, policies));
    assert.ok(evaluateSafetyBlock(["--plan", "p.json", "mutation", "--all"], known, policies));
    assert.equal(evaluateSafetyBlock(["mutation", "--plan", "--all"], known, policies), null);
    assert.equal(
      evaluateSafetyBlock(
        ["mutation", "--plan", "--mutants", "tasks"],
        known,
        policies,
        subcommands,
      ),
      null,
    );
    assert.ok(
      evaluateSafetyBlock(["mutation", "--mutants", "tasks"], known, policies, subcommands),
    );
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
