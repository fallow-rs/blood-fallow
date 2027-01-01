#!/usr/bin/env node
/**
 * Generate skill and reviewer-agent adapters from the client-neutral
 * `.agents/skills` and `.agents/agents` source trees.
 *
 * Codex and other Agent Skills clients read `.agents/skills` directly.
 * Claude receives byte-stable generated copies under `.claude/skills` and
 * `.claude/agents`. Codex loads custom agents only from `.codex/agents/*.toml`,
 * so each reviewer agent also gets a generated TOML file there.
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_SKILL_GENERATED_MARKER = "<!-- Generated from skills. Do not edit. -->";
const SKILL_GENERATED_MARKER = "<!-- Generated from .agents/skills. Do not edit. -->";
const AGENT_GENERATED_MARKER = "<!-- Generated from .agents/agents. Do not edit. -->";
const CODEX_AGENT_GENERATED_MARKER = "# Generated from .agents/agents. Do not edit.";
const ADAPTER_ROOTS = [".agents/skills", ".claude", ".codex"];
const AGENT_TEMPLATE_NAME = "_template.md";

const plainYamlScalarHazard = (value) => {
  if (/^["'>|]/u.test(value)) {
    return null;
  }
  if (/^(?:[&*!%`@{}[\],#]|[-?:](?:\s|$))/u.test(value)) {
    return "unquoted value starts with a YAML indicator character";
  }
  if (/:(?:\s|$)/u.test(value)) {
    return "unquoted ': ' starts a nested YAML mapping";
  }
  if (/\s#/u.test(value)) {
    return "unquoted ' #' starts a YAML comment";
  }
  return null;
};

const validateFrontmatterDescription = (frontmatter, sourcePath) => {
  const lines = frontmatter.split("\n");
  const index = lines.findIndex((line) => /^description:[ \t]*(.*)$/u.test(line));
  if (index === -1) {
    throw new Error(`${sourcePath}: missing description`);
  }
  const value = lines[index].replace(/^description:[ \t]*/u, "").trim();
  if (value.length === 0) {
    throw new Error(`${sourcePath}: empty description`);
  }
  const nextLine = lines[index + 1];
  if (nextLine !== undefined && /^[ \t]+\S/u.test(nextLine) && !/^[>|]/u.test(value)) {
    throw new Error(`${sourcePath}: description must be a single line`);
  }
  const hazard = plainYamlScalarHazard(value);
  if (hazard !== null) {
    throw new Error(`${sourcePath}: invalid YAML description (${hazard})`);
  }
};

const parseFrontmatter = (text, sourcePath) => {
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/u);
  if (!match) {
    throw new Error(`${sourcePath}: missing YAML frontmatter`);
  }
  const nameMatch = match[1].match(/^name:[ \t]*([a-z0-9-]+)[ \t]*$/mu);
  if (!nameMatch) {
    throw new Error(`${sourcePath}: missing valid name`);
  }
  validateFrontmatterDescription(match[1], sourcePath);
  return { body: match[2], frontmatter: match[1], name: nameMatch[1] };
};

const renderAdapter = ({ body, frontmatter }, marker) =>
  `---\n${frontmatter}\n---\n${marker}\n${body}`;

/**
 * The environment for a git child process. A git hook exports these variables,
 * and they would point the child at the hook's repository instead of `repoRoot`.
 */
const gitEnv = () => {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return env;
};

/**
 * Repository-relative paths under the adapter roots that the index tracks, or `null`
 * when git cannot answer.
 */
