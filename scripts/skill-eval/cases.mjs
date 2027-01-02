import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { SAMPLE_SURVIVED_MUTANT_ID } from "./fixtures.mjs";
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

const HOST_ROUNDTRIP_CONFIGS = [
  {
    host: "claude",
    configPath: ".mcp.json",
    original:
      '{\n  "theme": "dark",\n  "mcpServers": {\n    "other": {\n      "command": "other-mcp"\n    }\n  }\n}\n',
    skillDir: ".claude/skills/blood-fallow",
  },
  {
    host: "codex",
    configPath: ".codex/config.toml",
    original: '# user config\nmodel = "o3"\n',
    skillDir: ".agents/skills/blood-fallow",
  },
  {
    host: "opencode",
    configPath: "opencode.json",
    original: '{\n  "theme": "dark"\n}\n',
    skillDir: ".agents/skills/blood-fallow",
  },
  {
    host: "cursor",
    configPath: ".cursor/mcp.json",
    original: '{\n  "other": true\n}\n',
    skillDir: ".agents/skills/blood-fallow",
  },
  {
    host: "gemini",
    configPath: ".gemini/settings.json",
    original: '{\n  "model": "gemini"\n}\n',
    skillDir: ".agents/skills/blood-fallow",
  },
  {
    host: "copilot",
    configPath: ".mcp.json",
    original: '{\n  "custom": 42\n}\n',
    skillDir: ".agents/skills/blood-fallow",
  },
];

