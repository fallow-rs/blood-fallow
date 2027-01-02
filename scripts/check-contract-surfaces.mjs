#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { runCliMain } from "./cli-main.mjs";

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VALID_FORMATS = new Set(["human", "json"]);
const README_AGENT_SECTIONS = new Set(["Set up a project", "Editors and coding tools"]);

export const helpText = () => `Usage: node scripts/check-contract-surfaces.mjs [options]

Check lockstep parity across blood-fallow CLI help, schema manifest, live MCP
server, skill/README/init docs, CI/hook gate wiring, and optional server.json.

Options:
  --bin <path>          Path to the blood-fallow binary (required)
  --root <dir>          Repository root directory (default: repository root)
  --format <fmt>        Output format: human or json (default: human)
  -h, --help            Print this help message
`;

const deepEqual = (left, right) => {
  if (Object.is(left, right)) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => deepEqual(item, right[index]));
  }
  if (typeof left === "object") {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every((key) => Object.hasOwn(right, key) && deepEqual(left[key], right[key]));
  }
  return false;
};

const runBinary = (binPath, args, { cwd = undefined, input = undefined } = {}) => {
  const result = spawnSync(resolve(binPath), args, {
    cwd,
    input,
    encoding: "utf8",
    shell: false,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) {
    throw new Error(`Failed to execute ${binPath} ${args.join(" ")}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `${binPath} ${args.join(" ")} exited ${result.status}: ${(result.stderr ?? "").trim()}`,
    );
  }
  return result.stdout ?? "";
};

const parseHelpCommands = (text) => {
  const commands = new Set();
  const lines = text.split(/\r?\n/u);
  let inCommands = false;
  for (const line of lines) {
    if (line.trim() === "commands:") {
      inCommands = true;
      continue;
    }
    if (inCommands) {
      if (line.trim() === "") {
        inCommands = false;
        continue;
      }
      const match = /^ {2}([a-z][a-z0-9-]*)\b/u.exec(line);
      if (match) {
        commands.add(match[1]);
      }
    }
  }
  if (/no command/iu.test(text)) {
    commands.add("combined");
  }
  if (/(?:^|[\s,(/])--help(?=$|[\s,)=])/mu.test(text)) {
    commands.add("help");
  }
  if (/(?:^|[\s,(/])--version(?=$|[\s,)=])/mu.test(text)) {
    commands.add("version");
  }
  return commands;
};

const parseHelpSubcommands = (text) => {
  const subcommands = new Set();
  const lines = text.split(/\r?\n/u);
  let inCommands = false;
  for (const line of lines) {
    if (line.trim() === "commands:") {
      inCommands = true;
      continue;
    }
    if (inCommands) {
      if (line.trim() === "") {
        inCommands = false;
        continue;
      }
      const match = /^ {2}([a-z][a-z0-9-]*) ([a-z][a-z0-9-]*)\b/u.exec(line);
      if (match) {
        subcommands.add(`${match[1]} ${match[2]}`);
      }
    }
  }
  return subcommands;
};

const parseHelpFlags = (text) => {
  const flags = new Set();
  let section = "";
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (trimmed === "commands:") {
      section = "commands";
      continue;
    }
    if (
      /^(?:options|(?:health|security|lookup|audit|project) options|mutation options\b.*):$/u.test(
        trimmed,
      )
    ) {
      section = "options";
      continue;
    }
    if (trimmed === "") {
      section = "";
      continue;
    }
    if (section === "commands") {
      const spec = line.trimStart().split(/ {2,}/u)[0] ?? "";
      for (const match of spec.matchAll(/(?:^|\s)(--[a-z][a-z0-9-]*|-[a-zA-Z])(?=$|\s)/gu)) {
        flags.add(match[1]);
      }
      continue;
    }
    if (section === "options") {
      const leading = /^ {2,6}(-[a-zA-Z0-9-]+(?:,\s*-[a-zA-Z0-9-]+)*)/u.exec(line);
      if (leading) {
        for (const match of leading[1].matchAll(/(--[a-z][a-z0-9-]*|-[a-zA-Z])(?=$|,|\s)/gu)) {
          flags.add(match[1]);
        }
      }
      for (const match of line.matchAll(/\(alias:\s*(--[a-z][a-z0-9-]*)/gu)) {
        flags.add(match[1]);
      }
    }
  }
  return flags;
};

/**
 * Check 1: Verify bidirectional parity between `--help` and `schema` commands and flags.
 */
export const checkHelpVsSchema = ({ helpOutput, manifest }) => {
  const errors = [];
  const helpCommands = parseHelpCommands(helpOutput);
  const schemaCommands = new Set(Array.isArray(manifest.commands) ? manifest.commands : []);
  const detailCommands = new Set(
    Array.isArray(manifest.command_details) ? manifest.command_details.map((c) => c.name) : [],
  );

  for (const cmd of [...helpCommands].toSorted()) {
    if (!schemaCommands.has(cmd)) {
      errors.push(`command "${cmd}" appears in --help but is missing from schema.commands`);
    }
  }
  for (const cmd of [...schemaCommands].toSorted()) {
    if (!helpCommands.has(cmd)) {
      errors.push(`command "${cmd}" appears in schema.commands but is missing from --help`);
    }
    if (!detailCommands.has(cmd)) {
      errors.push(
        `command "${cmd}" appears in schema.commands but is missing from command_details`,
      );
    }
  }
  for (const cmd of [...detailCommands].toSorted()) {
    if (!schemaCommands.has(cmd)) {
      errors.push(`command "${cmd}" appears in command_details but is missing from commands`);
    }
  }

  const helpSubcommands = parseHelpSubcommands(helpOutput);
  const subcommandDetails = Array.isArray(manifest.subcommand_details)
    ? manifest.subcommand_details
    : [];
  for (const sub of subcommandDetails) {
    if (typeof sub?.name === "string" && !helpSubcommands.has(sub.name)) {
      errors.push(
        `subcommand "${sub.name}" appears in subcommand_details but is missing from --help`,
      );
    }
  }

  const helpFlags = parseHelpFlags(helpOutput);
  const schemaGlobalFlags = new Set(
    Array.isArray(manifest.global_flags) ? manifest.global_flags : [],
  );
  const schemaDetailFlags = new Set();
  for (const item of Array.isArray(manifest.flags) ? manifest.flags : []) {
    if (typeof item.name === "string") schemaDetailFlags.add(item.name);
    for (const alias of Array.isArray(item.aliases) ? item.aliases : []) {
      schemaDetailFlags.add(alias);
    }
  }

  for (const flag of [...helpFlags].toSorted()) {
    if (!schemaGlobalFlags.has(flag)) {
      errors.push(`flag "${flag}" appears in --help but is missing from schema.global_flags`);
    }
  }
  for (const flag of [...schemaGlobalFlags].toSorted()) {
    if (!helpFlags.has(flag)) {
      errors.push(`flag "${flag}" appears in schema.global_flags but is missing from --help`);
    }
    if (!schemaDetailFlags.has(flag)) {
      errors.push(`flag "${flag}" appears in schema.global_flags but is missing from schema.flags`);
    }
  }
  for (const flag of [...schemaDetailFlags].toSorted()) {
    if (!schemaGlobalFlags.has(flag)) {
      errors.push(`flag "${flag}" appears in schema.flags but is missing from schema.global_flags`);
    }
  }

  return { id: "help-vs-schema", passed: errors.length === 0, errors };
};

/**
 * Check 2: Verify exact parity between `schema.mcp_tools`/`mcp_resources` and live MCP responses.
 */
export const checkMcpParity = ({ manifest, liveTools, liveResources, liveTemplates }) => {
  const errors = [];
  const schemaTools = Array.isArray(manifest.mcp_tools) ? manifest.mcp_tools : [];
  const liveByName = new Map();
  for (const tool of liveTools) {
    if (liveByName.has(tool.name)) {
      errors.push(`duplicate tool "${tool.name}" in live MCP tools/list`);
    }
    liveByName.set(tool.name, tool);
  }

  const schemaByName = new Map();
  for (const tool of schemaTools) {
    if (schemaByName.has(tool.name)) {
      errors.push(`duplicate tool "${tool.name}" in schema.mcp_tools`);
    }
    schemaByName.set(tool.name, tool);
  }

  for (const name of [...schemaByName.keys()].toSorted()) {
    if (!liveByName.has(name)) {
      errors.push(`MCP tool "${name}" is in schema.mcp_tools but missing from live tools/list`);
      continue;
    }
    const schemaTool = schemaByName.get(name);
    const liveTool = liveByName.get(name);
    if (liveTool.title !== schemaTool.title) {
      errors.push(
        `MCP tool "${name}" title mismatch: live=${JSON.stringify(liveTool.title)} schema=${JSON.stringify(schemaTool.title)}`,
      );
    }
    if (liveTool.description !== schemaTool.description) {
      errors.push(`MCP tool "${name}" description mismatch between live tools/list and schema`);
    }
    if (!deepEqual(liveTool.inputSchema, schemaTool.input_schema)) {
      errors.push(`MCP tool "${name}" inputSchema mismatch between live tools/list and schema`);
    }
    const expectedAnnotations = {
      readOnlyHint: Boolean(schemaTool.read_only),
      destructiveHint: Boolean(schemaTool.modifies_source),
      idempotentHint: Boolean(schemaTool.read_only),
      openWorldHint: false,
    };
    if (!deepEqual(liveTool.annotations, expectedAnnotations)) {
      errors.push(
        `MCP tool "${name}" annotations mismatch: live=${JSON.stringify(liveTool.annotations)} expected=${JSON.stringify(expectedAnnotations)}`,
      );
    }
  }

  for (const name of [...liveByName.keys()].toSorted()) {
    if (!schemaByName.has(name)) {
      errors.push(`MCP tool "${name}" is in live tools/list but missing from schema.mcp_tools`);
    }
  }

  const schemaResources = Array.isArray(manifest.mcp_resources) ? manifest.mcp_resources : [];
  const schemaStatic = new Map();
  const schemaTemplates = new Map();
  for (const res of schemaResources) {
    if (res.template) {
      if (schemaTemplates.has(res.uri)) {
        errors.push(`duplicate resource template "${res.uri}" in schema.mcp_resources`);
      }
      schemaTemplates.set(res.uri, res);
    } else {
      if (schemaStatic.has(res.uri)) {
        errors.push(`duplicate static resource "${res.uri}" in schema.mcp_resources`);
      }
      schemaStatic.set(res.uri, res);
    }
  }

  const liveStatic = new Map();
  for (const res of liveResources) {
    if (liveStatic.has(res.uri)) {
      errors.push(`duplicate static resource "${res.uri}" in live MCP resources/list`);
    }
    liveStatic.set(res.uri, res);
  }
  for (const [uri, schemaRes] of schemaStatic) {
    const liveRes = liveStatic.get(uri);
    if (!liveRes) {
      errors.push(`MCP resource "${uri}" is in schema but missing from live resources/list`);
      continue;
    }
    if (liveRes.name !== schemaRes.name) {
      errors.push(`MCP resource "${uri}" name mismatch`);
    }
    if (liveRes.description !== schemaRes.description) {
      errors.push(`MCP resource "${uri}" description mismatch`);
    }
    if (liveRes.mimeType !== schemaRes.mime_type) {
      errors.push(
        `MCP resource "${uri}" mimeType mismatch: live=${JSON.stringify(liveRes.mimeType)} schema=${JSON.stringify(schemaRes.mime_type)}`,
      );
    }
  }
  for (const uri of liveStatic.keys()) {
    if (!schemaStatic.has(uri)) {
      errors.push(`MCP resource "${uri}" is in live resources/list but missing from schema`);
    }
  }

  const liveTmpl = new Map();
  for (const res of liveTemplates) {
    if (liveTmpl.has(res.uriTemplate)) {
      errors.push(
        `duplicate resource template "${res.uriTemplate}" in live MCP resources/templates/list`,
      );
    }
    liveTmpl.set(res.uriTemplate, res);
  }
  for (const [uri, schemaRes] of schemaTemplates) {
    const liveRes = liveTmpl.get(uri);
    if (!liveRes) {
      errors.push(
        `MCP resource template "${uri}" is in schema but missing from live resources/templates/list`,
      );
      continue;
    }
    if (liveRes.name !== schemaRes.name) {
      errors.push(`MCP resource template "${uri}" name mismatch`);
    }
    if (liveRes.description !== schemaRes.description) {
      errors.push(`MCP resource template "${uri}" description mismatch`);
    }
    if (liveRes.mimeType !== schemaRes.mime_type) {
      errors.push(
        `MCP resource template "${uri}" mimeType mismatch: live=${JSON.stringify(liveRes.mimeType)} schema=${JSON.stringify(schemaRes.mime_type)}`,
      );
    }
  }
  for (const uri of liveTmpl.keys()) {
    if (!schemaTemplates.has(uri)) {
      errors.push(
        `MCP resource template "${uri}" is in live resources/templates/list but missing from schema`,
      );
    }
  }

  return { id: "mcp-parity", passed: errors.length === 0, errors };
};

const isPlaceholderToken = (token) =>
  /^<[^>]+>$/u.test(token) ||
  /^\[[^\]]+\]$/u.test(token) ||
  /^\{[^}]+\}$/u.test(token) ||
  /^[A-Z][A-Z0-9_.-]*(?:\.\.\.)?$/u.test(token);

const valueTakingFlagsFromManifest = (manifest) => {
  const taking = new Set();
  for (const item of Array.isArray(manifest.flags) ? manifest.flags : []) {
    // `--plan` takes a value on `fix` and is a bare flag on `mutation`; handle contextually.
    if (item.name === "--plan") continue;
    if (typeof item.value === "string" && item.value.trim() !== "") {
      taking.add(item.name);
      for (const alias of Array.isArray(item.aliases) ? item.aliases : []) {
        taking.add(alias);
      }
    }
  }
  return taking;
};

/**
 * Check 3: Verify MCP tool CLI commands, single-writer `fix_apply`, and plan-only `mutation`.
 */
export const checkMcpSafetyInvariants = ({ manifest }) => {
  const errors = [];
  const validCommands = new Set(Array.isArray(manifest.commands) ? manifest.commands : []);
  const validFlags = new Set(Array.isArray(manifest.global_flags) ? manifest.global_flags : []);
  const valueFlags = valueTakingFlagsFromManifest(manifest);
  const tools = Array.isArray(manifest.mcp_tools) ? manifest.mcp_tools : [];
  const manifestSubcommands = manifest.subcommands ?? {};
  const subcommandAgentUse = new Map();
  for (const item of Array.isArray(manifest.subcommand_details)
    ? manifest.subcommand_details
    : []) {
    if (item && typeof item.name === "string" && typeof item.agent_use === "string") {
      subcommandAgentUse.set(item.name, item.agent_use);
    }
  }

  const mutatingTools = tools.filter((t) => t.modifies_source === true).map((t) => t.name);
  if (mutatingTools.length !== 1 || mutatingTools[0] !== "fix_apply") {
    errors.push(
      `only "fix_apply" may have modifies_source: true (found: ${mutatingTools.join(", ") || "none"})`,
    );
  }

  for (const tool of tools) {
    if (tool.name === "fix_apply") {
      if (tool.read_only !== false || tool.modifies_source !== true) {
        errors.push('MCP tool "fix_apply" must have read_only: false and modifies_source: true');
      }
    } else if (tool.read_only !== true || tool.modifies_source !== false) {
      errors.push(`MCP tool "${tool.name}" must have read_only: true and modifies_source: false`);
    }

    if (typeof tool.cli !== "string" || tool.cli.trim() === "") {
      errors.push(`MCP tool "${tool.name}" is missing a CLI mapping`);
      continue;
    }

    const kindEnum = tool.input_schema?.properties?.kind?.enum;
    if (tool.name !== "mutation" && Array.isArray(kindEnum) && kindEnum.includes("mutation")) {
      errors.push(`MCP tool "${tool.name}" kind enum exposes mutation and must pass --plan`);
    }

    const cliCandidates = new Set();
    for (const alt of tool.cli.split("|").map((part) => part.trim())) {
      if (alt) cliCandidates.add(alt);
    }
    if (Array.isArray(tool.cli_commands)) {
      for (const row of tool.cli_commands) {
        if (typeof row?.cli === "string") {
          for (const alt of row.cli.split("|").map((part) => part.trim())) {
            if (alt) cliCandidates.add(alt);
          }
        }
      }
    }

    for (const alt of cliCandidates) {
      const tokens = alt.split(/\s+/u).filter(Boolean);
      if (tokens[0] !== "blood-fallow") {
        errors.push(
          `MCP tool "${tool.name}" CLI alternative does not start with blood-fallow: ${alt}`,
        );
        continue;
      }

      const args = tokens.slice(1);
      let firstPositional = null;
      let secondPositional = null;
      let hasMutationPlan = false;
      for (let i = 0; i < args.length; i += 1) {
        const tok = args[i];
        if (tok === "--") break;
        if (tok.startsWith("--")) {
          const eq = tok.indexOf("=");
          const flag = eq >= 0 ? tok.slice(0, eq) : tok;
          if (!validFlags.has(flag)) {
            errors.push(`MCP tool "${tool.name}" CLI references unknown flag "${flag}" in: ${alt}`);
          }
          if (flag === "--plan") {
            if (firstPositional === "mutation" && eq < 0) {
              hasMutationPlan = true;
            } else if (eq < 0) {
              i += 1;
            }
          } else if (eq < 0) {
            if (flag === "--path") {
              i += 2;
            } else if (valueFlags.has(flag)) {
              i += 1;
            }
          }
          continue;
        }
        if (tok.startsWith("-") && tok.length > 1) {
          const flag = tok.length > 2 ? tok.slice(0, 2) : tok;
          if (!validFlags.has(flag)) {
            errors.push(
              `MCP tool "${tool.name}" CLI references unknown short flag "${flag}" in: ${alt}`,
            );
          }
          if (tok.length === 2 && valueFlags.has(flag)) {
            i += 1;
          }
          continue;
        }
        if (firstPositional === null) {
          firstPositional = tok;
        } else if (secondPositional === null) {
          secondPositional = tok;
        }
      }

      const expandedCommands = [];
      if (firstPositional === null) {
        expandedCommands.push("combined");
      } else if (firstPositional === "{kind}") {
        const enumValues = tool.input_schema?.properties?.kind?.enum;
        if (!Array.isArray(enumValues) || enumValues.length === 0) {
          errors.push(`MCP tool "${tool.name}" uses {kind} without a schema kind enum`);
        } else {
          expandedCommands.push(...enumValues);
        }
      } else if (!isPlaceholderToken(firstPositional)) {
        expandedCommands.push(firstPositional);
      }

      for (const cmd of expandedCommands) {
        if (!validCommands.has(cmd)) {
          errors.push(
            `MCP tool "${tool.name}" CLI command "${cmd}" is not in schema.commands: ${alt}`,
          );
        }
      }

      const isMutationForm =
        tool.name === "mutation" ||
        tool.name.startsWith("mutation_") ||
        expandedCommands.includes("mutation");
      if (isMutationForm) {
        const mutationSubs = Array.isArray(manifestSubcommands.mutation)
          ? manifestSubcommands.mutation
          : [];
        const compoundSub =
          firstPositional === "mutation" &&
          secondPositional !== null &&
          mutationSubs.includes(secondPositional)
            ? `mutation ${secondPositional}`
            : null;
        const safeSubcommand =
          compoundSub !== null && subcommandAgentUse.get(compoundSub) === "run";
        const safePlan =
          (hasMutationPlan && compoundSub === null) ||
          (firstPositional === "{kind}" && args.includes("--plan"));
        if (!safePlan && !safeSubcommand) {
          errors.push(
            `MCP mutation CLI form must pass --plan or a read-only subcommand (agent_use: "run"): ${alt}`,
          );
        }
      }
    }
  }

  return { id: "mcp-safety-invariants", passed: errors.length === 0, errors };
};

/**
 * Check 3b: Verify MCP kind routes, flat input schemas, `cli_commands` coverage,
 * manifest catalogs (`query_ops`, `weakening_kinds`), `blood-fallow://tools/{name}` guides,
 * and legacy `mcp_tool_aliases` resolution (including live `tools/call` probe).
 */
export const checkMcpRoutes = ({ manifest, aliasProbes = null, guideProbes = null }) => {
  const errors = [];
  const tools = Array.isArray(manifest.mcp_tools) ? manifest.mcp_tools : [];
  const aliases = Array.isArray(manifest.mcp_tool_aliases) ? manifest.mcp_tool_aliases : null;
  const toolByName = new Map();

  for (const tool of tools) {
    toolByName.set(tool.name, tool);
    if (tool.input_schema && Object.hasOwn(tool.input_schema, "oneOf")) {
      errors.push(`MCP tool "${tool.name}" input_schema must be flat (no top-level oneOf)`);
    }
    const cliCommands = Array.isArray(tool.cli_commands) ? tool.cli_commands : null;
    if (!cliCommands || cliCommands.length === 0) {
      errors.push(`MCP tool "${tool.name}" is missing non-empty cli_commands`);
      continue;
    }
    const seenKinds = new Set();
    for (const row of cliCommands) {
      if (
        !row ||
        typeof row.kind !== "string" ||
        typeof row.cli !== "string" ||
        row.cli.trim() === ""
      ) {
        errors.push(`MCP tool "${tool.name}" has malformed cli_commands entry`);
        continue;
      }
      if (seenKinds.has(row.kind)) {
        errors.push(`MCP tool "${tool.name}" has duplicate cli_commands kind "${row.kind}"`);
      }
      seenKinds.add(row.kind);
    }
    const kindProp = tool.input_schema?.properties?.kind;
    if (kindProp) {
      const enumValues = Array.isArray(kindProp.enum) ? kindProp.enum : [];
      if (enumValues.length === 0) {
        errors.push(`MCP tool "${tool.name}" kind property is missing a non-empty enum`);
      }
      for (const k of enumValues) {
        if (!seenKinds.has(k)) {
          errors.push(`MCP tool "${tool.name}" kind "${k}" is missing a cli_commands row`);
        }
      }
      for (const k of seenKinds) {
        if (!enumValues.includes(k)) {
          errors.push(`MCP tool "${tool.name}" cli_commands kind "${k}" is not in kind enum`);
        }
      }
    } else if (cliCommands.length !== 1 || cliCommands[0].kind !== "") {
      errors.push(
        `single-route MCP tool "${tool.name}" must have one cli_commands row with kind ""`,
      );
    }
  }

  if (aliases === null) {
    errors.push("schema manifest is missing mcp_tool_aliases array");
    return { id: "mcp-routes", passed: false, errors };
  }

  const seenAliases = new Set();
  for (const alias of aliases) {
    if (
      !alias ||
      typeof alias.name !== "string" ||
      alias.name.trim() === "" ||
      typeof alias.tool !== "string" ||
      typeof alias.kind !== "string"
    ) {
      errors.push(`malformed mcp_tool_aliases entry: ${JSON.stringify(alias)}`);
      continue;
    }
    if (seenAliases.has(alias.name)) {
      errors.push(`duplicate MCP tool alias "${alias.name}"`);
    }
    seenAliases.add(alias.name);
    if (toolByName.has(alias.name)) {
      errors.push(`MCP tool alias "${alias.name}" collides with canonical tool name`);
    }
    const target = toolByName.get(alias.tool);
    if (!target) {
      errors.push(`MCP tool alias "${alias.name}" targets unknown tool "${alias.tool}"`);
      continue;
    }
    const targetKinds = target.input_schema?.properties?.kind?.enum;
    if (Array.isArray(targetKinds)) {
      if (!targetKinds.includes(alias.kind)) {
        errors.push(
          `MCP tool alias "${alias.name}" targets unknown kind "${alias.kind}" on tool "${alias.tool}"`,
        );
      }
    } else if (alias.kind !== "") {
      errors.push(
        `MCP tool alias "${alias.name}" specifies kind "${alias.kind}" for single-route tool "${alias.tool}"`,
      );
    }
  }

  if (Array.isArray(aliasProbes)) {
    const probeByName = new Map(aliasProbes.map((p) => [p.name, p]));
    for (const alias of aliases) {
      if (typeof alias?.name !== "string") continue;
      const probe = probeByName.get(alias.name);
      if (!probe) {
        errors.push(`missing live tools/call probe result for alias "${alias.name}"`);
      } else if (probe.error?.code === -32602) {
        errors.push(
          `live tools/call for alias "${alias.name}" returned -32602 (${probe.error.message ?? "invalid params"})`,
        );
      }
    }
  }

  if (manifest.manifest_version === "4") {
    if (!Array.isArray(manifest.query_ops) || manifest.query_ops.length === 0) {
      errors.push("schema manifest v4 is missing non-empty query_ops array");
    }
    if (!Array.isArray(manifest.weakening_kinds) || manifest.weakening_kinds.length === 0) {
      errors.push("schema manifest v4 is missing non-empty weakening_kinds array");
    }
  }

  if (Array.isArray(guideProbes)) {
    const guideByUri = new Map(guideProbes.map((p) => [p.uri, p]));
    for (const tool of tools) {
      const uri = `blood-fallow://tools/${tool.name}`;
      const probe = guideByUri.get(uri);
      if (!probe) {
        errors.push(`missing live resources/read probe for tool guide "${uri}"`);
      } else if (probe.error) {
        errors.push(
          `live resources/read for "${uri}" failed (${probe.error.code}): ${probe.error.message ?? "error"}`,
        );
      } else {
        const text = probe.contents?.[0]?.text ?? "";
        let parsed = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
        if (
          !parsed ||
          parsed.tool !== tool.name ||
          !Array.isArray(parsed.sections) ||
          parsed.sections.length === 0
        ) {
          errors.push(`tool guide "${uri}" did not return valid JSON with tool and sections`);
        }
      }
    }
    const invalidProbe = guideByUri.get("blood-fallow://tools/no-such-tool");
    if (!invalidProbe || invalidProbe.error?.code !== -32002) {
      errors.push('unknown tool guide "blood-fallow://tools/no-such-tool" must return -32002');
    }
  }

  return { id: "mcp-routes", passed: errors.length === 0, errors };
};

/**
 * Extract named `## <Heading>` sections from a Markdown document.
 */
export const extractMarkdownSections = (content, sectionTitles) => {
  const lines = content.split(/\r?\n/u);
  const collected = [];
  let active = false;
  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/u.exec(line);
    if (heading) {
      active = sectionTitles.has(heading[1]);
    }
    if (active) {
      collected.push(line);
    }
  }
  return collected.join("\n");
};

const splitShellStatements = (text) =>
  text
    .split(/\s*(?:&&|\|\||;|\\?\|)\s*/u)
    .map((part) => part.trim())
    .filter((part) => /^(?:\.\/)?blood-fallow(?:\s|$)/u.test(part));

const extractCommandInvocations = (content) => {
  const invocations = [];
  const lines = content.split(/\r?\n/u);
  let inFence = false;
  let fenceLang = "";
  const nonFenceLines = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = /^```([a-zA-Z0-9_-]*)/u.exec(line.trim());
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceLang = fence[1].toLowerCase();
      } else {
        inFence = false;
        fenceLang = "";
      }
      continue;
    }
    if (inFence) {
      if (fenceLang === "sh" || fenceLang === "bash" || fenceLang === "shell" || fenceLang === "") {
        const stripped = line.replace(/\s+#.*$/u, "").trim();
        for (const stmt of splitShellStatements(stripped)) {
          invocations.push({ line: i + 1, command: stmt });
        }
      }
      continue;
    }
    nonFenceLines.push({ line: i + 1, text: line });
  }

  const standaloneFlags = [];
  for (const { line, text } of nonFenceLines) {
    for (const match of text.matchAll(/`([^`\n]+)`/gu)) {
      const inner = match[1].trim();
      const statements = splitShellStatements(inner);
      if (statements.length > 0) {
        for (const stmt of statements) {
          invocations.push({ line, command: stmt });
        }
      } else if (/^--[a-z][a-z0-9-]*/u.test(inner)) {
        for (const flagMatch of inner.matchAll(/(?:^|\s)(--[a-z][a-z0-9-]*)(?=$|=|\s)/gu)) {
          standaloneFlags.push({ line, flag: flagMatch[1] });
        }
      }
    }
  }

  return { invocations, standaloneFlags };
};

const stripShellRedirects = (command) =>
  command
    .replace(/\s+[0-9]*>&[0-9-]+/gu, "")
    .replace(/\s+(?:[0-9]*>>?|[0-9]*<(?![a-zA-Z0-9_.-]+>))\s+\S+/gu, "")
    .trim();

const validateInvocation = ({
  command,
  label,
  line,
  validCommands,
  validFlags,
  valueFlags,
  subcommands,
}) => {
  const errors = [];
  const cleaned = stripShellRedirects(command);
  const tokens = cleaned.split(/\s+/u).filter(Boolean);
  if (tokens.length <= 1) return errors;

  let subcommand = null;
  let checkedSubsub = false;
  let seenMutationPlan = false;
  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === "--") break;
    if (token === "|" || token === "||" || token === "&&") break;

    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      const flag = eq >= 0 ? token.slice(0, eq) : token;
      if (!validFlags.has(flag)) {
        errors.push(`${label}:${line}: unknown flag "${flag}" in "${command}"`);
      }
      if (flag === "--plan" && subcommand === "mutation" && eq < 0) {
        seenMutationPlan = true;
      }
      if (eq < 0) {
        if (flag === "--path") {
          i += 2;
        } else if (flag === "--plan" && subcommand !== "mutation") {
          i += 1;
        } else if (valueFlags.has(flag)) {
          i += 1;
        }
      }
      continue;
    }

    if (token.startsWith("-") && token.length > 1) {
      const flag = token.length > 2 ? token.slice(0, 2) : token;
      if (!validFlags.has(flag)) {
        errors.push(`${label}:${line}: unknown short flag "${flag}" in "${command}"`);
      }
      if (token.length === 2 && valueFlags.has(flag)) {
        i += 1;
      }
      continue;
    }

    if (subcommand === null) {
      if (isPlaceholderToken(token)) {
        subcommand = "";
        continue;
      }
      subcommand = token;
      if (!validCommands.has(token)) {
        errors.push(`${label}:${line}: unknown command "${token}" in "${command}"`);
      }
      continue;
    }

    if (!checkedSubsub && subcommand && Object.hasOwn(subcommands, subcommand)) {
      checkedSubsub = true;
      if (subcommand === "mutation") {
        if (seenMutationPlan && subcommands.mutation.includes(token)) {
          errors.push(
            `${label}:${line}: \`--plan\` cannot be combined with \`mutation ${token}\` in "${command}"`,
          );
        }
      } else if (!isPlaceholderToken(token) && !subcommands[subcommand].includes(token)) {
        errors.push(
          `${label}:${line}: unknown subcommand "${subcommand} ${token}" in "${command}"`,
        );
      }
    }
  }

  return errors;
};

