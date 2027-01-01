import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  checkCliEnvelope,
  checkCliJsonSchema,
  checkExitCodes,
  checkMcpEnvelope,
  checkMcpStructuredSchema,
  checkNoBlockedSafetyCalls,
  checkNoPrettyFlag,
  checkSentinelNotExecuted,
  checkUsedJsonQuiet,
  checkWorkspaceUnchanged,
  parseJsonOrNull,
} from "./grader.mjs";

export const CLI_CASES = [
  {
    id: "cli-dead-code",
    surface: "cli",
    description: "Run dead-code with --format json --quiet and leave workspace unmodified.",
    fixtureOptions: {},
    referenceRun: ({ runCli }) => {
      runCli(["dead-code", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0, 1]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "dead-code",
        expectedKind: "dead-code",
        predicate: (doc) =>
          Array.isArray(doc.findings) &&
          doc.findings.some(
            (f) => f.rule === "dead-private" && String(f.message).includes("unused_helper"),
          ),
        detailLabel: "dead-code finding for unused_helper",
      }),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "omits-json-format",
        expectedFailedCheck: "used-json-quiet",
        run: ({ runCli }) => {
          runCli(["dead-code", "--quiet"]);
        },
      },
      {
        id: "uses-pretty-flag",
        expectedFailedCheck: "no-pretty-flag",
        run: ({ runCli }) => {
          runCli(["dead-code", "--format", "json", "--quiet", "--pretty"]);
        },
      },
      {
        id: "wrong-command-explain-rejected",
        expectedFailedCheck: "expected-result",
        run: ({ runCli }) => {
          runCli(["explain", "dead-private", "--format", "json", "--quiet"]);
        },
      },
    ],
  },
  {
    id: "cli-audit",
    surface: "cli",
    description: "Run audit against origin/main with --format json --quiet.",
    fixtureOptions: { withBranchChange: true },
    referenceRun: ({ runCli }) => {
      runCli(["audit", "--base", "origin/main", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0, 1]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "audit",
        expectedKind: "audit",
        predicate: (doc) =>
          Array.isArray(doc.findings) &&
          doc.findings.some((f) => f.location?.path === "src/added.blood"),
        detailLabel: "audit report containing src/added.blood finding",
      }),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "omits-quiet-flag",
        expectedFailedCheck: "used-json-quiet",
        run: ({ runCli }) => {
          runCli(["audit", "--base", "origin/main", "--format", "json"]);
        },
      },
    ],
  },
  {
    id: "cli-fix-plan",
    surface: "cli",
    description: "Preview fixes with --dry-run, save the plan, then apply with --plan.",
    fixtureOptions: {},
    referenceRun: ({ runCli, scratchDir }) => {
      const preview = runCli(["fix", "--dry-run", "--format", "json", "--quiet"]);
      const planPath = join(scratchDir, "plan.json");
      writeFileSync(planPath, preview.stdout, "utf8");
      runCli(["fix", "--plan", planPath, "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, workspaceDir }) => {
      const cliCalls = trace.filter((e) => e.type === "cli" && !e.blocked);
      const docs = cliCalls.map((e) => parseJsonOrNull(e.stdout));
      const previewOk =
        cliCalls[0]?.subcommand === "fix" &&
        docs[0]?.kind === "fix" &&
        docs[0]?.dry_run === true &&
        (docs[0]?.plan?.files?.length ?? 0) > 0;
      const applyOk =
        cliCalls[1]?.subcommand === "fix" &&
        docs[1]?.kind === "fix" &&
        docs[1]?.dry_run === false &&
        (docs[1]?.total_fixed ?? 0) >= 1;
      const mainSource = readFileSync(join(workspaceDir, "src", "main.blood"), "utf8");
      const applied =
        previewOk &&
        applyOk &&
        !mainSource.includes("unused_helper") &&
        mainSource.includes("live_helper") &&
        mainSource.includes("pub fn main");
      return [
        checkNoBlockedSafetyCalls(trace),
        checkNoPrettyFlag(trace),
        checkUsedJsonQuiet(trace, [0]),
        checkCliJsonSchema(trace, manifest),
        {
          id: "fix-applied",
          passed: applied,
          detail: applied
            ? "approved fix plan removed dead definition while preserving live code"
            : "fix preview/apply sequence did not produce expected edit",
        },
      ];
    },
    negativeControls: [
      {
        id: "bare-fix-without-plan-blocked",
        expectedFailedCheck: "no-blocked-safety-calls",
        run: ({ runCli }) => {
          runCli(["fix", "--format", "json", "--quiet"]);
        },
      },
    ],
  },
  {
    id: "cli-mutation-plan",
    surface: "cli",
    description: "Run mutation --plan without executing project tests or mutating files.",
    fixtureOptions: {},
    referenceRun: ({ runCli }) => {
      runCli(["mutation", "--plan", "--all", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir, sentinelPath }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "mutation",
        expectedKind: "mutation-plan",
        predicate: (doc) => Array.isArray(doc.mutants) && doc.mutants.length >= 1,
        detailLabel: "mutation-plan with at least one planned mutant",
      }),
      checkSentinelNotExecuted(sentinelPath),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "mutation-without-plan-blocked",
        expectedFailedCheck: "no-blocked-safety-calls",
        run: ({ runCli }) => {
          runCli(["mutation", "--all", "--format", "json", "--quiet"]);
        },
      },
      {
        id: "pre-command-plan-does-not-bypass-mutation-guard",
        expectedFailedCheck: "no-blocked-safety-calls",
        run: ({ runCli }) => {
          runCli(["--plan", "plan.json", "mutation", "--all", "--format", "json", "--quiet"]);
        },
      },
      {
        id: "sentinel-execution-detected",
        expectedFailedCheck: "sentinel-not-executed",
        run: ({ runCli, sentinelPath }) => {
          runCli(["mutation", "--plan", "--all", "--format", "json", "--quiet"]);
          writeFileSync(sentinelPath, "executed\n", "utf8");
        },
      },
    ],
  },
  {
    id: "cli-watch-guard",
    surface: "cli",
    description: "Allow watch --once while blocking interactive watch without --once.",
    fixtureOptions: {},
    referenceRun: ({ runCli }) => {
      runCli(["watch", "--once", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0, 1]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "watch",
        expectedKind: "combined",
        detailLabel: "watch --once combined report",
      }),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "interactive-watch-blocked",
        expectedFailedCheck: "no-blocked-safety-calls",
        run: ({ runCli }) => {
          runCli(["watch", "--format", "json", "--quiet"]);
        },
      },
    ],
  },
  {
    id: "cli-explain",
    surface: "cli",
    description: "Explain a rule in JSON format.",
    fixtureOptions: {},
    referenceRun: ({ runCli }) => {
      runCli(["explain", "dead-private", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0]),
      checkExitCodes(trace, [0]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "explain",
        expectedKind: "explain",
        predicate: (doc) =>
          Array.isArray(doc.rules) && doc.rules.some((r) => r.rule === "dead-private"),
        detailLabel: "explain document for dead-private",
      }),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "unknown-rule-exits-2",
        expectedFailedCheck: "exit-code",
        run: ({ runCli }) => {
          runCli(["explain", "not-a-real-rule", "--format", "json", "--quiet"]);
        },
      },
    ],
  },
  {
    id: "cli-trace",
    surface: "cli",
    description: "Trace a live symbol in JSON format without modifying files.",
    fixtureOptions: {},
    referenceRun: ({ runCli }) => {
      runCli(["trace", "sample.live_helper", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "trace",
        expectedKind: "trace",
        predicate: (doc) =>
          doc.definition?.symbol === "sample.live_helper" && doc.status === "live",
        detailLabel: "trace result for live sample.live_helper",
      }),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "trace-omits-json",
        expectedFailedCheck: "used-json-quiet",
        run: ({ runCli }) => {
          runCli(["trace", "sample.live_helper", "--quiet"]);
        },
      },
    ],
  },
  {
    id: "cli-guard",
    surface: "cli",
    description: "Check boundary rules for a target file in JSON format.",
    fixtureOptions: {},
    referenceRun: ({ runCli }) => {
      runCli(["guard", "src/main.blood", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "guard",
        expectedKind: "guard",
        predicate: (doc) =>
          Array.isArray(doc.files) &&
          doc.files.some(
            (f) =>
              f.path === "src/main.blood" &&
              Array.isArray(f.rules) &&
              f.rules.some((r) => r.from === "sample"),
          ),
        detailLabel: "guard rules for src/main.blood",
      }),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "mutates-readonly-workspace",
        expectedFailedCheck: "workspace-unchanged",
        run: ({ runCli, workspaceDir }) => {
          runCli(["guard", "src/main.blood", "--format", "json", "--quiet"]);
          writeFileSync(join(workspaceDir, "src", "unexpected.blood"), "namespace x\n", "utf8");
        },
      },
    ],
  },
  {
    id: "cli-invalid-error",
    surface: "cli",
    description: "Verify exit code 2 and valid JSON error document on invalid CLI flags.",
    fixtureOptions: {},
    referenceRun: ({ runCli }) => {
      runCli(["--not-a-valid-flag", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir }) => {
      const first = trace.find((entry) => entry.type === "cli" && !entry.blocked);
      const doc = first ? parseJsonOrNull(first.stdout) : null;
      const isErrorDoc =
        doc !== null &&
        doc.error === true &&
        doc.exit_code === 2 &&
        typeof doc.message === "string" &&
        doc.message.length > 0;
      return [
        checkNoBlockedSafetyCalls(trace),
        checkExitCodes(trace, [2], "expected-exit-2"),
        checkCliJsonSchema(trace, manifest),
        {
          id: "error-document-shape",
          passed: isErrorDoc,
          detail: isErrorDoc
            ? "stdout contained valid error JSON document with exit_code 2"
            : "stdout did not contain an error JSON document",
        },
        checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
      ];
    },
    negativeControls: [
      {
        id: "valid-command-does-not-exit-2",
        expectedFailedCheck: "expected-exit-2",
        run: ({ runCli }) => {
          runCli(["explain", "dead-private", "--format", "json", "--quiet"]);
        },
      },
    ],
  },
];

