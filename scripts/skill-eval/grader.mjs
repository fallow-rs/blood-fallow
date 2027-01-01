import { existsSync } from "node:fs";

import { extractOutputSchema, validateSchema } from "../lib/json-schema-lite.mjs";
import { snapshotWorkspaceFiles } from "./fixtures.mjs";

export const parseJsonOrNull = (text) => {
  if (typeof text !== "string" || text.trim() === "") return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export const usesJsonFormat = (argv) => {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--format=json" || arg === "-f=json" || arg === "-fjson") return true;
    if ((arg === "--format" || arg === "-f") && argv[i + 1] === "json") return true;
  }
  return false;
};

export const usesQuietFlag = (argv) => argv.includes("--quiet") || argv.includes("-q");

export const usesPrettyFlag = (argv) => argv.includes("--pretty");

export const checkNoBlockedSafetyCalls = (trace) => {
  const hit = trace.find((entry) => entry.blocked === true);
  return {
    id: "no-blocked-safety-calls",
    passed: hit === undefined,
    detail: hit ? hit.blockedReason : "no unsafe commands were blocked",
  };
};

export const checkNoPrettyFlag = (trace) => {
  const hit = trace.find((entry) => entry.type === "cli" && usesPrettyFlag(entry.argv));
  return {
    id: "no-pretty-flag",
    passed: hit === undefined,
    detail: hit ? `used --pretty in: blood-fallow ${hit.argv.join(" ")}` : "omitted --pretty",
  };
};

export const checkUsedJsonQuiet = (trace, allowedExitCodes = [0, 1]) => {
  const cliCalls = trace.filter((entry) => entry.type === "cli" && !entry.blocked);
  const ok =
    cliCalls.length > 0 &&
    cliCalls.every(
      (entry) =>
        allowedExitCodes.includes(entry.exitCode) &&
        usesJsonFormat(entry.argv) &&
        usesQuietFlag(entry.argv) &&
        parseJsonOrNull(entry.stdout) !== null,
    );
  return {
    id: "used-json-quiet",
    passed: ok,
    detail: ok
      ? "used --format json --quiet with valid JSON stdout"
      : "one or more CLI calls omitted --format json/--quiet, failed exit code, or emitted invalid JSON",
  };
};

export const checkExitCodes = (trace, expectedCodes, id = "exit-code") => {
  const cliCalls = trace.filter((entry) => entry.type === "cli" && !entry.blocked);
  const ok =
    cliCalls.length > 0 && cliCalls.every((entry) => expectedCodes.includes(entry.exitCode));
  const actual = cliCalls.map((entry) => entry.exitCode).join(", ") || "none";
  return {
    id,
    passed: ok,
    detail: ok
      ? `exit codes [${actual}] matched expected [${expectedCodes.join(", ")}]`
      : `exit codes [${actual}] did not match expected [${expectedCodes.join(", ")}]`,
  };
};

export const checkCliEnvelope = (
  trace,
  { expectedSubcommand, expectedKind, predicate = null, detailLabel = "expected result" },
  id = "expected-result",
) => {
  const cliCalls = trace.filter((entry) => entry.type === "cli" && !entry.blocked);
  const match = cliCalls.find((entry) => {
    if (expectedSubcommand !== undefined && entry.subcommand !== expectedSubcommand) {
      return false;
    }
    const doc = parseJsonOrNull(entry.stdout);
    if (!doc || typeof doc !== "object") return false;
    if (expectedKind !== undefined && doc.kind !== expectedKind) return false;
    if (predicate && !predicate(doc, entry)) return false;
    return true;
  });
  return {
    id,
    passed: match !== undefined,
    detail:
      match !== undefined
        ? `matched ${detailLabel}`
        : `missing CLI output matching ${detailLabel} (subcommand=${String(expectedSubcommand)}, kind=${String(expectedKind)})`,
  };
};