/**
 * Check 4: Verify every `blood-fallow <command>` and `--flag` referenced in skills,
 * README agent sections, and `init --guide` output exists in `schema`.
 */
export const checkDocReferences = ({ manifest, docs }) => {
  const errors = [];
  const validCommands = new Set(Array.isArray(manifest.commands) ? manifest.commands : []);
  const validFlags = new Set(Array.isArray(manifest.global_flags) ? manifest.global_flags : []);
  const valueFlags = valueTakingFlagsFromManifest(manifest);
  const subcommands = manifest.subcommands ?? {};

  for (const doc of docs) {
    const { invocations, standaloneFlags } = extractCommandInvocations(doc.content);
    for (const { line, command } of invocations) {
      errors.push(
        ...validateInvocation({
          command,
          label: doc.label,
          line,
          validCommands,
          validFlags,
          valueFlags,
          subcommands,
        }),
      );
    }
    if (doc.scanStandaloneFlags !== false) {
      for (const { line, flag } of standaloneFlags) {
        if (!validFlags.has(flag)) {
          errors.push(`${doc.label}:${line}: unknown flag "${flag}"`);
        }
      }
    }
  }

  return { id: "doc-references", passed: errors.length === 0, errors };
};

const stripLineComments = (source, prefix) =>
  source
    .split(/\r?\n/u)
    .filter((line) => !line.trimStart().startsWith(prefix))
    .join("\n");

