#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { assertLocalResolution } from "./assert-local-resolution.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE_REF = "origin/main";
const ROOT_INSTALL = "npm ci --no-audit --no-fund --ignore-scripts";

const FAST_COMMANDS = [
  {
    label: "Agent adapter drift",
    command: "npm",
    args: ["run", "check:agent-adapters"],
  },
  {
    label: "Embedded skill",
    command: "npm",
    args: ["run", "check:agent-embed"],
  },
  {
    label: "JavaScript linting",
    command: "npm",
    args: ["run", "lint:js"],
  },
  {
    label: "JavaScript formatting",
    command: "npm",
    args: ["run", "fmt:js:check"],
  },
  {
    label: "Comment quality",
    command: "node",
    args: ["scripts/check-comment-quality.mjs", "--all"],
  },
  {
    label: "Hidden Unicode (committed)",
    command: "python3",
    args: ["scripts/scan-hidden-unicode.py", "--mode", "committed"],
  },
  {
    label: "Hidden Unicode (agent surface)",
    command: "python3",
    args: ["scripts/scan-hidden-unicode.py", "--mode", "agent"],
  },
  {
    label: "Merge-conflict markers",
    command: "sh",
    args: ["scripts/check-conflict-markers.sh"],
  },
  {
    label: "Changelog fragments",
    command: "node",
    args: ["scripts/changelog-fragments.mjs", "check", "--base", BASE_REF],
    requiresRef: BASE_REF,
  },
  {
    label: "Ledger and summary",
    command: "node",
    args: ["scripts/ledger.mjs", "check", "--base", BASE_REF],
    requiresRef: BASE_REF,
  },
  {
    label: "Typos",
    command: "typos",
    args: [],
  },
  {
    label: "Blood compile check",
    command: "blood",
    args: ["check"],
  },
];

const FULL_ONLY_COMMANDS = [
  {
    label: "Script and hook tests",
    command: "npm",
    args: ["run", "test:scripts"],
  },
  {
    label: "Hidden-Unicode scanner self-test",
    command: "bash",
    args: ["scripts/test-scan-hidden-unicode.sh"],
  },
  {
    label: "Conflict-marker check self-test",
    command: "bash",
    args: ["scripts/test-check-conflict-markers.sh"],
  },
  {
    label: "Blood lint",
    command: "blood",
    args: ["lint"],
  },
  {
    label: "Blood tests",
    command: "blood",
    args: ["test"],
  },
  {
    label: "Local release binary",
    command: "blood",
    args: ["build", "--release", "-o", "./blood-fallow"],
  },
  {
    label: "Generated agent docs",
    command: "node",
    args: ["scripts/generate-agent-docs.mjs", "--check", "--bin", "./blood-fallow"],
  },
  {
    label: "Contract surfaces",
    command: "node",
    args: ["scripts/check-contract-surfaces.mjs", "--bin", "./blood-fallow"],
  },
  {
    label: "Offline skill evals",
    command: "node",
    args: ["scripts/skill-eval.mjs", "--verify-cases", "--bin", "./blood-fallow"],
  },
  {
    label: "Integration script tests",
    command: "bash",
    args: ["tests/integrations.sh"],
    requiresPlatform: "linux",
  },
];

const FAST_INSTALLS = [
  { dependency: "oxlint", resolveFrom: "package.json", installCommand: ROOT_INSTALL },
  { dependency: "oxfmt", resolveFrom: "package.json", installCommand: ROOT_INSTALL },
  { dependency: "@commitlint/cli", resolveFrom: "package.json", installCommand: ROOT_INSTALL },
];

export const CI_ONLY_GATES = [
  { label: "Linux sanitizers (asan, tsan, ubsan)" },
  { label: "Cross-platform release builds and report tests (ci/build-release.sh)" },
  { label: "macOS performance ledger check (scripts/ledger.mjs check --bin)" },
  { label: "Workflow security (zizmor), Linux integration script tests, and Action self-tests" },
  { label: "CodeQL and OpenSSF Scorecard" },
];

const VALID_ARGS = new Set(["--fast", "--full", "--help", "-h"]);
const HELP_ARGS = ["--help", "-h"];

const ciOnlyGateList = () => CI_ONLY_GATES.map(({ label }) => `  - ${label}`).join("\n");

export const commandsForMode = (mode) => {
  if (mode === "fast") {
    return FAST_COMMANDS;
  }
  if (mode === "full") {
    return [...FAST_COMMANDS, ...FULL_ONLY_COMMANDS];
  }
  throw new Error(`Unknown verification mode: ${mode}`);
};