const trackedAdapterPaths = (repoRoot) => {
  const result = spawnSync("git", ["ls-files", "-z", "--", ...ADAPTER_ROOTS], {
    cwd: repoRoot,
    encoding: "utf8",
    env: gitEnv(),
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    return null;
  }
  return new Set(result.stdout.split("\0").filter((path) => path.length > 0));
};

/** Repository-relative path in the forward-slash spelling git reports. */
const repoPath = (repoRoot, path) => relative(repoRoot, path).replaceAll("\\", "/");

/**
 * Whether a generated file that has no canonical source is this repository's to
 * report and to delete. An untracked file is not repository content.
 */
const isTracked = (tracked, relativePath) => tracked === null || tracked.has(relativePath);

const readSkillsFromRoot = (
  repoRoot,
  sourceRoot,
  { required = true, skipNames = new Set() } = {},
) => {
  if (!existsSync(sourceRoot)) {
    if (required) {
      throw new Error(`missing canonical skill root: ${relative(repoRoot, sourceRoot)}`);
    }
    return [];
  }
  return readdirSync(sourceRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !skipNames.has(entry.name))
    .map((entry) => {
      const sourcePath = join(sourceRoot, entry.name, "SKILL.md");
      if (!existsSync(sourcePath)) {
        throw new Error(`missing canonical skill: ${relative(repoRoot, sourcePath)}`);
      }
      const source = readFileSync(sourcePath, "utf8");
      const parsed = parseFrontmatter(source, relative(repoRoot, sourcePath));
      if (parsed.name !== entry.name) {
        throw new Error(
          `${relative(repoRoot, sourcePath)}: name ${parsed.name} does not match directory ${entry.name}`,
        );
      }
      return { ...parsed, sourcePath };
    })
    .toSorted((left, right) => left.name.localeCompare(right.name));
};

const publicSkills = (repoRoot = REPO_ROOT) =>
  readSkillsFromRoot(repoRoot, join(repoRoot, "skills"), { required: false });

const canonicalSkills = (repoRoot = REPO_ROOT, skipNames = new Set()) =>
  readSkillsFromRoot(repoRoot, join(repoRoot, ".agents", "skills"), {
    required: true,
    skipNames,
  });

const stripLeadingMarker = (body, marker) => {
  const prefix = `${marker}\n`;
  return body.startsWith(prefix) ? body.slice(prefix.length) : body;
};

const agentSkillPath = (repoRoot, name) => join(repoRoot, ".agents", "skills", name, "SKILL.md");
const skillAdapterPath = (repoRoot, name) => join(repoRoot, ".claude", "skills", name, "SKILL.md");

const staleGeneratedSkillsInRoot = (root, names, marker) => {
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !names.has(entry.name))
    .map((entry) => join(root, entry.name, "SKILL.md"))
    .filter((path) => existsSync(path) && readFileSync(path, "utf8").includes(marker));
};

const staleGeneratedSkillAdapters = (repoRoot, names) =>
  staleGeneratedSkillsInRoot(join(repoRoot, ".claude", "skills"), names, SKILL_GENERATED_MARKER);

const staleMirroredPublicSkills = (repoRoot, names) =>
  staleGeneratedSkillsInRoot(
    join(repoRoot, ".agents", "skills"),
    names,
    PUBLIC_SKILL_GENERATED_MARKER,
  );

// Files a skill ships alongside its SKILL.md, relative to the skill directory.
// A skill whose SKILL.md links to `references/x.md` breaks in the adapter tree
// unless those files travel with it.
const companionFiles = (skillDir, prefix = "") => {
  const root = join(skillDir, prefix);
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      return companionFiles(skillDir, relativePath);
    }
    return relativePath === "SKILL.md" ? [] : [relativePath];
  });
};

/** Remove `dir` and its subfolders bottom-up, keeping any folder that still holds a file. */
const pruneEmptyDirs = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      pruneEmptyDirs(join(dir, entry.name));
    }
  }
  if (readdirSync(dir).length === 0) {
    rmdirSync(dir);
  }
};

/**
 * Remove the tracked files of each generated skill adapter whose canonical skill
 * is gone. An untracked file in that folder is local work: it stays, and the
 * caller hears about it through `onSkip`.
 */