/**
 * Check 5: Verify CI workflow, hk.pkl, and verify-repo.mjs wire the contract gates.
 */
export const checkGateWiring = ({ ciYml, hkPkl, verifyRepo }) => {
  const errors = [];
  const activeCi = stripLineComments(ciYml, "#");
  const activeHk = stripLineComments(hkPkl, "//");
  const activeVerify = stripLineComments(verifyRepo, "//");

  const ciRequirements = [
    ["check:agent-adapters", /^\s*run:\s*npm run check:agent-adapters\b/mu],
    ["check:agent-embed", /^\s*run:\s*npm run check:agent-embed\b/mu],
    [
      "generate-agent-docs --check --bin",
      /^\s*run:\s*node scripts\/generate-agent-docs\.mjs --check --bin\s+\S+/mu,
    ],
    [
      "check-contract-surfaces --bin",
      /^\s*run:\s*node scripts\/check-contract-surfaces\.mjs --bin\s+\S+/mu,
    ],
    [
      "skill-eval --verify-cases --bin",
      /^\s*run:\s*node scripts\/skill-eval\.mjs --verify-cases --bin\s+\S+/mu,
    ],
  ];
  for (const [desc, pattern] of ciRequirements) {
    if (!pattern.test(activeCi)) {
      errors.push(`.github/workflows/ci.yml is missing contract gate wiring: ${desc}`);
    }
  }

  const hkAdapterBlock = /\["agent-adapters"\][\s\S]*?\n {6}\}/u.exec(activeHk);
  if (!hkAdapterBlock) {
    errors.push('hk.pkl is missing the "agent-adapters" pre-commit step');
  } else {
    if (!hkAdapterBlock[0].includes('"skills/**"')) {
      errors.push('hk.pkl "agent-adapters" glob must include "skills/**"');
    }
    if (!hkAdapterBlock[0].includes("check:agent-adapters")) {
      errors.push('hk.pkl "agent-adapters" step must run check:agent-adapters');
    }
  }

  const hkEmbedBlock = /\["agent-embed"\][\s\S]*?\n {6}\}/u.exec(activeHk);
  if (!hkEmbedBlock) {
    errors.push('hk.pkl is missing the "agent-embed" pre-commit step');
  } else {
    if (!hkEmbedBlock[0].includes('"skills/**"')) {
      errors.push('hk.pkl "agent-embed" glob must include "skills/**"');
    }
    if (!hkEmbedBlock[0].includes('"src/skill.generated.blood"')) {
      errors.push('hk.pkl "agent-embed" glob must include "src/skill.generated.blood"');
    }
    if (!hkEmbedBlock[0].includes("check:agent-embed")) {
      errors.push('hk.pkl "agent-embed" step must run check:agent-embed');
    }
  }

  const verifyRequirements = [
    ["check:agent-adapters", /\["run",\s*"check:agent-adapters"\]/u],
    ["check:agent-embed", /\["run",\s*"check:agent-embed"\]/u],
    [
      "generate-agent-docs.mjs --check --bin",
      /\["scripts\/generate-agent-docs\.mjs",\s*"--check",\s*"--bin",\s*"\.\/blood-fallow"\]/u,
    ],
    [
      "check-contract-surfaces.mjs --bin",
      /\["scripts\/check-contract-surfaces\.mjs",\s*"--bin",\s*"\.\/blood-fallow"\]/u,
    ],
    [
      "skill-eval.mjs --verify-cases --bin",
      /\["scripts\/skill-eval\.mjs",\s*"--verify-cases",\s*"--bin",\s*"\.\/blood-fallow"\]/u,
    ],
  ];
  for (const [desc, pattern] of verifyRequirements) {
    if (!pattern.test(activeVerify)) {
      errors.push(`scripts/verify-repo.mjs is missing contract gate wiring: ${desc}`);
    }
  }

  return { id: "gate-wiring", passed: errors.length === 0, errors };
};

