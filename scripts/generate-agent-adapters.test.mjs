import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import { generateAgentAdapters } from "./generate-agent-adapters.mjs";

const tempDirs = [];
const makeTempDir = (prefix) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

after(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const createRepo = (root = makeTempDir("blood-fallow-agent-adapters-")) => {
  const skill = join(root, ".agents", "skills", "review");
  mkdirSync(skill, { recursive: true });
  writeFileSync(
    join(skill, "SKILL.md"),
    "---\nname: review\ndescription: Review a blood-fallow change.\n---\n\n# Review\n",
  );
  const agents = join(root, ".agents", "agents");
  mkdirSync(agents, { recursive: true });
  writeFileSync(
    join(agents, "blood-reviewer.md"),
    "---\nname: blood-reviewer\ndescription: Reviews Blood changes.\ntools: Glob, Grep, Read, Bash\n---\n\nReview Blood code.\n",
  );
  writeFileSync(
    join(agents, "_template.md"),
    "---\nname: agent-name\ndescription: Template.\n---\n\nTemplate body.\n",
  );
  return root;
};

const git = (cwd, args) => {
  const result = spawnSync("git", ["-c", "core.excludesFile=/dev/null", ...args], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
};

const createTrackedRepo = () => {
  const root = createRepo();
  git(root, ["init", "--quiet"]);
  git(root, ["add", "-f", "--", ".agents"]);
  return root;
};

const removeCanonicalSources = (repoRoot) => {
  rmSync(join(repoRoot, ".agents", "skills", "review"), { recursive: true });
  rmSync(join(repoRoot, ".agents", "agents", "blood-reviewer.md"));
};

test("generates Claude and Codex adapters from canonical .agents sources", () => {
  const repoRoot = createRepo();
  const drifted = generateAgentAdapters({ repoRoot });
  assert.deepEqual(drifted, [
    ".claude/agents/blood-reviewer.md",
    ".claude/skills/review/SKILL.md",
    ".codex/agents/blood-reviewer.toml",
  ]);
  const generatedSkill = readFileSync(
    join(repoRoot, ".claude", "skills", "review", "SKILL.md"),
    "utf8",
  );
  assert.match(generatedSkill, /Generated from \.agents\/skills/u);
  assert.match(generatedSkill, /# Review/u);
  assert.equal(existsSync(join(repoRoot, ".claude", "agents", "_template.md")), false);
  assert.equal(existsSync(join(repoRoot, ".codex", "agents", "_template.toml")), false);
  assert.equal(
    readFileSync(join(repoRoot, ".codex", "agents", "blood-reviewer.toml"), "utf8"),
    [
      "# Generated from .agents/agents. Do not edit.",
      'name = "blood-reviewer"',
      'description = "Reviews Blood changes."',
      "developer_instructions = '''",
      "Review Blood code.",
      "'''",
      "",
    ].join("\n"),
  );
  assert.deepEqual(generateAgentAdapters({ check: true, repoRoot }), []);
});

test("check mode reports drift without overwriting files", () => {
  const repoRoot = createRepo();
  generateAgentAdapters({ repoRoot });
  const target = join(repoRoot, ".claude", "skills", "review", "SKILL.md");
  writeFileSync(target, "manually edited\n");
  assert.deepEqual(generateAgentAdapters({ check: true, repoRoot }), [
    ".claude/skills/review/SKILL.md",
  ]);
  assert.equal(readFileSync(target, "utf8"), "manually edited\n");
});

test("rejects directory and frontmatter name mismatch", () => {
  const repoRoot = createRepo();
  const skillTarget = join(repoRoot, ".agents", "skills", "review", "SKILL.md");
  writeFileSync(
    skillTarget,
    "---\nname: ship\ndescription: Review a blood-fallow change.\n---\n\n# Review\n",
  );
  assert.throws(
    () => generateAgentAdapters({ repoRoot }),
    /name ship does not match directory review/u,
  );
});

test("rejects agent filename and frontmatter name mismatch", () => {
  const repoRoot = createRepo();
  const agentTarget = join(repoRoot, ".agents", "agents", "blood-reviewer.md");
  writeFileSync(
    agentTarget,
    "---\nname: mcp-reviewer\ndescription: Reviews Blood changes.\n---\n\nReview Blood code.\n",
  );
  assert.throws(
    () => generateAgentAdapters({ repoRoot }),
    /name mcp-reviewer does not match file blood-reviewer/u,
  );
});

test("rejects YAML hazards and invalid Codex TOML content", () => {
  const repoRoot = createRepo();
  const agentSource = join(repoRoot, ".agents", "agents", "blood-reviewer.md");

  writeFileSync(
    agentSource,
    "---\nname: blood-reviewer\ndescription: Reviews CI (action/, ci/): shell safety.\n---\n\nReview.\n",
  );
  assert.throws(
    () => generateAgentAdapters({ repoRoot }),
    /unquoted ': ' starts a nested YAML mapping/u,
  );

  writeFileSync(
    agentSource,
    '---\nname: blood-reviewer\ndescription: "Quoted description"\n---\n\nReview.\n',
  );
  assert.throws(
    () => generateAgentAdapters({ repoRoot }),
    /description must be a plain one-line value/u,
  );

  writeFileSync(
    agentSource,
    "---\nname: blood-reviewer\ndescription: Reviews Blood.\n---\n\nBody ''' end\n",
  );
  assert.throws(() => generateAgentAdapters({ repoRoot }), /contains '''/u);

  writeFileSync(
    agentSource,
    "---\nname: blood-reviewer\ndescription: Reviews Blood.\n---\n\nA \u001b[1m B\n",
  );
  assert.throws(() => generateAgentAdapters({ repoRoot }), /control character/u);
});

test("syncs and retires tracked companion files and stale adapters", () => {
  const repoRoot = createTrackedRepo();
  const reference = join(repoRoot, ".agents", "skills", "review", "references", "guide.md");
  mkdirSync(dirname(reference), { recursive: true });
  writeFileSync(reference, "guide\n");
  generateAgentAdapters({ repoRoot });
  git(repoRoot, ["add", "-f", "--", ".claude", ".codex"]);

  const localNote = join(repoRoot, ".claude", "skills", "review", "notes", "local.md");
  mkdirSync(dirname(localNote), { recursive: true });
  writeFileSync(localNote, "local note\n");

  removeCanonicalSources(repoRoot);
  const skipped = [];
  assert.deepEqual(
    generateAgentAdapters({ check: true, onSkip: (path) => skipped.push(path), repoRoot }),
    [
      ".claude/agents/blood-reviewer.md",
      ".claude/skills/review/SKILL.md",
      ".claude/skills/review/references/guide.md",
      ".codex/agents/blood-reviewer.toml",
    ],
  );
  assert.deepEqual(skipped, [".claude/skills/review/notes/local.md"]);

  generateAgentAdapters({ repoRoot });
  assert.equal(existsSync(join(repoRoot, ".claude", "skills", "review", "SKILL.md")), false);
  assert.equal(existsSync(join(repoRoot, ".claude", "agents", "blood-reviewer.md")), false);
  assert.equal(existsSync(join(repoRoot, ".codex", "agents", "blood-reviewer.toml")), false);
  assert.equal(readFileSync(localNote, "utf8"), "local note\n");
});

test("leaves untracked generated adapters untouched when canonical source disappears", () => {
  const repoRoot = createTrackedRepo();
  generateAgentAdapters({ repoRoot });
  removeCanonicalSources(repoRoot);
  const skipped = [];
  assert.deepEqual(
    generateAgentAdapters({ check: true, onSkip: (path) => skipped.push(path), repoRoot }),
    [],
  );
  assert.deepEqual(skipped.toSorted(), [
    ".claude/agents/blood-reviewer.md",
    ".claude/skills/review/SKILL.md",
    ".codex/agents/blood-reviewer.toml",
  ]);
});

test("without Git, leaves unknown companion files inside a skill adapter untouched", () => {
  const repoRoot = createRepo();
  generateAgentAdapters({ repoRoot });
  const localCompanion = join(repoRoot, ".claude", "skills", "review", "references", "local.md");
  mkdirSync(dirname(localCompanion), { recursive: true });
  writeFileSync(localCompanion, "local note\n");

  const skipped = [];
  assert.deepEqual(
    generateAgentAdapters({ check: true, onSkip: (path) => skipped.push(path), repoRoot }),
    [],
  );
  assert.deepEqual(skipped, [".claude/skills/review/references/local.md"]);

  generateAgentAdapters({ repoRoot });
  assert.equal(readFileSync(localCompanion, "utf8"), "local note\n");
});

test("the CLI rejects an unknown argument with exit code 1", () => {
  const result = spawnSync(
    process.execPath,
    ["scripts/generate-agent-adapters.mjs", "--check", "--no-such-flag"],
    {
      cwd: join(import.meta.dirname, ".."),
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "" },
    },
  );
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "generate-agent-adapters: unknown argument: --no-such-flag\n");
});

test("mirrors skills/<name>/** into .agents/skills and .claude/skills and detects drift", () => {
  const repoRoot = createTrackedRepo();
  const publicSkillDir = join(repoRoot, "skills", "blood-fallow");
  mkdirSync(join(publicSkillDir, "references"), { recursive: true });
  writeFileSync(
    join(publicSkillDir, "SKILL.md"),
    "---\nname: blood-fallow\ndescription: Analyze Blood codebases.\n---\n\n# blood-fallow\n",
  );
  writeFileSync(join(publicSkillDir, "references", "cli.md"), "# CLI\n");

  const initialCheck = generateAgentAdapters({ check: true, repoRoot });
  assert.ok(initialCheck.includes(".agents/skills/blood-fallow/SKILL.md"));
  assert.ok(initialCheck.includes(".agents/skills/blood-fallow/references/cli.md"));
  assert.ok(initialCheck.includes(".claude/skills/blood-fallow/SKILL.md"));
  assert.ok(initialCheck.includes(".claude/skills/blood-fallow/references/cli.md"));

  generateAgentAdapters({ repoRoot });
  assert.deepEqual(generateAgentAdapters({ check: true, repoRoot }), []);

  const mirroredAgentSkill = readFileSync(
    join(repoRoot, ".agents", "skills", "blood-fallow", "SKILL.md"),
    "utf8",
  );
  assert.match(mirroredAgentSkill, /<!-- Generated from skills\. Do not edit\. -->/u);
  assert.match(mirroredAgentSkill, /# blood-fallow/u);

  const claudeSkill = readFileSync(
    join(repoRoot, ".claude", "skills", "blood-fallow", "SKILL.md"),
    "utf8",
  );
  assert.match(claudeSkill, /<!-- Generated from \.agents\/skills\. Do not edit\. -->/u);
  assert.doesNotMatch(claudeSkill, /<!-- Generated from skills\. Do not edit\. -->/u);

  // Hand-editing the mirrored .agents/skills copy is caught by --check.
  const mirroredTarget = join(repoRoot, ".agents", "skills", "blood-fallow", "SKILL.md");
  writeFileSync(mirroredTarget, `${mirroredAgentSkill}\nhand edit\n`);
  assert.deepEqual(generateAgentAdapters({ check: true, repoRoot }), [
    ".agents/skills/blood-fallow/SKILL.md",
  ]);
  generateAgentAdapters({ repoRoot });
  assert.deepEqual(generateAgentAdapters({ check: true, repoRoot }), []);

  // Hand-editing a mirrored companion file is also caught by --check.
  const mirroredRef = join(repoRoot, ".agents", "skills", "blood-fallow", "references", "cli.md");
  writeFileSync(mirroredRef, "# Edited\n");
  assert.deepEqual(generateAgentAdapters({ check: true, repoRoot }), [
    ".agents/skills/blood-fallow/references/cli.md",
  ]);
  generateAgentAdapters({ repoRoot });
  assert.deepEqual(generateAgentAdapters({ check: true, repoRoot }), []);

  // Tracked mirrored copies retire when skills/<name> is removed, leaving maintainer skills intact.
  git(repoRoot, ["add", "-f", "--", "skills", ".agents", ".claude", ".codex"]);
  rmSync(publicSkillDir, { recursive: true });
  const staleCheck = generateAgentAdapters({ check: true, repoRoot });
  assert.deepEqual(staleCheck, [
    ".agents/skills/blood-fallow/SKILL.md",
    ".agents/skills/blood-fallow/references/cli.md",
    ".claude/skills/blood-fallow/SKILL.md",
    ".claude/skills/blood-fallow/references/cli.md",
  ]);

  generateAgentAdapters({ repoRoot });
  assert.equal(existsSync(join(repoRoot, ".agents", "skills", "blood-fallow")), false);
  assert.equal(existsSync(join(repoRoot, ".claude", "skills", "blood-fallow")), false);
  assert.equal(existsSync(join(repoRoot, ".agents", "skills", "review", "SKILL.md")), true);
  assert.equal(existsSync(join(repoRoot, ".claude", "skills", "review", "SKILL.md")), true);
  assert.deepEqual(generateAgentAdapters({ check: true, repoRoot }), []);
});

test("refuses collision between skills/<name> and a hand-authored .agents/skills/<name>", () => {
  const repoRoot = createTrackedRepo();
  const maintainerRef = join(repoRoot, ".agents", "skills", "review", "references", "keep.md");
  mkdirSync(dirname(maintainerRef), { recursive: true });
  writeFileSync(maintainerRef, "maintainer reference\n");
  git(repoRoot, ["add", "-f", "--", ".agents"]);

  const colliding = join(repoRoot, "skills", "review");
  mkdirSync(colliding, { recursive: true });
  writeFileSync(
    join(colliding, "SKILL.md"),
    "---\nname: review\ndescription: Colliding public skill.\n---\n\n# Collide\n",
  );

  assert.throws(
    () => generateAgentAdapters({ repoRoot }),
    /conflicts with canonical skill skills\/review/u,
  );
  assert.equal(readFileSync(maintainerRef, "utf8"), "maintainer reference\n");
});

test("retires mirrored skill cleanly when untracked local files remain and ignores untracked stale mirrors", () => {
  const repoRoot = createTrackedRepo();
  const publicSkillDir = join(repoRoot, "skills", "blood-fallow");
  mkdirSync(publicSkillDir, { recursive: true });
  writeFileSync(
    join(publicSkillDir, "SKILL.md"),
    "---\nname: blood-fallow\ndescription: Analyze Blood codebases.\n---\n\n# blood-fallow\n",
  );
  generateAgentAdapters({ repoRoot });
  git(repoRoot, ["add", "-f", "--", "skills", ".agents", ".claude", ".codex"]);

  // Leave an untracked local note inside the mirrored folder, plus an untracked stale mirror.
  const localNote = join(repoRoot, ".agents", "skills", "blood-fallow", "notes", "local.md");
  mkdirSync(dirname(localNote), { recursive: true });
  writeFileSync(localNote, "local note\n");

  const staleUntracked = join(repoRoot, ".agents", "skills", "old-mirror", "SKILL.md");
  mkdirSync(dirname(staleUntracked), { recursive: true });
  writeFileSync(
    staleUntracked,
    "---\nname: old-mirror\ndescription: Old mirror.\n---\n<!-- Generated from skills. Do not edit. -->\n\n# Old\n",
  );

  rmSync(publicSkillDir, { recursive: true });
  const skipped = [];
  generateAgentAdapters({ repoRoot, onSkip: (path) => skipped.push(path) });

  assert.equal(existsSync(join(repoRoot, ".agents", "skills", "blood-fallow", "SKILL.md")), false);
  assert.equal(existsSync(join(repoRoot, ".claude", "skills", "blood-fallow")), false);
  assert.equal(readFileSync(localNote, "utf8"), "local note\n");
  assert.equal(existsSync(join(repoRoot, ".claude", "skills", "old-mirror")), false);
  assert.ok(skipped.includes(".agents/skills/blood-fallow/notes/local.md"));
  assert.ok(skipped.includes(".agents/skills/old-mirror/SKILL.md"));
});