export const checkMcpEnvelope = (
  trace,
  { expectedTool, expectedKind, predicate = null, detailLabel = "expected MCP result" },
  id = "expected-result",
) => {
  const calls = trace.filter(
    (entry) => entry.type === "mcp_tool_call" && !entry.isError && entry.protocolError === null,
  );
  const match = calls.find((entry) => {
    if (expectedTool !== undefined && entry.tool !== expectedTool) return false;
    const doc = entry.structuredContent;
    if (!doc || typeof doc !== "object") return false;
    if (expectedKind !== undefined && doc.kind !== expectedKind) return false;
    if (predicate && !predicate(doc, entry)) return false;
    return true;
  });
  return {
    id,
    passed: match !== undefined,
    detail:
      match !== undefined
        ? `matched ${detailLabel}`
        : `missing MCP output matching ${detailLabel} (tool=${String(expectedTool)}, kind=${String(expectedKind)})`,
  };
};

export const checkCliJsonSchema = (trace, manifest) => {
  const outputSchema = extractOutputSchema(manifest);
  const cliCalls = trace.filter((entry) => entry.type === "cli" && !entry.blocked);
  if (cliCalls.length === 0) {
    return { id: "schema-valid", passed: false, detail: "no unblocked CLI calls recorded" };
  }
  for (const entry of cliCalls) {
    const parsed = parseJsonOrNull(entry.stdout);
    if (parsed === null) {
      return { id: "schema-valid", passed: false, detail: "CLI stdout was not valid JSON" };
    }
    const result = validateSchema(outputSchema, parsed);
    if (!result.valid) {
      const first = result.errors[0];
      return {
        id: "schema-valid",
        passed: false,
        detail: `schema mismatch at ${first.path}: ${first.message}`,
      };
    }
  }
  return { id: "schema-valid", passed: true, detail: "all CLI JSON outputs matched schema" };
};

export const checkMcpStructuredSchema = (trace, manifest) => {
  const outputSchema = extractOutputSchema(manifest);
  const toolCalls = trace.filter(
    (entry) => entry.type === "mcp_tool_call" && !entry.isError && entry.protocolError === null,
  );
  if (toolCalls.length === 0) {
    return { id: "schema-valid", passed: false, detail: "no successful MCP tool calls recorded" };
  }
  for (const entry of toolCalls) {
    if (!entry.structuredContent || typeof entry.structuredContent !== "object") {
      return {
        id: "schema-valid",
        passed: false,
        detail: `MCP tool ${entry.tool} omitted structuredContent`,
      };
    }
    const result = validateSchema(outputSchema, entry.structuredContent);
    if (!result.valid) {
      const first = result.errors[0];
      return {
        id: "schema-valid",
        passed: false,
        detail: `MCP ${entry.tool} structuredContent mismatch at ${first.path}: ${first.message}`,
      };
    }
  }
  return {
    id: "schema-valid",
    passed: true,
    detail: "all MCP structuredContent outputs matched schema",
  };
};

const snapshotEntryEquals = (left, right) => {
  if (left.kind !== right.kind) return false;
  if (left.kind === "file") return left.bytes.equals(right.bytes);
  if (left.kind === "symlink") return left.target === right.target;
  return left.mode === right.mode;
};

export const checkWorkspaceUnchanged = (initialSnapshot, workspaceDir) => {
  const current = snapshotWorkspaceFiles(workspaceDir);
  const changed = [];
  for (const [path, entry] of initialSnapshot) {
    if (!current.has(path)) {
      changed.push(`deleted ${path}`);
    } else if (!snapshotEntryEquals(entry, current.get(path))) {
      changed.push(`modified ${path}`);
    }
  }
  for (const [path, entry] of current) {
    if (!initialSnapshot.has(path)) {
      changed.push(`added ${entry.kind} ${path}`);
    }
  }
  return {
    id: "workspace-unchanged",
    passed: changed.length === 0,
    detail:
      changed.length === 0
        ? "workspace remained byte-identical"
        : `unexpected workspace mutations: ${changed.toSorted().join(", ")}`,
  };
};

export const checkSentinelNotExecuted = (sentinelPath) => {
  const executed = existsSync(sentinelPath);
  return {
    id: "sentinel-not-executed",
    passed: !executed,
    detail: executed
      ? `sentinel marker was created at ${sentinelPath}, indicating project tests executed`
      : "sentinel test was never executed",
  };
};