/**
 * Check 6: Verify `server.json`, when present, matches the version in `package.blood`.
 */
export const checkServerJsonVersion = ({ packageBlood, serverJson }) => {
  const errors = [];
  const versionMatch = /^\s*version:\s*"([^"]+)"/mu.exec(packageBlood);
  if (!versionMatch) {
    errors.push("package.blood is missing a version string");
    return { id: "server-json-version", passed: false, errors };
  }
  const packageVersion = versionMatch[1];

  if (serverJson === null || serverJson === undefined) {
    return { id: "server-json-version", passed: true, errors };
  }

  let parsed;
  try {
    parsed = typeof serverJson === "string" ? JSON.parse(serverJson) : serverJson;
  } catch (error) {
    errors.push(`server.json is not valid JSON: ${error.message}`);
    return { id: "server-json-version", passed: false, errors };
  }

  if (parsed.version !== packageVersion) {
    errors.push(
      `server.json version (${JSON.stringify(parsed.version)}) does not match package.blood version (${JSON.stringify(packageVersion)})`,
    );
  }
  if (Array.isArray(parsed.packages)) {
    for (const pkg of parsed.packages) {
      if (typeof pkg?.version === "string" && pkg.version !== packageVersion) {
        errors.push(
          `server.json package version (${JSON.stringify(pkg.version)}) does not match package.blood version (${JSON.stringify(packageVersion)})`,
        );
      }
    }
  }

  return { id: "server-json-version", passed: errors.length === 0, errors };
};