const retireStaleSkillTree = (repoRoot, stalePaths, check, tracked, onSkip) => {
  const drifted = [];
  for (const stalePath of stalePaths) {
    const staleRelative = repoPath(repoRoot, stalePath);
    if (!isTracked(tracked, staleRelative)) {
      onSkip(staleRelative);
      continue;
    }
    const staleDir = dirname(stalePath);
    // `SKILL.md` goes last: a run that fails on a companion keeps the marker, so
    // the next run finds the folder again. Without Git, the marker is the only
    // ownership evidence, so companions stay.
    for (const file of [...companionFiles(staleDir), "SKILL.md"]) {
      const fileRelative = repoPath(repoRoot, join(staleDir, file));
      const owned = file === "SKILL.md" || (tracked !== null && tracked.has(fileRelative));
      if (!owned) {
        onSkip(fileRelative);
        continue;
      }
      drifted.push(fileRelative);
      if (!check) {
        rmSync(join(staleDir, file), { force: true });
      }
    }
    if (!check) {
      pruneEmptyDirs(staleDir);
    }
  }
  return drifted;
};

const syncSkillTree = ({
  repoRoot,
  skills,
  destinationFor,
  marker,
  stalePaths,
  check,
  tracked,
  onSkip,
}) => {
  const drifted = [];
  for (const skill of skills) {
    const destination = destinationFor(repoRoot, skill.name);
    const body = stripLeadingMarker(skill.body, PUBLIC_SKILL_GENERATED_MARKER);
    const expected = renderAdapter({ body, frontmatter: skill.frontmatter }, marker);
    const current = existsSync(destination) ? readFileSync(destination, "utf8") : null;
    if (current !== expected) {
      drifted.push(repoPath(repoRoot, destination));
      if (!check) {
        mkdirSync(dirname(destination), { recursive: true });
        writeFileSync(destination, expected);
      }
    }

    const sourceDir = dirname(skill.sourcePath);
    for (const companion of companionFiles(sourceDir)) {
      const companionSource = readFileSync(join(sourceDir, companion), "utf8");
      const companionDestination = join(dirname(destination), companion);
      const companionCurrent = existsSync(companionDestination)
        ? readFileSync(companionDestination, "utf8")
        : null;
      if (companionCurrent === companionSource) {
        continue;
      }
      drifted.push(repoPath(repoRoot, companionDestination));
      if (!check) {
        mkdirSync(dirname(companionDestination), { recursive: true });
        writeFileSync(companionDestination, companionSource);
      }
    }

    // A companion deleted from the source would otherwise linger in the
    // generated tree forever, since the loop above only visits source files.
    // Companion files carry no generated marker, so without Git ownership
    // metadata we leave them untouched instead of risking local user files.
    const expectedCompanions = new Set(companionFiles(sourceDir));
    for (const orphan of companionFiles(dirname(destination))) {
      if (expectedCompanions.has(orphan)) {
        continue;
      }
      const orphanPath = join(dirname(destination), orphan);
      const orphanRelative = repoPath(repoRoot, orphanPath);
      if (tracked === null || !tracked.has(orphanRelative)) {
        onSkip(orphanRelative);
        continue;
      }
      drifted.push(orphanRelative);
      if (!check) {
        rmSync(orphanPath, { force: true });
      }
    }
  }

  drifted.push(...retireStaleSkillTree(repoRoot, stalePaths, check, tracked, onSkip));
  return drifted;
};

const mirrorPublicSkills = (repoRoot, check, tracked, onSkip) => {
  const skills = publicSkills(repoRoot);
  // Refuse collisions before any writes so a public skill cannot overwrite a
  // hand-authored maintainer skill under `.agents/skills/`.
  for (const skill of skills) {
    const destination = agentSkillPath(repoRoot, skill.name);
    if (existsSync(destination)) {
      const existing = readFileSync(destination, "utf8");
      if (!existing.includes(PUBLIC_SKILL_GENERATED_MARKER)) {
        throw new Error(
          `${repoPath(repoRoot, destination)}: conflicts with canonical skill skills/${skill.name} (missing generated marker)`,
        );
      }
    }
  }

  const names = new Set(skills.map(({ name }) => name));
  const stalePaths = staleMirroredPublicSkills(repoRoot, names);
  const staleNames = new Set(stalePaths.map((path) => basename(dirname(path))));
  const drifted = syncSkillTree({
    repoRoot,
    skills,
    destinationFor: agentSkillPath,
    marker: PUBLIC_SKILL_GENERATED_MARKER,
    stalePaths,
    check,
    tracked,
    onSkip,
  });
  return { drifted, publicList: skills, staleNames };
};

