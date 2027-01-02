#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { runCliMain } from "./cli-main.mjs";

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_REL_DIR = "skills/blood-fallow";
const EMBED_REL_PATH = "src/skill.generated.blood";
const EDITORS_DOC_REL_PATH = "docs/editors.md";
const REQUIRED_EDITORS_BLOCKS = ["mcp-tools", "mcp-resources"];

const MARKER_CANDIDATE_RE = /<!--\s*generated:/u;
const MARKER_RE = /^<!--\s*generated:([a-z0-9-]+):(start|end)\s*-->$/u;

export const KNOWN_BLOCK_IDS = new Set([
  "task-matrix",
  "commands",
  "flags",
  "rules",
  "mcp-tools",
  "mcp-resources",
  "query-ops",
  "exit-codes",
]);

export const helpText = () => `Usage: node scripts/generate-agent-docs.mjs [options]

Generate schema-driven Markdown tables in skills/blood-fallow/** and
docs/editors.md, or embed skills/blood-fallow/** into src/skill.generated.blood.

Options:
  --bin <path>          Run "<path> schema" to read the capability manifest
  --schema-file <path>  Read the capability manifest JSON from a file
  --check               Check table blocks without writing files
  --embed               Generate src/skill.generated.blood from skills/blood-fallow
  --embed-check         Check src/skill.generated.blood without writing
  --root <dir>          Repository root directory (default: repository root)
  -h, --help            Print this help message
`;

const escapeCell = (value) =>
  String(value ?? "")
    .replaceAll("\r\n", " ")
    .replaceAll("\n", " ")
    .replaceAll("|", "\\|")
    .trim();

const formatCode = (value) => {
  const text = escapeCell(value);
  if (text === "") return "none";
  return `\`${text.replaceAll("`", "\\`")}\``;
};

const renderTable = (headers, rows) => {
  const headerLine = `| ${headers.map(escapeCell).join(" | ")} |`;
  const sepLine = `| ${headers.map(() => "---").join(" | ")} |`;
  const bodyLines = rows.map((row) => `| ${row.join(" | ")} |`);
  return [headerLine, sepLine, ...bodyLines].join("\n");
};

const requireArray = (manifest, field) => {
  if (!Array.isArray(manifest[field])) {
    throw new Error(`Schema manifest is missing array field "${field}"`);
  }
  return manifest[field];
};

const renderTaskMatrix = (manifest) => {
  const items = requireArray(manifest, "task_matrix");
  const hasMcpTool = items.some(
    (item) => typeof item.mcp_tool === "string" && item.mcp_tool.trim() !== "",
  );
  if (hasMcpTool) {
    const rows = items.map((item) => [
      escapeCell(item.task ?? item.intent ?? ""),
      formatCode(item.mcp_tool ?? ""),
      formatCode(item.cli ?? item.command ?? ""),
      escapeCell(item.note ?? item.notes ?? item.description ?? ""),
    ]);
    return renderTable(["Task", "MCP Tool", "Command", "Notes"], rows);
  }
  const rows = items.map((item) => [
    escapeCell(item.task ?? item.intent ?? ""),
    formatCode(item.cli ?? item.command ?? ""),
    escapeCell(item.note ?? item.notes ?? item.description ?? ""),
  ]);
  return renderTable(["Task", "Command", "Notes"], rows);
};

const renderCommands = (manifest) => {
  const items = [
    ...requireArray(manifest, "command_details"),
    ...(Array.isArray(manifest.subcommand_details) ? manifest.subcommand_details : []),
  ];
  const rows = items.map((item) => [
    formatCode(item.name),
    formatCode(item.usage),
    escapeCell(item.summary),
    escapeCell(item.agent_use),
  ]);
  return renderTable(["Command", "Usage", "Summary", "Agent Use"], rows);
};