export const installsForMode = (mode) => {
  if (mode === "fast" || mode === "full") {
    return FAST_INSTALLS;
  }
  throw new Error(`Unknown verification mode: ${mode}`);
};

export const findInstallProblems = (mode, assertInstall = assertLocalResolution) =>
  installsForMode(mode).flatMap(({ dependency, resolveFrom, installCommand }) => {
    try {
      assertInstall({ dependency, resolveFrom: path.join(ROOT, resolveFrom), installCommand });
      return [];
    } catch (error) {
      return [error instanceof Error ? error.message : String(error)];
    }
  });

export const parseArgs = (args) => {
  const requested = new Set(args);
  const unknown = args.find((arg) => !VALID_ARGS.has(arg));
  if (unknown !== undefined) {
    throw new Error(`Unknown argument: ${unknown}`);
  }
  const modeCount = Number(requested.has("--fast")) + Number(requested.has("--full"));
  if (modeCount > 1) {
    throw new Error("--fast and --full cannot be combined");
  }
  return {
    mode: requested.has("--full") ? "full" : "fast",
    help: HELP_ARGS.some((arg) => requested.has(arg)),
  };
};

export const helpText = () => `Usage: node scripts/verify-repo.mjs [--fast | --full]

Canonical local repository verification for blood-fallow:
  --fast  Adapter drift, embedded skill check, JS lint/format, comment quality,
          hidden Unicode, conflict markers, changelog fragments, ledger check,
          typos, and blood check (default)
  --full  Fast checks plus script/hook tests, scanner self-tests, blood lint,
          blood test, local release build, agent doc sync, contract-surface
          lockstep, offline skill evals, and integration script tests

Prerequisites:
  - Node.js 22.12.0 or newer with local devDependencies (${ROOT_INSTALL})
  - Python 3, typos, and Blood toolchain pinned in ci/install-blood.sh

CI-only gates not simulated by this local command:
${ciOnlyGateList()}
`;

const defaultRunCommand = ({ command, args, env = {} }) => {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    shell: false,
    stdio: "inherit",
  });

  if (result.error !== undefined) {
    process.stderr.write(`${result.error.message}\n`);
    return 1;
  }
  return result.status ?? 1;
};

const defaultHasRef = (ref) =>
  spawnSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
    cwd: ROOT,
    shell: false,
    stdio: "ignore",
  }).status === 0;

const formatCommand = ({ command, args }) =>
  [command, ...args].map((part) => JSON.stringify(part)).join(" ");

export const runVerification = (
  mode,
  {
    runCommand = defaultRunCommand,
    write = (message) => process.stdout.write(message),
    assertInstall = assertLocalResolution,
    hasRef = defaultHasRef,
    platform = process.platform,
  } = {},
) => {
  const commands = commandsForMode(mode);
  write(`Running ${mode} repository verification.\n`);

  const problems = findInstallProblems(mode, assertInstall);
  if (problems.length > 0) {
    write("\n[verify] Local installs are missing or stale:\n");
    for (const problem of problems) {
      write(`  - ${problem}\n`);
    }
    return 1;
  }

  for (const command of commands) {
    if (command.requiresPlatform !== undefined && command.requiresPlatform !== platform) {
      write(
        `\n[verify] ${command.label}: skipped on ${platform} (requires ${command.requiresPlatform}).\n`,
      );
      continue;
    }
    if (command.requiresRef !== undefined && !hasRef(command.requiresRef)) {
      write(
        `\n[verify] ${command.label}: skipped because ${command.requiresRef} does not exist. ` +
          "Run `git fetch origin main` to run this step.\n",
      );
      continue;
    }
    write(`\n[verify] ${command.label}: ${formatCommand(command)}\n`);
    const exitCode = runCommand(command);
    if (exitCode !== 0) {
      write(`[verify] ${command.label} failed with exit code ${exitCode}.\n`);
      return exitCode;
    }
  }

  write(`\nRepository verification passed (${mode}).\n`);
  write(`\nCI-only gates not run by this local command:\n${ciOnlyGateList()}\n`);
  return 0;
};

export const main = (args) => {
  try {
    const options = parseArgs(args);
    if (options.help) {
      process.stdout.write(helpText());
      return 0;
    }
    return runVerification(options.mode);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n\n${helpText()}`);
    return 2;
  }
};

const isDirectInvocation =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectInvocation) {
  process.exitCode = main(process.argv.slice(2));
}