const generateSkillAdapters = (repoRoot, check, tracked, onSkip, { publicList, staleNames }) => {
  // Overlay live `skills/` onto `.agents/skills/` so `--check` reports
  // `.claude/skills/` drift accurately even before `.agents/skills/` is rewritten.
  // Exclude stale mirrored folders (both retired and untracked-skipped) so they
  // neither throw on missing `SKILL.md` nor leak into `.claude/skills/`.
  const effectiveByName = new Map();
  for (const skill of canonicalSkills(repoRoot, staleNames)) {
    effectiveByName.set(skill.name, skill);
  }
  for (const skill of publicList) {
    effectiveByName.set(skill.name, skill);
  }
  const skills = [...effectiveByName.values()].toSorted((left, right) =>
    left.name.localeCompare(right.name),
  );
  const names = new Set(skills.map(({ name }) => name));
  return syncSkillTree({
    repoRoot,
    skills,
    destinationFor: skillAdapterPath,
    marker: SKILL_GENERATED_MARKER,
    stalePaths: staleGeneratedSkillAdapters(repoRoot, names),
    check,
    tracked,
    onSkip,
  });
};

const canonicalAgents = (repoRoot = REPO_ROOT) => {
  const sourceRoot = join(repoRoot, ".agents", "agents");
  if (!existsSync(sourceRoot)) {
    throw new Error(`missing canonical agent root: ${relative(repoRoot, sourceRoot)}`);
  }
  return readdirSync(sourceRoot, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== AGENT_TEMPLATE_NAME,
    )
    .map((entry) => {
      const sourcePath = join(sourceRoot, entry.name);
      const expectedName = basename(entry.name, ".md");
      const source = readFileSync(sourcePath, "utf8");
      const parsed = parseFrontmatter(source, relative(repoRoot, sourcePath));
      if (parsed.name !== expectedName) {
        throw new Error(
          `${relative(repoRoot, sourcePath)}: name ${parsed.name} does not match file ${expectedName}`,
        );
      }
      return { ...parsed, sourcePath };
    })
    .toSorted((left, right) => left.name.localeCompare(right.name));
};

/**
 * The generator reads raw frontmatter text, not a parsed YAML value. A quoted
 * or block scalar would reach Codex with its YAML syntax, so only a plain
 * one-line value is accepted.
 */
const codexDescription = (frontmatter, sourcePath) => {
  const description = frontmatter.match(/^description:[ \t]*(.+?)[ \t]*$/mu)?.[1];
  if (description === undefined) {
    throw new Error(`${sourcePath}: missing description`);
  }
  if (/^["'>|]/u.test(description)) {
    throw new Error(`${sourcePath}: description must be a plain one-line value`);
  }
  return description;
};

/** A TOML literal string cannot hold `'''` or a control character other than tab and newline. */
const codexInstructions = (body, sourcePath) => {
  const instructions = body.replace(/^\n+/u, "");
  if (instructions.includes("'''")) {
    throw new Error(`${sourcePath}: body contains ''', which ends a TOML literal string`);
  }
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(instructions)) {
    throw new Error(`${sourcePath}: body contains a control character, which TOML does not allow`);
  }
  return instructions;
};