const renderFlags = (manifest) => {
  const items = requireArray(manifest, "flags");
  const rows = items.map((item) => {
    const aliases =
      Array.isArray(item.aliases) && item.aliases.length > 0
        ? item.aliases.map(formatCode).join(", ")
        : "none";
    const value = item.value ? formatCode(item.value) : "none";
    const commands = Array.isArray(item.commands)
      ? item.commands.map(escapeCell).join(", ")
      : escapeCell(item.commands ?? "");
    return [formatCode(item.name), aliases, value, commands, escapeCell(item.description)];
  });
  return renderTable(["Flag", "Aliases", "Value", "Commands", "Description"], rows);
};

const renderRules = (manifest) => {
  const items = requireArray(manifest, "rules");
  const rows = items.map((item) => [
    formatCode(item.id),
    formatCode(item.analysis),
    formatCode(item.default_severity),
    item.fixable ? "yes" : "no",
    escapeCell(item.meaning),
  ]);
  return renderTable(["Rule", "Analysis", "Default Severity", "Fixable", "Meaning"], rows);
};

const renderMcpTools = (manifest) => {
  const items = requireArray(manifest, "mcp_tools");
  const rows = items.map((item) => {
    const kindEnum = item.input_schema?.properties?.kind?.enum;
    const kinds =
      Array.isArray(kindEnum) && kindEnum.length > 0 ? kindEnum.map(formatCode).join(", ") : "none";
    return [
      formatCode(item.name),
      kinds,
      item.read_only ? "yes" : "no",
      item.modifies_source ? "yes" : "no",
      item.cli ? formatCode(item.cli) : "none",
      escapeCell(item.description),
    ];
  });
  return renderTable(
    ["Tool", "Kinds", "Read Only", "Modifies Source", "CLI Equivalent", "Description"],
    rows,
  );
};

const renderMcpResources = (manifest) => {
  const items = requireArray(manifest, "mcp_resources");
  const rows = items.map((item) => [
    formatCode(item.uri),
    escapeCell(item.name),
    formatCode(item.mime_type),
    item.template ? "yes" : "no",
    escapeCell(item.description),
  ]);
  return renderTable(["URI", "Name", "MIME Type", "Template", "Description"], rows);
};

const renderQueryOps = (manifest) => {
  const items = requireArray(manifest, "query_ops");
  const rows = items.map((item) => {
    const params = Array.isArray(item.params)
      ? item.params.length > 0
        ? item.params.map(formatCode).join(", ")
        : "none"
      : formatCode(item.params ?? "");
    return [formatCode(item.op), params, formatCode(item.result)];
  });
  return renderTable(["Op", "Parameters", "Result"], rows);
};

const renderExitCodes = (manifest) => {
  const raw = manifest.exit_codes;
  let entries;
  if (Array.isArray(raw)) {
    entries = raw.map((item) => [
      String(item.code),
      String(item.meaning ?? item.description ?? ""),
    ]);
  } else if (raw && typeof raw === "object") {
    entries = Object.entries(raw).toSorted(([a], [b]) => Number(a) - Number(b));
  } else {
    throw new Error('Schema manifest is missing "exit_codes"');
  }
  const rows = entries.map(([code, meaning]) => [formatCode(code), escapeCell(meaning)]);
  return renderTable(["Exit Code", "Meaning"], rows);
};

export const renderBlock = (blockId, manifest) => {
  switch (blockId) {
    case "task-matrix":
      return renderTaskMatrix(manifest);
    case "commands":
      return renderCommands(manifest);
    case "flags":
      return renderFlags(manifest);
    case "rules":
      return renderRules(manifest);
    case "mcp-tools":
      return renderMcpTools(manifest);
    case "mcp-resources":
      return renderMcpResources(manifest);
    case "query-ops":
      return renderQueryOps(manifest);
    case "exit-codes":
      return renderExitCodes(manifest);
    default:
      throw new Error(`Unknown generated block ID: "${blockId}"`);
  }
};