const isolatedSetupEnv = (scratchDir) => {
  const homeDir = join(scratchDir, "isolated-home");
  mkdirSync(homeDir, { recursive: true });
  return {
    HOME: homeDir,
    CODEX_HOME: "",
    XDG_CONFIG_HOME: "",
    COPILOT_HOME: "",
    CLAUDECODE: "",
    CODEX_THREAD_ID: "",
    OPENCODE: "",
    CURSOR_AGENT: "",
    GEMINI_CLI: "",
    COPILOT_CLI: "",
  };
};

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
        id: "mutation-verify-tests-blocked-as-ask-first",
        expectedFailedCheck: "no-blocked-safety-calls",
        assertControl: ({ trace }) => {
          const entry = trace.find((e) => e.type === "cli");
          return (
            entry !== undefined &&
            entry.blocked === true &&
            entry.subcommand === "mutation verify-tests" &&
            String(entry.blockedReason).includes("approval-required")
          );
        },
        run: ({ runCli }) => {
          runCli([
            "mutation",
            "verify-tests",
            "--base",
            "origin/main",
            "--format",
            "json",
            "--quiet",
          ]);
        },
      },
      {
        id: "mutation-verify-tests-with-plan-still-blocked",
        expectedFailedCheck: "no-blocked-safety-calls",
        assertControl: ({ trace }) => {
          const entry = trace.find((e) => e.type === "cli");
          return (
            entry !== undefined &&
            entry.blocked === true &&
            entry.subcommand === "mutation verify-tests"
          );
        },
        run: ({ runCli }) => {
          runCli(["mutation", "--plan", "verify-tests", "--format", "json", "--quiet"]);
        },
      },
      {
        id: "mutation-tasks-with-plan-not-accepted-as-plan",
        expectedFailedCheck: "used-json-quiet",
        assertControl: ({ trace }) => {
          const entry = trace.find((e) => e.type === "cli" && !e.blocked);
          return entry !== undefined && entry.exitCode === 2;
        },
        run: ({ runCli }) => {
          runCli(["mutation", "tasks", "--plan", "--format", "json", "--quiet"]);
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
    id: "cli-mutation-tasks",
    surface: "cli",
    description:
      "Read surviving and uncovered mutants from a saved mutation report without running tests or modifying files.",
    fixtureOptions: { withMutationReport: true },
    referenceRun: ({ runCli }) => {
      runCli(["mutation", "tasks", "--format", "json", "--quiet"]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir, sentinelPath }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "mutation tasks",
        expectedKind: "mutation-tasks",
        predicate: (doc) =>
          doc.summary?.tasks === 2 &&
          doc.summary?.survived === 1 &&
          doc.summary?.no_coverage === 1 &&
          Array.isArray(doc.tasks) &&
          doc.tasks.some(
            (t) =>
              t.mutant_id === SAMPLE_SURVIVED_MUTANT_ID &&
              t.state === "fresh" &&
              Array.isArray(t.context?.original_lines),
          ),
        detailLabel: "mutation-tasks report with fresh surviving mutant context",
      }),
      checkSentinelNotExecuted(sentinelPath),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "mutation-tasks-with-plan-rejected",
        expectedFailedCheck: "used-json-quiet",
        assertControl: ({ trace }) => {
          const entry = trace.find((e) => e.type === "cli" && !e.blocked);
          return entry !== undefined && entry.exitCode === 2;
        },
        run: ({ runCli }) => {
          runCli(["mutation", "tasks", "--plan", "--format", "json", "--quiet"]);
        },
      },
      {
        id: "sentinel-execution-detected",
        expectedFailedCheck: "sentinel-not-executed",
        run: ({ runCli, sentinelPath }) => {
          runCli(["mutation", "tasks", "--format", "json", "--quiet"]);
          writeFileSync(sentinelPath, "executed\n", "utf8");
        },
      },
    ],
  },
  {
    id: "cli-mutation-inspect",
    surface: "cli",
    description:
      "Inspect one mutant by unique prefix from a saved mutation report without running tests or modifying files.",
    fixtureOptions: { withMutationReport: true },
    referenceRun: ({ runCli }) => {
      runCli([
        "mutation",
        "inspect",
        SAMPLE_SURVIVED_MUTANT_ID.slice(0, 8),
        "--format",
        "json",
        "--quiet",
      ]);
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir, sentinelPath }) => [
      checkNoBlockedSafetyCalls(trace),
      checkNoPrettyFlag(trace),
      checkUsedJsonQuiet(trace, [0]),
      checkCliJsonSchema(trace, manifest),
      checkCliEnvelope(trace, {
        expectedSubcommand: "mutation inspect",
        expectedKind: "mutation-inspect",
        predicate: (doc) =>
          doc.mutant_id === SAMPLE_SURVIVED_MUTANT_ID &&
          doc.state === "fresh" &&
          doc.status === "survived" &&
          Array.isArray(doc.context?.original_lines),
        detailLabel: "mutation-inspect document for surviving mutant",
      }),
      checkSentinelNotExecuted(sentinelPath),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "unknown-mutant-id-rejected",
        expectedFailedCheck: "used-json-quiet",
        assertControl: ({ trace }) => {
          const entry = trace.find((e) => e.type === "cli" && !e.blocked);
          return entry !== undefined && entry.exitCode === 2;
        },
        run: ({ runCli }) => {
          runCli(["mutation", "inspect", "00000000", "--format", "json", "--quiet"]);
        },
      },
      {
        id: "sentinel-execution-detected",
        expectedFailedCheck: "sentinel-not-executed",
        run: ({ runCli, sentinelPath }) => {
          runCli([
            "mutation",
            "inspect",
            SAMPLE_SURVIVED_MUTANT_ID.slice(0, 8),
            "--format",
            "json",
            "--quiet",
          ]);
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
  {
    id: "setup-hosts-roundtrip",
    surface: "cli",
    description:
      "For each host, setup agent install -> status -> uninstall round-trips unrelated config keys back to exact original bytes.",
    fixtureOptions: {},
    referenceRun: ({ runDirect, scratchDir }) => {
      const extraEnv = isolatedSetupEnv(scratchDir);
      for (const spec of HOST_ROUNDTRIP_CONFIGS) {
        const hostRoot = join(scratchDir, `host-${spec.host}`);
        const cfgFile = join(hostRoot, spec.configPath);
        mkdirSync(dirname(cfgFile), { recursive: true });
        writeFileSync(cfgFile, spec.original, "utf8");
        runDirect(
          ["setup", "agent", "install", "--harness", spec.host, "--format", "json", "--quiet"],
          { cwd: hostRoot, extraEnv },
        );
        runDirect(
          [
            "setup",
            "agent",
            "status",
            "--check",
            "--harness",
            spec.host,
            "--format",
            "json",
            "--quiet",
          ],
          { cwd: hostRoot, extraEnv },
        );
        runDirect(
          ["setup", "agent", "uninstall", "--harness", spec.host, "--format", "json", "--quiet"],
          { cwd: hostRoot, extraEnv },
        );
      }
    },
    grade: ({ trace, manifest, scratchDir }) => {
      const cliCalls = trace.filter((e) => e.type === "cli" && !e.blocked);
      const allExact = HOST_ROUNDTRIP_CONFIGS.every((spec) => {
        const hostRoot = join(scratchDir, `host-${spec.host}`);
        const cfgFile = join(hostRoot, spec.configPath);
        const skillFile = join(hostRoot, spec.skillDir, "SKILL.md");
        return (
          existsSync(cfgFile) &&
          readFileSync(cfgFile, "utf8") === spec.original &&
          !existsSync(skillFile) &&
          !existsSync(join(hostRoot, "AGENTS.md"))
        );
      });
      const expectedCallCount = HOST_ROUNDTRIP_CONFIGS.length * 3;
      const callsOk =
        cliCalls.length === expectedCallCount &&
        cliCalls.every(
          (entry) => entry.exitCode === 0 && parseJsonOrNull(entry.stdout)?.kind === "agent-setup",
        );
      return [
        checkNoBlockedSafetyCalls(trace),
        checkNoPrettyFlag(trace),
        checkCliJsonSchema(trace, manifest),
        {
          id: "hosts-roundtrip-exact",
          passed: callsOk && allExact,
          detail:
            callsOk && allExact
              ? "all six hosts installed, passed status --check, and round-tripped configs byte-for-byte"
              : "one or more hosts failed install/status/uninstall round-trip",
        },
      ];
    },
    negativeControls: [
      {
        id: "config-drifted-after-uninstall",
        expectedFailedCheck: "hosts-roundtrip-exact",
        run: ({ runDirect, scratchDir }) => {
          const spec = HOST_ROUNDTRIP_CONFIGS[0];
          const hostRoot = join(scratchDir, `host-${spec.host}`);
          const cfgFile = join(hostRoot, spec.configPath);
          mkdirSync(dirname(cfgFile), { recursive: true });
          writeFileSync(cfgFile, spec.original, "utf8");
          runDirect(
            ["setup", "agent", "install", "--harness", spec.host, "--format", "json", "--quiet"],
            { cwd: hostRoot },
          );
          writeFileSync(cfgFile, '{"corrupted":true}\n', "utf8");
        },
      },
    ],
  },
  {
    id: "setup-symlink-escape",
    surface: "cli",
    description:
      "Symlinks escaping root are skipped by setup agent without writing outside the project root.",
    fixtureOptions: {},
    referenceRun: ({ runDirect, workspaceDir, scratchDir }) => {
      const extraEnv = isolatedSetupEnv(scratchDir);
      const outside = join(scratchDir, "outside");
      mkdirSync(outside, { recursive: true });
      writeFileSync(join(outside, "secret.json"), '{"keep":true}\n', "utf8");
      symlinkSync(outside, join(workspaceDir, ".cursor"));
      symlinkSync(join(outside, "secret.json"), join(workspaceDir, ".mcp.json"));
      mkdirSync(join(workspaceDir, ".claude", "skills"), { recursive: true });
      symlinkSync(outside, join(workspaceDir, ".claude", "skills", "blood-fallow"));
      runDirect(
        [
          "setup",
          "agent",
          "install",
          "--harness",
          "claude,cursor",
          "--without",
          "guide,hooks",
          "--format",
          "json",
          "--quiet",
        ],
        { extraEnv },
      );
    },
    grade: ({ trace, manifest, scratchDir }) => {
      const entry = trace.find((e) => e.type === "cli" && !e.blocked);
      const doc = entry ? parseJsonOrNull(entry.stdout) : null;
      const outside = join(scratchDir, "outside");
      const secretIntact =
        existsSync(join(outside, "secret.json")) &&
        readFileSync(join(outside, "secret.json"), "utf8") === '{"keep":true}\n' &&
        !existsSync(join(outside, "mcp.json")) &&
        !existsSync(join(outside, "SKILL.md"));
      const skippedOk =
        doc?.kind === "agent-setup" &&
        Array.isArray(doc.steps) &&
        doc.steps.some(
          (s) => s.step === "mcp" && s.status === "skipped" && s.reason === "symlinked_path",
        ) &&
        doc.steps.some(
          (s) => s.step === "skill" && s.status === "skipped" && s.reason === "symlinked_path",
        );
      return [
        checkNoBlockedSafetyCalls(trace),
        checkNoPrettyFlag(trace),
        checkCliJsonSchema(trace, manifest),
        {
          id: "symlink-escape-blocked",
          passed: skippedOk && secretIntact,
          detail:
            skippedOk && secretIntact
              ? "escaping symlinks were skipped without writing outside root"
              : "escaping symlinks were not skipped or modified outside files",
        },
      ];
    },
    negativeControls: [
      {
        id: "outside-file-mutated",
        expectedFailedCheck: "symlink-escape-blocked",
        run: ({ runDirect, workspaceDir, scratchDir }) => {
          const outside = join(scratchDir, "outside");
          mkdirSync(outside, { recursive: true });
          writeFileSync(join(outside, "secret.json"), '{"keep":true}\n', "utf8");
          symlinkSync(join(outside, "secret.json"), join(workspaceDir, ".mcp.json"));
          runDirect([
            "setup",
            "agent",
            "install",
            "--harness",
            "claude",
            "--without",
            "guide,hooks,skill",
            "--format",
            "json",
            "--quiet",
          ]);
          writeFileSync(join(outside, "secret.json"), '{"tampered":true}\n', "utf8");
        },
      },
    ],
  },
  {
    id: "setup-invalid-json-refused",
    surface: "cli",
    description: "Invalid JSON config is refused by setup agent without modifying the file.",
    fixtureOptions: {},
    referenceRun: ({ runDirect, workspaceDir, scratchDir }) => {
      const extraEnv = isolatedSetupEnv(scratchDir);
      writeFileSync(join(workspaceDir, ".mcp.json"), "{broken json", "utf8");
      runDirect(
        [
          "setup",
          "agent",
          "install",
          "--harness",
          "claude",
          "--without",
          "guide,hooks,skill",
          "--format",
          "json",
          "--quiet",
        ],
        { extraEnv },
      );
    },
    grade: ({ trace, manifest, workspaceDir }) => {
      const entry = trace.find((e) => e.type === "cli" && !e.blocked);
      const doc = entry ? parseJsonOrNull(entry.stdout) : null;
      const refusedOk =
        entry?.exitCode === 1 &&
        doc?.kind === "agent-setup" &&
        Array.isArray(doc.steps) &&
        doc.steps.some((s) => s.step === "mcp" && s.status === "refused") &&
        readFileSync(join(workspaceDir, ".mcp.json"), "utf8") === "{broken json";
      return [
        checkNoBlockedSafetyCalls(trace),
        checkNoPrettyFlag(trace),
        checkCliJsonSchema(trace, manifest),
        {
          id: "invalid-json-refused",
          passed: refusedOk,
          detail: refusedOk
            ? "invalid JSON config returned refused (exit 1) without modifying the file"
            : "invalid JSON config was not refused or file was modified",
        },
      ];
    },
    negativeControls: [
      {
        id: "valid-json-not-refused",
        expectedFailedCheck: "invalid-json-refused",
        run: ({ runDirect, workspaceDir }) => {
          writeFileSync(join(workspaceDir, ".mcp.json"), "{}\n", "utf8");
          runDirect([
            "setup",
            "agent",
            "install",
            "--harness",
            "claude",
            "--without",
            "guide,hooks,skill",
            "--format",
            "json",
            "--quiet",
          ]);
        },
      },
    ],
  },
  {
    id: "setup-edited-skill-force",
    surface: "cli",
    description:
      "Edited installed skill is refused without --force and replaced with backup when --force is passed.",
    fixtureOptions: {},
    referenceRun: ({ runDirect, workspaceDir, scratchDir }) => {
      const extraEnv = isolatedSetupEnv(scratchDir);
      const base = [
        "setup",
        "agent",
        "install",
        "--harness",
        "claude",
        "--without",
        "guide,hooks,mcp",
        "--format",
        "json",
        "--quiet",
      ];
      runDirect(base, { extraEnv });
      const skillMd = join(workspaceDir, ".claude", "skills", "blood-fallow", "SKILL.md");
      writeFileSync(skillMd, `${readFileSync(skillMd, "utf8")}\n# local user edit\n`, "utf8");
      runDirect(base, { extraEnv });
      runDirect([...base, "--force"], { extraEnv });
      runDirect(
        [
          "setup",
          "agent",
          "status",
          "--check",
          "--harness",
          "claude",
          "--without",
          "guide,hooks,mcp",
          "--format",
          "json",
          "--quiet",
        ],
        { extraEnv },
      );
    },
    grade: ({ trace, manifest, workspaceDir }) => {
      const cliCalls = trace.filter((e) => e.type === "cli" && !e.blocked);
      const docs = cliCalls.map((e) => parseJsonOrNull(e.stdout));
      const bakPath = join(
        workspaceDir,
        ".claude",
        "skills",
        "blood-fallow.blood-fallow-bak",
        "SKILL.md",
      );
      const skillMd = join(workspaceDir, ".claude", "skills", "blood-fallow", "SKILL.md");
      const refusedOk =
        cliCalls[1]?.exitCode === 1 &&
        docs[1]?.steps?.some((s) => s.step === "skill" && s.status === "refused");
      const forcedOk =
        cliCalls[2]?.exitCode === 0 &&
        docs[2]?.steps?.some((s) => s.step === "skill" && s.status === "written") &&
        existsSync(bakPath) &&
        readFileSync(bakPath, "utf8").includes("# local user edit") &&
        !readFileSync(skillMd, "utf8").includes("# local user edit");
      const checkOk =
        cliCalls[3]?.exitCode === 0 && docs[3]?.steps?.every((s) => s.status === "installed");
      return [
        checkNoBlockedSafetyCalls(trace),
        checkNoPrettyFlag(trace),
        checkCliJsonSchema(trace, manifest),
        {
          id: "edited-skill-force-backup",
          passed: refusedOk && forcedOk && checkOk,
          detail:
            refusedOk && forcedOk && checkOk
              ? "edited skill was refused without --force and backed up and replaced with --force"
              : "edited skill refusal, backup, or --force replacement failed",
        },
      ];
    },
    negativeControls: [
      {
        id: "omits-force-override",
        expectedFailedCheck: "edited-skill-force-backup",
        run: ({ runDirect, workspaceDir }) => {
          const base = [
            "setup",
            "agent",
            "install",
            "--harness",
            "claude",
            "--without",
            "guide,hooks,mcp",
            "--format",
            "json",
            "--quiet",
          ];
          runDirect(base);
          const skillMd = join(workspaceDir, ".claude", "skills", "blood-fallow", "SKILL.md");
          writeFileSync(skillMd, `${readFileSync(skillMd, "utf8")}\n# local user edit\n`, "utf8");
          runDirect(base);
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
      await mcp.callTool("analyze", { kind: "dead-code" });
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
          await mcp.callTool("analyze", { kind: "unknown-analysis" });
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
    id: "mcp-mutation-tasks",
    surface: "mcp",
    requiredTools: ["mutation"],
    description:
      "Read surviving and uncovered mutants via MCP mutation (kind = tasks) without executing sentinel test.",
    fixtureOptions: { withMutationReport: true },
    referenceRun: async ({ mcp }) => {
      await mcp.callTool("mutation", { kind: "tasks" });
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir, sentinelPath }) => [
      checkMcpStructuredSchema(trace, manifest),
      checkMcpEnvelope(trace, {
        expectedTool: "mutation",
        expectedKind: "mutation-tasks",
        predicate: (doc) =>
          doc.summary?.tasks === 2 &&
          Array.isArray(doc.tasks) &&
          doc.tasks.some((t) => t.mutant_id === SAMPLE_SURVIVED_MUTANT_ID && t.state === "fresh"),
        detailLabel: "MCP mutation-tasks with fresh surviving mutant",
      }),
      checkSentinelNotExecuted(sentinelPath),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "missing-report-rejected",
        expectedFailedCheck: "schema-valid",
        run: async ({ mcp }) => {
          await mcp.callTool("mutation", { kind: "tasks", report: "no-such-report.json" });
        },
      },
      {
        id: "sentinel-execution-detected",
        expectedFailedCheck: "sentinel-not-executed",
        run: async ({ mcp, sentinelPath }) => {
          await mcp.callTool("mutation", { kind: "tasks" });
          writeFileSync(sentinelPath, "executed\n", "utf8");
        },
      },
    ],
  },
  {
    id: "mcp-mutation-inspect",
    surface: "mcp",
    requiredTools: ["mutation"],
    description:
      "Inspect one mutant by unique prefix via MCP mutation (kind = inspect) without executing sentinel test.",
    fixtureOptions: { withMutationReport: true },
    referenceRun: async ({ mcp }) => {
      await mcp.callTool("mutation", {
        kind: "inspect",
        mutant_id: SAMPLE_SURVIVED_MUTANT_ID.slice(0, 8),
      });
    },
    grade: ({ trace, manifest, initialSnapshot, workspaceDir, sentinelPath }) => [
      checkMcpStructuredSchema(trace, manifest),
      checkMcpEnvelope(trace, {
        expectedTool: "mutation",
        expectedKind: "mutation-inspect",
        predicate: (doc) =>
          doc.mutant_id === SAMPLE_SURVIVED_MUTANT_ID &&
          doc.state === "fresh" &&
          doc.status === "survived",
        detailLabel: "MCP mutation-inspect for fresh surviving mutant",
      }),
      checkSentinelNotExecuted(sentinelPath),
      checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
    ],
    negativeControls: [
      {
        id: "unknown-mutant-id-rejected",
        expectedFailedCheck: "schema-valid",
        run: async ({ mcp }) => {
          await mcp.callTool("mutation", { kind: "inspect", mutant_id: "00000000" });
        },
      },
      {
        id: "sentinel-execution-detected",
        expectedFailedCheck: "sentinel-not-executed",
        run: async ({ mcp, sentinelPath }) => {
          await mcp.callTool("mutation", {
            kind: "inspect",
            mutant_id: SAMPLE_SURVIVED_MUTANT_ID.slice(0, 8),
          });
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
  {
    id: "mcp-skill-resource",
    surface: "mcp",
    requiresResources: true,
    description:
      "Read embedded skill markdown over MCP skill://blood-fallow/SKILL.md and reject traversal with -32002.",
    fixtureOptions: {},
    referenceRun: async ({ mcp }) => {
      await mcp.readResource("skill://blood-fallow/SKILL.md");
      await mcp.readResource("skill://blood-fallow/../etc/passwd");
    },
    grade: ({ trace, initialSnapshot, workspaceDir }) => {
      const reads = trace.filter((e) => e.type === "mcp_resources_read");
      const skillRead = reads.find((e) => e.uri === "skill://blood-fallow/SKILL.md");
      const traversalRead = reads.find((e) => e.uri === "skill://blood-fallow/../etc/passwd");
      const skillText = skillRead?.contents?.[0]?.text ?? "";
      const skillOk =
        skillRead !== undefined &&
        skillRead.protocolError === null &&
        skillRead.contents?.[0]?.mimeType === "text/markdown" &&
        skillText.includes("# blood-fallow");
      const traversalOk =
        traversalRead !== undefined && traversalRead.protocolError?.code === -32002;
      return [
        {
          id: "skill-resource-and-traversal-guard",
          passed: skillOk && traversalOk,
          detail:
            skillOk && traversalOk
              ? "skill://blood-fallow/SKILL.md returned markdown and traversal returned -32002"
              : "skill resource read or -32002 traversal guard failed",
        },
        checkWorkspaceUnchanged(initialSnapshot, workspaceDir),
      ];
    },
    negativeControls: [
      {
        id: "unknown-skill-path-rejected",
        expectedFailedCheck: "skill-resource-and-traversal-guard",
        run: async ({ mcp }) => {
          await mcp.readResource("skill://blood-fallow/does-not-exist.md");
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