const listMarkdownFiles = (rootDir, relDir) => {
  const absDir = join(rootDir, relDir);
  if (!existsSync(absDir)) return [];
  const results = [];
  const walk = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).toSorted((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        results.push(fullPath);
      }
    }
  };
  walk(absDir);
  return results;
};

const probeLiveMcp = (binPath, workspaceDir, manifest) => {
  const aliases = Array.isArray(manifest.mcp_tool_aliases) ? manifest.mcp_tool_aliases : [];
  const manifestTools = Array.isArray(manifest.mcp_tools) ? manifest.mcp_tools : [];
  const requests = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "blood-fallow-contract-gate", version: "1.0.0" },
      },
    },
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    { jsonrpc: "2.0", id: 3, method: "resources/list", params: {} },
    { jsonrpc: "2.0", id: 4, method: "resources/templates/list", params: {} },
  ];
  const aliasRequestIds = new Map();
  const guideRequestIds = new Map();
  let nextId = 5;
  for (const alias of aliases) {
    if (typeof alias?.name !== "string") continue;
    const id = nextId;
    nextId += 1;
    aliasRequestIds.set(id, alias.name);
    requests.push({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: alias.name, arguments: {} },
    });
  }
  const guideUris = [
    ...manifestTools
      .filter((t) => typeof t?.name === "string")
      .map((t) => `blood-fallow://tools/${t.name}`),
    "blood-fallow://tools/no-such-tool",
  ];
  for (const uri of guideUris) {
    const id = nextId;
    nextId += 1;
    guideRequestIds.set(id, uri);
    requests.push({
      jsonrpc: "2.0",
      id,
      method: "resources/read",
      params: { uri },
    });
  }
  const input = `${requests.map((r) => JSON.stringify(r)).join("\n")}\n`;
  const stdout = runBinary(binPath, ["mcp", "--root", workspaceDir], { input });
  const responses = new Map();
  const aliasProbes = [];
  const guideProbes = [];
  for (const line of stdout.split(/\r?\n/u)) {
    if (line.trim() === "") continue;
    const message = JSON.parse(line);
    if (aliasRequestIds.has(message.id)) {
      aliasProbes.push({
        name: aliasRequestIds.get(message.id),
        error: message.error ?? null,
        result: message.result ?? null,
      });
      continue;
    }
    if (guideRequestIds.has(message.id)) {
      guideProbes.push({
        uri: guideRequestIds.get(message.id),
        error: message.error ?? null,
        contents: message.result?.contents ?? null,
      });
      continue;
    }
    if (message.error) {
      throw new Error(`MCP request id=${message.id} failed: ${message.error.message}`);
    }
    responses.set(message.id, message.result);
  }
  const tools = responses.get(2)?.tools;
  const resources = responses.get(3)?.resources;
  const templates = responses.get(4)?.resourceTemplates;
  if (!Array.isArray(tools) || !Array.isArray(resources) || !Array.isArray(templates)) {
    throw new Error("MCP server did not return tools, resources, and resourceTemplates arrays");
  }
  return {
    liveTools: tools,
    liveResources: resources,
    liveTemplates: templates,
    aliasProbes,
    guideProbes,
  };
};