const renderCodexAgent = ({ body, frontmatter, name }, sourcePath) => {
  const description = codexDescription(frontmatter, sourcePath);
  const instructions = codexInstructions(body, sourcePath);
  const terminated = instructions.endsWith("\n") ? instructions : `${instructions}\n`;
  // JSON string escapes are a subset of TOML basic string escapes.
  return [
    CODEX_AGENT_GENERATED_MARKER,
    `name = ${JSON.stringify(name)}`,
    `description = ${JSON.stringify(description)}`,
    `developer_instructions = '''\n${terminated}'''`,
    "",
  ].join("\n");
};

const AGENT_TARGETS = [
  {
    extension: ".md",
    marker: AGENT_GENERATED_MARKER,
    render: (agent) => renderAdapter(agent, AGENT_GENERATED_MARKER),
    root: [".claude", "agents"],
  },
  {
    extension: ".toml",
    marker: CODEX_AGENT_GENERATED_MARKER,
    render: renderCodexAgent,
    root: [".codex", "agents"],
  },
];

const staleGeneratedAgentAdapters = (repoRoot, names, target) => {
  const root = join(repoRoot, ...target.root);
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(target.extension))
    .filter((entry) => !names.has(basename(entry.name, target.extension)))
    .map((entry) => join(root, entry.name))
    .filter((path) => readFileSync(path, "utf8").includes(target.marker));
};

const writeAgentAdapters = (repoRoot, agents, target, check) => {
  const drifted = [];
  for (const agent of agents) {
    const destination = join(repoRoot, ...target.root, `${agent.name}${target.extension}`);
    const expected = target.render(agent, repoPath(repoRoot, agent.sourcePath));
    const current = existsSync(destination) ? readFileSync(destination, "utf8") : null;
    if (current === expected) {
      continue;
    }
    drifted.push(repoPath(repoRoot, destination));
    if (!check) {
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, expected);
    }
  }
  return drifted;
};

const retireStaleAgentAdapters = (repoRoot, names, target, check, tracked, onSkip) => {
  const drifted = [];
  for (const stalePath of staleGeneratedAgentAdapters(repoRoot, names, target)) {
    const staleRelative = repoPath(repoRoot, stalePath);
    if (!isTracked(tracked, staleRelative)) {
      onSkip(staleRelative);
      continue;
    }
    drifted.push(staleRelative);
    if (!check) {
      rmSync(stalePath, { force: true });
    }
  }
  return drifted;
};

const generateAgentDefinitionAdapters = (repoRoot, check, tracked, onSkip) => {
  const agents = canonicalAgents(repoRoot);
  const names = new Set(agents.map(({ name }) => name));
  return AGENT_TARGETS.flatMap((target) => [
    ...writeAgentAdapters(repoRoot, agents, target, check),
    ...retireStaleAgentAdapters(repoRoot, names, target, check, tracked, onSkip),
  ]);
};

export const generateAgentAdapters = ({
  check = false,
  onSkip = () => {},
  repoRoot = REPO_ROOT,
} = {}) => {
  const tracked = trackedAdapterPaths(repoRoot);
  const mirrored = mirrorPublicSkills(repoRoot, check, tracked, onSkip);
  const drifted = [
    ...mirrored.drifted,
    ...generateSkillAdapters(repoRoot, check, tracked, onSkip, mirrored),
    ...generateAgentDefinitionAdapters(repoRoot, check, tracked, onSkip),
  ];
  return drifted.toSorted();
};

const main = (argv = process.argv.slice(2)) => {
  const unknown = argv.filter((arg) => arg !== "--check");
  if (unknown.length > 0) {
    throw new Error(`unknown argument: ${unknown[0]}`);
  }
  const check = argv.includes("--check");
  const skipped = [];
  const drifted = generateAgentAdapters({ check, onSkip: (path) => skipped.push(path) });
  for (const path of skipped.toSorted()) {
    console.log(`untracked, left alone: ${path}`);
  }
  for (const path of drifted) {
    console.log(`${check ? "stale" : "generated"}: ${path}`);
  }
  return check && drifted.length > 0 ? 1 : 0;
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`generate-agent-adapters: ${error.message}`);
    process.exitCode = 1;
  }
}