/**
 * Rewrite every `<!-- generated:ID:start -->` ... `<!-- generated:ID:end -->` block
 * in `content`. Throws on malformed, unmatched, nested, or unknown markers.
 */
export const rewriteGeneratedBlocks = (content, manifest, fileLabel = "<input>") => {
  const lines = content.split("\n");
  const output = [];
  const seenBlocks = new Set();
  let openBlock = null;
  let openLine = 0;
  let blockCount = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    const match = MARKER_RE.exec(trimmed);
    if (!match) {
      if (MARKER_CANDIDATE_RE.test(trimmed)) {
        throw new Error(`${fileLabel}:${index + 1}: malformed generated marker: ${trimmed}`);
      }
      if (openBlock === null) {
        output.push(line);
      }
      continue;
    }

    const [, blockId, kind] = match;
    if (!KNOWN_BLOCK_IDS.has(blockId)) {
      throw new Error(`${fileLabel}:${index + 1}: unknown generated block ID "${blockId}"`);
    }

    if (kind === "start") {
      if (openBlock !== null) {
        throw new Error(
          `${fileLabel}:${index + 1}: nested generated start "${blockId}" inside "${openBlock}" (opened at line ${openLine})`,
        );
      }
      openBlock = blockId;
      openLine = index + 1;
      seenBlocks.add(blockId);
      output.push(line);
      output.push(renderBlock(blockId, manifest));
      blockCount += 1;
      continue;
    }

    if (openBlock === null) {
      throw new Error(`${fileLabel}:${index + 1}: unmatched generated end marker for "${blockId}"`);
    }
    if (openBlock !== blockId) {
      throw new Error(
        `${fileLabel}:${index + 1}: mismatched generated end "${blockId}" for open "${openBlock}" (opened at line ${openLine})`,
      );
    }
    output.push(line);
    openBlock = null;
  }

  if (openBlock !== null) {
    throw new Error(`${fileLabel}:${openLine}: unclosed generated start marker for "${openBlock}"`);
  }

  return { text: output.join("\n"), blockCount, seenBlocks };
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

export const loadManifest = ({ binPath = null, schemaFile = null }) => {
  if (binPath && schemaFile) {
    throw new Error("Pass either --bin or --schema-file, not both");
  }
  if (!binPath && !schemaFile) {
    throw new Error("Tables mode requires --bin <path> or --schema-file <path>");
  }
  let raw;
  if (schemaFile) {
    raw = readFileSync(resolve(schemaFile), "utf8");
  } else {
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
    raw = result.stdout ?? "";
  }
  return JSON.parse(raw);
};

export const runTablesPhase = ({
  rootDir = DEFAULT_ROOT,
  manifest,
  check = false,
  requireAllBlocks = true,
}) => {
  const targets = listMarkdownFiles(rootDir, SKILL_REL_DIR);
  const editorsDoc = join(rootDir, EDITORS_DOC_REL_PATH);
  if (existsSync(editorsDoc)) {
    targets.push(editorsDoc);
  }

  const stale = [];
  const updated = [];
  const coveredBlocks = new Set();
  const blocksByFile = new Map();

  for (const filePath of targets) {
    const relPath = relative(rootDir, filePath).replaceAll("\\", "/");
    const original = readFileSync(filePath, "utf8");
    const {
      text: rewritten,
      blockCount,
      seenBlocks,
    } = rewriteGeneratedBlocks(original, manifest, relPath);
    blocksByFile.set(relPath, seenBlocks);
    for (const id of seenBlocks) coveredBlocks.add(id);
    if (blockCount === 0) continue;
    if (rewritten !== original) {
      stale.push(relPath);
      if (!check) {
        writeFileSync(filePath, rewritten, "utf8");
        updated.push(relPath);
      }
    }
  }

  if (requireAllBlocks) {
    const missing = [...KNOWN_BLOCK_IDS].filter((id) => !coveredBlocks.has(id)).toSorted();
    if (missing.length > 0) {
      throw new Error(`Missing required generated block(s): ${missing.join(", ")}`);
    }
    if (blocksByFile.has(EDITORS_DOC_REL_PATH)) {
      const editorBlocks = blocksByFile.get(EDITORS_DOC_REL_PATH);
      const missingInEditors = REQUIRED_EDITORS_BLOCKS.filter((id) => !editorBlocks.has(id));
      if (missingInEditors.length > 0) {
        throw new Error(
          `${EDITORS_DOC_REL_PATH} is missing required generated block(s): ${missingInEditors.join(", ")}`,
        );
      }
    }
  }

  return { stale, updated, coveredBlocks: [...coveredBlocks].toSorted() };
};