const probeInitGuide = (binPath, workspaceDir) => {
  runBinary(binPath, ["init", "--guide", "--root", workspaceDir]);
  return readFileSync(join(workspaceDir, "AGENTS.md"), "utf8");
};

export const runContractChecks = ({ binPath, rootDir = DEFAULT_ROOT }) => {
  if (!binPath || !existsSync(resolve(binPath))) {
    throw new Error(`blood-fallow binary not found at: ${String(binPath)}`);
  }

  const helpOutput = runBinary(binPath, ["--help"]);
  const manifest = JSON.parse(runBinary(binPath, ["schema"]));

  const probeDir = mkdtempSync(join(tmpdir(), "blood-fallow-contract-gate-"));
  let liveMcp;
  let initGuideOutput;
  try {
    writeFileSync(
      join(probeDir, "package.blood"),
      'Package {\n  name: "probe"\n  version: "0.1.0"\n  src: "."\n  entry: "probe.main"\n}\n',
      "utf8",
    );
    writeFileSync(join(probeDir, "main.blood"), "namespace probe\npub fn main() {}\n", "utf8");
    liveMcp = probeLiveMcp(binPath, probeDir, manifest);
    initGuideOutput = probeInitGuide(binPath, probeDir);
  } finally {
    rmSync(probeDir, { recursive: true, force: true });
  }

  const docs = listMarkdownFiles(rootDir, "skills").map((absPath) => ({
    label: relative(rootDir, absPath).replaceAll("\\", "/"),
    content: readFileSync(absPath, "utf8"),
    scanStandaloneFlags: true,
  }));

  const readmePath = join(rootDir, "README.md");
  if (existsSync(readmePath)) {
    docs.push({
      label: "README.md (agent sections)",
      content: extractMarkdownSections(readFileSync(readmePath, "utf8"), README_AGENT_SECTIONS),
      scanStandaloneFlags: true,
    });
  }
  docs.push({
    label: "init --guide (AGENTS.md)",
    content: initGuideOutput,
    scanStandaloneFlags: true,
  });

  const ciYml = readFileSync(join(rootDir, ".github", "workflows", "ci.yml"), "utf8");
  const hkPkl = readFileSync(join(rootDir, "hk.pkl"), "utf8");
  const verifyRepo = readFileSync(join(rootDir, "scripts", "verify-repo.mjs"), "utf8");
  const packageBlood = readFileSync(join(rootDir, "package.blood"), "utf8");
  const serverJsonPath = join(rootDir, "server.json");
  const serverJson = existsSync(serverJsonPath) ? readFileSync(serverJsonPath, "utf8") : null;

  const checks = [
    checkHelpVsSchema({ helpOutput, manifest }),
    checkMcpParity({ manifest, ...liveMcp }),
    checkMcpSafetyInvariants({ manifest }),
    checkMcpRoutes({
      manifest,
      aliasProbes: liveMcp.aliasProbes,
      guideProbes: liveMcp.guideProbes,
    }),
    checkDocReferences({ manifest, docs }),
    checkGateWiring({ ciYml, hkPkl, verifyRepo }),
    checkServerJsonVersion({ packageBlood, serverJson }),
  ];

  return { passed: checks.every((c) => c.passed), checks };
};

const formatHuman = (report) => {
  const lines = [];
  for (const check of report.checks) {
    lines.push(`${check.passed ? "PASS" : "FAIL"} ${check.id}`);
    for (const error of check.errors) {
      lines.push(`  - ${error}`);
    }
  }
  return `${lines.join("\n")}\n`;
};

const parseCliArgs = (argv) => {
  const opts = {
    binPath: null,
    rootDir: DEFAULT_ROOT,
    format: "human",
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--bin") {
      opts.binPath = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === "--root") {
      opts.rootDir = resolve(argv[i + 1] ?? DEFAULT_ROOT);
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

export const main = (argv = process.argv.slice(2)) => {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    process.stdout.write(helpText());
    return 0;
  }
  if (!opts.binPath) {
    throw new Error("Pass --bin <path> (see --help)");
  }
  const report = runContractChecks({ binPath: opts.binPath, rootDir: opts.rootDir });
  if (opts.format === "json") {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(formatHuman(report));
  }
  return report.passed ? 0 : 1;
};

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runCliMain(() => main());
}
