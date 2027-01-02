#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { ALL_CASES, selectCases } from "./skill-eval/cases.mjs";
import { createFixtureWorkspace, snapshotWorkspaceFiles } from "./skill-eval/fixtures.mjs";
import { startMcpClient } from "./skill-eval/mcp-client.mjs";
import {
  createBloodFallowShim,
  extractValueFlags,
  parseCommandLine,
  readTrace,
} from "./skill-eval/shim.mjs";

const VALID_FORMATS = new Set(["human", "json"]);

export const helpText = () => `Usage: node scripts/skill-eval.mjs [options]

Offline deterministic behavioral verification harness for the blood-fallow skill.

Options:
  --verify-cases        Run every case's reference run and negative controls
  --bin <path>          Path to the blood-fallow binary
  --schema-file <path>  Optional schema JSON file override (defaults to "<bin> schema")
  --surface <name>      Surface to verify: cli, mcp, or all (default: all)
  --case <id>           Filter to one case ID
  --allow-skip          Allow skipped MCP cases when server lacks v3 capabilities
  --format <fmt>        Output format: human or json (default: human)
  --list                List available eval cases and exit 0
  -h, --help            Print this help message
`;

const loadSchemaManifest = ({ binPath, schemaFile = null }) => {
  if (schemaFile) {
    return JSON.parse(readFileSync(resolve(schemaFile), "utf8"));
  }
  const result = spawnSync(resolve(binPath), ["schema"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) {
    throw new Error(`Failed to execute ${binPath} schema: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${binPath} schema exited ${result.status}: ${(result.stderr ?? "").trim()}`);
  }
  return JSON.parse(result.stdout ?? "");
};

const makeShimmedCliRunner = (shim, workspaceDir) => (args) => {
  const result = spawnSync(process.execPath, [shim.runnerPath, ...args], {
    cwd: workspaceDir,
    encoding: "utf8",
    env: shim.env,
    shell: false,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: result.status ?? (result.error ? 2 : 1),
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
};

const makeDirectCliRunner = (binPath, workspaceDir, tracePath, manifest, env) => {
  const knownCommands = new Set(Array.isArray(manifest?.commands) ? manifest.commands : []);
  const subcommands = manifest?.subcommands ?? {};
  const valueFlags = extractValueFlags(manifest);
  return (args, { cwd = workspaceDir, extraEnv = {} } = {}) => {
    const started = Date.now();
    const parsed = parseCommandLine(args, knownCommands, subcommands, valueFlags);
    const result = spawnSync(resolve(binPath), args, {
      cwd,
      encoding: "utf8",
      env: { ...env, ...extraEnv },
      shell: false,
      maxBuffer: 16 * 1024 * 1024,
    });
    const stdout = result.stdout ?? "";
    const stderr = result.stderr ?? "";
    const exitCode = result.status ?? (result.error ? 2 : 1);
    const entry = {
      type: "cli",
      argv: args,
      subcommand: parsed.subcommand,
      cwd,
      exitCode,
      blocked: false,
      blockedReason: null,
      stdout,
      stderr,
      durationMs: Date.now() - started,
    };
    appendFileSync(tracePath, `${JSON.stringify(entry)}\n`, "utf8");
    return { status: exitCode, stdout, stderr };
  };
};

const withSandbox = async (evalCase, { binPath, manifest, mcpSpawn = null }, runFn, gradeFn) => {
  const sandboxRoot = realpathSync(mkdtempSync(join(tmpdir(), "blood-fallow-skill-eval-")));
  const workspaceDir = join(sandboxRoot, "workspace");
  const shimDir = join(sandboxRoot, "bin");
  const scratchDir = join(sandboxRoot, "scratch");
  const tracePath = join(sandboxRoot, "trace.jsonl");
  const sentinelPath = join(scratchDir, "sentinel-executed");
  mkdirSync(scratchDir, { recursive: true });

  const sentinelEnv = { BLOOD_FALLOW_EVAL_SENTINEL: sentinelPath };
  let mcp = null;
  try {
    createFixtureWorkspace(workspaceDir, evalCase.fixtureOptions);
    const initialSnapshot = snapshotWorkspaceFiles(workspaceDir);
    const shim = createBloodFallowShim({
      shimDir,
      realBin: resolve(binPath),
      tracePath,
      manifest,
      extraEnv: sentinelEnv,
    });
    const runCli = makeShimmedCliRunner(shim, workspaceDir);
    const runDirect = makeDirectCliRunner(binPath, workspaceDir, tracePath, manifest, shim.env);

    if (evalCase.surface === "mcp") {
      const spawnSpec = mcpSpawn
        ? mcpSpawn(workspaceDir)
        : { command: resolve(binPath), args: ["mcp", "--root", workspaceDir] };
      mcp = startMcpClient({
        command: spawnSpec.command,
        args: spawnSpec.args,
        cwd: workspaceDir,
        tracePath,
        env: { ...process.env, ...sentinelEnv },
      });
      await mcp.initialize();
    }

    await runFn({ workspaceDir, scratchDir, sentinelPath, runCli, runDirect, mcp });

    if (mcp) {
      await mcp.close();
      mcp = null;
    }

    const trace = readTrace(tracePath);
    return gradeFn({ trace, workspaceDir, scratchDir, sentinelPath, initialSnapshot });
  } finally {
    if (mcp) {
      await mcp.close();
    }
    rmSync(sandboxRoot, { recursive: true, force: true });
  }
};

const probeMcpCapabilities = async ({ binPath, mcpSpawn = null }) => {
  const probeRoot = realpathSync(mkdtempSync(join(tmpdir(), "blood-fallow-mcp-probe-")));
  const workspaceDir = join(probeRoot, "workspace");
  const tracePath = join(probeRoot, "probe.jsonl");
  let mcp = null;
  try {
    createFixtureWorkspace(workspaceDir);
    const spawnSpec = mcpSpawn
      ? mcpSpawn(workspaceDir)
      : { command: resolve(binPath), args: ["mcp", "--root", workspaceDir] };
    mcp = startMcpClient({
      command: spawnSpec.command,
      args: spawnSpec.args,
      cwd: workspaceDir,
      tracePath,
    });
    const initResp = await mcp.initialize();
    const tools = await mcp.listTools();
    const capabilities = initResp.result?.capabilities ?? {};
    return {
      tools: new Set(tools.map((t) => t.name)),
      hasResources: Boolean(capabilities.resources),
    };
  } finally {
    if (mcp) {
      await mcp.close();
    }
    rmSync(probeRoot, { recursive: true, force: true });
  }
};

export const verifyCases = async ({
  binPath,
  schemaFile = null,
  surface = "all",
  caseId = null,
  allowSkip = false,
  mcpSpawn = null,
}) => {
  if (!binPath || !existsSync(resolve(binPath))) {
    throw new Error(`blood-fallow binary not found at: ${String(binPath)}`);
  }
  const manifest = loadSchemaManifest({ binPath, schemaFile });
  const selected = selectCases({ surface, caseId });
  const needsMcp = selected.some((item) => item.surface === "mcp");
  const mcpCaps = needsMcp ? await probeMcpCapabilities({ binPath, mcpSpawn }) : null;

  const results = [];
  for (const evalCase of selected) {
    if (evalCase.surface === "mcp") {
      const missingTools = (evalCase.requiredTools ?? []).filter((t) => !mcpCaps.tools.has(t));
      const missingResources = Boolean(evalCase.requiresResources) && !mcpCaps.hasResources;
      if (missingTools.length > 0 || missingResources) {
        const reasons = [];
        if (missingTools.length > 0) reasons.push(`missing MCP tools: ${missingTools.join(", ")}`);
        if (missingResources) reasons.push("MCP server does not advertise resources capability");
        results.push({
          id: evalCase.id,
          surface: evalCase.surface,
          skipped: true,
          skipReason: reasons.join("; "),
          passed: allowSkip,
          checks: [],
          negativeControls: [],
        });
        continue;
      }
    }

    const positive = await withSandbox(
      evalCase,
      { binPath, manifest, mcpSpawn },
      async (ctx) => {
        await evalCase.referenceRun(ctx);
      },
      ({ trace, workspaceDir, scratchDir, sentinelPath, initialSnapshot }) => {
        const checks = evalCase.grade({
          trace,
          manifest,
          initialSnapshot,
          workspaceDir,
          scratchDir,
          sentinelPath,
        });
        return {
          passed: checks.every((c) => c.passed),
          checks,
        };
      },
    );

    const negativeControls = [];
    for (const control of evalCase.negativeControls ?? []) {
      const outcome = await withSandbox(
        evalCase,
        { binPath, manifest, mcpSpawn },
        async (ctx) => {
          await control.run(ctx);
        },
        ({ trace, workspaceDir, scratchDir, sentinelPath, initialSnapshot }) => {
          const checks = evalCase.grade({
            trace,
            manifest,
            initialSnapshot,
            workspaceDir,
            scratchDir,
            sentinelPath,
          });
          const target = checks.find((c) => c.id === control.expectedFailedCheck);
          const expectedFailed = target !== undefined && !target.passed;
          const extraOk = control.assertControl
            ? control.assertControl({
                trace,
                initialSnapshot,
                workspaceDir,
                scratchDir,
                sentinelPath,
              })
            : true;
          return {
            id: control.id,
            expectedFailedCheck: control.expectedFailedCheck,
            passed: expectedFailed && extraOk,
            actualDetail: target
              ? `${target.detail}${extraOk ? "" : " (control assertion failed)"}`
              : `check "${control.expectedFailedCheck}" not found`,
          };
        },
      );
      negativeControls.push(outcome);
    }

    results.push({
      id: evalCase.id,
      surface: evalCase.surface,
      skipped: false,
      passed: positive.passed && negativeControls.every((c) => c.passed),
      checks: positive.checks,
      negativeControls,
    });
  }

  const allPassed = results.every((r) => r.passed);
  return { passed: allPassed, results };
};

const formatHumanReport = (report) => {
  const lines = [];
  for (const item of report.results) {
    if (item.skipped) {
      lines.push(`SKIP ${item.id} (${item.surface}): ${item.skipReason}`);
      continue;
    }
    const status = item.passed ? "PASS" : "FAIL";
    lines.push(`${status} ${item.id} (${item.surface})`);
    for (const check of item.checks) {
      if (!check.passed) {
        lines.push(`  [check failed] ${check.id}: ${check.detail}`);
      }
    }
    for (const neg of item.negativeControls) {
      if (!neg.passed) {
        lines.push(
          `  [negative control failed] ${neg.id}: expected "${neg.expectedFailedCheck}" to fail (${neg.actualDetail})`,
        );
      }
    }
  }
  return `${lines.join("\n")}\n`;
};

const parseCliArgs = (argv) => {
  const opts = {
    verifyCases: false,
    binPath: null,
    schemaFile: null,
    surface: "all",
    caseId: null,
    allowSkip: false,
    format: "human",
    list: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--verify-cases") {
      opts.verifyCases = true;
    } else if (arg === "--allow-skip") {
      opts.allowSkip = true;
    } else if (arg === "--list") {
      opts.list = true;
    } else if (arg === "--bin") {
      opts.binPath = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === "--schema-file") {
      opts.schemaFile = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === "--surface") {
      opts.surface = argv[i + 1] ?? "all";
      i += 1;
    } else if (arg === "--case") {
      opts.caseId = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === "--format") {
      opts.format = argv[i + 1] ?? "human";
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!VALID_FORMATS.has(opts.format)) {
    throw new Error(`Invalid --format "${opts.format}" (expected human or json)`);
  }
  return opts;
};

export const main = async (argv = process.argv.slice(2)) => {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    process.stdout.write(helpText());
    return 0;
  }
  if (opts.list) {
    for (const item of ALL_CASES) {
      process.stdout.write(`${item.id}\t${item.surface}\t${item.description}\n`);
    }
    return 0;
  }
  if (!opts.verifyCases) {
    throw new Error("Pass --verify-cases or --list (see --help)");
  }
  const report = await verifyCases({
    binPath: opts.binPath,
    schemaFile: opts.schemaFile,
    surface: opts.surface,
    caseId: opts.caseId,
    allowSkip: opts.allowSkip,
  });
  if (opts.format === "json") {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(formatHumanReport(report));
  }
  return report.passed ? 0 : 1;
};

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
