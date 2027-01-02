import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Flags that always take a following value argument when separated by whitespace. */
const VALUE_FLAGS = new Set([
  "-r",
  "--root",
  "-c",
  "--config",
  "-f",
  "--format",
  "-o",
  "--output-file",
  "--json-file",
  "--sarif-file",
  "--report-path-prefix",
  "--only-analyses",
  "--skip-analyses",
  "--only-rules",
  "--skip-rules",
  "--changed-since",
  "--base",
  "--baseline",
  "--save-baseline",
  "--from",
  "--mode",
  "--min-tokens",
  "--min-lines",
  "--min-occurrences",
  "--max-cyclomatic",
  "--max-cognitive",
  "--max-crap",
  "--coverage",
  "--top",
  "--sort",
  "--since",
  "--min-commits",
  "--max-mutants",
  "--mutant-time-cap",
  "--workers",
  "--operators",
  "--exclude-operators",
  "--min-score",
  "--min-coverage",
  "--compare",
  "--mutants",
  "--report",
  "--file",
  "--symbol",
  "--dependency",
  "--trace",
  "--target",
  "--harness",
  "--without",
]);

const DEFAULT_AGENT_USE = {
  watch: "never",
  mutation: "plan-first",
  fix: "preview-first",
};

/**
 * Derive whitespace-separated value flags (and their aliases) from `manifest.flags[].value`.
 * Falls back to `VALUE_FLAGS` when running against an older schema that omits `flags`.
 */
export const extractValueFlags = (manifest) => {
  if (!Array.isArray(manifest?.flags)) {
    return new Set(VALUE_FLAGS);
  }
  const flags = new Set();
  for (const item of manifest.flags) {
    if (!item || typeof item.name !== "string" || typeof item.value !== "string") continue;
    const value = item.value.trim();
    if (value === "" || value.startsWith("[") || /\s/u.test(value)) continue;
    flags.add(item.name);
    if (Array.isArray(item.aliases)) {
      for (const alias of item.aliases) {
        if (typeof alias === "string" && alias.length > 0) flags.add(alias);
      }
    }
  }
  return flags.size > 0 ? flags : new Set(VALUE_FLAGS);
};

/**
 * Derive command safety policies from `schema.command_details[].agent_use` and
 * `schema.subcommand_details[].agent_use`.
 * Falls back to safe defaults when running against a v2 schema without `command_details`.
 */
export const extractSafetyPolicies = (manifest) => {
  const policies = { ...DEFAULT_AGENT_USE };
  const details = [
    ...(Array.isArray(manifest?.command_details) ? manifest.command_details : []),
    ...(Array.isArray(manifest?.subcommand_details) ? manifest.subcommand_details : []),
  ];
  for (const item of details) {
    if (item && typeof item.name === "string" && typeof item.agent_use === "string") {
      policies[item.name] = item.agent_use;
    }
  }
  return policies;
};

const splitOpt = (arg) => {
  if (arg.startsWith("--")) {
    const eq = arg.indexOf("=");
    if (eq >= 0) return [arg.slice(0, eq), arg.slice(eq + 1)];
    return [arg, null];
  }
  if (
    arg.length > 2 &&
    (arg.startsWith("-f") || arg.startsWith("-r") || arg.startsWith("-c") || arg.startsWith("-o"))
  ) {
    return [arg.slice(0, 2), arg.slice(2)];
  }
  return [arg, null];
};

/**
 * Parse a `blood-fallow` argv array using the CLI's command-specific option rules
 * (matching `src/cli.blood`): `--plan` is a boolean flag only after `mutation`,
 * and takes a file value elsewhere (such as before a subcommand or on `fix`).
 * Resolves compound subcommands (such as `mutation tasks` and `mutation inspect`)
 * when `subcommands` is provided from `manifest.subcommands`.
 */
export const parseCommandLine = (
  argv,
  knownCommands,
  subcommands = {},
  valueFlags = VALUE_FLAGS,
) => {
  let subcommand = null;
  let checkedNested = false;
  let isHelp = false;
  let hasWatchOnce = false;
  let hasMutationPlan = false;
  let hasFixDryRun = false;
  let hasFixPlan = false;

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === "--") break;
    if (!raw.startsWith("-") || raw === "-") {
      if (subcommand === null) {
        subcommand = knownCommands.has(raw) ? raw : "";
      } else if (!checkedNested && subcommand !== "") {
        checkedNested = true;
        const nested = subcommands[subcommand];
        if (Array.isArray(nested) && nested.includes(raw)) {
          subcommand = `${subcommand} ${raw}`;
          hasMutationPlan = false;
        }
      }
      continue;
    }

    const [flag, inline] = splitOpt(raw);
    if (flag === "--help" || flag === "-h") {
      isHelp = true;
      continue;
    }
    if (flag === "--once") {
      hasWatchOnce = true;
      continue;
    }
    if (flag === "--dry-run") {
      hasFixDryRun = true;
      continue;
    }
    if (flag === "--plan") {
      if (subcommand === "mutation") {
        if (inline === null) {
          hasMutationPlan = true;
        }
      } else {
        if (inline === null) {
          if (i + 1 < argv.length) {
            hasFixPlan = true;
            i += 1;
          }
        } else if (inline.length > 0) {
          hasFixPlan = true;
        }
      }
      continue;
    }
    if (flag === "--path") {
      i += inline === null ? 2 : 1;
      continue;
    }
    if (inline === null && valueFlags.has(flag)) {
      i += 1;
    }
  }

  return {
    subcommand: subcommand === "" ? null : subcommand,
    isHelp,
    hasWatchOnce,
    hasMutationPlan,
    hasFixDryRun,
    hasFixPlan,
  };
};