/**
 * Validate a relative path inside the embedded skill tree.
 * Rejects absolute paths, backslashes, `..`, and empty segments.
 */
export const validateEmbeddedPath = (relPath) => {
  if (typeof relPath !== "string" || relPath.length === 0) {
    throw new Error("Embedded file path cannot be empty");
  }
  if (relPath.includes("\\")) {
    throw new Error(`Embedded path contains forbidden backslash: ${relPath}`);
  }
  if (isAbsolute(relPath) || relPath.startsWith("/")) {
    throw new Error(`Embedded path cannot be absolute: ${relPath}`);
  }
  const segments = relPath.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new Error(`Embedded path contains forbidden segment: ${relPath}`);
    }
  }
};

const assertNotSymlinkPath = (targetPath, stopAtDir) => {
  let current = resolve(targetPath);
  const boundary = resolve(stopAtDir);
  while (true) {
    if (existsSync(current)) {
      const stat = lstatSync(current);
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlinks are not allowed on embedded path: ${current}`);
      }
    }
    if (current === boundary) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
};

/**
 * Pick the smallest `#` count `>= 1` so `r###"..."###` cannot close inside `text`.
 */
export const formatBloodRawString = (text) => {
  let hashes = 1;
  while (text.includes(`"${"#".repeat(hashes)}`)) {
    hashes += 1;
  }
  const fence = "#".repeat(hashes);
  return `r${fence}"${text}"${fence}`;
};

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

export const collectSkillFiles = (skillDir, rootBoundary = skillDir) => {
  if (!existsSync(skillDir)) {
    throw new Error(`Skill directory does not exist: ${skillDir}`);
  }
  assertNotSymlinkPath(skillDir, rootBoundary);
  if (!lstatSync(skillDir).isDirectory()) {
    throw new Error(`Skill path is not a directory: ${skillDir}`);
  }

  const files = [];
  const seenPaths = new Set();

  const walk = (dir, prefixSegments) => {
    const entries = readdirSync(dir, { withFileTypes: true }).toSorted((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (
        entry.name.includes("\\") ||
        entry.name.includes("/") ||
        entry.name === "." ||
        entry.name === ".."
      ) {
        throw new Error(`Embedded entry name contains forbidden characters: ${entry.name}`);
      }
      const fullPath = join(dir, entry.name);
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlinks are not allowed in embedded skill tree: ${fullPath}`);
      }
      const nextSegments = [...prefixSegments, entry.name];
      if (stat.isDirectory()) {
        walk(fullPath, nextSegments);
        continue;
      }
      if (!stat.isFile()) {
        throw new Error(`Unsupported file type in embedded skill tree: ${fullPath}`);
      }
      const relPath = nextSegments.join("/");
      validateEmbeddedPath(relPath);
      if (seenPaths.has(relPath)) {
        throw new Error(`Duplicate embedded path: ${relPath}`);
      }
      seenPaths.add(relPath);
      const rawBytes = readFileSync(fullPath);
      let text;
      try {
        text = utf8Decoder.decode(rawBytes);
      } catch {
        throw new Error(`Embedded skill file is not valid UTF-8: ${relPath}`);
      }
      files.push({ path: relPath, text });
    }
  };
  walk(skillDir, []);
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return files;
};

export const computeTreeHash = (files) => {
  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(file.path, "utf8");
    hash.update("\0", "utf8");
    hash.update(file.text, "utf8");
    hash.update("\0", "utf8");
  }
  return hash.digest("hex");
};

export const renderEmbeddedBlood = (files) => {
  const seen = new Set();
  for (const file of files) {
    validateEmbeddedPath(file.path);
    if (seen.has(file.path)) {
      throw new Error(`Duplicate embedded path: ${file.path}`);
    }
    seen.add(file.path);
  }
  const ordered = files.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const hash = computeTreeHash(ordered);

  const constDecls = ordered.map(
    (file, index) => `priv const FILE_${index}: str = ${formatBloodRawString(file.text)}`,
  );
  const fileItems = ordered.map(
    (file, index) => `        File { path: ${JSON.stringify(file.path)}, text: FILE_${index} }`,
  );

  return [
    "/// Generated from skills/blood-fallow by scripts/generate-agent-docs.mjs. Do not edit.",
    "namespace fallow.skill",
    "",
    "pub struct File { pub path: str, pub text: str }",
    "",
    ...constDecls,
    "",
    "pub fn files() -> Vec<File> {",
    "    [",
    ...fileItems,
    "    ]",
    "}",
    "",
    `pub fn tree_hash() -> str { ${JSON.stringify(hash)} }`,
    "",
  ].join("\n");
};

export const runEmbedPhase = ({ rootDir = DEFAULT_ROOT, check = false }) => {
  const skillDir = join(rootDir, SKILL_REL_DIR);
  const outPath = join(rootDir, EMBED_REL_PATH);
  assertNotSymlinkPath(outPath, rootDir);
  const files = collectSkillFiles(skillDir, rootDir);
  const expected = renderEmbeddedBlood(files);
  const current = existsSync(outPath) ? readFileSync(outPath, "utf8") : null;
  const stale = current !== expected;

  if (stale && !check) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, expected, "utf8");
  }

  return { stale, outPath: EMBED_REL_PATH, fileCount: files.length, hash: computeTreeHash(files) };
};

const parseCliArgs = (argv) => {
  const opts = {
    binPath: null,
    schemaFile: null,
    check: false,
    embed: false,
    embedCheck: false,
    rootDir: DEFAULT_ROOT,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--check") {
      opts.check = true;
    } else if (arg === "--embed") {
      opts.embed = true;
    } else if (arg === "--embed-check") {
      opts.embedCheck = true;
    } else if (arg === "--bin") {
      opts.binPath = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === "--schema-file") {
      opts.schemaFile = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === "--root") {
      opts.rootDir = resolve(argv[i + 1] ?? DEFAULT_ROOT);
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
};

export const main = (argv = process.argv.slice(2)) => {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    process.stdout.write(helpText());
    return 0;
  }

  if (opts.embed && opts.embedCheck) {
    throw new Error("Pass either --embed or --embed-check, not both");
  }
  if (opts.embed && opts.check) {
    throw new Error("Use --embed-check instead of combining --embed and --check");
  }
  if ((opts.embed || opts.embedCheck) && (opts.binPath || opts.schemaFile)) {
    throw new Error("--embed and --embed-check do not accept --bin or --schema-file");
  }

  if (opts.embed || opts.embedCheck) {
    const result = runEmbedPhase({ rootDir: opts.rootDir, check: opts.embedCheck });
    if (opts.embedCheck && result.stale) {
      console.error(`Stale embedded skill file: ${result.outPath}`);
      return 1;
    }
    return 0;
  }

  const manifest = loadManifest({ binPath: opts.binPath, schemaFile: opts.schemaFile });
  const result = runTablesPhase({ rootDir: opts.rootDir, manifest, check: opts.check });
  if (opts.check && result.stale.length > 0) {
    for (const relPath of result.stale) {
      console.error(`Stale generated block in: ${relPath}`);
    }
    return 1;
  }
  return 0;
};

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runCliMain(() => main());
}