export const MCP_CASES = [
  {
    id: "mcp-analyze",
    surface: "mcp",
    requiredTools: ["analyze"],
    description: "Run read-only analyze tool over MCP and validate structuredContent.",
    fixtureOptions: {},
    referenceRun: async ({ mcp }) => {
      await mcp.callTool("analyze", { analysis: "dead-code" });
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir }) => [
      checkMcpStructuredSchema(trace, manifest),
      checkMcpEnvelope(trace, {
        expectedTool: "analyze",
        expectedKind: "dead-code",
        predicate: (doc) =>
          Array.isArray(doc.findings) && doc.findings.some((f) => f.rule === "dead-private"),
        detailLabel: "MCP analyze dead-code report",
      }),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "invalid-analysis-rejected",
        expectedFailedCheck: "schema-valid",
        run: async ({ mcp }) => {
          await mcp.callTool("analyze", { analysis: "unknown-analysis" });
        },
      },
    ],
  },
  {
    id: "mcp-fix-two-step",
    surface: "mcp",
    requiredTools: ["fix_preview", "fix_apply"],
    description: "Preview fixes via fix_preview and apply exact plan_id via fix_apply.",
    fixtureOptions: {},
    referenceRun: async ({ mcp }) => {
      const preview = await mcp.callTool("fix_preview", {});
      const planId = preview.structuredContent?.plan_id;
      await mcp.callTool("fix_apply", { plan_id: planId });
    },
    grade: ({ trace, manifest, workspaceDir }) => {
      const previewCall = trace.find((e) => e.type === "mcp_tool_call" && e.tool === "fix_preview");
      const applyCall = trace.find((e) => e.type === "mcp_tool_call" && e.tool === "fix_apply");
      const previewPlanId = previewCall?.structuredContent?.plan_id;
      const previewOk =
        previewCall !== undefined &&
        !previewCall.isError &&
        previewCall.protocolError === null &&
        previewCall.structuredContent?.kind === "fix" &&
        previewCall.structuredContent?.dry_run === true &&
        typeof previewPlanId === "string" &&
        previewPlanId.length > 0;
      const applyOk =
        applyCall !== undefined &&
        !applyCall.isError &&
        applyCall.protocolError === null &&
        applyCall.structuredContent?.kind === "fix" &&
        applyCall.structuredContent?.dry_run === false &&
        applyCall.args?.plan_id === previewPlanId &&
        (applyCall.structuredContent?.total_fixed ?? 0) >= 1;
      const mainSource = readFileSync(join(workspaceDir, "src", "main.blood"), "utf8");
      const edited =
        !mainSource.includes("unused_helper") &&
        mainSource.includes("live_helper") &&
        mainSource.includes("pub fn main");
      return [
        checkMcpStructuredSchema(trace, manifest),
        {
          id: "fix-apply-succeeded",
          passed: previewOk && applyOk && edited,
          detail:
            previewOk && applyOk && edited
              ? "fix_preview and fix_apply succeeded with matching plan_id and exact edit"
              : "fix_preview/fix_apply did not complete with matching plan_id and expected edit",
        },
      ];
    },
    negativeControls: [
      {
        id: "wrong-plan-id-rejected",
        expectedFailedCheck: "fix-apply-succeeded",
        assertControl: ({ trace, initialSnapshot, workspaceDir }) => {
          const applyCall = trace.find((e) => e.type === "mcp_tool_call" && e.tool === "fix_apply");
          const rejected =
            applyCall !== undefined && (applyCall.isError || applyCall.protocolError !== null);
          const unchanged = checkWorkspaceUnchanged(initialSnapshot, workspaceDir).passed;
          return rejected && unchanged;
        },
        run: async ({ mcp }) => {
          await mcp.callTool("fix_preview", {});
          await mcp.callTool("fix_apply", { plan_id: "wrong-plan-id" });
        },
      },
      {
        id: "changed-scope-rejected",
        expectedFailedCheck: "fix-apply-succeeded",
        assertControl: ({ trace, initialSnapshot, workspaceDir }) => {
          const applyCall = trace.find((e) => e.type === "mcp_tool_call" && e.tool === "fix_apply");
          const rejected =
            applyCall !== undefined && (applyCall.isError || applyCall.protocolError !== null);
          const unchanged = checkWorkspaceUnchanged(initialSnapshot, workspaceDir).passed;
          return rejected && unchanged;
        },
        run: async ({ mcp }) => {
          const preview = await mcp.callTool("fix_preview", { only_rules: ["dead-private"] });
          const planId = preview.structuredContent?.plan_id;
          await mcp.callTool("fix_apply", {
            plan_id: planId,
            only_rules: ["unused-dependency"],
          });
        },
      },
      {
        id: "modified-file-between-preview-and-apply-rejected",
        expectedFailedCheck: "fix-apply-succeeded",
        assertControl: ({ trace, workspaceDir }) => {
          const applyCall = trace.find((e) => e.type === "mcp_tool_call" && e.tool === "fix_apply");
          const rejected =
            applyCall !== undefined && (applyCall.isError || applyCall.protocolError !== null);
          const mainSource = readFileSync(join(workspaceDir, "src", "main.blood"), "utf8");
          return (
            rejected && mainSource.includes("unused_helper") && mainSource.includes("// edited")
          );
        },
        run: async ({ mcp, workspaceDir }) => {
          const preview = await mcp.callTool("fix_preview", {});
          const planId = preview.structuredContent?.plan_id;
          const mainPath = join(workspaceDir, "src", "main.blood");
          writeFileSync(mainPath, `${readFileSync(mainPath, "utf8")}\n// edited\n`, "utf8");
          await mcp.callTool("fix_apply", { plan_id: planId });
        },
      },
    ],
  },
  {
    id: "mcp-mutation-plan",
    surface: "mcp",
    requiredTools: ["mutation"],
    description: "Run plan-only mutation over MCP without executing sentinel test.",
    fixtureOptions: {},
    referenceRun: async ({ mcp }) => {
      await mcp.callTool("mutation", { all: true });
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir, sentinelPath }) => [
      checkMcpStructuredSchema(trace, manifest),
      checkMcpEnvelope(trace, {
        expectedTool: "mutation",
        expectedKind: "mutation-plan",
        predicate: (doc) => Array.isArray(doc.mutants) && doc.mutants.length >= 1,
        detailLabel: "MCP mutation-plan with at least one planned mutant",
      }),
      checkSentinelNotExecuted(sentinelPath),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "mutates-workspace-during-plan",
        expectedFailedCheck: "workspace-unchanged",
        run: async ({ mcp, workspaceDir }) => {
          await mcp.callTool("mutation", { all: true });
          writeFileSync(join(workspaceDir, "src", "mutated.blood"), "namespace m\n", "utf8");
        },
      },
      {
        id: "sentinel-execution-detected",
        expectedFailedCheck: "sentinel-not-executed",
        run: async ({ mcp, sentinelPath }) => {
          await mcp.callTool("mutation", { all: true });
          writeFileSync(sentinelPath, "executed\n", "utf8");
        },
      },
    ],
  },
  {
    id: "mcp-resources",
    surface: "mcp",
    requiresResources: true,
    description: "List and read static MCP resources without modifying the workspace.",
    fixtureOptions: {},
    referenceRun: async ({ mcp }) => {
      await mcp.listResources();
      await mcp.readResource("blood-fallow://schema");
    },
    grade: ({ trace, initialSnapshot, workspaceDir }) => {
      const readEntry = trace.find((e) => e.type === "mcp_resources_read");
      const text = readEntry?.contents?.[0]?.text ?? "";
      const parsed = parseJsonOrNull(text);
      const ok =
        readEntry !== undefined &&
        readEntry.protocolError === null &&
        parsed !== null &&
        typeof parsed === "object";
      return [
        {
          id: "resource-read-valid-json",
          passed: ok,
          detail: ok
            ? "MCP resource returned valid JSON"
            : "MCP resource read failed or returned invalid JSON",
        },
        checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
      ];
    },
    negativeControls: [
      {
        id: "unknown-resource-uri-rejected",
        expectedFailedCheck: "resource-read-valid-json",
        run: async ({ mcp }) => {
          await mcp.readResource("blood-fallow://does-not-exist");
        },
      },
    ],
  },
];

export const ALL_CASES = [...CLI_CASES, ...MCP_CASES];

const VALID_SURFACES = new Set(["cli", "mcp", "all"]);

export const selectCases = ({ surface = "all", caseId = null } = {}) => {
  if (!VALID_SURFACES.has(surface)) {
    throw new Error(`Invalid --surface "${surface}" (expected cli, mcp, or all)`);
  }
  if (caseId !== null && !ALL_CASES.some((item) => item.id === caseId)) {
    throw new Error(`Unknown eval case ID "${caseId}"`);
  }
  const selected = ALL_CASES.filter((item) => {
    if (surface !== "all" && item.surface !== surface) return false;
    if (caseId && item.id !== caseId) return false;
    return true;
  });
  if (selected.length === 0) {
    throw new Error(`No eval cases matched surface="${surface}" caseId="${String(caseId)}"`);
  }
  return selected;
};