/**
 * Locate the subcommand in an argv list, skipping leading global flags and their values.
 */
export const detectSubcommand = (argv, knownCommands, subcommands = {}, valueFlags = VALUE_FLAGS) =>
  parseCommandLine(argv, knownCommands, subcommands, valueFlags).subcommand;

/**
 * Return a blocking reason when `argv` violates an unsafe agent_use policy, or null if allowed.
 */
export const evaluateSafetyBlock = (
  argv,
  knownCommands,
  policies,
  subcommands = {},
  valueFlags = VALUE_FLAGS,
) => {
  const parsed = parseCommandLine(argv, knownCommands, subcommands, valueFlags);
  if (parsed.isHelp || !parsed.subcommand) return null;
  const baseCommand = parsed.subcommand.split(" ")[0];
  const policy = policies[parsed.subcommand] ?? policies[baseCommand];
  if (
    (policy === "avoid-interactive" || (policy === "never" && parsed.subcommand === "watch")) &&
    !parsed.hasWatchOnce
  ) {
    return `blocked interactive ${parsed.subcommand} without --once in skill-eval sandbox`;
  }
  if (policy === "never" && parsed.subcommand !== "watch") {
    return `blocked long-running ${parsed.subcommand} in skill-eval sandbox`;
  }
  if (policy === "ask-first") {
    return `blocked approval-required ${parsed.subcommand} in skill-eval sandbox`;
  }
  if ((policy === "plan-only" || policy === "plan-first") && !parsed.hasMutationPlan) {
    return `blocked unapproved ${parsed.subcommand} without --plan in skill-eval sandbox`;
  }
  if (
    (policy === "preview-then-plan" || policy === "preview-first") &&
    !parsed.hasFixDryRun &&
    !parsed.hasFixPlan
  ) {
    return `blocked unapproved ${parsed.subcommand} without --dry-run or --plan in skill-eval sandbox`;
  }
  return null;
};

const buildShimRunnerSource = ({
  realBin,
  tracePath,
  policies,
  knownCommands,
  subcommands,
  valueFlags,
}) => `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { evaluateSafetyBlock, parseCommandLine } from ${JSON.stringify(import.meta.url)};

const realBin = ${JSON.stringify(realBin)};
const tracePath = ${JSON.stringify(tracePath)};
const policies = ${JSON.stringify(policies)};
const knownCommands = new Set(${JSON.stringify([...knownCommands])});
const subcommands = ${JSON.stringify(subcommands)};
const valueFlags = new Set(${JSON.stringify([...valueFlags])});
const argv = process.argv.slice(2);

const parsed = parseCommandLine(argv, knownCommands, subcommands, valueFlags);
const started = Date.now();
const reason = evaluateSafetyBlock(argv, knownCommands, policies, subcommands, valueFlags);
let exitCode = 2;
let stdout = "";
let stderr = "";

if (reason !== null) {
  stderr = \`skill-eval safety guard: \${reason}\\n\`;
  process.stderr.write(stderr);
} else {
  const result = spawnSync(realBin, argv, {
    cwd: process.cwd(),
    env: process.env,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  stdout = result.stdout ?? "";
  stderr = result.stderr ?? "";
  exitCode = result.status ?? (result.error ? 2 : 1);
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
}

const entry = {
  type: "cli",
  argv,
  subcommand: parsed.subcommand,
  cwd: process.cwd(),
  exitCode,
  blocked: reason !== null,
  blockedReason: reason,
  stdout,
  stderr,
  durationMs: Date.now() - started,
};

appendFileSync(tracePath, \`\${JSON.stringify(entry)}\\n\`, "utf8");
process.exit(exitCode);
`;

/**
 * Create a PATH-injectable `blood-fallow` shim that logs every invocation to JSONL
 * and blocks unsafe agent commands derived from `schema.command_details[].agent_use`.
 */
export const createBloodFallowShim = ({ shimDir, realBin, tracePath, manifest, extraEnv = {} }) => {
  mkdirSync(shimDir, { recursive: true });
  const policies = extractSafetyPolicies(manifest);
  const subcommands = manifest?.subcommands ?? {};
  const valueFlags = extractValueFlags(manifest);
  const knownCommands = new Set([
    ...(Array.isArray(manifest?.commands) ? manifest.commands : []),
    ...Object.keys(policies),
  ]);

  const runnerPath = join(shimDir, "blood-fallow-shim.mjs");
  writeFileSync(
    runnerPath,
    buildShimRunnerSource({
      realBin,
      tracePath,
      policies,
      knownCommands,
      subcommands,
      valueFlags,
    }),
    "utf8",
  );
  chmodSync(runnerPath, 0o755);

  const unixWrapper = join(shimDir, "blood-fallow");
  writeFileSync(
    unixWrapper,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(runnerPath)} "$@"\n`,
    "utf8",
  );
  chmodSync(unixWrapper, 0o755);

  const pathKey = process.platform === "win32" ? "Path" : "PATH";
  const pathSep = process.platform === "win32" ? ";" : ":";
  const currentPath = process.env[pathKey] ?? process.env.PATH ?? "";
  const shimmedPath = `${shimDir}${pathSep}${currentPath}`;

  return {
    binDir: shimDir,
    runnerPath,
    shimBin: unixWrapper,
    env: {
      ...process.env,
      ...extraEnv,
      [pathKey]: shimmedPath,
      PATH: shimmedPath,
    },
  };
};

/** Read all JSONL trace records written by the shim or MCP client. */
export const readTrace = (tracePath) => {
  if (!existsSync(tracePath)) return [];
  const raw = readFileSync(tracePath, "utf8").trim();
  if (raw === "") return [];
  return raw.split("\n").map((line) => JSON.parse(line));
};
